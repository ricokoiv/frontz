/**
 * Playing with friends, without a server of our own. Everyone runs the whole
 * game; the host's browser does what OpenFront's server does: it collects the
 * moves, puts them in numbered turns and hands every player the same ones.
 * Public Nostr relays only introduce the browsers to each other. After that
 * they talk directly, over WebRTC.
 */
import {
  type GameStartInfo,
  GameStartInfoSchema,
  type Intent,
  IntentSchema,
  JoinUsernameSchema,
  MAX_USERNAME_LENGTH,
  MIN_USERNAME_LENGTH,
  type Player,
  RENDERABLE_NAME_CHAR_RE,
  RENDERABLE_NAME_HAS_ALNUM_RE,
  type StampedIntent,
  type Turn,
  TurnSchema,
} from "@openfront/engine-api/Schemas";
import { generateID } from "@openfront/shared/SharedUtil";
import { z } from "zod";

export const MAX_PLAYERS = 8;
/** Who fights whom, and how many sides there are to pick from. */
export const MODES = { ffa: 0, two: 2, three: 3, four: 4, city: 0 } as const;
export type Mode = keyof typeof MODES;
/** How long the first turn waits for players whose city is still loading. */
const LOAD_MS = 15_000;
/** How long a guest waits for a lost connection to the host to come back. */
const LOST_MS = 30_000;
/** Moves one guest can have waiting for the next turn. */
const MAX_WAITING = 20;
/** All a guest may send. The rest of the engine's intents are the host's. */
const GUEST_MOVES = new Set<Intent["type"]>([
  "spawn",
  "attack",
  "cancel_attack",
  "boat",
  "cancel_boat",
  "move_warship",
  "build_unit",
  "upgrade_structure",
  "street_move",
  "allianceRequest",
  "allianceReject",
  "allianceExtension",
  "breakAlliance",
  "donate_troops",
  "donate_gold",
  "emoji",
]);

/**
 * The name the engine gets for what a player typed. It takes few characters and
 * no short names, and a name must never keep a match from starting.
 */
export function gangName(typed: string, fallback: string) {
  let name = [...typed]
    // š becomes s; ä stays.
    .map((c) => (RENDERABLE_NAME_CHAR_RE.test(c) ? c : c.normalize("NFD")[0]))
    .filter((c) => RENDERABLE_NAME_CHAR_RE.test(c))
    .join("")
    .trim()
    .slice(0, MAX_USERNAME_LENGTH)
    .trim();
  if (!RENDERABLE_NAME_HAS_ALNUM_RE.test(name)) return fallback;
  if (name.length < MIN_USERNAME_LENGTH) name += " crew";
  return name;
}

/** The engine's checksum at a tick, to notice games that drift apart. */
const CheckSchema = z.tuple([z.number(), z.number()]);
export type Check = z.infer<typeof CheckSchema>;

const ColorSchema = z
  .number()
  .int()
  .min(0)
  .max(MAX_PLAYERS - 1);
const SeatSchema = z.object({
  peer: z.string(),
  name: JoinUsernameSchema,
  color: ColorSchema,
  /** Which side they're on, in a mode with sides. */
  side: z.number().int().min(0).max(3),
  /** Matches won since the lobby opened. */
  wins: z.number().int().min(0),
});
export type Seat = z.infer<typeof SeatSchema>;

/**
 * Said first, by the guest and then the host. Never change it: every version
 * must understand it, whatever else they say differently.
 */
const VersionSchema = z.object({ t: z.literal("version"), v: z.number() });

const FromGuest = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("hello"),
    name: JoinUsernameSchema,
    color: ColorSchema,
    // Keeps a player's score when they reload. Only the host ever sees it.
    who: z.string().min(1).max(40),
  }),
  z.object({ t: z.literal("side"), side: z.number().int().min(0).max(3) }),
  z.object({ t: z.literal("loaded") }),
  z.object({ t: z.literal("move"), intent: IntentSchema }),
  z.object({ t: z.literal("out") }),
]);
const FromHost = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("lobby"),
    seats: SeatSchema.array().max(MAX_PLAYERS),
    city: z.string(),
    level: z.number().int(),
    mode: z.enum(Object.keys(MODES) as [Mode, ...Mode[]]),
    playing: z.boolean(),
  }),
  z.object({ t: z.literal("full") }),
  /** The same player is here from another tab now. */
  z.object({ t: z.literal("moved") }),
  z.object({
    t: z.literal("start"),
    info: GameStartInfoSchema,
    colors: z.record(z.string(), ColorSchema),
    you: z.string(),
    /** For who comes back to a running match: the game before this turn. */
    resume: z
      .object({
        turn: z.number().int().min(0),
        snapshot: z.string(),
        paused: z.boolean(),
      })
      .optional(),
  }),
  z.object({
    t: z.literal("turn"),
    game: z.string(),
    turn: TurnSchema,
    check: CheckSchema.optional(),
  }),
  z.object({ t: z.literal("pause"), on: z.boolean() }),
  z.object({ t: z.literal("over") }),
]);
type Message =
  | z.input<typeof VersionSchema>
  | z.input<typeof FromGuest>
  | z.input<typeof FromHost>;

/** The direct connections between browsers. Tests put a fake one here. */
export interface Wire {
  /** Proven by the connection itself, so no guest can pose as the host. */
  me: string;
  send(data: unknown, to: string): void;
  onData: (data: unknown, from: string) => void;
  onJoin: (peer: string) => void;
  onLeave: (peer: string) => void;
  close(): void;
}

/** A shared match, as match.ts sees it. */
export interface Shared {
  readonly host: boolean;
  readonly info: GameStartInfo;
  readonly clientID: string;
  /** The players' colours, by client id. */
  readonly colors: Record<string, number>;
  paused: boolean;
  /** Guest: the running match they come back to. */
  readonly resume?: { turn: number; snapshot: string };
  /** Tells the host this player's city has loaded. */
  loaded(): void;
  /** Host: whether the first turn still waits for someone. */
  waiting(): boolean;
  /** Host: what the guests did since the last turn. */
  moves(): StampedIntent[];
  /** Host: hands a turn to everyone. */
  pass(turn: Turn, check?: Check): void;
  /** Host: whether someone who lost the connection is back for the match. */
  returning(): boolean;
  /** Host: gives them the game as it is before this turn, or null: it's over. */
  bringBack(snapshot: string | null, turn: number): void;
  /** Host: they won, together if it's more than one, so their scores go up. */
  won(clientIDs: string[]): void;
  /** Host: stops or resumes the match for everyone. */
  pause(on: boolean): void;
  /** Guest: a move of this player's. */
  move(intent: Intent): void;
  /** Guest: the turns that came in since the last call. */
  turns(): { turn: Turn; check?: Check }[];
}

export interface LobbyEvents {
  /** Something to show changed. */
  change(): void;
  /** Guest: the host started a match. */
  start(shared: Shared): void;
  /** Guest: the host ended the match. */
  over(): void;
  /** Guest: the lobby is gone, had no room, or this version is not the host's. */
  closed(why: "gone" | "full" | "moved" | "older" | "newer"): void;
  /** Host: someone with a newer version tried to join. */
  outdated(): void;
}

export class Lobby {
  /** Who's here, the host first. Empty until a guest has heard from the host. */
  seats: Seat[] = [];
  city = "";
  level = 1;
  mode: Mode = "ffa";
  playing = false;
  /** Host: who has the same version. Nobody else gets a seat. */
  private same = new Set<string>();
  /** Host: what each player asked to be. */
  private wants = new Map<
    string,
    { name: string; color: number; who: string; side?: number }
  >();
  /** Host: matches won, by `who`. */
  private wins = new Map<string, number>();
  /** Host: who plays in this match, by client id. Empty once it is won. */
  private playersWho = new Map<string, string>();
  /** Host: the client ids of the players still in the match. */
  private inGame = new Map<string, string>();
  /** Host: who lost the connection during the match, by `who`. */
  private away = new Map<string, { clientID: string; side?: number }>();
  /** Host: players in the match who still need the game as it is now. */
  private returning = new Set<string>();
  /** Guest: the connection broke during a match, and may come back. */
  lost = false;
  private lostTimer: ReturnType<typeof setTimeout> | undefined;
  private loading = new Set<string>();
  private waiting: StampedIntent[] = [];
  private turns: { game: string; turn: Turn; check?: Check }[] = [];
  private game: Shared | null = null;
  private said = "";
  private hello: Message | null = null;
  private connected = false;

  constructor(
    private wire: Wire,
    readonly hostPeer: string,
    private on: LobbyEvents,
    private version = __VERSION__,
    private who = generateID(),
  ) {
    wire.onData = (data, from) => {
      if (!this.host && from !== hostPeer) return;
      const v = VersionSchema.safeParse(data);
      if (v.success) this.meet(v.data.v, from);
      else if (this.host) this.fromGuest(data, from);
      else this.fromHost(data);
    };
    wire.onJoin = (peer) => {
      if (!this.host && peer === hostPeer) this.sayVersion(hostPeer);
    };
    wire.onLeave = (peer) => {
      if (this.host) {
        this.gone(peer);
        this.same.delete(peer);
        this.arrange();
        on.change();
      } else if (peer !== hostPeer) return;
      else if (this.game === null) on.closed("gone");
      else {
        this.connected = false;
        this.lost = true;
        clearTimeout(this.lostTimer);
        this.lostTimer = setTimeout(() => this.giveUp(), LOST_MS);
        on.change();
      }
    };
  }

  get host() {
    return this.wire.me === this.hostPeer;
  }
  get me() {
    return this.wire.me;
  }

  /** What this player picked in the menu. Tells the others only what changed. */
  set(p: {
    name: string;
    color: number;
    city: string;
    level: number;
    mode: Mode;
  }) {
    if (this.host) {
      this.wants.set(this.me, {
        ...this.wants.get(this.me),
        name: p.name,
        color: p.color,
        who: this.who,
      });
      this.city = p.city;
      this.level = p.level;
      this.mode = p.mode;
      this.arrange();
      return;
    }
    const said = `${p.color} ${p.name}`;
    if (said === this.said) return;
    this.said = said;
    this.hello = { t: "hello", name: p.name, color: p.color, who: this.who };
    if (this.connected) this.wire.send(this.hello, this.hostPeer);
  }

  /** Puts a player on a side: the host anyone, a guest only themself. */
  takeSide(peer: string, side: number) {
    if (this.host) {
      const want = this.wants.get(peer);
      if (want === undefined || side >= MODES[this.mode]) return;
      want.side = side;
      this.arrange();
      this.on.change();
    } else if (peer === this.me)
      this.wire.send({ t: "side", side } satisfies Message, this.hostPeer);
  }

  /** Host: starts a match with everyone here. */
  launch(make: (players: Player[]) => GameStartInfo): Shared {
    this.away.clear();
    this.returning.clear();
    this.inGame = new Map(this.seats.map((s) => [s.peer, generateID()]));
    const id = (s: Seat) => this.inGame.get(s.peer)!;
    const info = make(
      this.seats.map((s) => ({
        clientID: id(s),
        username: s.name,
        clanTag: null,
        isLobbyCreator: s.peer === this.me,
        ...(MODES[this.mode] > 0 ? { teamIndex: s.side } : {}),
      })),
    );
    const colors = Object.fromEntries(this.seats.map((s) => [id(s), s.color]));
    this.playersWho = new Map(
      this.seats.map((s) => [id(s), this.wants.get(s.peer)!.who]),
    );
    const you = this.inGame.get(this.me)!;
    this.inGame.delete(this.me);
    this.waiting = [];
    this.loading = new Set(this.inGame.keys());
    for (const [peer, you] of this.inGame)
      this.wire.send({ t: "start", info, colors, you } satisfies Message, peer);
    this.playing = true;
    this.arrange();
    return this.share(info, you, colors);
  }

  /** This player leaves the match, but not the lobby. */
  leaveMatch() {
    if (this.game === null) return;
    if (this.lost) {
      this.giveUp();
      return;
    }
    this.game = null;
    if (!this.host) {
      this.wire.send({ t: "out" } satisfies Message, this.hostPeer);
      return;
    }
    this.returning.clear();
    this.toPlayers({ t: "over" });
    this.inGame.clear();
    this.away.clear();
    this.playing = false;
    this.arrange();
  }

  close() {
    this.leaveMatch();
    this.wire.close();
  }

  /** Guest: the host isn't coming back. */
  private giveUp() {
    this.found();
    this.game = null;
    this.on.closed("gone");
  }

  private found() {
    this.lost = false;
    clearTimeout(this.lostTimer);
  }

  private share(
    info: GameStartInfo,
    clientID: string,
    colors: Record<string, number>,
    resume?: { turn: number; snapshot: string; paused: boolean },
  ): Shared {
    const since = Date.now();
    const empty = <T>(list: T[]) => list.splice(0);
    const game: Shared = {
      host: this.host,
      info,
      clientID,
      colors,
      paused: resume?.paused ?? false,
      resume,
      loaded: () => {
        if (!this.host)
          this.wire.send({ t: "loaded" } satisfies Message, this.hostPeer);
      },
      waiting: () => this.loading.size > 0 && Date.now() - since < LOAD_MS,
      moves: () => empty(this.waiting),
      pass: (turn, check) =>
        this.toPlayers({ t: "turn", game: info.gameID, turn, check }),
      returning: () => this.returning.size > 0,
      bringBack: (snapshot, turn) => {
        for (const peer of this.returning) {
          const you = this.inGame.get(peer)!;
          if (snapshot === null) {
            this.inGame.delete(peer);
            this.wire.send({ t: "over" } satisfies Message, peer);
            continue;
          }
          const resume = { turn, snapshot, paused: game.paused };
          this.wire.send(
            { t: "start", info, colors, you, resume } satisfies Message,
            peer,
          );
          this.waiting.push({
            type: "mark_disconnected",
            isDisconnected: false,
            clientID: you,
          });
        }
        this.returning.clear();
      },
      won: (clientIDs) => {
        const winners = clientIDs.flatMap((c) => this.playersWho.get(c) ?? []);
        if (!this.host || winners.length === 0) return;
        this.playersWho.clear();
        for (const who of winners)
          this.wins.set(who, (this.wins.get(who) ?? 0) + 1);
        this.arrange();
        this.on.change();
      },
      pause: (on) => {
        game.paused = on;
        this.toPlayers({ t: "pause", on });
      },
      move: (intent) =>
        this.wire.send({ t: "move", intent } satisfies Message, this.hostPeer),
      // While the connection is lost they are for the match that comes back.
      turns: () =>
        this.lost || this.game !== game
          ? []
          : empty(this.turns)
              .filter((t) => t.game === info.gameID)
              .map(({ turn, check }) => ({ turn, check })),
    };
    return (this.game = game);
  }

  private toPlayers(m: Message) {
    for (const peer of this.inGame.keys())
      if (!this.returning.has(peer)) this.wire.send(m, peer);
  }

  /** Host: gives everyone a name and a colour of their own, and tells them. */
  private arrange(asker?: string) {
    const sizes = Array<number>(MODES[this.mode]).fill(0);
    const wants = [...this.wants.values()];
    for (const { side } of wants)
      if (side !== undefined && side < sizes.length) sizes[side]++;
    // Whoever has no side yet goes where the fewest are.
    if (sizes.length > 0)
      for (const want of wants) {
        if (want.side !== undefined && want.side < sizes.length) continue;
        want.side = sizes.indexOf(Math.min(...sizes));
        sizes[want.side]++;
      }
    const names = new Set<string>();
    const colors = new Set<number>();
    this.seats = [...this.wants].map(([peer, want]) => {
      let { name, color } = want;
      for (let n = 2; names.has(name.toLowerCase()); n++)
        name = `${want.name.slice(0, 18)} ${n}`;
      for (let c = 0; colors.has(color); c++) color = c;
      names.add(name.toLowerCase());
      colors.add(color);
      return {
        peer,
        name,
        color,
        side: sizes.length > 0 ? want.side! : 0,
        wins: this.wins.get(want.who) ?? 0,
      };
    });
    const { seats, city, level, mode, playing } = this;
    const m: Message = { t: "lobby", seats, city, level, mode, playing };
    const said = JSON.stringify(m);
    // Whoever asks gets an answer, even if nothing changed.
    const news = said !== this.said;
    this.said = said;
    for (const { peer } of seats)
      if (peer !== this.me && (news || peer === asker)) this.wire.send(m, peer);
  }

  /** Host: a player left the match. Their gang stays, and nobody leads it. */
  private drop(peer: string) {
    const clientID = this.inGame.get(peer);
    if (clientID === undefined) return;
    this.inGame.delete(peer);
    this.loading.delete(peer);
    this.waiting.push({
      type: "mark_disconnected",
      isDisconnected: true,
      clientID,
    });
  }

  /** Host: a player's connection is gone. They can come back to the match. */
  private gone(peer: string) {
    const want = this.wants.get(peer);
    const clientID = this.inGame.get(peer);
    if (want !== undefined && clientID !== undefined)
      this.away.set(want.who, { clientID, side: want.side });
    this.drop(peer);
    this.returning.delete(peer);
    this.wants.delete(peer);
  }

  private sayVersion(to: string) {
    this.wire.send({ t: "version", v: this.version } satisfies Message, to);
  }

  /** Two versions could play by different rules, so only the same one gets in. */
  private meet(v: number, from: string) {
    if (this.host) {
      // Said once per connection, so the last one broke unnoticed.
      if (this.inGame.has(from)) this.gone(from);
      if (v === this.version) this.same.add(from);
      else if (v > this.version) this.on.outdated();
      // Last: the answer to it may come at once.
      this.sayVersion(from);
    } else if (v === this.version) {
      this.connected = true;
      if (this.hello !== null) this.wire.send(this.hello, from);
    } else this.on.closed(v > this.version ? "older" : "newer");
  }

  private fromGuest(data: unknown, from: string) {
    const r = FromGuest.safeParse(data);
    if (!r.success || !this.same.has(from)) return;
    const m = r.data;
    if (m.t === "hello") {
      // A reload can be back before its old connection is noticed gone.
      for (const [peer, { who }] of this.wants)
        if (who === m.who && peer !== from && peer !== this.me) {
          this.wire.send({ t: "moved" } satisfies Message, peer);
          this.gone(peer);
        }
      const back = this.away.get(m.who);
      // Whoever lost the connection keeps their seat until the match ends.
      const taken = this.wants.size + this.away.size;
      if (!this.wants.has(from) && !back && taken >= MAX_PLAYERS) {
        this.wire.send({ t: "full" } satisfies Message, from);
        return;
      }
      this.wants.set(from, {
        side: back?.side,
        ...this.wants.get(from),
        name: m.name,
        color: m.color,
        who: m.who,
      });
      if (back !== undefined) {
        this.away.delete(m.who);
        this.inGame.set(from, back.clientID);
        this.returning.add(from);
      } else if (!this.inGame.has(from))
        // They may still be waiting to get back into a match that has ended.
        this.wire.send({ t: "over" } satisfies Message, from);
      this.arrange(from);
      this.on.change();
    } else if (m.t === "side") this.takeSide(from, m.side);
    else if (m.t === "loaded") this.loading.delete(from);
    else if (m.t === "out") {
      this.drop(from);
      this.returning.delete(from);
    } else {
      const clientID = this.inGame.get(from);
      if (clientID === undefined || !GUEST_MOVES.has(m.intent.type)) return;
      const queued = this.waiting.filter((i) => i.clientID === clientID);
      if (queued.length < MAX_WAITING)
        this.waiting.push({ ...m.intent, clientID });
    }
  }

  private fromHost(data: unknown) {
    const r = FromHost.safeParse(data);
    if (!r.success) return;
    const m = r.data;
    if (m.t === "lobby") {
      const { seats, city, level, mode, playing } = m;
      Object.assign(this, { seats, city, level, mode, playing });
      this.on.change();
    } else if (m.t === "full" || m.t === "moved") {
      this.found();
      this.on.closed(m.t);
    } else if (m.t === "start") {
      this.found();
      this.on.start(this.share(m.info, m.you, m.colors, m.resume));
    } else if (m.t === "turn") {
      // The first ones can overtake the big message that brings a match back.
      this.turns.push({ game: m.game, turn: m.turn, check: m.check });
    } else if (this.game === null) return;
    else if (m.t === "pause") {
      this.game.paused = m.on;
      this.on.change();
    } else {
      this.found();
      this.game = null;
      this.on.over();
    }
  }
}

/** Connects to a room on the public relays. */
async function connect(room: string): Promise<Wire> {
  const { joinRoom } = await import("trystero");
  const r = joinRoom(
    {
      appId: "frontz-turf-war",
      // The relays see neither the room nor what the browsers tell each other.
      password: room,
      // A new identity for every visit: nothing to recognise a player by.
      identity: "none",
      // A whole late game, for who comes back to it, is some 2 MB.
      maxReceiveBytes: 16 << 20,
      relayConfig: { warnOnRelayFailure: false },
    },
    room,
  );
  const { peerId } = await r.getSelf();
  const line = r.makeAction<string>("m");
  const wire: Wire = {
    me: peerId,
    send: (data, to) =>
      // Someone who just left is noticed by onLeave.
      void line.send(JSON.stringify(data), { target: to }).catch(() => {}),
    onData: () => {},
    onJoin: () => {},
    onLeave: () => {},
    close: () => void r.leave(),
  };
  line.onMessage((text, { peerId }) => {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return;
    }
    wire.onData(data, peerId);
  });
  r.onPeerJoin(({ peerId }) => wire.onJoin(peerId));
  r.onPeerLeave(({ peerId }) => wire.onLeave(peerId));
  return wire;
}

/** Whether any relay answers. */
export async function online() {
  const { getRelaySockets } = await import("trystero");
  return Object.values(getRelaySockets()).some(
    (s) => s.readyState === WebSocket.OPEN,
  );
}

/**
 * Whether this is the version friends get when they open the site now.
 * Undefined if that can't be told: offline, or a dev server.
 */
export async function upToDate(version = __VERSION__) {
  try {
    const r = await fetch("/version.txt", { cache: "no-store" });
    const live = r.ok ? Number(await r.text()) : 0;
    return live > 0 ? live === version : undefined;
  } catch {
    return undefined;
  }
}

/** Opens a lobby. `invite` goes in the link's hash. */
export async function openLobby(on: LobbyEvents) {
  const room = generateID() + generateID();
  const wire = await connect(room);
  return {
    lobby: new Lobby(wire, wire.me, on),
    invite: `${room}.${wire.me}`,
  };
}

export async function joinLobby(invite: string, on: LobbyEvents) {
  const [room, host] = invite.split(".");
  if (!room || !host) throw new Error("That invite link is incomplete");
  // A reload stays the same player; another tab is someone else.
  // Another one in every lobby: its host learns it, and could pose as you.
  const key = `frontz-who-${room}`;
  const who = sessionStorage.getItem(key) ?? generateID() + generateID();
  sessionStorage.setItem(key, who);
  return new Lobby(await connect(room), host, on, __VERSION__, who);
}
