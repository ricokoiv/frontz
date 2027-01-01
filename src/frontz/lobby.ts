/**
 * Playing with friends, without a server of our own. Everyone runs the whole
 * game; the host's browser does what OpenFront's server does: it collects the
 * moves, puts them in numbered turns and hands every player the same ones.
 * Public Nostr relays only introduce the browsers to each other. After that
 * they talk directly, over WebRTC, or through Cloudflare's relay if their
 * networks don't allow that (functions/ice.ts).
 *
 * When the host goes, the next player in the match takes over, once everyone
 * still connected agrees that the host is gone. All of them have the whole
 * game and the last turns, so it goes on where it was.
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
/** The moves against a rival that a host can rule out. */
export const MOVES = ["speedboat", "raid", "sleepers", "sweep"] as const;
const RulesSchema = z.object({
  /** When the biggest wins, whatever it holds. 0 is never. */
  minutes: z.number().int().min(0).max(120),
  /** What every gang starts with. */
  cash: z.number().int().min(0).max(10_000_000),
  banned: z.enum(MOVES).array().max(MOVES.length),
  /** The small grey gangs. Rules saved before there was a choice have none. */
  tribes: z.number().int().min(0).max(400).default(200),
  /** How much of the city wins it, in percent. */
  goal: z.number().int().min(10).max(99).default(65),
});
export type Rules = z.infer<typeof RulesSchema>;
export const STANDARD: Rules = {
  minutes: 0,
  cash: 0,
  banned: [],
  tribes: 200,
  goal: 65,
};
/** Rules saved by an earlier visit, or the standard ones if they make no sense. */
export const savedRules = (saved: unknown): Rules =>
  RulesSchema.safeParse(saved).data ?? STANDARD;
/** How long the first turn waits for players whose city is still loading. */
const LOAD_MS = 15_000;
/** How long a guest looks for a host after losing the connection to one. */
const LOST_MS = 30_000;
/** How long a host who vanished may take to come back, after a hiccup. */
const GRACE_MS = 4_000;
/** How long a new host waits for the others before the match goes on. */
const FOLLOW_MS = 5_000;
/** How long a newcomer looks for the host in the link before taking another. */
const NEWCOMER_MS = 5_000;
/** Turns kept to catch up whoever missed a few: a minute. */
const KEEP_TURNS = 600;
/** Moves one guest can have waiting for the next turn. */
const MAX_WAITING = 20;
/** Characters in one guest's move. A turn too big to receive stops the match. */
const MAX_MOVE = 4096;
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
  /** They said they're ready for the next match. The host always is. */
  ready: z.boolean(),
  /** The player's public key: the same after a reload, and for every host. */
  who: z.string().min(1).max(120),
  /** Set while they are in the match. */
  clientID: z.string().optional(),
});
export type Seat = z.infer<typeof SeatSchema>;

/**
 * Said first, by the guest and then the host. Never change it: every version
 * must understand it, whatever else they say differently.
 */
const VersionSchema = z.object({ t: z.literal("version"), v: z.number() });

/** What anyone in the room may say to anyone. */
const FromPeer = z.discriminatedUnion("t", [
  /** "I host now." The highest term counts. */
  z.object({ t: z.literal("lead"), term: z.number().int().min(0) }),
  /** Whether the connection to the host is gone. */
  z.object({ t: z.literal("lost"), on: z.boolean() }),
]);
const FromGuest = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("hello"),
    name: JoinUsernameSchema,
    color: ColorSchema,
    who: z.string().min(1).max(120),
    /** Their signature for this very connection, so nobody can pose as them. */
    proof: z.string().max(200),
    /** The match they are still in, and the first turn they don't have. */
    have: z
      .object({ game: z.string(), turn: z.number().int().min(0) })
      .optional(),
  }),
  z.object({ t: z.literal("side"), side: z.number().int().min(0).max(3) }),
  z.object({ t: z.literal("ready"), on: z.boolean() }),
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
    rules: RulesSchema,
    playing: z.boolean(),
    // For whoever hosts next: the score, who can come back to the match, and
    // who can't come back at all.
    wins: z.record(z.string(), z.number().int().min(0)),
    away: z.record(z.string(), z.string()),
    kicked: z.string().array(),
  }),
  z.object({ t: z.literal("full") }),
  /** The same player is here from another tab now. */
  z.object({ t: z.literal("moved") }),
  /** The host removed them from the lobby. */
  z.object({ t: z.literal("kicked") }),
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
  /** After a short break: the match goes on with the turns that follow. */
  z.object({ t: z.literal("on"), paused: z.boolean() }),
  /** The host leaves the match to someone else. */
  z.object({ t: z.literal("bye") }),
]);
type Passed = { turn: Turn; check?: Check };
type Message =
  | z.input<typeof FromPeer>
  | z.input<typeof VersionSchema>
  | z.input<typeof FromGuest>
  | z.input<typeof FromHost>;

/** Shows every host who a player is, without telling them a secret. */
export interface Keys {
  who: string;
  sign(text: string): string | Promise<string>;
  check(who: string, text: string, proof: string): boolean | Promise<boolean>;
}
/** Goes on at once if it can. Tests sign without waiting. */
const then = <T>(v: T | Promise<T>, go: (v: T) => void) =>
  // A key or a signature that is none counts as a wrong one.
  v instanceof Promise ? void v.then(go).catch(() => {}) : go(v);

/** The direct connections between browsers. Tests put a fake one here. */
export interface Wire {
  /** Proven by the connection itself, so no guest can pose as the host. */
  me: string;
  send(data: unknown, to: string): void;
  /** The milliseconds to them and back. */
  ping(peer: string): Promise<number>;
  onData: (data: unknown, from: string) => void;
  onJoin: (peer: string) => void;
  onLeave: (peer: string) => void;
  close(): void;
}

/** A shared match, as match.ts sees it. */
export interface Shared {
  /** Can change during the match: the next in line takes over. */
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
  /** Host: whether the next turn waits for someone, at the start or after a takeover. */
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
  /** The turns that came in from the host since the last call. */
  turns(): Passed[];
}

export interface LobbyEvents {
  /** Something to show changed. */
  change(): void;
  /** Guest: the host started a match. */
  start(shared: Shared): void;
  /** Guest: the host ended the match. */
  over(): void;
  /** Guest: there's no host anymore, or the host doesn't let this player in. */
  closed(why: "gone" | "full" | "moved" | "kicked" | "older" | "newer"): void;
  /** Host: someone with a newer version tried to join. */
  outdated(): void;
}

export class Lobby {
  /** Who's here, the host first. Empty until a guest has heard from the host. */
  seats: Seat[] = [];
  city = "";
  level = 1;
  mode: Mode = "ffa";
  rules = STANDARD;
  playing = false;
  /** Guest: the connection to the host broke, and there's no other host yet. */
  lost = false;
  /** Goes up with every takeover, so that of two hosts the newer one stays. */
  private term = 0;
  /** Everyone connected, and everyone who has ever had a seat here. */
  private peers = new Set<string>();
  private seated = new Set<string>();
  private mine: { name: string; color: number } | null = null;
  private pings = new Map<string, number>();

  /** Host: who has the same version. Nobody else gets a seat. */
  private same = new Set<string>();
  /** Host: who has shown to be whom, by connection. */
  private proven = new Map<string, string>();
  /** Host: what each player asked to be. */
  private wants = new Map<
    string,
    { name: string; color: number; who: string }
  >();
  /** Host: the side each player is on, by `who`. */
  private sideOf = new Map<string, number>();
  /** Host: the guests who are ready, by connection. */
  private ready = new Set<string>();
  /**
   * Who the host removed, by `who`.
   * ponytail: a key belongs to a tab, so the link still works in a new one.
   * Keeping them out for good needs a new room, and new links for the others.
   */
  private kicked = new Set<string>();
  /** Matches won, by `who`. */
  private wins = new Map<string, number>();
  /** Host: who plays in this match, by client id. Empty once it is won. */
  private playersWho = new Map<string, string>();
  /** Host: the client ids of the other players still in the match. */
  private inGame = new Map<string, string>();
  /** The client ids of who lost the connection during the match, by `who`. */
  private away = new Map<string, string>();
  /** Host: players in the match who still need the game as it is now. */
  private returning = new Set<string>();
  /** Host: who the next turn waits for, and until when. */
  private loading = new Set<string>();
  private holdUntil = 0;
  private waiting: StampedIntent[] = [];

  private game: Shared | null = null;
  /** The last turns, by number, and the first one that hasn't come yet. */
  private history = new Map<number, Passed>();
  private next = 0;
  /** Guest: turns the match hasn't taken yet. */
  private turns: Passed[] = [];
  /** Guest: turns of a match that hasn't come, or not come back, yet. */
  private early: ({ game: string } & Passed)[] = [];
  /** Guest: moves made while there was no host. */
  private held: Intent[] = [];

  private said = "";
  private connected = false;
  private closed = false;
  private lostAt = 0;
  private graceUntil = 0;
  private lostTimer: ReturnType<typeof setInterval> | undefined;
  /** Who else has lost the host. */
  private lostBy = new Set<string>();
  /** The client id of the host who just left the match for good. */
  private quit: string | undefined;
  /** Newcomer: someone other than the host in the link who says they host. */
  private offer: { from: string; term: number } | null = null;

  constructor(
    private wire: Wire,
    /** Empty after the host has left, until the next one is found. */
    public hostPeer: string,
    private on: LobbyEvents,
    private keys: Keys,
    private room = "",
    private version = __VERSION__,
  ) {
    wire.onData = (data, from) => {
      const peer = FromPeer.safeParse(data);
      if (peer.success) {
        if (peer.data.t === "lead") this.meetHost(from, peer.data.term);
        else {
          if (peer.data.on) this.lostBy.add(from);
          else this.lostBy.delete(from);
          this.elect();
        }
        return;
      }
      if (!this.host && from !== this.hostPeer) return;
      const v = VersionSchema.safeParse(data);
      if (v.success) this.meet(v.data.v, from);
      else if (this.host) this.fromGuest(data, from);
      else this.fromHost(data);
    };
    wire.onJoin = (peer) => {
      this.peers.add(peer);
      if (this.host) this.say({ t: "lead", term: this.term }, peer);
      else if (peer === this.hostPeer) this.sayVersion(peer);
      if (this.lost) this.say({ t: "lost", on: true }, peer);
    };
    wire.onLeave = (peer) => {
      this.peers.delete(peer);
      this.lostBy.delete(peer);
      this.pings.delete(peer);
      if (this.host) {
        this.gone(peer);
        this.same.delete(peer);
        this.proven.delete(peer);
        this.arrange();
        on.change();
      } else if (peer === this.hostPeer && this.seats.length > 0)
        this.lose(GRACE_MS);
      else {
        if (peer === this.hostPeer) this.connected = false;
        this.elect();
      }
    };
  }

  get host() {
    return this.wire.me === this.hostPeer;
  }
  get me() {
    return this.wire.me;
  }
  /** What goes in the link's hash. It names the host, so it changes with them. */
  get invite() {
    return `${this.room}.${this.hostPeer}`;
  }

  /** Every move goes through the host, so only the way to them counts. */
  private measured(peer: string) {
    return (
      !this.lost && peer !== this.me && (this.host || peer === this.hostPeer)
    );
  }
  /** The last ping to a player, if it matters and has been measured. */
  pingOf(peer: string) {
    return this.measured(peer) ? this.pings.get(peer) : undefined;
  }
  /** Measures the pings again. They come in on their own time. */
  measure() {
    for (const { peer } of this.seats)
      if (this.measured(peer))
        this.wire.ping(peer).then(
          (ms) => {
            if (this.peers.has(peer)) this.pings.set(peer, ms);
          },
          // Someone who just left is noticed by onLeave.
          () => {},
        );
  }

  /** What this player picked in the menu. Tells the others only what changed. */
  set(p: {
    name: string;
    color: number;
    city: string;
    level: number;
    mode: Mode;
    rules: Rules;
  }) {
    this.mine = { name: p.name, color: p.color };
    if (this.host) {
      this.wants.set(this.me, { ...this.mine, who: this.keys.who });
      this.city = p.city;
      this.level = p.level;
      this.mode = p.mode;
      this.rules = p.rules;
      this.arrange();
      return;
    }
    const said = `${p.color} ${p.name}`;
    if (said === this.said) return;
    this.said = said;
    if (this.connected) this.sayHello();
  }

  /** Puts a player on a side: the host anyone, a guest only themself. */
  takeSide(peer: string, side: number) {
    if (this.host) {
      const want = this.wants.get(peer);
      if (want === undefined || side >= MODES[this.mode]) return;
      this.sideOf.set(want.who, side);
      this.arrange();
      this.on.change();
    } else if (peer === this.me) this.say({ t: "side", side }, this.hostPeer);
  }

  /** Guest: says whether this player is ready for the next match. */
  setReady(on: boolean) {
    if (!this.host) this.say({ t: "ready", on }, this.hostPeer);
  }

  /** Host: removes a player, from the match too, and keeps them out. */
  kick(peer: string) {
    const want = this.wants.get(peer);
    if (!this.host || peer === this.me || want === undefined) return;
    this.kicked.add(want.who);
    this.seated.delete(peer);
    this.drop(peer);
    this.wants.delete(peer);
    this.ready.delete(peer);
    this.say({ t: "kicked" }, peer);
    this.arrange();
    this.on.change();
  }

  /** Host: starts a match with everyone here. */
  launch(make: (players: Player[]) => GameStartInfo): Shared {
    this.forgetMatch();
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
    this.playersWho = new Map(this.seats.map((s) => [id(s), s.who]));
    const you = this.inGame.get(this.me)!;
    this.inGame.delete(this.me);
    this.loading = new Set(this.inGame.keys());
    this.holdUntil = Date.now() + LOAD_MS;
    for (const [peer, you] of this.inGame)
      this.say({ t: "start", info, colors, you }, peer);
    this.playing = true;
    this.ready.clear();
    const game = this.share(info, you, colors);
    this.arrange();
    return game;
  }

  /**
   * This player leaves the match, but not the lobby. A host can hand it over;
   * otherwise it's over for everyone.
   */
  leaveMatch(handOver = false) {
    if (this.game === null) return;
    if (this.lost) {
      this.giveUp();
      return;
    }
    this.game = null;
    if (!this.host) {
      this.say({ t: "out" }, this.hostPeer);
      return;
    }
    if (handOver && this.inGame.size > 0) {
      this.resign();
      return;
    }
    this.returning.clear();
    this.toPlayers({ t: "over" });
    this.forgetMatch();
    this.playing = false;
    this.arrange();
  }

  close() {
    this.closed = true;
    if (this.host) this.toSeats({ t: "bye" });
    else if (this.game !== null && !this.lost)
      this.say({ t: "out" }, this.hostPeer);
    this.game = null;
    clearInterval(this.lostTimer);
    this.lost = false;
    this.wire.close();
  }

  // ── Who hosts ────────────────────────────────────────────────────────────

  /** Host: leaves it to the next one, and stays in the lobby. */
  private resign() {
    this.forgetMatch();
    this.forgetHosting();
    this.seats = this.seats.filter((s) => s.peer !== this.me);
    this.hostPeer = "";
    this.said = "";
    this.lose(0);
    // Last: someone may take over at once.
    this.toSeats({ t: "bye" });
  }

  /** Guest: no host. Waits this long for them before someone takes over. */
  private lose(grace: number) {
    this.connected = false;
    this.lost = true;
    this.lostAt = Date.now();
    this.graceUntil = this.lostAt + grace;
    this.early = [];
    clearInterval(this.lostTimer);
    this.lostTimer = setInterval(() => this.elect(), 500);
    this.toSeats({ t: "lost", on: true });
    this.on.change();
    this.elect();
  }

  /** Guest: there is a host again. */
  private found() {
    if (!this.lost) return;
    this.lost = false;
    this.quit = undefined;
    clearInterval(this.lostTimer);
    this.toSeats({ t: "lost", on: false });
  }

  private giveUp() {
    this.found();
    this.game = null;
    this.on.closed("gone");
  }

  /**
   * Everyone goes by the same list, so they agree on who is next. If the
   * others still have the host, only this connection broke: then nobody is.
   * ponytail: players cut off from each other can end up in two matches, which
   * only join again if one has nobody else in it. More needs a vote.
   */
  private elect() {
    if (!this.lost) return;
    const now = Date.now();
    if (now - this.lostAt >= LOST_MS) {
      this.giveUp();
      return;
    }
    if (now < this.graceUntil || this.peers.has(this.hostPeer)) return;
    const here = this.seats.filter(
      (s) => s.peer === this.me || this.peers.has(s.peer),
    );
    // Only who is in the match can carry it on.
    const heirs = here.filter((s) => s.clientID !== undefined);
    const heir = heirs[0] ?? here[0];
    if (heir?.peer !== this.me) return;
    if (here.every((s) => s.peer === this.me || this.lostBy.has(s.peer)))
      this.takeOver();
  }

  private takeOver() {
    const { seats, game, quit } = this;
    this.found();
    this.hostPeer = this.me;
    this.term++;
    this.said = "";
    this.forgetHosting();
    this.sideOf = new Map(seats.map((s) => [s.who, s.side]));
    this.ready = new Set(seats.filter((s) => s.ready).map((s) => s.peer));
    this.playing = game !== null;
    if (game === null) this.away.clear();
    else {
      // Everyone else is away until they come over, which most do at once.
      for (const { peer, who, clientID } of seats) {
        if (clientID === undefined || peer === this.me) continue;
        this.away.set(who, clientID);
        this.mark(clientID, true);
        if (this.peers.has(peer)) this.loading.add(peer);
      }
      if (quit !== undefined) this.mark(quit, true);
      this.playersWho = new Map([...this.away].map(([who, id]) => [id, who]));
      this.playersWho.set(game.clientID, this.keys.who);
      game.paused = false;
      for (const intent of this.held.splice(0))
        this.waiting.push({ ...intent, clientID: game.clientID });
    }
    this.holdUntil = Date.now() + FOLLOW_MS;
    const me = seats.find((s) => s.peer === this.me)!;
    this.wants.set(this.me, {
      ...(this.mine ?? { name: me.name, color: me.color }),
      who: this.keys.who,
    });
    this.arrange();
    for (const peer of this.peers)
      this.say({ t: "lead", term: this.term }, peer);
    this.on.change();
  }

  /** Someone says they host. */
  private meetHost(from: string, term: number) {
    if (from === this.hostPeer) return;
    if (this.host) {
      // Cut off for a while, and a guest took over: this match was played
      // alone since then, so theirs is the one that counts.
      const newer =
        term > this.term || (term === this.term && from < this.wire.me);
      if (!newer || !this.seated.has(from) || this.wants.size > 1) return;
      this.next = -1;
      this.forgetHosting();
    } else if (this.seats.length === 0) {
      // The link names another host. They get some time to show up first.
      if (this.offer === null) setTimeout(() => this.takeOffer(), NEWCOMER_MS);
      if (this.offer === null || term > this.offer.term)
        this.offer = { from, term };
      return;
    } else if (!this.lost || !this.seats.some((s) => s.peer === from)) return;
    this.follow(from, term);
  }

  private takeOffer() {
    const { offer } = this;
    this.offer = null;
    if (this.closed || offer === null || !this.peers.has(offer.from)) return;
    if (this.seats.length > 0 || this.connected) return;
    this.follow(offer.from, offer.term);
  }

  private follow(host: string, term: number) {
    this.hostPeer = host;
    this.term = term;
    this.said = "";
    this.lose(GRACE_MS);
    this.sayVersion(host);
  }

  private forgetHosting() {
    this.wants.clear();
    this.ready.clear();
    this.same.clear();
    this.proven.clear();
    this.inGame.clear();
    this.returning.clear();
    this.loading.clear();
    this.waiting = [];
  }

  private forgetMatch() {
    this.away.clear();
    this.inGame.clear();
    this.returning.clear();
    this.loading.clear();
    this.waiting = [];
    this.history.clear();
    this.next = 0;
    this.turns = [];
    this.held = [];
  }

  // ── The match ────────────────────────────────────────────────────────────

  private share(
    info: GameStartInfo,
    clientID: string,
    colors: Record<string, number>,
    resume?: { turn: number; snapshot: string; paused: boolean },
  ): Shared {
    const empty = <T>(list: T[]) => list.splice(0);
    const isHost = () => this.host;
    const game: Shared = {
      get host() {
        return isHost();
      },
      info,
      clientID,
      colors,
      paused: resume?.paused ?? false,
      resume,
      loaded: () => {
        if (!this.host) this.say({ t: "loaded" }, this.hostPeer);
      },
      waiting: () => this.loading.size > 0 && Date.now() < this.holdUntil,
      moves: () => empty(this.waiting),
      pass: (turn, check) => {
        this.remember({ turn, check });
        this.toPlayers({ t: "turn", game: info.gameID, turn, check });
      },
      returning: () => this.returning.size > 0,
      bringBack: (snapshot, turn) => {
        for (const peer of this.returning) {
          const you = this.inGame.get(peer)!;
          if (snapshot === null) {
            this.inGame.delete(peer);
            this.say({ t: "over" }, peer);
            continue;
          }
          const resume = { turn, snapshot, paused: game.paused };
          this.say({ t: "start", info, colors, you, resume }, peer);
          this.mark(you, false);
        }
        this.returning.clear();
        if (snapshot === null) this.arrange();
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
      move: (intent) => {
        if (!this.lost) this.say({ t: "move", intent }, this.hostPeer);
        else if (this.held.length < MAX_WAITING) this.held.push(intent);
      },
      turns: () => (this.game === game ? empty(this.turns) : []),
    };
    return (this.game = game);
  }

  private remember(passed: Passed) {
    this.history.set(passed.turn.turnNumber, passed);
    while (this.history.has(this.next)) this.next++;
    this.history.delete(passed.turn.turnNumber - KEEP_TURNS);
  }

  /** Guest: a turn for the match that is on. */
  private take({ turn, check }: Passed) {
    this.turns.push({ turn, check });
    this.remember({ turn, check });
  }

  /** Host: gives everyone a name and a colour of their own, and tells them. */
  private arrange(asker?: string) {
    const sizes = Array<number>(MODES[this.mode]).fill(0);
    const wants = [...this.wants.values()];
    const sideOf = (who: string) => this.sideOf.get(who) ?? sizes.length;
    for (const { who } of wants)
      if (sideOf(who) < sizes.length) sizes[sideOf(who)]++;
    // Whoever has no side yet goes where the fewest are.
    if (sizes.length > 0)
      for (const { who } of wants) {
        if (sideOf(who) < sizes.length) continue;
        const side = sizes.indexOf(Math.min(...sizes));
        this.sideOf.set(who, side);
        sizes[side]++;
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
      this.seated.add(peer);
      return {
        peer,
        name,
        color,
        side: sizes.length > 0 ? sideOf(want.who) : 0,
        wins: this.wins.get(want.who) ?? 0,
        ready: peer === this.me || this.ready.has(peer),
        who: want.who,
        clientID:
          peer === this.me ? this.game?.clientID : this.inGame.get(peer),
      };
    });
    const { seats, city, level, mode, rules, playing } = this;
    const m: Message = {
      t: "lobby",
      seats,
      city,
      level,
      mode,
      rules,
      playing,
      wins: Object.fromEntries(this.wins),
      away: Object.fromEntries(this.away),
      kicked: [...this.kicked],
    };
    const said = JSON.stringify(m);
    // Whoever asks gets an answer, even if nothing changed.
    const news = said !== this.said;
    this.said = said;
    for (const { peer } of seats)
      if (peer !== this.me && (news || peer === asker)) this.say(m, peer);
  }

  /** Host: a player left the match. Their gang stays, and nobody leads it. */
  private drop(peer: string) {
    const clientID = this.inGame.get(peer);
    if (clientID === undefined) return;
    this.inGame.delete(peer);
    this.loading.delete(peer);
    this.returning.delete(peer);
    this.mark(clientID, true);
  }

  /** Host: only the last one counts, so coming and going can't pile up. */
  private mark(clientID: string, isDisconnected: boolean) {
    this.waiting = this.waiting.filter(
      (i) => i.type !== "mark_disconnected" || i.clientID !== clientID,
    );
    this.waiting.push({ type: "mark_disconnected", isDisconnected, clientID });
  }

  /** Host: a player's connection is gone. They can come back to the match. */
  private gone(peer: string) {
    const want = this.wants.get(peer);
    const clientID = this.inGame.get(peer);
    if (want !== undefined && clientID !== undefined)
      this.away.set(want.who, clientID);
    this.drop(peer);
    this.wants.delete(peer);
    this.ready.delete(peer);
  }

  // ── Talking ──────────────────────────────────────────────────────────────

  private say(m: Message, to: string) {
    this.wire.send(m, to);
  }

  /** Host: to everyone in the match who has the game. */
  private toPlayers(m: Message) {
    for (const peer of this.inGame.keys())
      if (!this.returning.has(peer)) this.say(m, peer);
  }

  private toSeats(m: Message) {
    for (const { peer } of this.seats) if (peer !== this.me) this.say(m, peer);
  }

  private sayVersion(to: string) {
    this.say({ t: "version", v: this.version }, to);
  }

  private sayHello() {
    const { hostPeer, mine } = this;
    if (mine === null) return;
    then(this.keys.sign(`${this.me}>${hostPeer}`), (proof) => {
      if (!this.connected || this.hostPeer !== hostPeer) return;
      const game = this.lost && this.next >= 0 ? this.game : null;
      const have =
        game === null ? undefined : { game: game.info.gameID, turn: this.next };
      const { who } = this.keys;
      this.say({ t: "hello", ...mine, who, proof, have }, hostPeer);
    });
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
      this.sayHello();
    } else this.on.closed(v > this.version ? "older" : "newer");
  }

  private fromGuest(data: unknown, from: string) {
    const r = FromGuest.safeParse(data);
    if (!r.success || !this.same.has(from)) return;
    const m = r.data;
    if (m.t === "hello") {
      if (this.proven.get(from) === m.who) this.seat(m, from);
      else
        then(
          this.keys.check(m.who, `${from}>${this.me}`, m.proof),
          (proven) => {
            if (!proven || !this.host || !this.same.has(from)) return;
            this.proven.set(from, m.who);
            this.seat(m, from);
          },
        );
    } else if (m.t === "side") this.takeSide(from, m.side);
    else if (m.t === "ready") {
      if (!this.wants.has(from)) return;
      if (m.on) this.ready.add(from);
      else this.ready.delete(from);
      this.arrange();
      this.on.change();
    } else if (m.t === "loaded") this.loading.delete(from);
    else if (m.t === "out") {
      this.drop(from);
      this.arrange();
    } else {
      const clientID = this.inGame.get(from);
      if (clientID === undefined || !GUEST_MOVES.has(m.intent.type)) return;
      if (JSON.stringify(m.intent).length > MAX_MOVE) return;
      const queued = this.waiting.filter((i) => i.clientID === clientID);
      if (queued.length < MAX_WAITING)
        this.waiting.push({ ...m.intent, clientID });
    }
  }

  /** Host: gives a player a seat, and their gang back if they had one. */
  private seat(
    m: Extract<z.infer<typeof FromGuest>, { t: "hello" }>,
    from: string,
  ) {
    const { name, color, who, have } = m;
    if (who === this.keys.who) return;
    if (this.kicked.has(who)) {
      this.say({ t: "kicked" }, from);
      return;
    }
    // A reload can be back before its old connection is noticed gone.
    for (const [peer, want] of this.wants)
      if (want.who === who && peer !== from) {
        this.say({ t: "moved" }, peer);
        this.gone(peer);
      }
    const back = this.away.get(who);
    // Whoever lost the connection keeps their seat until the match ends.
    const taken = this.wants.size + this.away.size;
    if (!this.wants.has(from) && back === undefined && taken >= MAX_PLAYERS) {
      this.say({ t: "full" }, from);
      return;
    }
    this.wants.set(from, { name, color, who });
    if (back !== undefined) {
      this.away.delete(who);
      this.inGame.set(from, back);
      this.catchUp(from, back, have);
    } else if (!this.inGame.has(from))
      // They may still be waiting to get back into a match that has ended.
      this.say({ t: "over" }, from);
    this.loading.delete(from);
    this.arrange(from);
    this.on.change();
  }

  /** Host: the turns they missed, or the whole game if that isn't enough. */
  private catchUp(
    peer: string,
    clientID: string,
    have?: { game: string; turn: number },
  ) {
    const { game, history, next } = this;
    if (
      game === null ||
      have?.game !== game.info.gameID ||
      have.turn > next ||
      (have.turn < next && !history.has(have.turn))
    ) {
      this.returning.add(peer);
      return;
    }
    this.mark(clientID, false);
    this.say({ t: "on", paused: game.paused }, peer);
    for (let n = have.turn; n < next; n++)
      this.say({ t: "turn", game: have.game, ...history.get(n)! }, peer);
  }

  private fromHost(data: unknown) {
    const r = FromHost.safeParse(data);
    if (!r.success) return;
    const m = r.data;
    if (m.t === "lobby") {
      const { seats, city, level, mode, rules, playing } = m;
      Object.assign(this, { seats, city, level, mode, rules, playing });
      this.kicked = new Set(m.kicked);
      this.wins = new Map(Object.entries(m.wins));
      this.away = new Map(Object.entries(m.away));
      for (const { peer } of seats) this.seated.add(peer);
      if (this.game === null) this.found();
      this.on.change();
    } else if (m.t === "full" || m.t === "moved" || m.t === "kicked") {
      this.found();
      this.on.closed(m.t);
    } else if (m.t === "start") {
      this.found();
      const { info, resume } = m;
      const { early } = this;
      const away = [...this.away];
      const first = resume?.turn ?? 0;
      this.forgetMatch();
      this.away = new Map(away);
      this.early = [];
      this.next = first;
      const game = this.share(info, m.you, m.colors, resume);
      for (const t of early)
        if (t.game === info.gameID && t.turn.turnNumber >= first) this.take(t);
      this.on.start(game);
    } else if (m.t === "turn") {
      // The first ones can overtake the big message that brings a match back.
      if (this.lost || this.game?.info.gameID !== m.game) this.early.push(m);
      else this.take(m);
    } else if (m.t === "bye") {
      this.quit = this.seats.find((s) => s.peer === this.hostPeer)?.clientID;
      this.seats = this.seats.filter((s) => s.peer !== this.hostPeer);
      this.hostPeer = "";
      this.said = "";
      this.lose(0);
    } else if (this.game === null) return;
    else if (m.t === "on") {
      this.found();
      this.game.paused = m.paused;
      for (const t of this.early.splice(0)) this.take(t);
      for (const intent of this.held.splice(0))
        this.say({ t: "move", intent }, this.hostPeer);
      this.on.change();
    } else if (m.t === "pause") {
      this.game.paused = m.on;
      this.on.change();
    } else {
      this.found();
      this.game = null;
      this.on.over();
    }
  }
}

/**
 * How browsers that can't reach each other directly still connect. Undefined
 * where there's no relay, as on a dev server: then only direct ones work.
 */
export async function iceServers(): Promise<RTCIceServer[] | undefined> {
  try {
    const r = await fetch("/ice", { signal: AbortSignal.timeout(4_000) });
    const servers = r.ok ? (await r.json()).iceServers : undefined;
    return Array.isArray(servers) ? servers : undefined;
  } catch {
    return undefined;
  }
}

/** Connects to a room on the public relays. */
async function connect(room: string): Promise<Wire> {
  const [{ joinRoom }, servers] = await Promise.all([
    import("trystero"),
    iceServers(),
  ]);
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
      // Without any, Trystero uses public STUN servers.
      rtcConfig: { iceServers: servers },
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
    ping: (peer) => r.ping(peer),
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

export const fromText = (text: string) =>
  Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const toText = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)));

/** This tab's keys for a room. A reload stays the same player. */
export async function tabKeys(room: string): Promise<Keys> {
  const curve = { name: "ECDSA", namedCurve: "P-256" };
  const how = { name: "ECDSA", hash: "SHA-256" };
  // The name tells the friends in the developer panel apart (dev.ts): frames in
  // one tab share its storage.
  const at = `frontz-key-${room}${window.name}`;
  let saved = sessionStorage.getItem(at);
  if (saved === null) {
    const pair = await crypto.subtle.generateKey(curve, true, [
      "sign",
      "verify",
    ]);
    saved = JSON.stringify({
      who: toText(await crypto.subtle.exportKey("raw", pair.publicKey)),
      key: await crypto.subtle.exportKey("jwk", pair.privateKey),
    });
    sessionStorage.setItem(at, saved);
  }
  const { who, key } = JSON.parse(saved);
  const mine = await crypto.subtle.importKey("jwk", key, curve, false, [
    "sign",
  ]);
  const bytes = (text: string) => new TextEncoder().encode(text);
  return {
    who,
    sign: async (text) =>
      toText(await crypto.subtle.sign(how, mine, bytes(text))),
    check: async (who, text, proof) =>
      crypto.subtle.verify(
        how,
        await crypto.subtle.importKey("raw", fromText(who), curve, false, [
          "verify",
        ]),
        fromText(proof),
        bytes(text),
      ),
  };
}

/** Opens a lobby. */
export async function openLobby(on: LobbyEvents) {
  const room = generateID() + generateID();
  const [wire, keys] = await Promise.all([connect(room), tabKeys(room)]);
  return new Lobby(wire, wire.me, on, keys, room);
}

/** Joins the lobby an invite link leads to. */
export async function joinLobby(invite: string, on: LobbyEvents) {
  const [room, host] = invite.split(".");
  if (!room || !host) throw new Error("That invite link is incomplete");
  const [wire, keys] = await Promise.all([connect(room), tabKeys(room)]);
  return new Lobby(wire, host, on, keys, room);
}
