/**
 * One match: runs OpenFront's engine in its worker, feeds it a turn every tick
 * and keeps the view of the game the interface reads. Alone or as the host, the
 * turns are made here; a guest gets them from the host (lobby.ts).
 */
import {
  AllPlayers,
  Difficulty,
  GameMapSize,
  GameMapType,
  GameMode,
  GameType,
  HumansVsNations,
  PlayerType,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import {
  GameUpdateType,
  type GameUpdateViewData,
} from "@openfront/engine-api/game/GameUpdates";
import {
  type GameStartInfo,
  type Intent,
  type Player,
  type StampedIntent,
  STREET_MOVE_MESSAGE,
  type StreetMoveNews,
  type Turn,
} from "@openfront/engine-api/Schemas";
import { Config } from "@openfront/engine-lib/configuration/Config";
import { sewer } from "@openfront/engine-lib/game/Sewers";
import { generateID } from "@openfront/shared/SharedUtil";
import { loadCachedTerrainMap } from "../client/TerrainMapFileLoader";
import { translateText } from "../client/Translate";
import { GameView, type PlayerView } from "../client/view";
import { WorkerClient } from "../client/WorkerClient";
import type { CityDef } from "./cities";
import { History } from "./history";
import type { Trip } from "./labels";
import { LESSON_CASH } from "./lessons";
import {
  type Check,
  fromText,
  type Mode,
  MODES,
  type Rules,
  type Shared,
  STANDARD,
} from "./lobby";
import { corners } from "./routes";
import type { Cue } from "./sound";

export { Difficulty };

/** The way through the sewers as it's drawn. */
export const digOf = (view: GameView, way: number[]) =>
  corners(
    way.map((t) => ({ x: view.x(t) + 0.5, y: view.y(t) + 0.5 })),
    (x, y) => view.isLand(view.ref(Math.floor(x), Math.floor(y))),
  );

export interface MatchOptions {
  city: CityDef;
  gangName: string;
  difficulty: Difficulty;
  /** The house rules, alone. With friends they come with `shared`. */
  rules?: Rules;
  /** Played with friends. */
  shared?: Shared;
  /** The tutorial: the player starts with cash to try everything. */
  learning?: boolean;
}

/** Dev only: a match that starts in the middle (stage.ts). */
export interface Staged {
  info: GameStartInfo;
  snapshot: Uint8Array;
  /** A rival that follows a script. `home` is the middle of the player's turf. */
  foe?: { does: "raid" | "attack"; home: number };
  /** Turns to rush through at the start. */
  skip?: number;
  /** That rival's moves this turn. */
  act?: (m: Match) => StampedIntent[];
}

/** What a note is about: its drawing in ICONS. */
export type NoteIcon =
  | UnitType.Port
  | UnitType.SAMLauncher
  | "raid"
  | "sweep"
  | "sleepers"
  | "speedboat"
  | "boat"
  | "cash"
  | "help"
  | "truce"
  | "betray"
  | "player"
  | "win"
  | "tip"
  | "time"
  | "save";

export interface Note {
  id: number;
  tick: number;
  icon: NoteIcon;
  text: string;
  /** Danger is an attack on you: it stands out and comes first. */
  tone: "good" | "bad" | "plain" | "danger";
  cue?: Cue;
  /** Where it happened, in tiles. */
  at?: { x: number; y: number };
  /** Whose emoji this is. A gang's next one takes its place. */
  emojiOf?: number;
}

/** Ticks run before the match waits for the player to pick a corner. */
const HOLD_AT = 40;

/** The least time between two copies of the game for returning players. */
const COPY_MS = 3000;

/** Police raids, sweeps and speedboats are the atom bomb, hydrogen bomb and warship in new clothes. */
function disabled({ banned }: Rules) {
  const units = [UnitType.MIRV];
  if (banned.includes("speedboat")) units.push(UnitType.Warship);
  const raid = banned.includes("raid");
  const sweep = banned.includes("sweep");
  if (raid) units.push(UnitType.AtomBomb);
  if (sweep) units.push(UnitType.HydrogenBomb);
  // With no police to call, an inside man and a lawyer have nothing to do.
  if (raid && sweep) units.push(UnitType.MissileSilo, UnitType.SAMLauncher);
  return units;
}

export function newGame(
  o: Pick<MatchOptions, "city" | "difficulty" | "learning">,
  players: Player[],
  /** Played with friends. */
  mode?: Mode,
  rules = STANDARD,
): GameStartInfo {
  const sides = MODES[mode ?? "ffa"];
  const city = mode === "city";
  return {
    gameID: generateID(),
    lobbyCreatedAt: Date.now(),
    config: {
      gameMap: GameMapType[o.city.mapId],
      gameMapSize: GameMapSize.Normal,
      gameType: mode === undefined ? GameType.Singleplayer : GameType.Private,
      gameMode: sides > 0 || city ? GameMode.Team : GameMode.FFA,
      playerTeams: city ? HumansVsNations : sides > 0 ? sides : undefined,
      difficulty: o.difficulty,
      // The AI gangs even out the sides. Against the city they are all on one,
      // so there are only as many as players.
      nations: city ? players.length : "default",
      bots: rules.tribes,
      donateGold: true,
      donateTroops: true,
      infiniteGold: false,
      infiniteTroops: false,
      instantBuild: false,
      randomSpawn: false,
      winThresholdTenths: rules.goal * 10,
      disabledUnits: disabled(rules),
      streetMoves: true,
      disabledStreetMoves: rules.banned.includes("sleepers")
        ? ["sleepers"]
        : undefined,
      maxTimerValue: rules.minutes > 0 ? rules.minutes : undefined,
      // Dev only: ?cash=2000000 to try the expensive moves right away.
      startingGold: import.meta.env.DEV
        ? Number(new URLSearchParams(location.search).get("cash") ?? rules.cash)
        : rules.cash,
      hostCheats:
        o.learning === true ? { startingGold: LESSON_CASH } : undefined,
    },
    players,
  };
}

/** What the engine's teams are called here. */
export const sideName = (team: string) =>
  translateText(`frontz.side_${team.toLowerCase()}`);

/** Whether any other player here can still win. */
export function friendsFighting(
  view: Pick<GameView, "gameOver" | "inSpawnPhase" | "playerViews">,
  players: Pick<Player, "clientID">[],
  me: string,
) {
  if (view.gameOver()) return false;
  const friends = new Set(players.map((p) => p.clientID));
  friends.delete(me);
  return view.playerViews().some(
    (p) =>
      friends.has(p.clientID() ?? "") &&
      !p.isDisconnected() &&
      // Nobody has any turf until they pick a corner.
      (p.isAlive() || view.inSpawnPhase()),
  );
}

/**
 * Browsers slow the timers of a tab in the background to one a second. The
 * host's tab keeps time for everyone, so its timer runs in a worker.
 */
function steadyTimer(tick: () => void, ms: number): () => void {
  const url = URL.createObjectURL(
    new Blob([`setInterval(() => postMessage(0), ${ms})`]),
  );
  const w = new Worker(url);
  URL.revokeObjectURL(url);
  w.onmessage = tick;
  return () => w.terminate();
}

/** A game as text, for a player who comes back to it. */
const pack = (bytes: Uint8Array) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(new Blob([bytes as Uint8Array<ArrayBuffer>]));
  });

/** The engine's messages about boats, by their key and the unit they name. */
const BOAT_NEWS: Partial<Record<string, Match["boats"][number]["what"]>> = {
  "events_display.unit_destroyed unit_type.warship": "speedboat_sunk",
  "events_display.unit_destroyed unit_type.boat": "crew_sunk",
  "events_display.trade_ship_captured": "cargo_lost",
  "events_display.received_gold_from_captured_ship": "cargo_taken",
};

export class Match {
  notes: Note[] = [];
  /** What just happened to surprise visits, for the page to announce. */
  news: StreetMoveNews[] = [];
  /**
   * The visits on their way: the player's own, and those they're warned of.
   * ponytail: a match opened from a save misses the ones already on their way,
   * for 30 seconds at most. Put them in the player's updates if that matters.
   */
  visits: (Extract<StreetMoveNews, { stage: "left" | "coming" }> & {
    until: number;
  })[] = [];
  /** The way of each of the player's own, to draw. */
  trips: Trip[] = [];
  /** What speedboats just did to the player's boats, or won them. */
  boats: {
    what: "speedboat_sunk" | "crew_sunk" | "cargo_lost" | "cargo_taken";
    name: string;
    gold: bigint;
  }[] = [];
  /** Gangs the player just ran out of town, and the cash they left behind. */
  ousted: { name: string; gold: bigint; at: Note["at"] }[] = [];
  /** Player ids waiting for an answer to their truce offer. */
  offers = new Map<number, number>();
  /** Who asked to renew each of the player's truces, by the truce's id. */
  renewals = new Map<number, number>();
  result: { won: boolean; winner: string; seconds: number } | null = null;
  /** How it went, for the end. */
  history = new History();
  speed = 1;
  private intents: Intent[] = [];
  private turn = 0;
  private done = 0;
  private lastTurnAt = 0;
  private stopTimer = () => {};
  private stopped = false;
  private halted = false;
  /** Host: no turns while a returning player's copy of the game is made. */
  private copying = false;
  private copiedAt = -Infinity;
  /** Guest: turns that came in, until it's their turn. */
  private inbox = new Map<number, Turn>();
  /** Checksums seen once, here or at the host, waiting for the other. */
  private checks = new Map<number, number>();
  private check: Check | undefined;
  private noteId = 0;
  picked = false;
  /** Hears every move the player makes. */
  onSend: (intent: Intent) => void = () => {};

  private constructor(
    readonly view: GameView,
    readonly info: GameStartInfo,
    readonly staged: Staged | undefined,
    private worker: WorkerClient,
    readonly shared: Shared | undefined,
    private clientID: string,
    private onTick: (changed: number[]) => void,
    private onError: (message: string) => void,
  ) {}

  static async start(
    o: MatchOptions,
    onTick: (changed: number[]) => void,
    onError: (message: string) => void,
    stage?: (info: GameStartInfo) => Promise<Staged>,
  ): Promise<Match> {
    const fresh =
      o.shared?.info ??
      newGame(
        o,
        [
          {
            clientID: generateID(),
            username: o.gangName,
            clanTag: null,
            isLobbyCreator: true,
          },
        ],
        undefined,
        o.rules,
      );
    const staged = await stage?.(fresh);
    const info = staged?.info ?? fresh;
    const resume = o.shared?.resume;
    const { clientID, username } =
      info.players.find((p) => p.clientID === o.shared?.clientID) ??
      info.players[0];
    const worker = new WorkerClient(
      info,
      clientID,
      resume === undefined ? staged?.snapshot : fromText(resume.snapshot),
    );
    const [terrain] = await Promise.all([
      loadCachedTerrainMap(info.config.gameMap, info.config.gameMapSize),
      worker.initialize(),
    ]);
    const view = new GameView(
      worker,
      new Config(info.config, false),
      terrain,
      clientID,
      username,
      null,
      info.gameID,
      info.players,
    );
    // The terrain is cached between matches, with the last match's owners.
    terrain.gameMap.tileStateBuffer().fill(0);
    const m = new Match(
      view,
      info,
      staged,
      worker,
      o.shared,
      clientID,
      onTick,
      onError,
    );
    m.picked = staged !== undefined;
    m.turn = m.done = resume?.turn ?? 0;
    worker.start((gu) => {
      if ("errMsg" in gu) {
        m.stop();
        onError(gu.errMsg);
        return;
      }
      m.apply(gu);
    });
    const tick = () => m.pump();
    // Any player may have to take over from the host.
    if (o.shared !== undefined) m.stopTimer = steadyTimer(tick, 10);
    else {
      const timer = setInterval(tick, 10);
      m.stopTimer = () => clearInterval(timer);
    }
    o.shared?.loaded();
    return m;
  }

  /** Host: a friend is still in it, so someone else has to take over. */
  get neededByFriends() {
    return (
      this.shared?.host === true &&
      friendsFighting(this.view, this.info.players, this.clientID)
    );
  }

  get paused() {
    return this.shared?.paused ?? this.halted;
  }
  /** Only the host can stop a shared match. */
  set paused(on: boolean) {
    if (this.shared === undefined) this.halted = on;
    else if (this.shared.host) this.shared.pause(on);
  }

  private pump() {
    if (this.shared !== undefined) {
      // A new host first plays the last turns of the one before.
      this.follow(this.shared);
      if (!this.shared.host) return;
    }
    const now = performance.now();
    // Between two turns: what comes after is in the turns they get from here on.
    if (
      this.shared?.returning() &&
      this.done === this.turn &&
      !this.copying &&
      // It holds everyone up, so nobody can ask for it all the time.
      now - this.copiedAt >= COPY_MS
    )
      void this.bringBack(this.shared);
    if (this.copying) return;
    // One turn at a time, so a slow machine slows the game instead of lagging it.
    if (
      this.paused ||
      this.done < this.turn ||
      (now - this.lastTurnAt < 100 / this.speed &&
        this.turn >= (this.staged?.skip ?? 0))
    )
      return;
    if (this.shared === undefined) {
      if (this.turn >= HOLD_AT && !this.picked) return;
    } else if (this.shared.waiting()) return;
    this.lastTurnAt = now;
    const intents: StampedIntent[] = this.intents.map((i) => ({
      ...i,
      clientID: this.clientID,
    }));
    intents.push(...(this.staged?.act?.(this) ?? []));
    intents.push(...(this.shared?.moves() ?? []));
    this.intents = [];
    const turn = { turnNumber: this.turn++, intents };
    this.worker.sendTurn(turn);
    this.shared?.pass(turn, this.check);
    this.check = undefined;
  }

  private async bringBack(shared: Shared) {
    this.copying = true;
    let game: string | null = null;
    try {
      if (!this.view.gameOver()) game = await pack(await this.snapshot());
    } catch (e) {
      console.error("Couldn't bring a player back:", e);
    }
    shared.bringBack(game, this.turn);
    this.copying = false;
    this.copiedAt = performance.now();
  }

  /** Plays the host's turns, in order, as fast as they come. */
  private follow(shared: Shared) {
    for (const { turn, check } of shared.turns()) {
      this.inbox.set(turn.turnNumber, turn);
      if (check !== undefined) this.compare(check);
    }
    for (;;) {
      const turn = this.inbox.get(this.turn);
      if (turn === undefined || this.stopped) return;
      this.inbox.delete(this.turn++);
      this.worker.sendTurn(turn);
    }
  }

  /** Every player's game must be the same to the last bit, or it means nothing. */
  private compare([tick, hash]: Check) {
    const other = this.checks.get(tick);
    if (other === undefined) this.checks.set(tick, hash);
    else if (other === hash) this.checks.delete(tick);
    else {
      this.stop();
      this.onError(translateText("frontz.lobby_drifted"));
    }
  }

  /** Whoever hasn't picked a corner when time runs out starts somewhere. */
  private spawnAnywhere() {
    for (let i = 0; i < 1000; i++) {
      const tile = this.view.ref(
        Math.floor(Math.random() * this.view.width()),
        Math.floor(Math.random() * this.view.height()),
      );
      if (!this.view.isLand(tile) || this.view.hasOwner(tile)) continue;
      this.send({ type: "spawn", tile });
      return;
    }
  }

  send(intent: Intent) {
    this.onSend(intent);
    if (intent.type === "spawn") this.picked = true;
    if (this.shared?.host === false) this.shared.move(intent);
    else this.intents.push(intent);
  }

  /** Seconds until the biggest wins, or null without a time limit. */
  get timeLeft() {
    const minutes = this.info.config.maxTimerValue ?? 0;
    if (minutes === 0) return null;
    return Math.max(0, minutes * 60 - this.view.elapsedGameSeconds());
  }

  /** How much of the countdown to the war has gone by, 0 to 1. */
  get countdown() {
    return Math.min(
      1,
      this.view.ticks() / this.view.config().numSpawnPhaseTurns(),
    );
  }

  get me(): PlayerView | null {
    return this.view.myPlayer();
  }

  /** The gangs still standing, biggest turf first. */
  standings(): PlayerView[] {
    return this.view
      .playerViews()
      .filter(
        (p) =>
          p.isAlive() && p.numTilesOwned() > 0 && p.type() !== PlayerType.Bot,
      )
      .sort((a, b) => b.numTilesOwned() - a.numTilesOwned());
  }

  /** Gangs win as a side, not alone. */
  get teams() {
    return this.info.config.gameMode === GameMode.Team;
  }

  /** The sides still standing with their gangs, biggest turf first. */
  sides() {
    const sides = new Map<string, { gangs: PlayerView[]; share: number }>();
    for (const p of this.standings()) {
      const team = p.team() ?? "";
      const side = sides.get(team) ?? { gangs: [], share: 0 };
      side.gangs.push(p);
      side.share += this.share(p);
      sides.set(team, side);
    }
    return [...sides]
      .map(([team, side]) => ({ team, ...side }))
      .sort((a, b) => b.share - a.share);
  }

  share(p: PlayerView): number {
    return p.numTilesOwned() / Math.max(1, this.view.numLandTiles());
  }

  note(
    icon: NoteIcon,
    text: string,
    tone: Note["tone"] = "plain",
    cue?: Cue,
    at?: Note["at"],
  ) {
    this.notes = [
      { id: this.noteId++, tick: this.view.ticks(), icon, text, tone, cue, at },
      ...this.notes,
    ].slice(0, 5);
  }

  private apply(gu: GameUpdateViewData) {
    this.done++;
    this.view.update(gu);
    if (this.done - 1 === this.shared?.resume?.turn)
      this.picked = this.me?.hasSpawned() ?? false;
    const mine = this.me?.smallID() ?? -1;
    const name = (id: number) => {
      const p = this.view.playerBySmallID(id);
      return p.isPlayer() ? p.displayName() : "Someone";
    };
    const u = gu.updates;
    const at = this.view.elapsedGameSeconds();
    if (this.shared !== undefined) {
      for (const { tick, hash } of u[GameUpdateType.Hash])
        if (this.shared.host) this.check = [tick, hash];
        else this.compare([tick, hash]);
      const last = this.view.config().numSpawnPhaseTurns() - 25;
      // The pick can get lost with the host it was sent to.
      if (this.view.ticks() === last)
        this.picked = this.me?.hasSpawned() ?? false;
      if (!this.picked && this.view.inSpawnPhase() && this.view.ticks() >= last)
        this.spawnAnywhere();
    }

    for (const c of u[GameUpdateType.ConquestEvent]) {
      const winner = this.view.player(c.conquerorId);
      const loser = this.view.player(c.conqueredId);
      if (winner.smallID() === mine) {
        this.history.kept.taken++;
        if (loser.type() !== PlayerType.Bot)
          this.history.add({ at, what: "took", name: loser.displayName() });
        this.ousted.push({
          name: loser.displayName(),
          gold: c.gold,
          at: loser.nameLocation(),
        });
      } else if (loser.type() !== PlayerType.Bot)
        this.note(
          "win",
          `${winner.displayName()} finished off ${loser.displayName()}`,
        );
    }
    for (const e of u[GameUpdateType.DisplayEvent]) {
      if (e.message === STREET_MOVE_MESSAGE && e.playerID === mine) {
        const news = e.params as StreetMoveNews;
        this.news.push(news);
        if (news.stage === "left") {
          const way = sewer(this.view, news.tile, (t) => t === news.from);
          this.trips.push({
            way: digOf(this.view, way ?? [news.from, news.tile]),
            ticks: news.ticks,
            until: this.view.ticks() + news.ticks,
          });
        }
        if (news.stage === "left" || news.stage === "coming")
          this.visits.push({ ...news, until: this.view.ticks() + news.ticks });
      }
      const what =
        BOAT_NEWS[e.message] ?? BOAT_NEWS[`${e.message} ${e.params?.unit}`];
      if (what !== undefined && e.playerID === mine)
        this.boats.push({
          what,
          name: String(e.params?.name ?? ""),
          gold: e.goldAmount ?? 0n,
        });
    }
    this.visits = this.visits.filter((o) => o.until > this.view.ticks());
    this.trips = this.trips.filter((o) => o.until > this.view.ticks());
    for (const r of u[GameUpdateType.AllianceRequest]) {
      if (r.recipientID === mine) this.offers.set(r.requestorID, r.createdAt);
    }
    for (const r of u[GameUpdateType.AllianceRequestReply]) {
      const { requestorID, recipientID } = r.request;
      if (recipientID === mine) this.offers.delete(requestorID);
      const other =
        requestorID === mine
          ? recipientID
          : recipientID === mine
            ? requestorID
            : null;
      if (other === null) continue;
      if (r.accepted) {
        this.history.add({ at, what: "truce", name: name(other) });
        this.note("truce", `Truce with ${name(other)}`, "good", "truce");
      } else if (requestorID === mine)
        this.note(
          "betray",
          `${name(other)} turned down your truce`,
          "bad",
          "betrayed",
        );
    }
    for (const b of u[GameUpdateType.BrokeAlliance]) {
      if (b.betrayedID === mine)
        this.history.add({ at, what: "betrayed", name: name(b.traitorID) });
      else if (b.traitorID === mine)
        this.history.add({ at, what: "broke", name: name(b.betrayedID) });
      if (b.betrayedID === mine)
        this.note(
          "betray",
          `${name(b.traitorID)} broke your truce`,
          "bad",
          "betrayed",
        );
      else if (b.traitorID === mine)
        this.note("betray", `You broke the truce with ${name(b.betrayedID)}`);
      else
        this.note(
          "betray",
          `${name(b.traitorID)} double-crossed ${name(b.betrayedID)}`,
        );
    }
    for (const x of u[GameUpdateType.AllianceExtension]) {
      const truce = this.me?.alliances().find((a) => a.id === x.allianceID);
      if (truce === undefined) continue;
      const first = this.renewals.get(truce.id);
      if (first === undefined) this.renewals.set(truce.id, x.playerID);
      else if (first !== x.playerID) {
        // Both asked, so the engine has renewed it.
        this.renewals.delete(truce.id);
        const other = this.view.player(truce.other).displayName();
        this.note(
          "truce",
          translateText("frontz.truce_renewed", { name: other }),
          "good",
          "truce",
        );
      }
    }
    for (const x of u[GameUpdateType.AllianceExpired]) {
      const other =
        x.player1ID === mine
          ? x.player2ID
          : x.player2ID === mine
            ? x.player1ID
            : null;
      if (other !== null)
        this.note("betray", `Your truce with ${name(other)} ran out`);
    }
    for (const d of u[GameUpdateType.DonateEvent]) {
      if (d.recipientId !== this.me?.id()) continue;
      const from = this.view.player(d.senderId).displayName();
      this.note(
        d.donationType === "gold" ? "cash" : "help",
        translateText(`frontz.gift_${d.donationType}`, { name: from }),
        "good",
        "truce",
      );
    }
    for (const { emoji } of u[GameUpdateType.Emoji]) {
      const p = this.view.playerBySmallID(emoji.senderID);
      // The AI gangs send plenty of their own: only the players' are shown.
      if (!p.isPlayer() || p.type() !== PlayerType.Human) continue;
      if (emoji.recipientID !== AllPlayers) continue;
      this.notes = this.notes.filter((n) => n.emojiOf !== emoji.senderID);
      this.note("player", `${p.displayName()} ${emoji.message}`);
      this.notes[0].emojiOf = emoji.senderID;
    }
    if (this.timeLeft === 60)
      this.note("time", translateText("frontz.time_last"));
    // Same lifetime as the engine's request.
    for (const [id, at] of this.offers) {
      if (this.view.ticks() - at > this.view.config().allianceRequestDuration())
        this.offers.delete(id);
    }

    const seconds = Math.floor(this.view.elapsedGameSeconds());
    const win = u[GameUpdateType.Win].find((w) => w.winner !== undefined);
    // Also for whoever was knocked out before and stayed to watch.
    if (win?.winner !== undefined) {
      const [type, id, ...ids] = win.winner;
      const won =
        type === "team"
          ? id === this.me?.team()
          : type === "player" && id === this.clientID;
      const friend = this.info.players.find((p) => p.clientID === id);
      this.result = {
        won,
        winner:
          type === "team"
            ? sideName(id)
            : won
              ? "You"
              : (friend?.username ?? String(id)),
        seconds,
      };
      if (type !== "nation") this.shared?.won(type === "team" ? ids : [id]);
    } else if (
      this.result === null &&
      !this.view.inSpawnPhase() &&
      this.me !== null &&
      !this.me.isAlive()
    ) {
      this.result = {
        won: false,
        winner:
          (this.teams
            ? this.sides().map((s) => sideName(s.team))[0]
            : this.standings()[0]?.displayName()) ?? "Nobody",
        seconds,
      };
    }
    this.onTick(this.view.recentlyUpdatedTiles());
  }

  snapshot() {
    return this.worker.snapshot();
  }

  stop() {
    this.stopped = true;
    this.stopTimer();
    this.worker.cleanup();
  }
}
