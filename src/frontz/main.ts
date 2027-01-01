import {
  AllPlayers,
  HumansVsNations,
  PlayerType,
  TerrainType,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import type { AllianceView } from "@openfront/engine-api/game/GameUpdates";
import {
  type Emoji,
  flattenedEmojiTable,
  StreetMoves,
} from "@openfront/engine-api/Schemas";
import { sewer } from "@openfront/engine-lib/game/Sewers";
import { BRIDGE_MAGNITUDE } from "@openfront/engine-lib/mapgen/TerrainBytes";
import { SnapshotError } from "@openfront/engine-lib/snapshot/SnapshotType";
import { assetUrl } from "@openfront/shared/AssetUrls";
import { html, nothing, render, svg, type TemplateResult } from "lit";
import { guard } from "lit/directives/guard.js";
import { ref } from "lit/directives/ref.js";
import { repeat } from "lit/directives/repeat.js";
import { encode } from "uqr";
import { frontz as strings } from "../../resources/lang/en.json";
import { setStandaloneTranslations, translateText } from "../client/Translate";
import type { PlayerView, UnitView } from "../client/view";
import { EngineInitError } from "../client/WorkerClient";
import { feature, MatchLog } from "./analytics";
import { CITIES, type CityDef } from "./cities";
import { cityStrips } from "./cityStrips";
import { inLight, isDay, tintBar, toggleDay } from "./day";
import "./flaps";
import "./tooltip";
import { guide, openGuide, PRICES } from "./guide";
import { History, ticks } from "./history";
import { type Glyph, glyph } from "./icons";
import {
  crew,
  css,
  type Ghost,
  ICONS,
  isPlayed,
  setIcons,
  Labels,
  NO,
  type Place,
  type Reach,
} from "./labels";
import "./logo";
import { Course, deedOf, LESSON_SHARE, LESSONS } from "./lessons";
import {
  gangName,
  joinLobby,
  type Lobby,
  type LobbyEvents,
  MAX_PLAYERS,
  type Mode,
  MODES,
  MOVES,
  online,
  openLobby,
  type Rules,
  STANDARD,
  savedRules,
  type Seat,
  type Shared,
  upToDate,
} from "./lobby";
import {
  digOf,
  Difficulty,
  Match,
  newGame,
  sideName,
  type Staged,
} from "./match";
import { cutAtNames } from "./names";
import { flight } from "./raids";
import { CityRenderer, type Rgb } from "./render";
import { drop, load, loadWin, save, saveWin } from "./saves";
import * as sound from "./sound";
import "./style.css";
import {
  above,
  foilStyle,
  MAP,
  saveCard,
  shoreOf,
  STORY,
  story,
  type Trophy,
  trophyCard,
} from "./trophy";
import { BIGGER, type Mistake, Tutor } from "./tutor";
import { BOTTLE, URLAS_ICONS } from "./urlas";

/** White first: the interface has no colour, so the city's light is yours. */
const COLORS: Rgb[] = [
  [240, 240, 240],
  [244, 132, 136],
  [246, 204, 116],
  [132, 214, 164],
  [134, 178, 250],
  [186, 154, 246],
];
const COLOR_NAMES = ["White", "Rose", "Honey", "Mint", "Sky", "Lilac"];
/** Rivals draw from these after the players' own are taken out. */
const RIVALS: Rgb[] = [
  ...COLORS.slice(1),
  [246, 164, 108],
  [116, 212, 220],
  [244, 150, 208],
  [202, 220, 116],
  [212, 182, 150],
];
/** All colours a player in a lobby can get. The first ones are the ones to pick. */
const PALETTE = [COLORS[0], ...RIVALS];
/** The engine's teams, in its order, and the colour each side wears. */
const SIDES = ["Red", "Blue", "Yellow", "Green"];
const SIDE_COLORS: Record<string, Rgb> = {
  Red: COLORS[1],
  Blue: COLORS[4],
  Yellow: COLORS[2],
  Green: COLORS[3],
  Humans: COLORS[4],
  Nations: COLORS[1],
};
/** Gangs on one side differ by how light they are: towards white, or black. */
const SHADES = [0, 0.4, -0.3, 0.2, -0.45, 0.6, -0.15, 0.5];
const LEVELS: [Difficulty, string][] = [
  [Difficulty.Easy, "Easy"],
  [Difficulty.Medium, "Fair"],
  [Difficulty.Hard, "Hard"],
  [Difficulty.Impossible, "Brutal"],
];
/** The house rules to pick from. */
const MINUTES = [0, 10, 20, 30];
/** In percent of the city. OpenFront has 80. */
const GOALS = [50, 55, 60, 65, 70, 75, 80, 85, 90, 95];
const CASH = [0, 250_000, 1_000_000, 5_000_000];
/** The slider's stops: every 50 up to what OpenFront starts with, and a few. */
const TRIBES = [0, 20, 50, 100, 150, 200, 250, 300, 350, 400];
/** Buildings first, then the moves aimed at a rival. Keys 1 to 9 and 0, in order. */
const TOOLS = [
  { key: UnitType.City, text: "safehouse" },
  { key: UnitType.Factory, text: "garage" },
  { key: UnitType.Port, text: "docks" },
  { key: UnitType.DefensePost, text: "lookout" },
  { key: UnitType.SAMLauncher, text: "lawyer" },
  { key: UnitType.MissileSilo, text: "insider" },
  { key: "speedboat", text: "speedboat" },
  { key: "raid", text: "raid" },
  { key: "sleepers", text: "sleepers" },
  { key: "sweep", text: "sweep" },
] as const;
type Tool = (typeof TOOLS)[number];
const AIMED = 6;
const isAimed = (t: Tool) => TOOLS.indexOf(t) >= AIMED;
/** The police's work: an inside man calls it in, a lawyer calls it off. */
const isPolice = (t: Tool) => t.key === "raid" || t.key === "sweep";
const isBust = (
  type: UnitType,
): type is UnitType.AtomBomb | UnitType.HydrogenBomb =>
  type === UnitType.AtomBomb || type === UnitType.HydrogenBomb;
/** The key that picks a tool: the tenth is 0. */
const keyOf = (t: Tool) => (TOOLS.indexOf(t) + 1) % 10;
/** What the engine builds for a tool; the street moves build nothing. */
const unitOf = (t: Tool) =>
  t.key === "raid"
    ? UnitType.AtomBomb
    : t.key === "sweep"
      ? UnitType.HydrogenBomb
      : t.key === "speedboat"
        ? UnitType.Warship
        : t.key === "sleepers"
          ? null
          : t.key;
/** A text in Urlas Room's words, when that style is on and has them. */
const say = (key: string, params?: Record<string, string>) => {
  if (pick.urlas) {
    const own = translateText(`frontz.urlas_${key}`, params);
    if (own !== `frontz.urlas_${key}`) return own;
  }
  return translateText(`frontz.${key}`, params);
};
/** An icon's path, in Urlas Room's hand when that style is on and has it. */
const drawingOf = (key: string) =>
  ((pick.urlas ? URLAS_ICONS[key] : undefined) ?? ICONS[key])!;
const nameOf = (t: Tool) => say(`tool_${t.text}`);
const doesOf = (t: Tool) => say(`tool_${t.text}_does`);
/** What a building gets from an upgrade, on a line of its own. */
const upgradeOf = (t: Tool, label: "next" | "each") => {
  const gives = translateText(`frontz.upgrade_${t.text}`, {
    crew: crew(250_000),
  });
  // All the others can be.
  return t.text === "lookout"
    ? html`<span class="upgrade">${gives}</span>`
    : html`<span class="upgrade"
        ><b>${translateText(`frontz.upgrade_${label}`)}:</b> ${gives}</span
      >`;
};

setStandaloneTranslations(
  Object.fromEntries(
    Object.entries(strings).map(([k, v]) => [`frontz.${k}`, v]),
  ),
);

tintBar();

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const cityCanvas = $<HTMLCanvasElement>("#city");
const input = $<HTMLCanvasElement>("#labels");
const ui = $("#ui");
const hit = $("#hit");
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Fingers only: nothing hovers, and there is no right click or keyboard. */
const touch = matchMedia("(hover: none)");

/** Who you are until you type a name. */
const homeGang = (urlas: boolean) => (urlas ? "Urlas Room" : "Night Shift");
const saved = JSON.parse(localStorage.getItem("frontz") ?? "{}") as Partial<{
  name: string;
  color: number;
  level: number;
  city: string;
  mode: Mode;
  rules: unknown;
  urlas: boolean;
  tutor: boolean;
  newcomer: boolean;
}>;
/** Nobody has started a match here yet: the start screen offers the tutorial. */
let newcomer = saved.newcomer ?? localStorage.getItem("frontz") === null;
/** The city a shared link is for. */
function cityInHash() {
  const key = /^#city=(.+)$/.exec(location.hash)?.[1];
  return CITIES.find((c) => c.key === key);
}
const inUrlas = saved.urlas ?? saved.city === "skrunda";
/** Fair: what the rivals are until someone picks, and after a reset. */
const FAIR = 1;
const pick = {
  name: gangName(saved.name ?? "", homeGang(inUrlas)),
  color: COLORS[saved.color ?? 0] === undefined ? 0 : (saved.color ?? 0),
  level:
    LEVELS[saved.level ?? FAIR] === undefined ? FAIR : (saved.level ?? FAIR),
  city: cityInHash() ?? CITIES.find((c) => c.key === saved.city) ?? CITIES[0],
  /** How to play with friends. The host's counts. */
  mode: saved.mode !== undefined && saved.mode in MODES ? saved.mode : "ffa",
  /** The house rules, alone and with friends. There the host's count. */
  rules: savedRules(saved.rules),
  /** The Urlas Room style (urlas.ts). It never touches the rules. */
  urlas: inUrlas,
  /** Tips during a match. The end has its review either way. */
  tutor: saved.tutor ?? true,
};

const myName = () => gangName(pick.name, homeGang(pick.urlas));

let renderer: CityRenderer;
let labels: Labels;
let places: Place[] = [];
let shown: CityDef | null = null;
let match: Match | null = null;
/** What the analytics hear of the match. */
let log: MatchLog | null = null;
let starting = false;
let problem = "";
let colors = new Map<number, Rgb>();
/** The share of your crew each attack sends. Every match starts from this one. */
const RATIO = 0.1;
let ratio = RATIO;
let building: Tool | null = null;
/** A tapped tool that can't be used yet: only its description opens. */
let asked: Tool | null = null;
let ghost: Ghost | null = null;
/** Your speedboat waiting for orders, and the water it can get to. */
let steer: { id: number; water: Uint8Array } | null = null;
let costs = new Map<string, bigint>();
/** The terrain view: held with Space, or switched on in the clock bar. */
let surveying = false;
let surveyOn = false;
/** The building under the pointer. */
let hovered = -1;
/** What a right click opened: a rival, or open land when `id` is 0. */
let card: {
  id: number;
  tile: number;
  attack: boolean;
  /** Where a boat would land. */
  boat: number | null;
  /** The middle of the ring, and where its facts stand. */
  x: number;
  y: number;
  side: "left" | "right" | "above" | "below";
  truce: boolean;
  betray: boolean;
  gift: boolean;
  giftCash: boolean;
} | null = null;
/** The gang whose truces are shown: the one under the pointer on the map. */
let eyed = 0;
/** The gang pointed at in the standings: the map shows it alone, its turf lit. */
let pointed = 0;
/** When a finger came down on a name: held, it only shows the gang. */
let pressedAt = Infinity;
let pointTimer: ReturnType<typeof setTimeout> | undefined;
function point(id: number) {
  clearTimeout(pointTimer);
  eyed = 0;
  pointed = id;
}
/** Where the camera was before a held name took it out to the whole city. */
let before: { x: number; y: number; scale: number } | null = null;
/** A mouse is on a gang's name. */
let named = false;
/**
 * A gang's name: under the mouse it lights that gang alone, held it also
 * shows the whole city.
 */
const findable = (p: PlayerView) =>
  html`<span
    class="find"
    @contextmenu=${(e: Event) => e.preventDefault()}
    @pointerenter=${(e: PointerEvent) => {
      if (e.pointerType === "touch" || before !== null) return;
      named = true;
      point(p.smallID());
    }}
    @pointerdown=${(e: PointerEvent) => {
      if (!e.isPrimary || e.button !== 0) return;
      clearTimeout(pointTimer);
      const id = p.smallID();
      // A finger may be about to slide the list instead.
      pointTimer = setTimeout(
        () => {
          point(id);
          before = { ...renderer.cam };
          glide = {
            x: renderer.w / 2,
            y: renderer.h / 2,
            scale: renderer.minScale(),
            rate: 9,
          };
          paint();
        },
        e.pointerType === "touch" ? 200 : 0,
      );
    }}
    >${p.displayName()}</span
  >`;
// On the window: the name itself may be gone by the time the finger lifts.
for (const type of ["pointerup", "pointercancel", "blur"])
  addEventListener(type, (e) => {
    clearTimeout(pointTimer);
    if (before === null) return;
    named =
      e instanceof PointerEvent &&
      e.pointerType !== "touch" &&
      ui.querySelector(".find:hover") !== null;
    if (!named) point(0);
    glide = { ...before, rate: 9 };
    before = null;
    paint();
  });
// Not pointerleave: a row that goes away under the mouse never sends one.
addEventListener("pointerover", (e) => {
  if (!named || before !== null) return;
  if ((e.target as Element).closest(".find") !== null) return;
  named = false;
  point(0);
});
let tip: {
  /** The gang it describes, to list its truces. */
  gang?: number;
  x: number;
  y: number;
  name: string;
  crew: string;
  color: string;
  /** What the next upgrade gives one of your buildings. */
  upgrade?: TemplateResult;
} | null = null;
let glide: {
  x: number;
  y: number;
  scale: number;
  /** How fast it closes in. The menu takes its time. */
  rate?: number;
} | null = null;
let hasSpawned = false;
/** A staged match's first tick brings everything at once; none of it just happened. */
let staging = false;
/** The end screen that was put away. The match can still get another. */
let endSeen: Match["result"] = null;

const cash = (g: number | bigint) => {
  const n = Number(g);
  // Goldmine comes by the litre.
  if (pick.urlas)
    return translateText("frontz.litres", {
      n: Math.floor(n / 1000).toLocaleString("en-US"),
    });
  if (n >= 999_500) return `$${(n / 1e6).toFixed(n < 1e7 ? 2 : 1)}M`;
  return n >= 1000 ? `$${Math.floor(n / 1000)}K` : `$${Math.floor(n)}`;
};
const clock = (secs: number) =>
  `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
/** What a match has left, or how long it has gone on. */
const matchClock = (m: Match) =>
  clock(
    Math.ceil(
      m.timeLeft ??
        Math.floor(m.view.inSpawnPhase() ? 0 : m.view.elapsedGameSeconds()),
    ),
  );
const percent = (v: number) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;

/** In a lobby two players can't share a colour, so yours may not be your pick. */
const myColor = (): Rgb => {
  const me = match?.teams === true ? match.me : null;
  if (me !== null) return colorFor(me);
  const shared = match?.shared;
  return shared === undefined
    ? COLORS[pick.color]
    : PALETTE[shared.colors[shared.clientID]];
};

/** Who runs a gang: a person, the computer, or it's one of the small ones. */
const kindOf = (p: PlayerView) =>
  translateText(
    p.type() === PlayerType.Human
      ? "frontz.kind_player"
      : p.type() === PlayerType.Bot
        ? "frontz.kind_small"
        : "frontz.kind_big",
  );

/** Small crews are grey, so the big gangs' colours own the map. */
function colorFor(p: PlayerView): Rgb {
  let c = colors.get(p.smallID());
  if (c !== undefined) return c;
  const players = match?.shared?.colors ?? {};
  const side = SIDE_COLORS[p.team() ?? ""];
  if (match !== null && side !== undefined) {
    const place = match.view
      .playerViews()
      .filter((o) => o.team() === p.team() && o.smallID() < p.smallID()).length;
    const shade = SHADES[place % SHADES.length];
    const tint = (v: number) =>
      Math.round(shade > 0 ? v + (255 - v) * shade : v * (1 + shade));
    c = [tint(side[0]), tint(side[1]), tint(side[2])];
  } else if (p.isMe()) c = myColor();
  else if (players[p.clientID() ?? ""] !== undefined)
    c = PALETTE[players[p.clientID() ?? ""]];
  else if (p.type() === PlayerType.Bot) {
    const g = 78 + ((p.smallID() * 37) % 44);
    c = [g, g, g];
  } else {
    const used = new Set(
      [
        myColor(),
        ...Object.values(players).map((i) => PALETTE[i]),
        ...colors.values(),
      ].map(String),
    );
    const free = RIVALS.filter((r) => !used.has(String(r)));
    c = free[0] ?? RIVALS[p.smallID() % RIVALS.length];
  }
  colors.set(p.smallID(), c);
  renderer.setColor(p.smallID(), c);
  return c;
}

// ── City loading ─────────────────────────────────────────────────────────

let loadToken = 0;
/** While one city replaces another. The frame loop fades it: CSS transitions lag behind it. */
let dark = true;
let lit = 0;
/** The last city's files, so its map can be made again without a connection. */
let files: { key: string; png: ArrayBuffer; places: Place[] } | null = null;
async function cityFiles(city: CityDef) {
  if (files?.key === city.key) return files;
  const [png, info] = await Promise.all([
    fetch(assetUrl(`frontz/${city.key}/city.png`)).then((r) => {
      if (!r.ok)
        throw new Error(
          `The ${city.name} map didn't download (${r.status}). Reload to try again.`,
        );
      return r.arrayBuffer();
    }),
    fetch(assetUrl(`frontz/${city.key}/city.json`)).then(
      (r) => r.json() as Promise<{ places: Place[] }>,
    ),
  ]);
  return (files = { key: city.key, png, places: info.places });
}

/** Brings a city in: behind the menu, or under a match that lost its map. */
async function showCity(city: CityDef) {
  const token = ++loadToken;
  dark = true;
  const live = () => token === loadToken;
  // Let the last city fade before this one replaces it.
  const faded = new Promise((r) => setTimeout(r, shown === null ? 0 : 260));
  const got = await cityFiles(city);
  if (!live()) return;
  const clear = async () => {
    await faded;
    if (!live()) return;
    // From here on the renderer holds neither city.
    clearInterval(spreading);
    preview = shown = null;
    lit = 0;
  };
  // A copy, because reading it hands it to a worker.
  const strips = cityStrips(got.png.slice(0));
  if (!(await renderer.setCity(strips, clear, live))) return;
  places = got.places;
  shown = city;
  renderer.sandy = city.sandy === true;
  sound.setCity(city.key);
  if (match === null) {
    restCam(city, !calm);
    previewTurf();
  } else {
    renderer.setTerrain(terrainOf(match.view));
    renderer.setOwners(match.view.frameData().tileState as Uint16Array);
  }
  dark = false;
}

/** Shows the picked city, and says so in the menu if it can't. */
const loadCity = () =>
  showCity(pick.city).catch((e: Error) => {
    problem = e.message;
    paint();
  });

/** What each tile is to take, as the renderer wants it. */
const terrainOf = (v: Match["view"]) =>
  Uint8Array.from({ length: 1200 * 900 }, (_, t) => {
    const kind = v.terrainType(t);
    if (kind === TerrainType.Plains) return 1;
    return kind === TerrainType.Highland ? 2 : v.isLand(t) ? 3 : 0;
  });

/** Where the menu's camera rests: the view's subject sits above the words. */
function restCam(city: CityDef, arrive = false) {
  const scale = Math.max(3.4, renderer.minScale() * 1.9);
  const x = city.view.x;
  const y = city.view.y + (innerHeight * 0.13) / scale;
  Object.assign(renderer.cam, { x, y, scale: arrive ? scale * 1.22 : scale });
  glide = arrive ? { x, y, scale, rate: 0.9 } : null;
}

/** The menu's tiles, while it shows. */
let preview: Uint16Array | null = null;
let spreading = 0;

/** Behind the menu the city is dark, and the player's turf spreads through it. */
function previewTurf() {
  if (match !== null || shown === null) return;
  const W = 1200;
  const H = 900;
  const { x: cx, y: cy } = shown.view;
  // When each tile falls, from 0 to 1. Past 1 it stays dark, so tiles further
  // out than the waves can reach are left alone.
  let waiting: { t: number; at: number }[] = [];
  for (let y = Math.max(0, cy - 115); y < Math.min(H, cy + 115); y++)
    for (let x = Math.max(0, cx - 184); x < Math.min(W, cx + 184); x++) {
      const wx = x - cx + 13 * Math.sin(y / 17) + 6 * Math.sin(y / 6 + x / 21);
      const wy = y - cy + 13 * Math.sin(x / 19) + 6 * Math.sin(x / 7 + y / 19);
      const at = Math.hypot(wx / 165, wy / 96);
      if (at < 1) waiting.push({ t: y * W + x, at });
    }
  const state = (preview = new Uint16Array(W * H));
  renderer.me = 1;
  renderer.setColor(1, COLORS[pick.color]);
  clearInterval(spreading);
  let reach = 0;
  const grow = () => {
    reach = calm ? 1 : Math.min(1, reach + 0.035);
    const edge = 1 - (1 - reach) ** 3;
    const taken: number[] = [];
    waiting = waiting.filter(({ t, at }) => {
      if (at >= edge) return true;
      state[t] = 1;
      taken.push(t);
      return false;
    });
    renderer.setOwners(state, taken);
    if (reach === 1 && ++settled > 10) clearInterval(spreading);
  };
  // The heat of the last blocks taken needs a few more steps to cool.
  let settled = 0;
  grow();
  spreading = window.setInterval(grow, 50);
}

// ── Match ────────────────────────────────────────────────────────────────

function start(e: Event) {
  e.preventDefault();
  if (lobby === null) void begin();
  else if (lobby.host) launch();
  else lobby.setReady(!iAmReady());
}

/** Host: starts a match with everyone in the lobby, or the next one. */
function launch() {
  if (lobby?.host !== true || lobby.seats.length < 2 || starting) return;
  if (match !== null) leave(false);
  void begin(
    undefined,
    lobby.launch((players) =>
      newGame(
        { city: pick.city, difficulty: LEVELS[pick.level][0] },
        players,
        pick.mode,
        pick.rules,
      ),
    ),
  );
}

// ── Friends ──────────────────────────────────────────────────────────────

let lobby: Lobby | null = null;
const iAmReady = () =>
  lobby?.seats.some((s) => s.peer === lobby!.me && s.ready) === true;
/** Who hosted when last looked: it can be someone else now. */
let hostedBy = "";
let copied = false;
/** Host: whether friends would get this same version. Undefined if unknown. */
let latest: boolean | undefined;
/** From the click or the link until the lobby is there. */
let connecting = false;

/** Guest: a match that came in while another was still loading. */
let next: Shared | undefined;

const events: LobbyEvents = {
  change() {
    if (lobby !== null) newHost(lobby);
    if (lobby?.host === false && match === null) {
      pick.level = LEVELS[lobby.level] === undefined ? 1 : lobby.level;
      const c = CITIES.find((c) => c.key === lobby!.city);
      if (c !== undefined) goTo(c);
    }
    paint();
  },
  start(shared) {
    if (starting) {
      next = shared;
      return;
    }
    // The lobby is already on to this next match.
    if (match !== null) leave(false);
    void begin(undefined, shared);
  },
  over() {
    // A finished match can still be looked at.
    if (match === null || match.result !== null) return;
    log?.end("cut off");
    leave();
    problem = translateText("frontz.lobby_over");
    paint();
  },
  closed(why) {
    if (match !== null && match.result === null) {
      log?.end("cut off");
      leave();
    }
    quitLobby();
    problem = translateText(`frontz.lobby_${why}`);
    paint();
  },
  outdated() {
    problem = translateText("frontz.lobby_outdated");
    paint();
  },
};

// Shows what came in since the last time, then asks again. Not during a match.
setInterval(() => {
  if (lobby === null || match !== null || starting) return;
  paint();
  lobby.measure();
}, 2000);

/** Notices a takeover, and keeps the address good for a reload. */
function newHost(l: Lobby) {
  // A host alone in the menu has nobody to come back to.
  if (l.host && l.seats.length < 2 && match === null)
    history.replaceState(null, "", location.pathname + location.search);
  else if (l.hostPeer !== "")
    history.replaceState(null, "", `#join=${l.invite}`);
  const host = l.seats[0];
  if (host === undefined || host.peer !== l.hostPeer) return;
  if (hostedBy !== "" && hostedBy !== host.peer) {
    if (l.host) {
      // What the last host picked goes on.
      pick.level = LEVELS[l.level] === undefined ? 1 : l.level;
      pick.mode = l.mode;
      pick.rules = l.rules;
      pick.city = CITIES.find((c) => c.key === l.city) ?? pick.city;
    }
    // The lobby may number the names differently than the match.
    const gang = match?.info.players.find((p) => p.clientID === host.clientID);
    match?.note(
      "player",
      l.host
        ? translateText("frontz.lobby_you_host")
        : translateText("frontz.lobby_new_host", {
            host: gang?.username ?? host.name,
          }),
    );
  }
  hostedBy = host.peer;
}

async function checkVersion() {
  latest = await upToDate();
  paint();
}

/** Opens a lobby, or joins the one in the page's address. */
async function enterLobby(link?: string) {
  if (connecting || lobby !== null) return;
  connecting = true;
  problem = "";
  if (link === undefined) void checkVersion();
  paint();
  try {
    if (link === undefined) lobby = await openLobby(events);
    else lobby = await joinLobby(link, events);
    feature(link === undefined ? "open lobby" : "join lobby");
  } catch (e) {
    problem = e instanceof Error ? e.message : String(e);
  }
  hostedBy = lobby?.host === true ? lobby.me : "";
  connecting = false;
  paint();
  // The button that opened it is gone; the next step is to invite someone.
  ui.querySelector<HTMLElement>(".lobby .primary")?.focus();
  const entered = lobby;
  // It keeps trying after this; the player just hears what may be wrong.
  setTimeout(async () => {
    if (lobby !== entered || entered === null) return;
    if (!(await online())) problem = translateText("frontz.lobby_offline");
    else if (entered.seats.length === 0)
      problem = translateText("frontz.lobby_unreached");
    paint();
  }, 20_000);
}

function quitLobby() {
  lobby?.close();
  lobby = null;
  copied = false;
  problem = "";
  if (location.hash !== "")
    history.replaceState(null, "", location.pathname + location.search);
  paint();
}

/** With others there, a slip would cost you your place. */
function askToQuit() {
  const others = lobby !== null && !lobby.lost && lobby.seats.length > 1;
  if (!others || confirm(translateText("frontz.lobby_leave_sure"))) quitLobby();
}

const inviteLink = () =>
  `${location.origin}${location.pathname}#join=${lobby!.invite}`;

function copyInvite() {
  feature("copy invite");
  // The lobby may have been open for a while.
  void checkVersion();
  return copyLink(inviteLink(), translateText("frontz.lobby_copy"));
}

/** Sends a link to the city on the board: a phone's own share sheet, or a copy. */
async function shareCity() {
  feature("share city");
  const { key, name } = pick.city;
  const url = `${location.origin}${location.pathname}#city=${key}`;
  if (!touch.matches || navigator.share === undefined)
    return copyLink(url, translateText("frontz.menu_share", { city: name }));
  // Closing the sheet without sending counts as an error.
  await navigator.share({ title: `Frontz: ${name}`, url }).catch(() => {});
}

async function copyLink(link: string, label: string) {
  try {
    await navigator.clipboard.writeText(link);
    copied = true;
    paint();
    setTimeout(() => {
      copied = false;
      paint();
    }, 2000);
  } catch {
    // The browser said no: show the link, to copy by hand.
    prompt(label, link);
  }
}

const linkInHash = () => /^#join=(.+)$/.exec(location.hash)?.[1];
addEventListener("hashchange", () => {
  if (linkInHash() !== undefined) location.reload();
  const city = cityInHash();
  if (city !== undefined && match === null && !starting && lobby === null)
    goTo(city);
});

const remindMe = () =>
  localStorage.setItem(
    "frontz",
    JSON.stringify({ ...pick, city: pick.city.key, newcomer }),
  );
// Every setting is an input or a select, and says so when it has changed.
ui.addEventListener("change", remindMe);

function setStyle(urlas: boolean) {
  feature("switch style");
  if (pick.name === homeGang(pick.urlas)) pick.name = homeGang(urlas);
  pick.urlas = urlas;
  remindMe();
  paint();
}

type Stage = Parameters<typeof Match.start>[3];

/** Starts a match. Returns what went wrong, if anything did. */
async function begin(stage?: Stage, shared?: Shared, learning = false) {
  if (starting) return;
  let failure: unknown;
  newcomer = false;
  remindMe();
  starting = true;
  problem = "";
  paint();
  try {
    // Dark means a city is still coming in, and it would land on the match.
    if (dark || shown !== pick.city) await showCity(pick.city);
    colors = new Map();
    costs = new Map();
    hasSpawned = staging = stage !== undefined;
    endSeen = probe = null;
    Object.assign(seen, {
      note: -1,
      attacks: new Set(),
      units: new Set(),
      raids: new Map(),
      percent: -1,
      groundAt: -Infinity,
      ended: false,
    });
    match = await Match.start(
      {
        city: pick.city,
        gangName: myName(),
        difficulty: learning ? Difficulty.Easy : LEVELS[pick.level][0],
        // A staged moment comes with its own. The tutorial needs every move, and
        // open ground to spread over.
        rules: learning
          ? { ...STANDARD, tribes: 20 }
          : stage === undefined
            ? pick.rules
            : undefined,
        shared,
        learning,
      },
      onTick,
      (message) => {
        log?.end("broke");
        leave();
        problem = `The match stopped: ${message}`;
        paint();
      },
      stage,
    );
    // From the match itself: a saved one can differ from what's picked now.
    const { config, players } = match.info;
    const about = new MatchLog(
      {
        city: pick.city.key,
        mode: learning
          ? "tutorial"
          : shared === undefined
            ? "alone"
            : (lobby?.mode ?? pick.mode),
        players: `${players.length}`,
        level: LEVELS.find(([d]) => d === config.difficulty)![1],
        rules:
          config.maxTimerValue ||
          config.startingGold ||
          config.bots !== STANDARD.tribes ||
          config.winThresholdTenths !== STANDARD.goal * 10 ||
          config.disabledUnits?.some((u) => u !== UnitType.MIRV) ||
          config.disabledStreetMoves?.length
            ? "custom"
            : "standard",
        style: pick.urlas ? "urlas" : "street",
        light: isDay() ? "day" : "night",
        tutor: pick.tutor ? "on" : "off",
      },
      stage !== undefined,
    );
    log = about;
    course = learning ? new Course() : null;
    match.onSend = (intent) => {
      const deed = deedOf(intent);
      if (deed !== null) course?.did(deed);
      about.move(
        intent,
        intent.type === "build_unit" || intent.type === "upgrade_structure"
          ? TOOLS.find((t) => unitOf(t) === intent.unit)?.text
          : intent.type === "street_move"
            ? intent.move
            : undefined,
      );
    };
    savedAt = -Infinity;
    tutor = new Tutor();
    fought = null;
    raidsAtMe = clicks = 0;
    clearInterval(spreading);
    preview = glide = null;
    renderer.me = 0;
    renderer.setOwners(new Uint16Array(1200 * 900));
    renderer.setTerrain(terrainOf(match.view));
    // The whole 1200 by 900 tile city, to pick a corner from.
    Object.assign(renderer.cam, {
      x: 600,
      y: 450,
      scale: renderer.minScale(),
    });
    input.focus();
  } catch (err) {
    failure = err;
    match = null;
    lobby?.leaveMatch();
    // A save this build can't open: resume() has kinder words for it.
    if (stage !== undefined && err instanceof EngineInitError)
      console.warn("Couldn't open the saved match:", err);
    else problem = err instanceof Error ? err.message : String(err);
  }
  starting = false;
  if (next !== undefined && lobby !== null) {
    const shared = next;
    next = undefined;
    events.start(shared);
  }
  paint();
  return failure;
}

// ── Autosave ─────────────────────────────────────────────────────────────

const SAVE_MS = 30_000;
/** The city of the match to go on with. */
let kept: string | null = null;
/** The running match, once it's the one in the save. */
let keeping: Match | null = null;
let savedAt = -Infinity;
let storing: Promise<unknown> = Promise.resolve();

/** One at a time, so a save can't land after the match it's of was dropped. */
function store(job: () => Promise<unknown>, city: string | null) {
  const done = storing.then(job).then(
    () => {
      kept = city;
      paint();
      return true;
    },
    // Private windows and full disks: the match just isn't saved.
    (e) => {
      console.warn("Couldn't update the saved match:", e);
      return false;
    },
  );
  storing = done;
  return done;
}

/** A match played alone, once it's under way. */
const savable = (m: Match) =>
  m.shared === undefined &&
  // The tutorial must not take the place of a match to go on with.
  course === null &&
  // Dev only: a scenario's rival follows a script.
  m.info.scenario === undefined &&
  m.result === null &&
  !m.view.inSpawnPhase() &&
  m.me?.isAlive() === true;

/**
 * Saves the match, and says whether it did.
 * ponytail: one save for all tabs, the last to write wins. Add slots if anyone plays two.
 */
async function keep() {
  const m = match;
  if (m === null || !savable(m)) return false;
  savedAt = performance.now();
  try {
    const snapshot = await m.snapshot();
    // It ended while the engine was at it.
    if (match !== m || m.result !== null) return false;
    keeping = m;
    const city = pick.city.key;
    const mistakes = { ...tutor.totals };
    const history = structuredClone(m.history.kept);
    return await store(
      () =>
        save("match", {
          city,
          info: m.info,
          snapshot,
          mistakes,
          clicks,
          history,
        }),
      city,
    );
  } catch (e) {
    console.warn("Couldn't save the match:", e);
    return false;
  }
}

/** The running match is over. A save of another one stays. */
function forget() {
  if (keeping === null || keeping !== match) return;
  keeping = null;
  void store(() => drop("match"), null);
}

/** The save is there, but this build can't open it. */
async function unreadable() {
  // A page that's been open for long can be older than the save.
  if ((await upToDate()) === false) {
    problem = translateText("frontz.menu_continue_newer");
    paint();
    return;
  }
  problem = translateText("frontz.menu_continue_broken");
  void store(() => drop("match"), null);
}

/** The saved match, if this build can read it. */
async function findSave() {
  try {
    const found = await load("match");
    kept = found?.city ?? null;
    paint();
    return found;
  } catch (e) {
    if (e instanceof SnapshotError) await unreadable();
    return null;
  }
}

/** Goes on with the saved match. */
async function resume() {
  if (starting) return;
  const found = await findSave();
  const city = CITIES.find((c) => c.key === found?.city);
  if (found === null || city === undefined) return;
  pick.city = city;
  const failure = await begin(() => Promise.resolve(found));
  keeping = match;
  if (match !== null) {
    tutor = new Tutor(found.mistakes);
    clicks += found.clicks ?? 0;
    match.history = new History(found.history);
  }
  // Anything else, like no connection, can work the next time.
  if (failure instanceof EngineInitError) await unreadable();
}

void findSave();
// A closing page may not live to finish it: then the last one counts.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) void keep();
});
addEventListener("pagehide", () => log?.end("closed the page"));

function leave(tellLobby = true) {
  if (import.meta.env.DEV) remember(null);
  log?.end("left");
  log = null;
  const handOver = match?.neededByFriends;
  match?.stop();
  match = course = null;
  if (tellLobby) lobby?.leaveMatch(handOver);
  building = asked = ghost = steer = card = tip = glide = null;
  labels.fronts.clear();
  point(0);
  before = null;
  surveyOn = false;
  ratio = RATIO;
  if (shown !== null) {
    restCam(shown);
  }
  previewTurf();
  paint();
}

const seen = {
  note: -1,
  attacks: new Set<string>(),
  units: new Set<number>(),
  raids: new Map<
    number,
    {
      tile: number;
      sweep: boolean;
      mine: boolean;
      atMe: boolean;
      name: string;
    }
  >(),
  /** The most of the city you've had, in whole percents, and when you last heard so. */
  percent: -1,
  groundAt: -Infinity,
  ended: false,
};

/** Where a tile column is on screen, from left to right, for the ears. */
const panOf = (x: number) => (renderer.toScreen(x, 0)[0] / innerWidth) * 2 - 1;

const ring = (x: number, y: number, c: Rgb, size: number) => {
  if (!calm) labels.pulse(x, y, c, size);
};

/** How each turn of a surprise visit looks and sounds to whoever hears of it. */
const VISIT_NEWS = {
  left: ["plain", "rattle"],
  out: ["good", "attack"],
  back: ["plain", "click"],
  coming: ["danger", "rattle"],
  in: ["danger", "betrayed"],
} as const;

/** What went down, or who it was taken from. */
const BOAT_ICONS = {
  cargo_lost: UnitType.Port,
  crew_sunk: "boat",
  speedboat_sunk: "speedboat",
} as const;

/** An attack on you with this share of your crew or more goes on the graph at the end. */
const BIG_ATTACK = 0.25;

/** Milliseconds between two notes for new ground, however fast it comes. */
const GROUND_GAP = 2500;

/** Turns what this tick changed into sound and motion. */
function react(m: Match, changed: number[]) {
  const v = m.view;
  const me = m.me;
  for (const n of m.notes.filter((n) => n.id > seen.note).reverse()) {
    if (n.cue !== undefined)
      sound.play(n.cue, n.at === undefined ? 0 : panOf(n.at.x));
    if (n.at !== undefined) ring(n.at.x, n.at.y, myColor(), 170);
  }
  seen.note = m.notes[0]?.id ?? -1;
  if (m.result !== null && !seen.ended) {
    seen.ended = true;
    log?.end(m.result.won ? "won" : "lost");
    sound.play(m.result.won ? "won" : "lost");
  }
  if (me === null || v.inSpawnPhase()) return;

  const attacks = me.incomingAttacks().filter((a) => !a.retreating);
  const fresh = attacks.find((a) => !seen.attacks.has(a.id));
  const now = v.elapsedGameSeconds();
  for (const a of attacks) {
    const from = v.playerBySmallID(a.attackerID);
    if (
      !seen.attacks.has(a.id) &&
      from.isPlayer() &&
      from.type() !== PlayerType.Bot &&
      a.troops >= (me.troops() + crewOut(me)) * BIG_ATTACK
    )
      m.history.add({
        at: now,
        what: "attack",
        name: from.displayName(),
        crew: a.troops,
      });
  }
  seen.attacks = new Set(attacks.map((a) => a.id));
  if (fresh !== undefined) {
    const from = v.playerBySmallID(fresh.attackerID);
    const at = from.isPlayer() ? from.nameLocation() : undefined;
    sound.play("alarm", at === undefined ? 0 : panOf(at.x));
    if (!calm && from.isPlayer()) {
      hit.style.setProperty("--c", css(colorFor(from)));
      hit.animate({ opacity: [0, 0.75, 0] }, { duration: 1100 });
    }
  }

  for (const n of m.news.splice(0)) {
    const at =
      n.stage === "coming"
        ? { x: n.x, y: n.y }
        : n.stage === "back"
          ? undefined
          : { x: v.x(n.tile), y: v.y(n.tile) };
    const [tone, cue] = VISIT_NEWS[n.stage];
    m.note(
      "sleepers",
      say(`visit_${n.stage === "in" && n.seen === 1 ? "seen" : n.stage}`, {
        name: "name" in n ? n.name : "",
      }),
      tone,
      cue,
      at,
    );
  }
  // Covers rattle all over the area, so the spot doesn't give itself away.
  for (const w of m.visits) {
    if (w.stage !== "coming" || v.ticks() % 5 !== 0) continue;
    const r = v.config().visitWarning() * Math.sqrt(Math.random());
    const turn = Math.random() * Math.PI * 2;
    ring(w.x + r * Math.cos(turn), w.y + r * Math.sin(turn), NO, 16);
  }
  for (const { name, gold, at } of m.ousted.splice(0))
    m.note(
      "win",
      say(gold > 0n ? "ousted_cash" : "ousted", { name, cash: cash(gold) }),
      "good",
      "takeover",
      at,
    );
  for (const { what, name, gold } of m.boats.splice(0)) {
    const text = say(what, { name, cash: cash(gold) });
    // A busy speedboat takes one after another; once at a time is enough.
    if (m.notes.some((n) => n.text === text && v.ticks() - n.tick < 120))
      continue;
    if (what === "cargo_taken") m.note("cash", text, "good", "truce");
    else m.note(BOAT_ICONS[what], text, "bad", "betrayed");
  }
  // Two boats in the same docks at once would print over each other.
  const paid = new Map<number, number>();
  for (const b of v.frameData().events.bonusEvents)
    if (b.smallID === me.smallID())
      paid.set(b.tile, (paid.get(b.tile) ?? 0) + b.gold);
  for (const [t, gold] of paid)
    labels.paid(v.x(t) + 0.5, v.y(t) + 0.5, `+${cash(gold)}`);
  if (steer !== null && steered(me) === undefined) steer = ghost = null;

  const units = me.units().filter(isOwned);
  for (const u of units) {
    if (seen.units.has(u.id())) continue;
    const x = v.x(u.tile());
    sound.play("build", panOf(x));
    ring(x + 0.5, v.y(u.tile()) + 0.5, myColor(), 46);
  }
  seen.units = new Set(units.map((u) => u.id()));

  const flying = new Map<
    number,
    { tile: number; sweep: boolean; mine: boolean; atMe: boolean; name: string }
  >();
  for (const u of v.units()) {
    const tile = u.targetTile();
    if (!isBust(u.type()) || tile === undefined) continue;
    const known = seen.raids.get(u.id());
    const o = v.owner(tile);
    const raid = known ?? {
      tile,
      sweep: u.type() === UnitType.HydrogenBomb,
      mine: u.owner().isMe(),
      atMe: o.isPlayer() && o.isMe(),
      name: u.owner().displayName(),
    };
    flying.set(u.id(), raid);
    if (known !== undefined) continue;
    const at = { x: v.x(tile), y: v.y(tile) };
    if (raid.atMe) {
      raidsAtMe++;
      m.note(
        raid.sweep ? "sweep" : "raid",
        say(raid.sweep ? "sweep_incoming" : "raid_incoming", {
          name: raid.name,
        }),
        "danger",
        "siren",
        at,
      );
    } else if (raid.mine) sound.play("siren");
  }
  for (const [id, raid] of seen.raids) {
    if (flying.has(id)) continue;
    const x = v.x(raid.tile);
    if (v.hasFallout(raid.tile)) {
      sound.play("raid", panOf(x));
      ring(x, v.y(raid.tile), [255, 255, 255], raid.sweep ? 400 : 150);
      if (raid.atMe)
        m.history.add({
          at: now,
          what: raid.sweep ? "sweep" : "raid",
          name: raid.name,
        });
    } else if (raid.atMe)
      m.note(
        UnitType.SAMLauncher,
        say("raid_called_off", { name: raid.name }),
        "good",
        "truce",
      );
    else if (raid.mine)
      m.note(UnitType.SAMLauncher, say("raid_stopped"), "bad", "betrayed");
  }
  seen.raids = flying;

  const id = me.smallID();
  const state = v.frameData().tileState as Uint16Array;
  let taken = 0;
  for (const t of changed) if ((state[t] & 0xfff) === id) taken++;
  sound.taking(taken);
  // Only ground you never had before, and not what a saved match begins with.
  const held = Math.floor(m.share(me) * 100);
  const time = performance.now();
  if (seen.percent === -1) seen.percent = held;
  else if (held > seen.percent && time - seen.groundAt > GROUND_GAP) {
    seen.percent = held;
    seen.groundAt = time;
    sound.ground(held);
  }
  sound.setZoom(renderer.cam.scale);
}

/** What you own on the map: buildings, and speedboats. */
const isOwned = (u: UnitView) =>
  ICONS[u.type()] !== undefined || u.type() === UnitType.Warship;

const steered = (me: PlayerView) =>
  me.units(UnitType.Warship).find((u) => u.id() === steer?.id);

/** Your speedboat at a spot on the screen. */
function boatAt(me: PlayerView, sx: number, sy: number) {
  const v = match!.view;
  let near = touch.matches ? 30 : 20;
  let found: UnitView | undefined;
  for (const u of me.units(UnitType.Warship)) {
    const [x, y] = renderer.toScreen(v.x(u.tile()) + 0.5, v.y(u.tile()) + 0.5);
    const d = Math.hypot(x - sx, y - sy);
    if (d < near) [near, found] = [d, u];
  }
  return found;
}

/**
 * All the water you can get to from a tile without going ashore, as 1. The
 * bridges on the way are 2: boats pass under them but can't stop there.
 */
function waterFrom(v: Match["view"], tile: number) {
  const water = new Uint8Array(v.width() * v.height());
  water[tile] = 1;
  const queue = [tile];
  for (let t = queue.pop(); t !== undefined; t = queue.pop())
    for (const n of v.neighbors(t)) {
      if (water[n] !== 0) continue;
      if (v.isWater(n)) water[n] = 1;
      else if (v.magnitude(n) === BRIDGE_MAGNITUDE) water[n] = 2;
      else continue;
      queue.push(n);
    }
  return water;
}

/** Your crew runs from your turf to the block you clicked. */
function sendOff(me: PlayerView, x: number, y: number) {
  sound.play("attack", panOf(x));
  if (!calm)
    labels.pulse(
      x + 0.5,
      y + 0.5,
      myColor(),
      38,
      me.nameLocation() ?? { x, y },
    );
}

/** Crew away from home: fighting, on their way back, on a boat or in the sewers. */
const crewOut = (p: PlayerView) =>
  [
    ...p.outgoingAttacks().map((a) => a.troops),
    ...p
      .units(UnitType.TransportShip)
      .filter((u) => u.isActive())
      .map((u) => u.troops()),
    // Of the others' visits nobody knows.
    ...(p.isMe() ? (match?.visits ?? []) : []).map((o) =>
      o.stage === "left" ? o.troops : 0,
    ),
  ].reduce((sum, n) => sum + n, 0);

let askingFronts = false;
/** Keeps the numbers on the map's front lines up to date. */
async function trackFronts(m: Match, me: PlayerView) {
  const v = m.view;
  const live = [
    ...me.incomingAttacks(),
    // Taking open land is no fight.
    ...me.outgoingAttacks().filter((a) => a.targetID !== 0),
  ].filter((a) => !a.retreating);
  const ids = new Set(live.map((a) => a.id));
  for (const id of labels.fronts.keys())
    if (!ids.has(id)) labels.fronts.delete(id);
  if (live.length === 0 || askingFronts) return;
  askingFronts = true;
  try {
    const at = await me.attackClusteredPositions();
    if (match !== m) return;
    for (const a of live) {
      const from = v.playerBySmallID(a.attackerID);
      if (!from.isPlayer()) continue;
      labels.fronts.set(a.id, {
        troops: a.troops,
        color: colorFor(from),
        atMe: !from.isMe(),
        spots: at.find((x) => x.id === a.id)?.positions ?? [],
      });
    }
  } catch {
    // No answer in time: the next tick asks again.
  } finally {
    askingFronts = false;
  }
}

// ── Tutor ────────────────────────────────────────────────────────────────

let tutor = new Tutor();
/** The attacks the tutor knows. None before its first look, which can be in the middle of a match. */
let fought: Set<string> | null = null;
/** Raids on your turf since its last look. */
let raidsAtMe = 0;

/** Every second of the match: lets the tutor see how it goes. */
function watch(m: Match, me: PlayerView) {
  const v = m.view;
  if (v.inSpawnPhase() || m.result !== null || !me.isAlive()) return;
  // One teacher at a time: the tutorial starts you rich, which looks like a mistake.
  if (course !== null) {
    raidsAtMe = 0;
    return;
  }
  // The small crews are what you're supposed to pick on.
  const gang = (id: number) => {
    const p = v.playerBySmallID(id);
    return p.isPlayer() && p.type() !== PlayerType.Bot ? p : null;
  };
  const out = me.outgoingAttacks().filter((a) => !a.retreating);
  const all = me.troops() + crewOut(me);
  const known = fought;
  const bigger = out.filter(
    (a) =>
      known !== null &&
      !known.has(a.id) &&
      (gang(a.targetID)?.troops() ?? 0) > all * BIGGER,
  ).length;
  fought = new Set(out.map((a) => a.id));
  const foes = [
    ...out.map((a) => a.targetID),
    ...me
      .incomingAttacks()
      .filter((a) => !a.retreating)
      .map((a) => a.attackerID),
  ].filter((id) => gang(id) !== null);
  const tip = tutor.watch({
    crew: me.troops() / v.config().maxTroops(me),
    safehouses:
      Number(me.gold()) /
      Number(costs.get(UnitType.City) ?? PRICES[UnitType.City]),
    bigger,
    fronts: new Set(foes).size,
    raids: me.units(UnitType.SAMLauncher).length === 0 ? raidsAtMe : 0,
  });
  raidsAtMe = 0;
  if (tip !== null && pick.tutor) m.note("tip", advice(`tip_${tip}`));
}

/** The tutor's words, with what the tools are called in the picked style. */
const advice = (key: string) =>
  say(`tutor_${key}`, {
    lawyer: nameOf(TOOLS[4]).toLowerCase(),
  });

/** At the end: what cost you the most, and what to do about it. */
function review() {
  const worst = tutor.review();
  if (worst.length === 0) return nothing;
  const timed = (what: Mistake) => what !== "bigger" && what !== "raids";
  return html`<section class="review" aria-labelledby="review">
    <h3 id="review">${advice("review")}</h3>
    <ol>
      ${worst.map(
        // The worst one is open, the others a click away.
        ({ what, amount }, i) =>
          html`<li>
            <details name="review" ?open=${i === 0}>
              <summary>
                <b>${advice(`${what}_title`)}</b>
                <span class="num"
                  >${timed(what) ? clock(amount) : `${amount}×`}</span
                >
              </summary>
              <p>${advice(what)}</p>
            </details>
          </li>`,
      )}
    </ol>
  </section>`;
}

// ── How it went ──────────────────────────────────────────────────────────

/** Every second, and as it ends: the crew of every big gang. */
function record(m: Match, me: PlayerView) {
  const v = m.view;
  const over = m.result !== null;
  if (v.inSpawnPhase() || (!over && v.ticks() % 10 !== 0)) return;
  for (const [id, a] of [
    ...me.outgoingAttacks().map((a) => [a.targetID, a] as const),
    ...me.incomingAttacks().map((a) => [a.attackerID, a] as const),
  ]) {
    const p = v.playerBySmallID(id);
    if (!a.retreating && p.isPlayer() && p.type() !== PlayerType.Bot)
      m.history.fight(id, a.troops);
  }
  m.history.look(
    Math.floor(v.elapsedGameSeconds()),
    new Map(
      v
        .playerViews()
        .filter((p) => p.type() !== PlayerType.Bot)
        .map((p) => [p.smallID(), p.isAlive() ? p.troops() + crewOut(p) : 0]),
    ),
    m.share(me),
    over,
  );
}

/** The second of the match under the pointer on the graph. */
let probe: number | null = null;

/** At the end: your crew through the match beside your main rival's, and what happened. */
function graph(m: Match, r: NonNullable<Match["result"]>) {
  const { me, history } = m;
  const { times, crews } = history.kept;
  if (me === null || times.length < 2) return nothing;
  const mine = crews[me.smallID()];
  if (mine === undefined) return nothing;
  const rivals = m.view
    .playerViews()
    .filter(
      (p) =>
        crews[p.smallID()] !== undefined &&
        !p.isMe() &&
        !(m.teams && p.team() === me.team()),
    );
  const main = history.rival(rivals.map((p) => p.smallID()));
  // Who took the city from you, or else who you fought most.
  const rival =
    rivals.find((p) => p.displayName() === r.winner) ??
    rivals.find((p) => p.smallID() === main);
  const lines = [me, ...(rival === undefined ? [] : [rival])].map((p) => ({
    name: p.displayName(),
    color: css(colorFor(p)),
    crews: crews[p.smallID()],
  }));

  const [from, to] = [times[0], times[times.length - 1]];
  const top = Math.max(1, ...lines.flatMap((l) => l.crews)) * 1.08;
  const x = (t: number) => ((t - from) / (to - from)) * 100;
  const y = (c: number) => 100 - (c / top) * 100;
  /** The look closest to a second. */
  const near = (t: number) =>
    times.reduce(
      (best, at, i) =>
        Math.abs(at - t) < Math.abs(times[best] - t) ? i : best,
      0,
    );
  const path = (line: number[]) =>
    `M${line.map((c, i) => `${x(times[i]).toFixed(2)} ${y(c).toFixed(2)}`).join("L")}`;
  const marks = history.highlights();
  const at = probe === null ? null : near(probe);
  /** The moment being looked at, on the graph or in the list. */
  const lit = at === null ? -1 : marks.findIndex((k) => near(k.at) === at);
  const point = (t: number | null) => {
    probe = t;
    paint();
  };
  const read = (i: number) =>
    `${clock(times[i])}, ${lines.map((l) => `${l.name}: ${crew(l.crews[i])}`).join(", ")}`;

  return html`<section class="history" aria-labelledby="history">
    <h3 id="history">${translateText("frontz.history_graph")}</h3>
    <div class="legend">
      ${lines.map(
        (l) =>
          html`<span class="line" style="--c:${l.color}"
            >${l.name}
            ${at === null ? nothing : html`<b class="num">${crew(l.crews[at])}</b>`}</span
          >`,
      )}
      ${at === null ? nothing : html`<time class="num">${clock(times[at])}</time>`}
    </div>
    <div
      class="plot"
      @pointermove=${(e: PointerEvent) => {
        const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const part = Math.min(1, Math.max(0, (e.clientX - box.x) / box.width));
        probe = from + part * (to - from);
        paint();
      }}
      @pointerleave=${() => {
        probe = null;
        paint();
      }}
    >
      ${ticks(top, 3, CREW_STEPS).map(
        (c) =>
          html`<i class="level num" style="top:${y(c)}%"
            ><span>${crew(c)}</span></i
          >`,
      )}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        ${svg`<path class="wash" d="${path(mine)}L100 100L0 100Z" style="--c:${lines[0].color}" />`}
        ${[...lines]
          .reverse()
          .map((l) => svg`<path d=${path(l.crews)} style="--c:${l.color}" />`)}
      </svg>
      ${at === null ? nothing : html`<i class="probe" style="left:${x(times[at])}%"></i>`}
      ${marks.map(
        (k, i) =>
          html`<b
            class="mark ${i === lit ? "now" : ""}"
            aria-hidden="true"
            style="left:${x(times[near(k.at)])}%;top:${y(mine[near(k.at)])}%"
            >${i + 1}</b
          >`,
      )}
      <input
        type="range"
        min=${from}
        max=${to}
        step=${history.kept.every}
        aria-label=${translateText("frontz.history_graph")}
        aria-valuetext=${read(at ?? times.length - 1)}
        .value=${String(probe ?? to)}
        @input=${(e: Event) => {
          probe = Number((e.target as HTMLInputElement).value);
          paint();
        }}
        @blur=${() => {
          probe = null;
          paint();
        }}
      />
    </div>
    <div class="hours num" aria-hidden="true">
      <span style="left:0">${clock(from)}</span>
      ${ticks(to, 5, TIME_STEPS)
        // Clear of the two at the ends.
        .filter((t) => x(t) > 10 && x(t) < 88)
        .map((t) => html`<span style="left:${x(t)}%">${clock(t)}</span>`)}
      <span style="left:100%">${clock(to)}</span>
    </div>
    <ol>
      ${marks.map(
        (k, i) =>
          html`<li
            class=${i === lit ? "now" : ""}
            @pointerenter=${() => point(k.at)}
            @pointerleave=${() => point(null)}
          >
            <time class="num">${clock(Math.floor(k.at))}</time>
            <span
              >${translateText(`frontz.history_${k.what}`, {
                name: k.name,
                crew: crew(k.crew ?? 0),
              })}</span
            >
          </li>`,
      )}
    </ol>
  </section>`;
}

/** The match in a few numbers. A win says how long it took, and always has most of the city. */
function tally(m: Match, r: NonNullable<Match["result"]>) {
  const { times, crews, land, taken } = m.history.kept;
  const mine = crews[m.me?.smallID() ?? -1];
  if (mine === undefined || times.length < 2) return nothing;
  const stat = (key: string, value: string) =>
    html`<div>
      <dt>${translateText(`frontz.history_${key}`)}</dt>
      <dd class="num">${value}</dd>
    </div>`;
  return html`<dl class="tally">
    ${r.won ? nothing : stat("time", clock(times[times.length - 1]))}
    ${stat("crew", crew(Math.max(...mine)))}
    ${r.won ? nothing : stat("land", percent(land))}
    ${stat("taken", String(taken))}
  </dl>`;
}
/** In the engine's troops: a hundred are one of the crew. */
const CREW_STEPS = [1, 2, 3, 4, 5, 6, 7].flatMap((e) =>
  [1, 2, 5].map((n) => n * 10 ** (e + 1)),
);
const TIME_STEPS = [10, 30, 60, 120, 300, 600, 1200, 1800, 3600];

// ── Tutorial ─────────────────────────────────────────────────────────────

/** The lessons, while the match is the tutorial. */
let course: Course | null = null;

/** Starts the tutorial in the picked city. */
function learn() {
  feature("tutorial");
  void begin(undefined, undefined, true);
}

/** The match goes on without lessons, like any other. */
function endCourse(how: "finish" | "quit") {
  feature(`${how} tutorial`);
  course = null;
  paint();
}

/** A class for what the lesson is about, so it lights up. */
const lights = (what: string) =>
  course?.lesson?.lights?.includes(what) === true ? "lit" : "";

/** The lesson to do or read now. */
function lessonPanel(m: Match) {
  const lesson = course?.lesson;
  if (!lesson || m.result !== null) return nothing;
  const c = course!;
  const words = {
    ...Object.fromEntries(TOOLS.map((t) => [t.text, nameOf(t)])),
    goal: String(goalNow()),
    Click: touch.matches ? "Tap" : "Click",
    click: touch.matches ? "tap" : "click",
  };
  const key = `lesson_${lesson.key}`;
  const text =
    touch.matches && `${key}_touch` in strings ? `${key}_touch` : key;
  const last = c.number === LESSONS.length;
  return html`<section
    class="lesson"
    aria-label=${translateText("frontz.learn_label")}
  >
    <header>
      <span class="num"
        >${translateText("frontz.learn_label")}
        ${translateText("frontz.learn_progress", { n: c.number, all: LESSONS.length })}</span
      >
      <button
        type="button"
        data-tip=${translateText("frontz.learn_quit")}
        aria-label=${translateText("frontz.learn_quit")}
        @click=${() => endCourse("quit")}
      >
        ${glyph("x")}
      </button>
    </header>
    <div role="status">
      <h2>${translateText(`frontz.${key}_title`, words)}</h2>
      <p>${translateText(`frontz.${text}`, words)}</p>
    </div>
    ${
      // The war waits for a corner, so there's no skipping that.
      lesson.key === "corner"
        ? nothing
        : html`<button
            type="button"
            class=${c.ready ? "primary" : "secondary"}
            @click=${() => {
              if (last) return endCourse("finish");
              c.next();
              paint();
            }}
          >
            ${translateText(`frontz.learn_${last ? "done" : c.ready ? "next" : "skip"}`)}
          </button>`
    }
  </section>`;
}

let costsAt = -100;
function onTick(changed: number[]) {
  // The first ticks can arrive before start() has the match in hand.
  if (match === null) return;
  log?.tick(performance.now(), document.hidden);
  const v = match.view;
  for (const p of v.playerViews()) colorFor(p);
  labels.setRoutes(v);
  const me = match.me;
  renderer.me = me?.smallID() ?? 0;
  renderer.setOwners(
    v.frameData().tileState as Uint16Array,
    v.inSpawnPhase() ? [] : changed,
  );
  if (me !== null && !hasSpawned && !v.inSpawnPhase() && me.hasSpawned()) {
    hasSpawned = true;
    course?.did("corner");
    const at = me.nameLocation();
    if (at !== undefined)
      glide = { x: at.x, y: at.y, scale: Math.max(5, renderer.minScale()) };
  }
  if (me !== null)
    for (const move of StreetMoves)
      costs.set(move, v.config().streetMoveCost(move, me.streetMovesUsed()));
  if (me !== null && !v.inSpawnPhase() && v.ticks() - costsAt > 10) {
    costsAt = v.ticks();
    void me
      .buildables(
        undefined,
        TOOLS.map(unitOf).filter((u) => u !== null),
      )
      .then(
        (list) => {
          for (const b of list)
            costs.set(TOOLS.find((t) => unitOf(t) === b.type)!.key, b.cost);
        },
        () => {},
      );
  }
  if (v.ticks() < costsAt) costsAt = -100;
  if (me !== null && !v.inSpawnPhase()) void trackFronts(match, me);
  if (staging) {
    staging = false;
    renderer.setOwners(v.frameData().tileState as Uint16Array, []);
    for (const u of v.units()) seen.units.add(u.id());
  } else react(match, changed);
  if (me !== null && v.ticks() % 10 === 0) watch(match, me);
  if (me !== null) record(match, me);
  if (match.result !== null) forget();
  else if (performance.now() - savedAt >= SAVE_MS) void keep();
  // Under a still mouse the turf and its numbers change too. Not while it drags
  // the map, and a tool in hand would ask the worker every time: only the
  // police do, twice a second, as lawyers get ready or busy on their way.
  if (
    mouse !== null &&
    pointers.size === 0 &&
    (building === null || (isPolice(building) && v.ticks() % 5 === 0))
  )
    void hover(mouse.x, mouse.y);
  paint();
}

async function act(sx: number, sy: number) {
  if (match === null || match.result !== endSeen) return;
  // A click beside an open menu only closes it.
  const open = ui.querySelector(".card") !== null;
  card = null;
  if (open) {
    paint();
    return;
  }
  const at = renderer.pick(sx, sy);
  const me = match.me;
  if (at === null || me === null) return;
  const v = match.view;
  const tile = v.ref(...at);
  if (v.inSpawnPhase()) {
    if (v.isLand(tile)) {
      match.send({ type: "spawn", tile });
      sound.play("build", panOf(at[0]));
      ring(at[0], at[1], myColor(), 46);
    }
    return;
  }
  if (!me.isAlive()) return;
  if (building !== null) {
    const tool = building;
    if (tool.key === "sleepers") {
      const o = v.owner(tile);
      if (!o.isPlayer() || o.isMe() || me.isFriendly(o)) return;
      const way = sewer(v, tile, (t) => v.ownerID(t) === me.smallID());
      if (way === null || tooFar(v, way)) {
        const why = say(way === null ? "visit_wet" : "visit_far");
        match.note("sleepers", why, "bad", "click");
        paint();
        return;
      }
      match.send({
        type: "street_move",
        move: tool.key,
        tile,
        troops: Math.floor(me.troops() * ratio),
      });
      building = ghost = null;
      paint();
      return;
    }
    const type = unitOf(tool)!;
    const [b] = await me.buildables(tile, [type]);
    if (match === null || b === undefined) return;
    if (b.canUpgrade !== false)
      match.send({
        type: "upgrade_structure",
        unit: type,
        unitId: b.canUpgrade,
      });
    else if (b.canBuild !== false)
      match.send({ type: "build_unit", unit: type, tile });
    else return;
    building = ghost = null;
    paint();
    return;
  }
  const boat = boatAt(me, sx, sy);
  if (boat !== undefined && boat.id() !== steer?.id) {
    steer = { id: boat.id(), water: waterFrom(v, boat.tile()) };
    ghost = tip = null;
    sound.play("click");
    paint();
    return;
  }
  if (steer !== null) {
    // Anywhere it can't go only lets go of it: no attack by accident.
    if (boat === undefined && steer.water[tile] === 1) {
      match.send({ type: "move_warship", unitIds: [steer.id], tile });
      sound.play("attack", panOf(at[0]));
      ring(at[0] + 0.5, at[1] + 0.5, myColor(), 38);
    }
    steer = ghost = null;
    paint();
    return;
  }
  const owner = v.owner(tile);
  if (owner.isPlayer() && owner.isMe()) return;
  const can = await reach(me, tile);
  if (can.attack) sendCrew(tile, "attack");
  else if (can.boat) sendCrew(tile, "boat");
}

/** How your crew could get to a tile: over the border, by water, or not at all. */
async function reach(me: PlayerView, tile: number) {
  const can = await me.actions(tile, [UnitType.TransportShip]);
  return {
    attack: can.canAttack,
    boat: can.buildableUnits.some(
      (b) => b.type === UnitType.TransportShip && b.canBuild !== false,
    ),
    interaction: can.interaction,
  };
}

/** The shore tiles that pass, closest to a tile first. */
function shores(v: Match["view"], tile: number, ok: (t: number) => boolean) {
  const found: [number, number][] = [];
  for (let t = 0; t < v.width() * v.height(); t++)
    if (v.isLand(t) && v.isShore(t) && ok(t))
      found.push([v.manhattanDist(tile, t), t]);
  return found.sort((a, b) => a[0] - b[0]).map(([, t]) => t);
}

/**
 * Where a boat to a tile's owner could land. The engine only looks near the
 * tile; this looks along the owner's whole waterfront.
 */
async function landing(me: PlayerView, v: Match["view"], tile: number) {
  const id = v.owner(tile).smallID();
  let left = shores(v, tile, (t) => v.owner(t).smallID() === id);
  // ponytail: 8 stretches of shore, so a gang behind many ponds may show no route.
  for (let i = 0; i < 8 && left.length > 0; i++) {
    const at = left[0];
    if ((await reach(me, at)).boat) return at;
    left = left.filter((t) => v.manhattanDist(at, t) > 60);
  }
  return null;
}

function sendCrew(tile: number, by: "attack" | "boat") {
  const me = match?.me;
  if (match === null || me === null || me === undefined) return;
  const v = match.view;
  const owner = v.owner(tile);
  const troops = Math.floor(me.troops() * ratio);
  match.send(
    by === "boat"
      ? { type: "boat", dst: tile, troops }
      : {
          type: "attack",
          targetID: owner.isPlayer() ? owner.id() : null,
          troops,
        },
  );
  sendOff(me, v.x(tile), v.y(tile));
}

/** Around the pointer, but clear of the edges and the dock, facts and all. */
function placeRing(sx: number, sy: number) {
  const r = RING + 8;
  const bottom =
    ui.querySelector<HTMLElement>(".dock")?.offsetTop ?? innerHeight;
  const within = (v: number, lo: number, hi: number) =>
    Math.max(lo, Math.min(v, hi));
  const x = within(sx, r, innerWidth - r);
  // The facts are 200 wide; next to the ring if there is room, else over or under it.
  if (innerWidth >= 2 * (r + 208)) {
    const side: "left" | "right" = x + r + 208 <= innerWidth ? "right" : "left";
    return { x, y: within(sy, r, bottom - r), side };
  }
  const facts = 150;
  return sy < bottom / 2
    ? { x, y: within(sy, r, bottom - r - facts), side: "below" as const }
    : { x, y: within(sy, r + facts, bottom - r), side: "above" as const };
}

async function openCard(sx: number, sy: number) {
  const at = match === null ? null : renderer.pick(sx, sy);
  if (match === null || at === null || match.view.inSpawnPhase()) return;
  const v = match.view;
  card = null;
  const me = match.me;
  let tile: number | undefined = v.ref(...at);
  // Water stands for the closest waterfront that isn't yours.
  if (!v.isLand(tile))
    tile = shores(v, tile, (t) => {
      const o = v.owner(t);
      return !(o.isPlayer() && o.isMe());
    })[0];
  if (tile === undefined) return;
  const owner = v.owner(tile);
  if (!(owner.isPlayer() && owner.isMe()) && me?.isAlive() === true) {
    const { attack, boat, interaction: can } = await reach(me, tile);
    const land = boat ? tile : await landing(me, v, tile);
    if (match === null) return;
    card = {
      id: owner.isPlayer() ? owner.smallID() : 0,
      tile,
      attack,
      boat: land,
      ...placeRing(sx, sy),
      truce: can?.canSendAllianceRequest ?? false,
      betray: can?.canBreakAlliance ?? false,
      gift: can?.canDonateTroops ?? false,
      giftCash: can?.canDonateGold ?? false,
    };
  }
  paint();
}

let hoverAt = 0;
/** Where the mouse is on the map, or null when it's off it. */
let mouse: { x: number; y: number } | null = null;
async function hover(sx: number, sy: number) {
  if (match === null || performance.now() - hoverAt < 60) return;
  hoverAt = performance.now();
  eyed = 0;
  const at = renderer.pick(sx, sy);
  if (at === null) {
    hovered = -1;
    tip = null;
    return;
  }
  const v = match.view;
  const tile = v.ref(...at);
  if (building !== null) {
    const tool = building;
    const unit = unitOf(tool);
    const target = v.owner(tile);
    let ok =
      target.isPlayer() &&
      !target.isMe() &&
      match.me?.isFriendly(target) === false;
    let routes: number[][] = [];
    let way: Ghost["flight"];
    let time: number | undefined;
    let dig: Ghost["dig"];
    let far = false;
    const me = match.me;
    if (tool.key === "sleepers" && ok && me !== null) {
      const way = sewer(v, tile, (t) => v.ownerID(t) === me.smallID());
      ok = way !== null && !tooFar(v, way);
      far = way !== null && !ok;
      if (way !== null && ok) {
        dig = digOf(v, way);
        time = v.config().visitTicks(way.length - 1);
      }
    }
    if (unit !== null) {
      // Picked up just now: show it at once with a guess, the worker's answer follows.
      if (ghost === null) {
        const mine = target.isPlayer() && target.isMe();
        ghost = {
          icon: tool.key,
          x: at[0],
          y: at[1],
          ok:
            tool.key === "speedboat"
              ? v.isWater(tile)
              : isPolice(tool)
                ? !mine
                : mine,
          routes,
        };
        tip = null;
      }
      const [b] =
        (await match.me?.buildables(tile, [unit]).catch(() => [])) ?? [];
      ok = b !== undefined && (b.canBuild !== false || b.canUpgrade !== false);
      routes = b?.ghostRailPaths ?? [];
      const from = b?.canBuild;
      if (isBust(unit) && typeof from === "number" && match !== null)
        way = flight(
          v,
          v.config(),
          rivalLawyers(match),
          {
            tile: from,
            lastDeparture:
              match.me
                ?.units(UnitType.MissileSilo)
                .find((u) => u.tile() === from)
                ?.lastDeparture() ?? 0,
          },
          tile,
          unit,
          v.ticks(),
        );
    }
    // Put down, swapped or off the map while the worker was thinking.
    if (building !== tool || mouse === null) return;
    if (way !== undefined && way.stop !== -1) ok = false;
    ghost = {
      icon: tool.key,
      x: at[0],
      y: at[1],
      ok,
      routes,
      flight: way,
      dig,
      time,
      far,
    };
    tip = null;
    // The words at the top say when a lawyer is in the way.
    paint();
    return;
  }
  if (steer !== null) {
    const ok = steer.water[tile] === 1;
    ghost = { icon: "speedboat", x: at[0], y: at[1], ok, routes: [] };
    tip = null;
    return;
  }
  const o = v.owner(tile);
  if (o.isPlayer() && !o.isMe()) eyed = o.smallID();
  // Measured on the screen, where icons stop growing as you zoom in.
  let near = Infinity;
  hovered = -1;
  for (const u of v.units()) {
    if (!isOwned(u)) continue;
    const [x, y] = renderer.toScreen(v.x(u.tile()) + 0.5, v.y(u.tile()) + 0.5);
    const d = Math.max(Math.abs(x - sx), Math.abs(y - sy));
    // The icon and its border, or about all of a speedboat.
    const reach =
      u.type() === UnitType.Warship ? 16 : labels.plateSize() / 2 + 3;
    if (d > reach || d >= near) continue;
    near = d;
    hovered = u.id();
    const tool = TOOLS.find((t) => unitOf(t) === u.type())!;
    tip = {
      x: sx + 16,
      y: sy + 18,
      name: nameOf(tool),
      crew: !u.owner().isMe()
        ? u.owner().displayName()
        : tool.key === "speedboat"
          ? translateText("frontz.speedboat_yours")
          : doesOf(tool),
      upgrade:
        u.owner().isMe() && tool.key !== "speedboat"
          ? upgradeOf(tool, "next")
          : undefined,
      color: css(colorFor(u.owner())),
    };
  }
  if (hovered !== -1) {
    paint();
    return;
  }
  tip =
    o.isPlayer() && !o.isMe()
      ? {
          gang: o.smallID(),
          x: sx + 16,
          y: sy + 18,
          name: o.displayName(),
          crew: `${kindOf(o)} · ${crew(o.troops())} / ${crew(v.config().maxTroops(o))} crew`,
          color: css(colorFor(o)),
        }
      : null;
  paint();
}

/** Costs known, cash in hand, and the building it takes. */
function canUse(t: Tool, me: PlayerView) {
  const cost = costs.get(t.key);
  return cost !== undefined && me.gold() >= cost && lacks(t, me) === null;
}
/** Whether the house rules leave a tool in the match. */
function allowed(t: Tool, m: Match) {
  const { config } = m.info;
  if (t.key === "sleepers")
    return config.disabledStreetMoves?.includes(t.key) !== true;
  return !m.view.config().isUnitDisabled(unitOf(t)!);
}
/** The building a tool can't do without, while you have none that works. */
function lacks(t: Tool, me: PlayerView) {
  const has = (type: UnitType) =>
    me.units(type).some((u) => !u.isUnderConstruction());
  if (isPolice(t) && !has(UnitType.MissileSilo)) return "insider";
  if (t.key === "speedboat" && !has(UnitType.Port)) return "docks";
  return null;
}

/** Everyone who'd get a raid of yours called off, open for business or not. */
const rivalLawyers = (m: Match) =>
  m.view
    .units(UnitType.SAMLauncher)
    .filter((u) => !u.owner().isMe() && m.me?.isFriendly(u.owner()) !== true);

/** Whether a way through the sewers is longer than a surprise visit goes. */
const tooFar = (v: Match["view"], way: number[]) =>
  way.length - 1 > v.config().visitRange();

/** The ground a surprise visit to a tile would take, where no lookout stands. */
function visited(v: Match["view"], tile: number): Reach {
  const o = v.owner(tile);
  const r = v.config().visitPocket(o.isPlayer() ? o.numTilesOwned() : 0);
  return {
    x: v.x(tile),
    y: v.y(tile),
    r,
    color: [255, 255, 255],
    threat: true,
  };
}

/** The circles worth seeing right now: cover under the pointer, or all of it. */
function reaches(m: Match): Reach[] {
  const v = m.view;
  const cfg = v.config();
  const out: Reach[] = [];
  const blast = (type: UnitType) => cfg.nukeMagnitudes(type).outer;
  const against = new Set(
    building !== null && isPolice(building) ? rivalLawyers(m) : [],
  );
  for (const u of v.units()) {
    const type = u.type();
    const mine = u.owner().isMe();
    const color = colorFor(u.owner());
    if (isBust(type)) {
      const t = u.targetTile();
      if (t !== undefined)
        out.push({ x: v.x(t), y: v.y(t), r: blast(type), color, threat: true });
      continue;
    }
    if (type === UnitType.Warship) {
      if (hovered === u.id() || steer?.id === u.id())
        out.push({
          x: v.x(u.tile()),
          y: v.y(u.tile()),
          r: cfg.warshipTargettingRange(),
          color,
        });
      continue;
    }
    if (type !== UnitType.DefensePost && type !== UnitType.SAMLauncher)
      continue;
    const relevant =
      renderer.survey > 0.5 ||
      hovered === u.id() ||
      labels.sought === type ||
      (building?.key === type && mine) ||
      against.has(u);
    if (!relevant) continue;
    const r =
      type === UnitType.DefensePost
        ? cfg.defensePostRange()
        : cfg.samRange(u.level());
    // One that isn't ready stops nothing yet: only its outline shows, in gray.
    const ready = !u.isUnderConstruction() && !u.isInCooldown();
    out.push({
      x: v.x(u.tile()),
      y: v.y(u.tile()),
      r,
      color: against.has(u) && !ready ? [140, 140, 140] : color,
      barred: against.has(u) && ready,
    });
  }
  for (const w of m.visits)
    if (w.stage === "coming")
      out.push({
        x: w.x,
        y: w.y,
        r: cfg.visitWarning(),
        color: NO,
        threat: true,
      });
    else out.push(visited(v, w.tile));
  if (ghost !== null && (building !== null || steer !== null)) {
    const r = {
      speedboat: cfg.warshipTargettingRange(),
      [UnitType.DefensePost as string]: cfg.defensePostRange(),
      [UnitType.SAMLauncher as string]: cfg.samRange(1),
      raid: blast(UnitType.AtomBomb),
      sweep: blast(UnitType.HydrogenBomb),
      sleepers: visited(v, v.ref(ghost.x, ghost.y)).r,
    }[building?.key ?? "speedboat"];
    if (r !== undefined)
      out.push({
        x: ghost.x,
        y: ghost.y,
        r,
        color: ghost.ok ? [255, 255, 255] : NO,
        threat: building === null || isAimed(building),
      });
  }
  return out;
}

function eyedGang(m: Match): PlayerView | null {
  const p = m.view.playerBySmallID(card?.id ?? eyed);
  return p.isPlayer() && p.isAlive() ? p : null;
}

function toggleBuild(type: Tool) {
  const me = match?.me;
  if (me === null || me === undefined || !allowed(type, match!)) return;
  const usable = canUse(type, me);
  asked = usable || asked === type ? null : type;
  // On a phone one description shows at a time, so the other tool is put down.
  if (usable) building = building === type ? null : type;
  else if (touch.matches) building = null;
  else return;
  ghost = steer = null;
  paint();
  // The mouse may well be still, so don't wait for it to move.
  if (mouse !== null) {
    hoverAt = 0;
    void hover(mouse.x, mouse.y);
  }
}

// ── Input ────────────────────────────────────────────────────────────────

// Safari pinches the page whatever the viewport says.
addEventListener(
  "touchmove",
  (e) => {
    if (e.touches.length > 1 && e.cancelable) e.preventDefault();
  },
  { passive: false },
);
// Keeps a drag from the edge of the map from going back a page.
input.addEventListener("touchstart", (e) => e.preventDefault(), {
  passive: false,
});

const pointers = new Map<number, { x: number; y: number }>();
let travelled = 0;
let holdTimer: ReturnType<typeof setTimeout> | undefined;
/** The finger that opened the ring, still down, and where it came down. */
let swipe: { id: number; x: number; y: number } | null = null;

/** The ring's button under that finger, lit up: letting go there presses it. */
function aim(s: { x: number; y: number }, e: PointerEvent) {
  let on =
    document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLButtonElement>(".card button:enabled") ?? null;
  // By the edge the ring opens off to the side, maybe with a slice right under
  // a finger that hasn't chosen anything yet.
  if (
    on?.matches(".slice") &&
    Math.hypot(e.clientX - s.x, e.clientY - s.y) < slack(e)
  )
    on = null;
  for (const b of ui.querySelectorAll(".card button"))
    b.classList.toggle("over", b === on);
  return on;
}

function zoom(sx: number, sy: number, by: number) {
  const [x, y] = renderer.toWorld(sx, sy);
  renderer.cam.scale *= by;
  renderer.clampCam();
  const [nx, ny] = renderer.toWorld(sx, sy);
  renderer.cam.x += x - nx;
  renderer.cam.y += y - ny;
  glide = null;
}

input.addEventListener("pointerdown", (e) => {
  // The first finger down. A phone may never say that an earlier one lifted,
  // and with that one still counted every tap would be half a pinch.
  if (e.isPrimary) {
    pointers.clear();
    swipe = null;
  }
  input.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  travelled = pointers.size > 1 ? 99 : 0;
  asked = null;
  clearTimeout(holdTimer);
  if (e.pointerType === "touch" && pointers.size === 1) {
    holdTimer = setTimeout(() => {
      travelled = 99;
      const s = { id: e.pointerId, x: e.clientX, y: e.clientY };
      swipe = s;
      // No ring here, on your own turf say: the finger moves the map again.
      void openCard(s.x, s.y).finally(() => {
        if (card === null && swipe === s) swipe = null;
      });
    }, 450);
  }
});
/** How far a press may wander and still be a tap. Fingers wander more. */
const slack = (e: PointerEvent) => (e.pointerType === "touch" ? 12 : 5);
input.addEventListener("pointermove", (e) => {
  mouse = { x: e.clientX, y: e.clientY };
  const p = pointers.get(e.pointerId);
  if (p === undefined) {
    void hover(e.clientX, e.clientY);
    return;
  }
  if (swipe !== null) {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (e.pointerId === swipe.id) aim(swipe, e);
    return;
  }
  const dx = e.clientX - p.x;
  const dy = e.clientY - p.y;
  const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
  if (other !== undefined) {
    const before = Math.hypot(p.x - other.x, p.y - other.y);
    const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
    if (before > 0)
      zoom(
        (e.clientX + other.x) / 2,
        (e.clientY + other.y) / 2,
        after / before,
      );
  }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  travelled += Math.hypot(dx, dy);
  if (travelled < slack(e)) return;
  eyed = 0;
  clearTimeout(holdTimer);
  tip = null;
  glide = null;
  if (card !== null) {
    card = null;
    paint();
  }
  renderer.cam.x -= dx / renderer.cam.scale / pointers.size;
  renderer.cam.y -= dy / renderer.cam.scale / pointers.size;
});
/** Clicks and taps in this match, for the card at the end. Drags don't count. */
let clicks = 0;
let press: PointerEvent | null = null;
addEventListener("pointerdown", (e) => (press = e), true);
addEventListener(
  "pointerup",
  (e) => {
    if (
      match?.result === null &&
      press?.pointerId === e.pointerId &&
      Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) <
        slack(e)
    )
      clicks++;
    press = null;
  },
  true,
);
const release = (e: PointerEvent) => {
  clearTimeout(holdTimer);
  const tapped =
    pointers.delete(e.pointerId) &&
    travelled < slack(e) &&
    e.type === "pointerup";
  if (tapped && e.button === 0) act(e.clientX, e.clientY).catch(console.error);
  if (swipe?.id !== e.pointerId) return;
  const on = aim(swipe, e);
  swipe = null;
  if (e.type === "pointerup") on?.click();
  else on?.classList.remove("over");
};
input.addEventListener("pointerup", release);
input.addEventListener("pointercancel", release);
input.addEventListener("pointerleave", () => {
  mouse = null;
  eyed = 0;
  tip = null;
  ghost = null;
});
input.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  // The press that asked for the ring is no drag, and its end may never come.
  for (const id of pointers.keys())
    if (input.hasPointerCapture(id)) input.releasePointerCapture(id);
  pointers.clear();
  void openCard(e.clientX, e.clientY);
});
input.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    if (e.shiftKey && match !== null) {
      // Shift turns the wheel sideways on a Mac.
      setRatio(ratio - Math.sign(e.deltaY || e.deltaX) * 0.05);
      return;
    }
    zoom(
      e.clientX,
      e.clientY,
      Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)),
    );
  },
  { passive: false },
);

function setRatio(to: number) {
  ratio = Math.min(1, Math.max(0.01, to));
  if (ratio >= LESSON_SHARE) course?.did("share");
  paint();
}

/** Back to your own turf. */
function goHome() {
  const at = match?.me?.nameLocation();
  if (at !== undefined)
    glide = { x: at.x, y: at.y, scale: Math.max(5, renderer.minScale()) };
}

function togglePause() {
  feature("pause");
  if (match !== null) match.paused = !match.paused;
  paint();
}

const SPEEDS = [0.5, 1, 2, 4];
/** The host runs the clock for everyone. */
const leads = (m: Match) => m.shared?.host !== false;

function setSpeed(to: number | undefined) {
  if (match === null || to === undefined || !leads(match)) return;
  feature("speed");
  match.speed = to;
  paint();
}

const slower = () =>
  setSpeed([...SPEEDS].reverse().find((s) => s < match!.speed));
const faster = () => setSpeed(SPEEDS.find((s) => s > match!.speed));

function toggleTerrain() {
  feature("terrain view");
  surveyOn = !surveyOn;
  paint();
}

const held = new Set<string>();
addEventListener("keydown", (e) => {
  if (match === null || e.metaKey || e.ctrlKey || e.altKey) return;
  // An open list or the sound panel has its own use for the keys.
  if ((e.target as Element).closest("select, .mix, dialog") !== null) return;
  held.add(e.code);
  if (!e.repeat) {
    if (e.code === "KeyP") togglePause();
    if (e.code === "KeyT") toggleTerrain();
    if (e.code === "KeyU") setStyle(!pick.urlas);
    if (e.code === "KeyR") document.getElementById("taunts")?.togglePopover();
    if (e.code === "KeyV") slower();
    if (e.code === "KeyF") faster();
  }
  if (e.code === "KeyC") goHome();
  if (e.code === "Minus") setRatio(ratio - 0.05);
  if (e.code === "Equal") setRatio(ratio + 0.05);
  const tool = TOOLS.find((t) => e.key === String(keyOf(t)));
  if (tool !== undefined) toggleBuild(tool);
  else if (e.key === "Escape") {
    building = asked = ghost = steer = card = null;
    paint();
  } else if (e.code === "Space" && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault();
    surveying = true;
    feature("terrain view");
    paint();
  }
});
/** These work everywhere, but not where one is typing or choosing. */
const ANYWHERE: Record<string, () => void> = {
  KeyM: toggleSound,
  KeyN: switchDay,
  KeyH: readGuide,
};
addEventListener("keydown", (e) => {
  const act = ANYWHERE[e.code];
  if (act === undefined || e.repeat || e.metaKey || e.ctrlKey || e.altKey)
    return;
  const typing =
    "select, dialog:not(.end), input:not([type=range], [type=checkbox])";
  if ((e.target as Element).closest(typing) === null) act();
});
const letGo = () => {
  if (!surveying) return;
  surveying = false;
  paint();
};
addEventListener("keyup", (e) => {
  held.delete(e.code);
  if (e.code === "Space") letGo();
});
addEventListener("blur", () => {
  held.clear();
  letGo();
});

// ── Interface ────────────────────────────────────────────────────────────

function toggleSound() {
  feature("mute");
  sound.toggleMuted();
  paint();
}

const iconButton = (
  label: string,
  icon: Glyph,
  click: () => void,
  key?: string,
  /** For a switch: whether it is on. */
  pressed?: boolean,
  more = "",
  about?: string,
) =>
  html`<button
    type="button"
    class="icon ${more}"
    aria-pressed=${pressed ?? nothing}
    data-tip=${label}
    data-about=${about ?? nothing}
    data-keys=${key ?? nothing}
    aria-label=${label}
    @click=${click}
  >
    ${glyph(icon)}<span>${label}</span>
  </button>`;

/** Opens the sound panel. Its icon tells whether sound is on. */
const soundButton = () => {
  const label = translateText("frontz.sound");
  return html`<button
    type="button"
    class="icon"
    data-tip=${label}
    data-about=${translateText("frontz.sound_does")}
    data-keys="M"
    aria-label=${label}
    popovertarget="mix"
  >
    ${glyph(sound.isMuted() ? "muted" : "sound")}
  </button>`;
};

/** Which station it is, and why it is quiet if it is. */
const radioLine = () => {
  const name = sound.station()?.name ?? "";
  if (sound.radio.error !== null)
    return translateText("frontz.sound_radio_off_air", { name });
  return sound.isTuning()
    ? translateText("frontz.sound_radio_loading", { name })
    : name;
};
for (const type of ["play", "waiting", "playing", "error", "emptied"])
  sound.radio.addEventListener(type, () => paint());

const SOUNDS = ["game", "traffic", "birds", "radio"] as const;

/** Lets the player hear what they just set. */
function sample(what: sound.Ambience) {
  if (what === "birds") sound.sing();
  if (what === "game") sound.play("attack");
}

/** How much of the game, traffic, birdsong and radio there is. Halfway is as the game was made, without radio. Muted, there is only the way back. */
const soundPanel = () =>
  html`<section
    id="mix"
    class="mix"
    popover
    aria-label=${translateText("frontz.sound")}
  >
    <button
      type="button"
      class=${sound.isMuted() ? "primary" : "secondary"}
      aria-keyshortcuts="M"
      @click=${toggleSound}
    >
      ${translateText(
        sound.isMuted() ? "frontz.sound_unmute" : "frontz.sound_mute",
      )}<kbd aria-hidden="true">M</kbd>
    </button>
    ${(sound.isMuted() ? [] : SOUNDS).map((what) => {
      const share = Math.round(sound.mixOf(what) * 50);
      const name = translateText(
        `frontz.sound_${what === "birds" && !isDay() ? "owls" : what}`,
      );
      return html`<div>
        <label>
          <input
            type="checkbox"
            role="switch"
            .checked=${sound.isOn(what)}
            @change=${(e: Event) => {
              const on = (e.target as HTMLInputElement).checked;
              if (what === "radio" && on) feature("radio");
              sound.setOn(what, on);
              sample(what);
              paint();
            }}
          />${name}
        </label>
        ${
          sound.isOn(what)
            ? html`<b class="num">${share}%</b>
                <input
                  type="range"
                  min="0"
                  max="100"
                  aria-label=${name}
                  .value=${String(share)}
                  style="--v:${share}%"
                  @input=${(e: InputEvent) => {
                    const to = Number((e.target as HTMLInputElement).value);
                    sound.setMix(what, to / 50);
                    paint();
                  }}
                  @change=${() => sample(what)}
                />`
            : ""
        }
        ${what === "radio" && sound.isOn(what) ? html`<small role="status">${radioLine()}</small>` : ""}
      </div>`;
    })}
  </section>`;

/** Colours the map again, after the light changed. */
function recolor(m: Match) {
  for (const [id, c] of colors) renderer.setColor(id, c);
  // Under a match that lost its map there is nothing to colour yet.
  if (shown !== null)
    renderer.setOwners(m.view.frameData().tileState as Uint16Array);
}

/** Goes over to the other light, map and all. */
function switchDay() {
  feature("switch day and night");
  toggleDay();
  sound.setLight();
  if (match !== null) {
    recolor(match);
  } else if (preview !== null) {
    renderer.setColor(1, COLORS[pick.color]);
    renderer.setOwners(preview);
  }
  paint();
}

/** Shows the light it switches to: a sun by night, a moon by day. */
const dayButton = () =>
  iconButton(
    translateText(isDay() ? "frontz.night_mode" : "frontz.day_mode"),
    isDay() ? "moon" : "sun",
    switchDay,
    "N",
  );

/** A lobby has its own link, which brings friends to its city. */
const shareButton = () =>
  lobby !== null || linkInHash() !== undefined
    ? nothing
    : iconButton(
        copied
          ? translateText("frontz.lobby_copied")
          : translateText("frontz.menu_share", { city: pick.city.name }),
        copied ? "check" : "share",
        () => void shareCity(),
      );

/** The match stood still for a dialog, and goes on when it closes. */
let waiting = false;
function holdOn() {
  // With friends the clock is everyone's.
  if (match !== null && match.shared === undefined && !match.paused)
    waiting = match.paused = true;
  held.clear();
}
function goOn() {
  if (waiting && match !== null) match.paused = false;
  waiting = false;
  if (match !== null) input.focus();
  paint();
}

function readGuide() {
  feature("guide");
  holdOn();
  openGuide();
}

/** Leaves the match, once the player is sure. A decided one has nothing to lose. */
function askLeave() {
  if (match === null) return;
  if (match.result !== null) return leave();
  const ask = document.querySelector<HTMLDialogElement>("#leaving")!;
  holdOn();
  // Escape would leave the last answer in it.
  ask.returnValue = "";
  ask.showModal();
}

/** Leaves a match to go on with later. It stays paused, and stays if it can't be saved. */
async function saveAndLeave(m: Match) {
  const done = await keep();
  if (match !== m) return;
  if (done) {
    log?.end("saved");
    leave();
  } else m.note("save", translateText("frontz.leave_unsaved"), "bad");
  goOn();
}

const leaveDialog = (m: Match) =>
  html`<dialog
    id="leaving"
    class="notice"
    aria-labelledby="leaving-title"
    aria-describedby="leaving-text"
    @close=${(e: Event) => {
      const answer = (e.target as HTMLDialogElement).returnValue;
      if (answer === "save") return void saveAndLeave(m);
      goOn();
      if (answer === "leave") {
        forget();
        leave();
      }
    }}
  >
    <h2 id="leaving-title">${translateText("frontz.leave_sure")}</h2>
    <p id="leaving-text">
      ${translateText(m.shared !== undefined ? "frontz.leave_friends" : savable(m) ? "frontz.leave_or_save" : "frontz.leave_alone")}
    </p>
    <form method="dialog">
      <button class="secondary" value="leave">
        ${translateText("frontz.leave_yes")}
      </button>
      ${
        savable(m)
          ? html`<button class="secondary" value="save">
              ${translateText("frontz.leave_save")}
            </button>`
          : nothing
      }
      <button class="primary" autofocus>
        ${translateText("frontz.leave_no")}
      </button>
    </form>
  </dialog>`;

/** What share of the city wins: in this match, or the one that's being set up. */
const goalNow = () =>
  match?.view.config().percentageTilesOwnedToWin(0) ??
  (lobby?.rules ?? pick.rules).goal;

/** How to play, with what every tool does in the picked style's words. */
const guideDialog = () => {
  const item = (t: Tool) => ({
    icon: drawingOf(t.key),
    name: nameOf(t),
    price: translateText("frontz.guide_price", {
      cash: cash(PRICES[t.key]).replace(".00", ""),
    }),
    does: doesOf(t),
    more: translateText(`frontz.guide_tool_${t.text}`, { crew: crew(250_000) }),
    upgrade: isAimed(t) ? undefined : upgradeOf(t, "each"),
  });
  return guide({
    buildings: TOOLS.slice(0, AIMED).map(item),
    moves: TOOLS.slice(AIMED).map(item),
    goal: goalNow(),
    touch: touch.matches,
    closed: goOn,
    learn: canLearn() ? learn : undefined,
  });
};

// A click beside a dialog closes it, as it does a popover. Safari has no
// closedby="any" to do this. A dialog's own padding counts as the dialog too.
ui.addEventListener("click", (e) => {
  if (!(e.target instanceof HTMLDialogElement)) return;
  const box = e.target.getBoundingClientRect();
  if (
    e.clientX < box.left ||
    e.clientX > box.right ||
    e.clientY < box.top ||
    e.clientY > box.bottom
  )
    e.target.close();
});

// Every control ticks softly as the mouse comes onto it, but not mid-drag.
ui.addEventListener("pointerover", (e) => {
  if (e.pointerType === "touch" || e.buttons !== 0) return;
  const at = (e.target as Element).closest("button, a, input, select");
  // From one part of a button to another is no news.
  if (at === null || at.matches(":disabled")) return;
  if (!at.contains(e.relatedTarget as Node | null)) sound.play("hover");
});

// Every control in the interface answers with the same small click.
ui.addEventListener("click", (e) => {
  if ((e.target as Element).closest("button, input") !== null)
    sound.play("click");
  // A clicked button would keep Space for itself; the map needs it back.
  // A list that just opened keeps the focus, or it would close again.
  if (
    match !== null &&
    e.detail > 0 &&
    !(e.target instanceof HTMLSelectElement)
  )
    input.focus();
});

// ── Test states (dev only) ───────────────────────────────────────────────

// Open ?state=<a key of SCENARIOS, or saved>. frontz.jump("save") in the console
// keeps the running moment for ?state=saved.
let lab: typeof import("./stage") | null = null;

/** Keeps the state in the address, so a reload comes back to it. */
function remember(state: string | null) {
  const url = new URL(location.href);
  if (state === null) url.searchParams.delete("state");
  else url.searchParams.set("state", state);
  history.replaceState(null, "", url);
}

async function jump(state: string) {
  if (lab === null || starting) return;
  const { load, save, SCENARIOS, stage } = lab;
  if (state === "save") {
    if (match === null) return;
    await save(match, pick.city.key);
    match?.note("save", "Saved this moment", "good");
    paint();
    return;
  }
  let staged: Staged | null = null;
  if (state === "saved") {
    const found = await load();
    if (found === null) return;
    staged = found.staged;
    pick.city = CITIES.find((c) => c.key === found.city) ?? pick.city;
  } else if (SCENARIOS[state] === undefined) return;
  if (match !== null) leave();
  remember(state);
  await begin((info) =>
    staged === null ? stage(state, info) : Promise.resolve(staged),
  );
}

function pickCity(c: CityDef) {
  // In a lobby the host picks.
  if (lobby?.host === false) return;
  goTo(c);
  remindMe();
}

/** The city whose pitch is fading out. The next one's waits until it has. */
let leaving: CityDef | null = null;

function goTo(c: CityDef) {
  if (c === pick.city) return;
  if (leaving === null && !calm) {
    leaving = pick.city;
    // A little longer than .away takes in style.css, so it's fully gone.
    setTimeout(() => {
      leaving = null;
      paint();
    }, 320);
  }
  // The address led to another city, and a reload would go back there.
  if (cityInHash() !== undefined && cityInHash() !== c)
    history.replaceState(null, "", location.pathname + location.search);
  pick.city = c;
  problem = "";
  paint();
  showCity(c).catch((e: Error) => {
    problem = e.message;
    paint();
  });
}

const choices = <T>(
  name: string,
  legend: string,
  options: readonly T[],
  chosen: T,
  text: (o: T) => unknown,
  choose: (o: T) => void,
) =>
  html`<fieldset class=${name}>
    <legend>${legend}</legend>
    ${options.map(
      (o) =>
        html`<label>
          <input
            type="radio"
            name=${name}
            .checked=${o === chosen}
            @change=${() => choose(o)}
          />${text(o)}
        </label>`,
    )}
  </fieldset>`;

/** Who you play as: out of the way until asked for. */
const gangSheet = () =>
  html`<section class="sheet" id="gang" popover aria-labelledby="gang-title">
    <h2 id="gang-title">${translateText("frontz.menu_settings")}</h2>
    <label class="name">
      <span>${translateText("frontz.menu_name")}</span>
      <input
        type="text"
        maxlength="20"
        .value=${pick.name}
        autocomplete="off"
        spellcheck="false"
        @input=${(e: InputEvent) => {
          pick.name = (e.target as HTMLInputElement).value;
          paint();
        }}
        @change=${() => {
          // Left empty, it shows who you are then.
          pick.name = myName();
          paint();
        }}
      />
    </label>
    ${choices(
      "colors",
      translateText("frontz.menu_colour"),
      COLORS,
      COLORS[pick.color],
      (c) =>
        html`<i style="--c:${css(c)}"></i
          ><span
            >${c === COLORS[0] && isDay() ? "Black" : COLOR_NAMES[COLORS.indexOf(c)]}</span
          >`,
      (c) => {
        pick.color = COLORS.indexOf(c);
        renderer.setColor(1, c);
        // The streets glow in it too, from a map made when tiles change.
        if (preview !== null) renderer.setOwners(preview);
        paint();
      },
    )}
    ${choices(
      "style",
      translateText("frontz.style"),
      [false, true],
      pick.urlas,
      (urlas) =>
        translateText(urlas ? "frontz.style_urlas" : "frontz.style_street"),
      setStyle,
    )}
    ${choices(
      "tutor",
      translateText("frontz.tutor"),
      [true, false],
      pick.tutor,
      (on) => translateText(on ? "frontz.tutor_on" : "frontz.tutor_off"),
      (on) => {
        pick.tutor = on;
        paint();
      },
    )}
    <p>${translateText("frontz.tutor_does")}</p>
    ${
      lobby === null
        ? html`<div class="head">
              <h3>${translateText("frontz.rules")}</h3>
              ${resetButton()}
            </div>
            ${rulesFields()}`
        : nothing
    }
    <p>${translateText("frontz.menu_about")}</p>
    ${doneButton("gang")}
  </section>`;

/** Host: whether it's safe to send the link, as friends need the same version. */
const versionNote = () =>
  html`<p class="version" role="status">
    ${
      latest === undefined
        ? nothing
        : latest
          ? translateText("frontz.lobby_latest")
          : html`${translateText("frontz.lobby_stale")}
              <button type="button" @click=${() => location.reload()}>
                ${translateText("frontz.menu_reload")}
              </button>`
    }
  </p>`;

/** In a mode with sides, a player wears their side's colour. */
const seatColor = (s: Seat) =>
  lobby!.mode === "city"
    ? SIDE_COLORS.Humans
    : MODES[lobby!.mode] > 0
      ? SIDE_COLORS[SIDES[s.side]]
      : PALETTE[s.color];

/** Who fights whom: the host picks, the others read it. */
const modeSelect = () => {
  const { mode, host } = lobby!;
  const does =
    mode === "city"
      ? "mode_city_does"
      : MODES[mode] > 0
        ? "mode_sides_does"
        : null;
  return html`<h4>${translateText("frontz.mode")}</h4>
    <div class="mode">
      ${
        host
          ? html`<select
              name="mode"
              aria-label=${translateText("frontz.mode")}
              @change=${(e: Event) => {
                pick.mode = (e.target as HTMLSelectElement).value as Mode;
                // The lobby hears of it in there.
                paint();
              }}
            >
              ${(Object.keys(MODES) as Mode[]).map(
                (k) =>
                  html`<option value=${k} ?selected=${k === mode}>
                    ${translateText(`frontz.mode_${k}`)}
                  </option>`,
              )}
            </select>`
          : html`<b>${translateText(`frontz.mode_${mode}`)}</b>`
      }
      ${does === null ? nothing : html`<p>${translateText(`frontz.${does}`)}</p>`}
    </div>`;
};

const cashRule = (n: number) => cash(n).replace(".00", "");

/** What the house rules change, in a line. */
const rulesText = ({ minutes, cash, banned, tribes, goal }: Rules) =>
  [
    goal !== STANDARD.goal && translateText("frontz.info_goal_is", { goal }),
    tribes !== STANDARD.tribes &&
      translateText("frontz.rules_tribes_n", { n: tribes }),
    minutes > 0 && translateText("frontz.rules_minutes", { n: minutes }),
    cash > 0 &&
      translateText("frontz.rules_cash_from", { cash: cashRule(cash) }),
    banned.length > 0 &&
      translateText("frontz.rules_banned", {
        moves: TOOLS.filter((t) => (banned as string[]).includes(t.key))
          .map(nameOf)
          .join(", "),
      }),
  ]
    .filter(Boolean)
    .join(" · ") || translateText("frontz.rules_standard");

/**
 * What this match is, for data-facts. From the match: a saved one can differ
 * from the picks. House rules are only there where they change something.
 */
function matchFacts(m: Match) {
  const { config } = m.info;
  const mode = (Object.keys(MODES) as Mode[]).find((k) =>
    k === "city"
      ? config.playerTeams === HumansVsNations
      : MODES[k] === (config.playerTeams ?? 0),
  );
  const minutes = config.maxTimerValue ?? 0;
  const start = config.startingGold ?? 0;
  const banned = TOOLS.filter(
    (t) => (MOVES as readonly string[]).includes(t.key) && !allowed(t, m),
  );
  const facts: [string, string | undefined][] = [
    ["info_city", pick.city.name],
    [
      "info_mode",
      m.shared && mode ? translateText(`frontz.mode_${mode}`) : undefined,
    ],
    ["menu_level", LEVELS.find(([l]) => l === config.difficulty)?.[1]],
    [
      "info_goal",
      translateText("frontz.info_goal_is", {
        goal: m.view.config().percentageTilesOwnedToWin(0),
      }),
    ],
    [
      "rules_length",
      minutes > 0
        ? translateText("frontz.rules_minutes", { n: minutes })
        : translateText("frontz.rules_no_limit"),
    ],
    ["rules_cash", start > 0 ? cashRule(start) : undefined],
    [
      "rules_tribes",
      config.bots !== STANDARD.tribes ? `${config.bots}` : undefined,
    ],
    ["info_banned", banned.map(nameOf).join(", ") || undefined],
  ];
  return facts
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${translateText(`frontz.${key}`)}\t${value}`)
    .join("\n");
}

/** The rivals and house rules: the host changes them, the others read them. */
const rulesLine = () => {
  const { level, rules } = lobby!;
  const changed = rulesText(rules);
  const words = [
    translateText("frontz.rules_rivals", { level: LEVELS[level]?.[1] ?? "" }),
    ...(changed === translateText("frontz.rules_standard") ? [] : [changed]),
  ].join(" · ");
  return html`<h4 id="rules-label">${translateText("frontz.rules")}</h4>
    ${
      lobby!.host
        ? html`<button
            type="button"
            class="rules"
            popovertarget="rules"
            aria-describedby="rules-label"
          >
            ${words} ${glyph("right")}
          </button>`
        : html`<p class="rules">${words}</p>`
    }`;
};

const setRules = (change: Partial<Rules>) => {
  pick.rules = { ...pick.rules, ...change };
  paint();
};

/** Puts all that stands under "House rules" back, the rivals too. */
const resetButton = () =>
  html`<button
    type="button"
    class="reset"
    aria-label=${translateText("frontz.rules_reset_does")}
    ?disabled=${
      pick.level === FAIR &&
      rulesText(pick.rules) === translateText("frontz.rules_standard")
    }
    @click=${() => {
      pick.level = FAIR;
      setRules(STANDARD);
      // A button says nothing of a change.
      remindMe();
    }}
  >
    ${translateText("frontz.rules_reset")}
  </button>`;

const doneButton = (sheet: string) =>
  html`<button
    type="button"
    class="primary"
    popovertarget=${sheet}
    popovertargetaction="hide"
  >
    ${translateText("frontz.menu_done")}
  </button>`;

/** A slider that moves by stop, as the stops can lie unevenly. */
const slider = (
  name: string,
  label: string,
  stops: readonly number[],
  chosen: number,
  text: (n: number) => string,
  choose: (n: number) => void,
) => {
  const last = stops.length - 1;
  const at = Math.max(0, stops.indexOf(chosen));
  return html`<label class="stops ${name}">
    <span>${label}</span>
    <b class="num">${text(chosen)}</b>
    <input
      type="range"
      min="0"
      max=${last}
      .value=${String(at)}
      style="--v:${(at / last) * 100}%"
      aria-label=${label}
      aria-valuetext=${text(chosen)}
      @input=${(e: InputEvent) =>
        choose(stops[Number((e.target as HTMLInputElement).value)])}
    />
  </label>`;
};

const rulesFields = () => html`
  ${choices(
    "levels",
    translateText("frontz.menu_level"),
    LEVELS,
    LEVELS[pick.level],
    ([, name]) => name,
    (l) => {
      pick.level = LEVELS.indexOf(l);
      paint();
    },
  )}
  ${slider(
    "tribes",
    translateText("frontz.rules_tribes"),
    TRIBES,
    pick.rules.tribes,
    String,
    (tribes) => setRules({ tribes }),
  )}
  <p>${translateText("frontz.rules_tribes_does")}</p>
  ${slider(
    "threshold",
    translateText("frontz.rules_goal"),
    GOALS,
    pick.rules.goal,
    (n) => `${n}%`,
    (goal) => setRules({ goal }),
  )}
  ${choices(
    "minutes",
    translateText("frontz.rules_length"),
    MINUTES,
    pick.rules.minutes,
    (n) =>
      n === 0
        ? translateText("frontz.rules_no_limit")
        : translateText("frontz.rules_minutes", { n }),
    (minutes) => setRules({ minutes }),
  )}
  <p>${translateText("frontz.rules_length_does", { goal: pick.rules.goal })}</p>
  ${choices(
    "cash",
    translateText("frontz.rules_cash"),
    CASH,
    pick.rules.cash,
    cashRule,
    (cash) => setRules({ cash }),
  )}
  <fieldset class="moves">
    <legend>${translateText("frontz.rules_moves")}</legend>
    ${MOVES.map(
      (move) =>
        html`<label>
          <input
            type="checkbox"
            .checked=${!pick.rules.banned.includes(move)}
            @change=${(e: Event) => {
              const others = pick.rules.banned.filter((b) => b !== move);
              const on = (e.target as HTMLInputElement).checked;
              setRules({ banned: on ? others : [...others, move] });
            }}
          />${nameOf(TOOLS.find((t) => t.key === move)!)}
        </label>`,
    )}
  </fieldset>
  <p>${translateText("frontz.rules_moves_does")}</p>
`;

/** The host's, from the lobby. Alone they are among the settings. */
const rulesSheet = () =>
  html`<section class="sheet" id="rules" popover aria-labelledby="rules-title">
    <div class="head">
      <h2 id="rules-title">${translateText("frontz.rules")}</h2>
      ${resetButton()}
    </div>
    ${rulesFields()} ${doneButton("rules")}
  </section>`;

/** What it means to host or to join. */
const aboutSheet = () =>
  html`<section class="sheet" id="about" popover aria-labelledby="about-title">
    <h2 id="about-title">${translateText("frontz.lobby_how")}</h2>
    ${[lobby!.host ? "you_host" : "they_host", "leaves", "back", "address"].map(
      (part) =>
        html`<h3>${translateText(`frontz.lobby_how_${part}`)}</h3>
          <p>
            ${translateText(`frontz.lobby_how_${part}_does`, { max: MAX_PLAYERS })}
          </p>`,
    )}
    ${doneButton("about")}
  </section>`;

/** The invite, for a phone's camera. Always black on white, or some can't read it. */
const qrSheet = () => {
  const link = inviteLink();
  return html`<section class="sheet" id="qr" popover aria-labelledby="qr-title">
    <h2 id="qr-title">${translateText("frontz.qr_title")}</h2>
    ${guard([link], () => {
      const { size, data } = encode(link, { border: 4 });
      const d = data
        .flatMap((row, y) =>
          row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : "")),
        )
        .join("");
      return html`<svg
        class="qr"
        viewBox="0 0 ${size} ${size}"
        role="img"
        aria-label=${translateText("frontz.qr_alt")}
      >
        ${svg`<path d=${d} />`}
      </svg>`;
    })}
    <p>${translateText("frontz.qr_does")}</p>
    ${doneButton("qr")}
  </section>`;
};

/** Host: takes a player out of the lobby. */
const kickButton = (s: Seat) => {
  if (!lobby!.host || s.peer === lobby!.me) return nothing;
  const label = translateText("frontz.lobby_kick", { name: s.name });
  return html`<button
    type="button"
    class="kick"
    data-tip=${label}
    aria-label=${label}
    @click=${() => {
      if (confirm(translateText("frontz.lobby_kick_sure", { name: s.name })))
        lobby?.kick(s.peer);
    }}
  >
    ${glyph("x")}
  </button>`;
};

/** How good the connection to a player is, as bars. The number is in the tip. */
const pingBars = (s: Seat) => {
  const ms = lobby!.pingOf(s.peer);
  if (ms === undefined) return nothing;
  const bars = ms < 100 ? 3 : ms < 250 ? 2 : 1;
  const label = translateText("frontz.lobby_ping", { ms });
  return html`<span
    class="ping"
    role="img"
    data-bars=${bars}
    data-tip=${label}
    aria-label=${label}
  >
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      ${[1, 2, 3].map(
        (n) =>
          svg`<rect x=${n * 5 - 4} y=${14 - n * 4} width="4" height=${n * 4} opacity=${n > bars ? 0.25 : 1} />`,
      )}
    </svg>
  </span>`;
};

/** The side a player is on. A click moves them to the next one. */
const sideButton = (s: Seat) =>
  MODES[lobby!.mode] === 0
    ? nothing
    : html`<button
        type="button"
        class="side"
        data-tip=${translateText("frontz.side_change", { name: s.name })}
        ?disabled=${!lobby!.host && s.peer !== lobby!.me}
        @click=${() => lobby!.takeSide(s.peer, (s.side + 1) % MODES[lobby!.mode])}
      >
        ${sideName(SIDES[s.side])}
      </button>`;

/** You on the left, looking for the host on the right. */
const reaching = () =>
  html`<div
    class="reaching"
    style="--c:${css(PALETTE[pick.color])}"
    aria-hidden="true"
  >
    <i></i><s></s><i></i>
  </div>`;

/** What went wrong, or is about to. */
const problemText = () =>
  problem === ""
    ? nothing
    : html`<p class="problem" role="alert">${problem}</p>`;

/** For ref(): opens a dialog as it comes onto the page. */
const openModal = (el?: Element) => {
  // Lit has it before the page does.
  if (el instanceof HTMLDialogElement)
    queueMicrotask(() => {
      if (el.isConnected && !el.open) el.showModal();
    });
};

/** The same without a lobby: a dialog over the menu. */
const notice = () =>
  problem === "" || lobby !== null
    ? nothing
    : html`<dialog
        class="notice"
        aria-labelledby="notice-text"
        ${ref(openModal)}
        @close=${quitLobby}
      >
        <p id="notice-text">${problem}</p>
        <form method="dialog">
          <button class="primary">${translateText("frontz.dismiss")}</button>
        </form>
      </dialog>`;

/** The open lobby: who's in it, and the link that lets more in. */
const lobbyList = () =>
  lobby === null
    ? nothing
    : html`<section class="lobby">
        <h3 class=${lobby.seats.length > 0 && !lobby.lost ? "live" : ""}>
          ${
            lobby.seats.length > 0 && !lobby.lost
              ? translateText("frontz.lobby_title")
              : translateText("frontz.lobby_connecting")
          }
          <button
            type="button"
            class="info"
            popovertarget="about"
            data-tip=${translateText("frontz.lobby_how")}
            aria-label=${translateText("frontz.lobby_how")}
          >
            ${glyph("help")}
          </button>
        </h3>
        <button type="button" class="quit" @click=${askToQuit}>
          ${translateText("frontz.lobby_leave")}
        </button>
        <div>
          ${
            lobby.seats.length > 0
              ? html`<h4>
                  ${translateText("frontz.lobby_players")}
                  <span
                    >${translateText("frontz.lobby_count", {
                      n: lobby.seats.length,
                      max: MAX_PLAYERS,
                    })}</span
                  >
                </h4>`
              : nothing
          }
          <ul>
            ${repeat(
              lobby.seats,
              (s) => s.peer,
              (s, i) =>
                html`<li>
                  ${
                    s.peer === lobby!.me
                      ? setting(
                          "name",
                          translateText("frontz.menu_gang"),
                          s.name,
                          html`<i style="--c:${css(seatColor(s))}"></i>`,
                        )
                      : html`<i style="--c:${css(seatColor(s))}"></i>
                          <b>${s.name}</b>`
                  }
                  ${
                    s.ready && s.peer !== lobby!.hostPeer
                      ? html`<span
                          class="ready"
                          role="img"
                          data-tip=${translateText("frontz.lobby_ready")}
                          aria-label=${translateText("frontz.lobby_ready")}
                          >${glyph("check")}</span
                        >`
                      : nothing
                  }
                  ${
                    s.wins > 0
                      ? html`<em
                          >${translateText("frontz.lobby_wins", { n: s.wins })}</em
                        >`
                      : nothing
                  }
                  ${sideButton(s)}
                  <span
                    >${
                      s.peer === lobby!.me
                        ? translateText("frontz.lobby_you")
                        : i === 0
                          ? translateText("frontz.lobby_host")
                          : nothing
                    }</span
                  >
                  ${pingBars(s)} ${kickButton(s)}
                </li>`,
            )}
          </ul>
          ${lobby.seats.length === 0 || lobby.lost ? reaching() : nothing}
          ${problemText()}
        </div>
        ${
          lobby.seats.length > 0
            ? html`<div>
                ${modeSelect()}${rulesLine()}
                ${lobby.host ? versionNote() : nothing}
                ${
                  lobby.host
                    ? html`<h4>${translateText("frontz.lobby_invite")}</h4>
                        <div class="invites">
                          <button
                            type="button"
                            class="primary"
                            @click=${copyInvite}
                          >
                            ${translateText(copied ? "frontz.lobby_copied" : "frontz.lobby_copy")}
                          </button>
                          <button
                            type="button"
                            class="show-qr"
                            popovertarget="qr"
                            data-tip=${translateText("frontz.qr_show")}
                            aria-label=${translateText("frontz.qr_show")}
                          >
                            ${glyph("qr")}
                          </button>
                        </div>`
                    : nothing
                }
              </div>`
            : nothing
        }
      </section>`;

/** The one thing to do next. Friends wait for the host to do it. */
function mainButton() {
  let text = translateText("frontz.menu_take", { city: pick.city.name });
  let ready = !starting;
  let waits = false;
  if (starting) text = translateText("frontz.menu_opening");
  else if (lobby?.host === true && lobby.seats.length < 2) {
    text = translateText("frontz.lobby_alone");
    ready = false;
  } else if (lobby === null ? linkInHash() !== undefined : !lobby.host) {
    const host = lobby?.seats[0]?.name;
    ready = host !== undefined && !lobby!.lost && !lobby!.playing;
    waits = ready && iAmReady();
    text =
      host === undefined || lobby?.lost === true
        ? translateText("frontz.lobby_connecting")
        : lobby!.playing
          ? translateText("frontz.lobby_playing", { host })
          : translateText(
              waits ? "frontz.lobby_waiting" : "frontz.lobby_im_ready",
              {
                host,
              },
            );
  } else if (lobby?.seats.some((s) => !s.ready) === true)
    text = translateText("frontz.lobby_start_anyway");
  return html`<button
    class="primary ${waits ? "waits" : ""}"
    data-tip=${waits ? translateText("frontz.lobby_ready") : nothing}
    data-about=${translateText("frontz.lobby_not_ready")}
    ?disabled=${!ready}
  >
    ${text}
  </button>`;
}

const continueButton = () => {
  const city = CITIES.find((c) => c.key === kept);
  return city === undefined || lobby !== null || linkInHash() !== undefined
    ? nothing
    : html`<button
        type="button"
        class="resume"
        ?disabled=${starting || connecting}
        @click=${resume}
      >
        ${translateText("frontz.menu_continue", { city: city.name })}
        ${glyph("right")}
      </button>`;
};

/** Alone, from the start screen. */
const canLearn = () =>
  match === null &&
  !starting &&
  !connecting &&
  lobby === null &&
  linkInHash() === undefined;

/** For newcomers only; later it's in How to play. */
const learnButton = () =>
  newcomer && kept === null && lobby === null && linkInHash() === undefined
    ? html`<button
        type="button"
        class="invite"
        ?disabled=${!canLearn()}
        @click=${learn}
      >
        ${translateText("frontz.learn")}
      </button>`
    : nothing;

/** The city that many steps along, round the ends. */
const cityBy = (step: number) =>
  CITIES[(CITIES.indexOf(pick.city) + step + CITIES.length) % CITIES.length];

const cityArrow = (step: 1 | -1) =>
  html`<button
    type="button"
    aria-label=${translateText(
      step === 1 ? "frontz.menu_next" : "frontz.menu_previous",
      { city: cityBy(step).name },
    )}
    ?disabled=${starting || lobby?.host === false}
    @click=${() => pickCity(cityBy(step))}
  >
    ${glyph(step === 1 ? "right" : "left")}
  </button>`;

/** Every city at once, each by the shape of its land: its thumbnail, whose water is clear. */
const citySheet = () =>
  html`<section
    class="sheet"
    id="cities"
    popover
    aria-labelledby="cities-title"
  >
    <h2 id="cities-title">${translateText("frontz.menu_city")}</h2>
    <ul>
      ${CITIES.map(
        (c) =>
          html`<li>
            <button
              type="button"
              popovertarget="cities"
              popovertargetaction="hide"
              aria-current=${c === pick.city}
              ?autofocus=${c === pick.city}
              @click=${() => pickCity(c)}
            >
              <i
                style="--land:url(${assetUrl(`maps/${c.mapId.toLowerCase()}/thumbnail.webp`)});--c:${css(COLORS[pick.color])}"
              ></i>
              <b>${c.name} ${c === pick.city ? glyph("check") : nothing}</b>
              <span>${c.blurb}</span>
            </button>
          </li>`,
      )}
    </ul>
    ${doneButton("cities")}
  </section>`;

/** The style, in the match bar. The list lies unseen over what is drawn. */
const styleMenu = () =>
  html`<div class="icon opt pick">
    ${glyph("style")}
    <select
      name="style"
      data-tip=${translateText("frontz.style")}
      data-about=${translateText("frontz.style_does")}
      data-keys="U"
      aria-label=${translateText("frontz.style")}
      @change=${(e: Event) => {
        setStyle((e.target as HTMLSelectElement).selectedIndex === 1);
        input.focus();
      }}
    >
      <option .selected=${!pick.urlas}>
        ${translateText("frontz.style_street")}
      </option>
      <option .selected=${pick.urlas}>
        ${translateText("frontz.style_urlas")}
      </option>
    </select>
  </div>`;

/** The board has a tile for every letter of the longest name. */
const LONGEST = Math.max(...CITIES.map((c) => c.name.length));

/** The city's name on a departure board, an arrow at each end. A button lies over the name, unseen, so a click there opens every city. */
const cityBoard = () =>
  html`<div class="city">
    ${cityArrow(-1)}
    <div class="face">
      <h2 aria-label=${pick.city.name}>
        <flap-board
          aria-hidden="true"
          cells=${LONGEST}
          text=${pick.city.name}
        ></flap-board>
      </h2>
      ${glyph("down")}
      <button
        type="button"
        popovertarget="cities"
        aria-label=${translateText("frontz.menu_city")}
        ?disabled=${starting || lobby?.host === false}
      ></button>
    </div>
    ${cityArrow(1)}
  </div>`;

/** This build, by when it was made, in UTC: the same for everyone who has it. */
const BUILD = `v${new Date(__VERSION__).toISOString().slice(0, 16).replace(/[-T]/g, ".").replace(":", "")}`;

/** Something about the match, as it's set now. It opens the settings right there. */
const setting = (at: string, label: string, value: string, dot?: unknown) =>
  html`<button
    type="button"
    class="setting"
    popovertarget="gang"
    aria-label="${label}: ${value}"
    @click=${() =>
      // The sheet opens after this, and only then it can scroll.
      requestAnimationFrame(() => {
        const sheet = $("#gang");
        const part = sheet.querySelector<HTMLElement>(`.${at}`)!;
        sheet.scrollTop = part.offsetTop - 80;
        part
          .querySelector<HTMLElement>("input:checked, input")
          ?.focus({ preventScroll: true });
      })}
  >
    ${dot ?? html`<span>${label}</span>`} <b>${value}</b>
  </button>`;

/** How the match will be. A lobby's panel has all of it, once you're in. */
const setupRow = () =>
  html`<div class="setup">
    ${setting(
      "name",
      translateText("frontz.menu_gang"),
      myName(),
      html`<i style="--c:${css(COLORS[pick.color])}"></i>`,
    )}
    ${
      lobby !== null || linkInHash() !== undefined
        ? nothing
        : html`${setting("levels", translateText("frontz.menu_level"), LEVELS[pick.level][1])}
          ${setting(
            "tribes",
            translateText("frontz.rules_tribes"),
            String(pick.rules.tribes),
          )}
          ${setting(
            "minutes",
            translateText("frontz.rules"),
            rulesText({ ...pick.rules, tribes: STANDARD.tribes }),
          )}`
    }
  </div>`;

/** In a row beside the sound; on a phone a menu, each with its name. */
const extras = () =>
  html`<div
    id="extras"
    class="mix extras"
    popover
    role="group"
    aria-label=${translateText("frontz.menu_more")}
  >
    ${
      win === null
        ? nothing
        : html`<button
            type="button"
            class="howto last-win"
            data-tip=${translateText("frontz.menu_last_win")}
            data-about=${translateText("frontz.menu_last_win_does")}
            aria-label=${translateText("frontz.menu_last_win")}
            @click=${shareWin}
          >
            ${glyph("save")}<span
              >${translateText("frontz.menu_last_win")}</span
            >
          </button>`
    }
    <button
      type="button"
      class="howto"
      data-tip=${translateText("frontz.guide_title")}
      data-keys="H"
      aria-label=${translateText("frontz.guide_title")}
      @click=${readGuide}
    >
      ${glyph("help")}<span>${translateText("frontz.guide_title")}</span>
    </button>
    ${shareButton()}${dayButton()}
  </div>`;

const menu = () =>
  html`<main class="menu">
      <header>
        <div class="brand">
          <h1><frontz-logo></frontz-logo></h1>
          <span class="alpha">${translateText("frontz.menu_alpha")}</span>
        </div>
        <div class="tools">
          ${extras()}${soundButton()}
          <button
            type="button"
            class="icon opener"
            aria-label=${translateText("frontz.menu_more")}
            popovertarget="extras"
          >
            ${glyph("menu")}${glyph("x")}
          </button>
        </div>
      </header>
      <form class=${leaving === null ? "" : "away"} novalidate @submit=${start}>
        ${lobbyList()}
        <p class="blurb">${(leaving ?? pick.city).blurb}</p>
        ${cityBoard()}
        ${lobby !== null && lobby.seats.length > 0 ? nothing : setupRow()}
        <div class="pitch">
          ${mainButton()}${learnButton()}
          ${
            lobby !== null || linkInHash() !== undefined
              ? nothing
              : html`<button
                  type="button"
                  class="invite"
                  ?disabled=${connecting || starting}
                  @click=${() => enterLobby()}
                >
                  ${translateText(
                    connecting
                      ? "frontz.lobby_connecting"
                      : "frontz.lobby_open",
                  )}
                </button>`
          }
        </div>
        ${continueButton()}
        <div class="foot">
          <p class="credits">
            <a
              href="https://github.com/openfrontio/OpenFrontIO"
              target="_blank"
              rel="noopener"
              >© OpenFront and Contributors</a
            >
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noopener"
              >Map data from OpenStreetMap</a
            >
            <a
              href="https://github.com/ricokoiv/frontz"
              target="_blank"
              rel="noopener"
              >${translateText("frontz.menu_source")}</a
            >
            <a href="/licences.txt" target="_blank"
              >${translateText("frontz.menu_licences")}</a
            >
            <span>${BUILD}</span>
            ${
              // It would drop everyone out of a lobby.
              lobby === null
                ? html`<button
                    type="button"
                    class="reload"
                    @click=${() => location.reload()}
                  >
                    ${translateText("frontz.menu_reload")}
                  </button>`
                : nothing
            }
          </p>
        </div>
      </form>
    </main>
    ${citySheet()}${gangSheet()}${lobby === null ? nothing : aboutSheet()}${lobby?.host === true ? html`${rulesSheet()}${qrSheet()}` : nothing}${soundPanel()}${guideDialog()}${notice()}`;

/** The arrow keys go through the cities, wherever the focus is. */
addEventListener("keydown", (e) => {
  if (match !== null || starting || e.metaKey || e.ctrlKey || e.altKey) return;
  const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
  if (
    step === 0 ||
    (e.target as Element).closest("input, select, .sheet, dialog")
  )
    return;
  pickCity(cityBy(step));
});

/** The whole city as one line. The leader fills it from the left, up to the win mark. */
function control(m: Match) {
  const goal = m.view.config().percentageTilesOwnedToWin(0);
  return html`<div class="control">
    ${(m.teams ? m.sides().flatMap((s) => s.gangs) : m.standings()).map(
      (p) =>
        html`<i
          style="width:${m.share(p) * 100}%;background:${css(colorFor(p))}"
        ></i>`,
    )}
    <span class="goal" style="left:${goal}%">${goal}% wins</span>
  </div>`;
}

/** How long a truce has left. */
const truceLeft = (m: Match, a: AllianceView) =>
  clock(Math.max(0, Math.ceil((a.expiresAt - m.view.ticks()) / 10)));

/** Everyone a gang has a truce with, and for how long, as a list. */
function truceList(m: Match, p: PlayerView) {
  const all = p.allies().filter((o) => o.isAlive());
  // The small crews never make truces, so "none" would say nothing.
  if (all.length === 0 && p.type() === PlayerType.Bot) return nothing;
  return html`<div class="truces">
    <span
      >${translateText(all.length === 0 ? "frontz.truces_none" : "frontz.truces")}</span
    >
    ${all.map((o) => {
      const a = p.alliances().find((a) => a.other === o.id());
      return html`<b style="--c:${css(colorFor(o))}"
        >${o.isMe() ? translateText("frontz.you") : findable(o)}
        ${a === undefined ? nothing : html`<span class="num">${truceLeft(m, a)}</span>`}</b
      >`;
    })}
  </div>`;
}

function hoverTip(m: Match) {
  if (tip === null || card !== null) return nothing;
  const p = tip.gang === undefined ? null : m.view.playerBySmallID(tip.gang);
  const list = p?.isPlayer() === true ? truceList(m, p) : nothing;
  const rows = p?.isPlayer() === true ? p.allies().length + 2 : 5;
  // What a building does and what an upgrade gives can take five lines with its name, a long name and its crew two. Kept clear of the right edge and the dock.
  return html`<div
    class="tip"
    style="left:min(${tip.x}px, 100vw - 230px);top:min(${tip.y}px, 100vh - var(--dock) - ${48 + rows * 18}px);--c:${tip.color}"
  >
    <h3>${tip.name}</h3>
    <p class="num">${tip.crew}</p>
    ${tip.upgrade ?? nothing}${list}
  </div>`;
}

/** What a gang holds, or all gangs of a side: turf, cash, the crew it has room for, the crew it has and how full that is. */
const holdings = (m: Match, gangs: PlayerView[]) => {
  const sum = (of: (p: PlayerView) => number) =>
    gangs.reduce((total, p) => total + of(p), 0);
  const max = sum((p) => m.view.config().maxTroops(p));
  const now = sum((p) => p.troops());
  const full = Math.min(1, now / Math.max(1, max));
  return html`<span class="num held">${percent(sum((p) => m.share(p)))}</span>
    <span class="num more">${cash(sum((p) => Number(p.gold())))}</span>
    <span class="num more">${crew(max)}</span>
    <span class="num more">${crew(now)}</span>
    <span
      class="num more full"
      data-tip=${translateText("frontz.crew")}
      data-about=${translateText("frontz.standings_full")}
      >${Math.round(full * 100)}%</span
    >`;
};

/** Whether the standings are folded down to your own row. */
let folded = localStorage.getItem("frontz-folded") === "1";

function standings(m: Match) {
  const me = m.me;
  const all = m.standings();
  const sides = m.teams ? m.sides() : [];
  // Every side with its total, and under it its gangs, those that matter most
  // to you first.
  const rank = (p: PlayerView) =>
    p.isMe() ? 0 : p.type() === PlayerType.Human ? 1 : 2;
  const rows = m.teams
    ? sides.flatMap((s) => [
        s,
        ...[...s.gangs].sort((a, b) => rank(a) - rank(b)),
      ])
    : all;
  // The sides and you stay in sight: how many of those rows are above and below.
  const pins = (above: number, side: number) =>
    `--above:${above};--below:${Math.max(0, sides.length - 1 - side)}`;
  const mine = sides.findIndex((s) => me !== null && s.gangs.includes(me));
  const foldText = translateText(
    folded ? "frontz.standings_unfold" : "frontz.standings_fold",
  );
  return html`<ol
    class="standings ${folded ? "folded" : ""}"
    style="--sides:${sides.length}"
    aria-label="Standings"
    @pointercancel=${() => point(0)}
    @pointerleave=${() => point(0)}
    @pointerdown=${(e: PointerEvent) => {
      pressedAt = e.pointerType === "touch" ? e.timeStamp : Infinity;
    }}
  >
    <li class="head">
      <span class="rank">#</span>
      <span class="who">${translateText("frontz.standings_gang")}</span>
      <span class="held">${translateText("frontz.standings_owned")}</span>
      <span class="more">${say("cash_owned")}</span>
      <span class="more">${translateText("frontz.standings_max_crew")}</span>
      <span class="more">${translateText("frontz.crew")}</span>
      <button
        aria-expanded=${!folded}
        aria-label=${foldText}
        data-tip=${foldText}
        @click=${() => {
          folded = !folded;
          localStorage.setItem("frontz-folded", folded ? "1" : "0");
          paint();
        }}
      >
        ${glyph(folded ? "plus" : "minus")}
      </button>
    </li>
    ${repeat(
      rows,
      (p) => ("team" in p && "gangs" in p ? p.team : p.smallID()),
      (p) => {
        if ("gangs" in p)
          return html`<li
            class="side"
            style="--c:${css(SIDE_COLORS[p.team] ?? COLORS[0])};${pins(sides.indexOf(p), sides.indexOf(p))}"
          >
            <span class="num rank">${sides.indexOf(p) + 1}</span>
            <span class="who">${sideName(p.team)}</span>
            ${holdings(m, p.gangs)}
          </li>`;
        return html`<li style=${p.isMe() ? pins(mine + 1, mine) : ""}>
          <button
            class=${p.isMe() ? "me" : ""}
            style="--c:${css(colorFor(p))}"
            @pointerenter=${(e: PointerEvent) => {
              const id = p.smallID();
              if (e.pointerType !== "touch") point(id);
              // A finger may be about to slide the row instead.
              else pointTimer = setTimeout(() => point(id), 200);
            }}
            @click=${(e: MouseEvent) => {
              if (e.timeStamp - pressedAt > 350) {
                pressedAt = Infinity;
                e.stopPropagation();
                return;
              }
              const at = p.nameLocation();
              if (at !== undefined)
                glide = {
                  x: at.x,
                  y: at.y,
                  scale: Math.max(3.5, renderer.cam.scale),
                };
            }}
          >
            <span class="num rank"
              >${m.teams ? nothing : all.indexOf(p) + 1}</span
            >
            <span class="who">${p.displayName()}</span>
            ${p.isMe() ? html`<span class="you">${translateText("frontz.you")}</span>` : nothing}
            ${isPlayed(p) ? html`<svg class="truce" viewBox="0 0 24 24" role="img" aria-label=${kindOf(p)}>${svg`<path d=${ICONS.player!} />`}</svg>` : nothing}
            ${me?.isAlliedWith(p) === true ? html`<svg class="truce" viewBox="0 0 24 24" role="img" aria-label="Truce">${svg`<path d=${ICONS.truce!} />`}</svg>` : nothing}
            ${me?.hasEmbargo(p) === true ? html`<svg class="truce" viewBox="0 0 24 24" role="img" aria-label=${translateText("frontz.trade_none")}>${svg`<path d=${ICONS.embargo!} />`}</svg>` : nothing}
            ${holdings(m, [p])}
          </button>
        </li>`;
      },
    )}
  </ol>`;
}

/** Where a tool goes, as its hints call it: a rival, your turf or the water. */
const whereTo = (t: Tool) =>
  t.key === "speedboat" ? "water" : isAimed(t) ? "aim" : "place";

/** One tool: its key, how many you have, its name and price, and what it still needs. */
function slot(t: Tool, me: PlayerView) {
  const cost = costs.get(t.key);
  const unit = isAimed(t) && t.key !== "speedboat" ? null : unitOf(t);
  const owned = unit === null ? 0 : me.units(unit).length;
  const lacking = lacks(t, me);
  const price = cost === undefined ? "" : cash(cost).replace(".00", "");
  const short = cost !== undefined && me.gold() < cost;
  const needs =
    lacking !== null
      ? say(`tool_needs_${lacking}`)
      : short
        ? translateText("frontz.tool_short", { cash: cash(cost - me.gold()) })
        : "";
  const about = translateText("frontz.tool_key", {
    name: nameOf(t),
    does: doesOf(t),
    key: keyOf(t),
  });
  // aria-disabled, not disabled: the keyboard can still reach what it says.
  return html`<button
    type="button"
    data-tool=${t.key}
    class="${building === t || asked === t ? "told" : ""} ${lights(t.key)}"
    style="--saved:${short ? (Number(me.gold()) / Number(cost)) * 100 : 100}%"
    aria-label=${[about, cost === undefined ? "" : cash(cost), needs].filter(Boolean).join(". ")}
    aria-pressed=${building === t}
    aria-disabled=${!canUse(t, me)}
    @click=${() => toggleBuild(t)}
  >
    <kbd>${keyOf(t)}</kbd>
    ${owned > 0 ? html`<span class="owned num">×${owned}</span>` : nothing}
    <svg viewBox="0 0 24 24" aria-hidden="true">
      ${svg`<path d=${drawingOf(t.key)} />`}
    </svg>
    <b>${nameOf(t)}</b>
    <small class="num"
      >${price.startsWith("$") ? html`<i>$</i>` : nothing}${price.replace("$", "")}</small
    >
    <span class="about" aria-hidden="true">
      <strong>${nameOf(t)}</strong><kbd>${keyOf(t)}</kbd>
      <span>${doesOf(t)}.</span>
      ${needs === "" ? nothing : html`<em class="needs">${needs}.</em>`}
      ${touch.matches && building === t ? html`<em>${translateText(`frontz.hint_${whereTo(t)}_touch`)}</em>` : nothing}
    </span>
  </button>`;
}

function dock(m: Match, me: PlayerView) {
  const max = m.view.config().maxTroops(me);
  const rate = (p: PlayerView) => m.view.config().troopIncreaseRate(p);
  const gain = rate(me) * 10;
  // Growth peaks at about 40% of the most you can have: would more crew still help?
  const rising =
    rate(Object.create(me, { troops: { value: () => me.troops() * 1.01 } })) >
    rate(me);
  const share = Math.round(ratio * 100);
  const out = crewOut(me);
  return html`<section
    class="dock"
    aria-label=${translateText("frontz.menu_gang")}
  >
    <div class="have">
      <div class="stat crew ${lights("crew")}">
        <span class="cap"
          ><span>${translateText("frontz.crew")}</span
          ><span
            class="num ${rising ? "rising" : "slowing"}"
            data-tip=${translateText(rising ? "frontz.crew_rising" : "frontz.crew_slowing")}
            data-about=${translateText(rising ? "frontz.crew_rising_why" : "frontz.crew_slowing_why")}
            >+${crew(gain)}/s</span
          ></span
        >
        <span class="big num"
          ><span
            >${crew(me.troops())}
            <small class="max">/ ${crew(max)}</small></span
          >${out > 0 ? html`<small>${translateText("frontz.crew_out", { crew: crew(out) })}</small>` : nothing}</span
        >
        <div class="bar">
          <i style="width:${Math.min(100, (me.troops() / max) * 100)}%"></i
          ><i class="out" style="width:${(out / max) * 100}%"></i>
        </div>
      </div>
      <div class="stat money">
        <span class="cap">${say("cash_owned")}</span>
        <span class="big num"
          >${pick.urlas ? html`<svg class="beer" viewBox="0 0 9 21" aria-hidden="true">${svg`<path d=${BOTTLE} />`}</svg>` : nothing}${cash(me.gold())}</span
        >
      </div>
    </div>
    <div class="builds">
      <div role="group" aria-label=${translateText("frontz.tools_build")}>
        ${TOOLS.slice(0, AIMED)
          .filter((t) => allowed(t, m))
          .map((t) => slot(t, me))}
      </div>
      <div role="group" aria-label=${translateText("frontz.tools_aimed")}>
        ${TOOLS.slice(AIMED)
          .filter((t) => allowed(t, m))
          .map((t) => slot(t, me))}
      </div>
    </div>
    <label
      class="stat send ${lights("send")}"
      data-tip=${translateText("frontz.per_attack")}
      data-about=${translateText("frontz.send_does")}
      data-keys="− ="
    >
      <span class="cap"
        ><span>${translateText("frontz.per_attack")}</span
        ><b class="num">${share}%</b></span
      >
      <span class="big num">${crew(me.troops() * ratio)}</span>
      <input
        type="range"
        min="1"
        max="100"
        .value=${String(share)}
        style="--v:${share}%"
        aria-label=${translateText("frontz.send_share")}
        @input=${(e: InputEvent) => {
          setRatio(Number((e.target as HTMLInputElement).value) / 100);
        }}
      />
    </label>
  </section>`;
}

/** The colour of the gang behind an attack, if its line names one. */
function behind(m: Match, text: string) {
  const gangs = m.view.players().filter((p) => p.isAlive());
  const name = cutAtNames(
    text,
    gangs.map((p) => p.displayName()),
  )[1];
  const p = gangs.find((g) => g.displayName() === name);
  return p === undefined ? undefined : css(colorFor(p));
}

/** A line of news, the gangs in it that are still around made findable. */
function withNames(m: Match, text: string) {
  const gangs = m.view.players().filter((p) => p.isAlive());
  return cutAtNames(
    text,
    gangs.map((p) => p.displayName()),
  ).map((part, i) =>
    i % 2 === 1 ? findable(gangs.find((p) => p.displayName() === part)!) : part,
  );
}

/** Whose turf it is, for a line about a fight. */
function sideOf(m: Match, id: number) {
  const p = m.view.playerBySmallID(id);
  return p.isPlayer()
    ? { name: findable(p), c: css(colorFor(p)) }
    : { name: "open areas", c: "#8a8a8a" };
}

/** A line of news, with what it's about in front. */
const news = (icon: string, text: unknown, tone: string, c?: string) =>
  html`<p class=${tone} style=${c === undefined ? nothing : `--c:${c}`}>
    <svg viewBox="0 0 24 24" aria-hidden="true">
      ${svg`<path d=${drawingOf(icon)} />`}
    </svg>
    <span>${text}</span>
  </p>`;

/** Who is attacking you, for as long as they are. Nothing to press, so it's news. */
const attacks = (m: Match, me: PlayerView) =>
  me
    .incomingAttacks()
    .filter((a) => !a.retreating)
    .map((a) => {
      const n = sideOf(m, a.attackerID);
      return news(
        "attack",
        html`${n.name} attacking you with
          <span class="num">${crew(a.troops)}</span>`,
        "danger",
        n.c,
      );
    });

// Keyed, so a button stays with its row: a press that outlasts one must not
// land on the next.
function fights(m: Match, me: PlayerView) {
  // More crew for a fight is a new attack to the engine, last in its list, that
  // takes in the old one. A row per gang, always in the same order, just counts on.
  const mine = [...me.outgoingAttacks()].sort(
    (a, b) => a.targetID - b.targetID,
  );
  return html`<div class="fights">
    ${repeat(
      m.offers.keys(),
      (id) => id,
      (id) => {
        const p = m.view.playerBySmallID(id);
        if (!p.isPlayer()) return nothing;
        return html`<div style="--c:${css(colorFor(p))}">
          <span>${findable(p)} wants a truce</span>
          <button
            @click=${() => {
              m.send({ type: "allianceRequest", recipient: p.id() });
              m.offers.delete(id);
            }}
          >
            Accept
          </button>
          <button
            @click=${() => {
              m.send({ type: "allianceReject", requestor: p.id() });
              m.offers.delete(id);
            }}
          >
            Refuse
          </button>
        </div>`;
      },
    )}
    ${repeat(
      me
        .alliances()
        .filter(
          (a) =>
            a.expiresAt - m.view.ticks() <=
            m.view.config().allianceExtensionPromptOffset(),
        ),
      (a) => a.id,
      (a) => {
        const p = m.view.player(a.other);
        const asked = m.renewals.get(a.id);
        const mine = asked === me.smallID();
        return html`<div style="--c:${css(colorFor(p))}">
          <span
            >${findable(p)}
            <span class="num"
              >${translateText(
                asked === undefined || mine
                  ? "frontz.truce_ends"
                  : "frontz.truce_wants_renewal",
                { time: truceLeft(m, a) },
              )}</span
            ></span
          >
          ${
            mine
              ? html`<span>${translateText("frontz.truce_renew_asked")}</span>`
              : html`<button
                  @click=${() => m.send({ type: "allianceExtension", recipient: a.other })}
                >
                  ${translateText("frontz.truce_renew")}
                </button>`
          }
        </div>`;
      },
    )}
    ${repeat(
      me.units(UnitType.TransportShip).filter((u) => u.isActive()),
      (u) => u.id(),
      (u) =>
        html`<div style="--c:${css(myColor())}">
          <span
            >${translateText("frontz.on_boat", { crew: crew(u.troops()) })}</span
          >
          ${
            u.transportShipState().isRetreating
              ? html`<span>${translateText("frontz.turning_back")}</span>`
              : html`<button
                  @click=${() => m.send({ type: "cancel_boat", unitID: u.id() })}
                >
                  ${translateText("frontz.turn_back")}
                </button>`
          }
        </div>`,
    )}
    ${repeat(
      mine,
      // One that landed by boat can go on beside another on the same gang.
      (a, i) =>
        `${a.targetID} ${i - mine.findIndex((o) => o.targetID === a.targetID)}`,
      (a) => {
        const n = sideOf(m, a.targetID);
        return html`<div style="--c:${n.c}">
          <span
            ><span class="num">${crew(a.troops)}</span> taking ${n.name}</span
          >
          ${a.retreating ? html`<span>Pulling back</span>` : html`<button @click=${() => m.send({ type: "cancel_attack", attackID: a.id })}>Pull back</button>`}
        </div>`;
      },
    )}
  </div>`;
}

/** The engine's boatMaxNumber, which only the worker has. */
const MAX_BOATS = 3;

/** The ring's outer and inner radius, as the .card styles have them. */
const RING = 116;
const HUB = 36;

/** One of `n` equal slices of the ring, clockwise from the top, as a clip path. */
function slice(i: number, n: number) {
  const mid = (i / n - 0.25) * 2 * Math.PI;
  // Taken off by length, not angle, so the gap is as wide inside as outside.
  const at = (r: number, side: number) => {
    const a = mid + side * (Math.PI / n - 1.5 / r);
    return `${(RING + r * Math.cos(a)).toFixed(2)} ${(RING + r * Math.sin(a)).toFixed(2)}`;
  };
  const r = 64;
  // The words run along the rim. Under the middle they run the other way, or
  // they'd stand on their heads; the baseline moves out so they keep their band.
  const under = Math.sin(mid) > 0.01;
  const rim = under ? 104 : 95;
  return {
    words: `M${at(rim, under ? 1 : -1)}A${rim} ${rim} 0 0 ${under ? 0 : 1} ${at(rim, under ? -1 : 1)}`,
    path: `M${at(RING, -1)}A${RING} ${RING} 0 0 1 ${at(RING, 1)}L${at(HUB, 1)}A${HUB} ${HUB} 0 0 0 ${at(HUB, -1)}Z`,
    x: RING + r * Math.cos(mid),
    y: RING + r * Math.sin(mid),
  };
}

function rivalCard(m: Match, me: PlayerView) {
  if (card === null) return nothing;
  const { tile, attack, boat, truce, gift, giftCash, betray } = card;
  const p = m.view.playerBySmallID(card.id);
  if (p.isPlayer() && !p.isAlive()) return nothing;
  const close = () => {
    card = null;
    paint();
  };
  const sent = crew(me.troops() * ratio);
  const boats = me.units(UnitType.TransportShip).length;
  type Option = {
    icon: string;
    text: string;
    /** The whole sentence, where the slice only has room for a word. */
    says?: string;
    crew?: boolean;
    /** What it sends, if not crew. */
    amount?: string;
    can: boolean;
    run: () => void;
  };
  const allied = p.isPlayer() && me.isAlliedWith(p);
  // The turf of a teammate who left is there for their side to take.
  const mate = p.isPlayer() && me.isOnSameTeam(p) && !p.isDisconnected();
  // What the engine sends when it isn't told how much.
  const third = cash(me.gold() / 3n);
  // What can't be done now stays, dimmed, so the others keep their place.
  const options: Option[] =
    p.isPlayer() && (allied || mate)
      ? [
          {
            icon: "help",
            text: translateText("frontz.ring_help"),
            says: translateText("frontz.send_help", { crew: sent }),
            crew: true,
            can: gift,
            run: () =>
              m.send({
                type: "donate_troops",
                recipient: p.id(),
                troops: me.troops() * ratio,
              }),
          },
          {
            icon: "cash",
            text: translateText("frontz.ring_cash"),
            says: translateText("frontz.send_cash", { cash: third }),
            amount: third,
            can: giftCash && me.gold() >= 3n,
            run: () =>
              m.send({ type: "donate_gold", recipient: p.id(), gold: null }),
          },
          ...(allied
            ? [
                {
                  icon: "betray",
                  text: translateText("frontz.truce_break"),
                  can: betray,
                  run: () =>
                    m.send({ type: "breakAlliance", recipient: p.id() }),
                },
              ]
            : []),
        ]
      : [
          {
            icon: "attack",
            text: translateText("frontz.ring_attack"),
            says: translateText("frontz.send_attack", { crew: sent }),
            crew: true,
            can: attack,
            run: () => sendCrew(tile, "attack"),
          },
          boat !== null
            ? {
                icon: "boat",
                text: translateText("frontz.ring_boat"),
                says: translateText("frontz.send_boat", { crew: sent }),
                crew: true,
                can: true,
                run: () => sendCrew(boat, "boat"),
              }
            : {
                icon: "boat",
                text: translateText(
                  boats >= MAX_BOATS
                    ? "frontz.boats_all_out"
                    : "frontz.boat_no_route",
                ),
                can: false,
                run: () => {},
              },
        ];
  // The small crews never make truces.
  if (p.isPlayer() && !allied && !mate && p.type() !== PlayerType.Bot)
    options.push({
      icon: "truce",
      text: translateText("frontz.truce_offer"),
      can: truce,
      run: () => m.send({ type: "allianceRequest", recipient: p.id() }),
    });
  // The small crews have no docks or garages, and a side always trades.
  const trader = p.isPlayer() && !mate && p.type() !== PlayerType.Bot;
  const byMe = trader && me.hasEmbargoAgainst(p);
  const byThem = trader && p.hasEmbargoAgainst(me);
  if (trader)
    options.push({
      icon: byMe ? "cash" : "embargo",
      text: translateText(byMe ? "frontz.trade_resume" : "frontz.trade_stop"),
      can: true,
      run: () =>
        m.send({
          type: "embargo",
          targetID: p.id(),
          action: byMe ? "stop" : "start",
        }),
    });
  const title = p.isPlayer()
    ? p.displayName()
    : translateText("frontz.open_areas");
  return html`<section
    class="card ${card.side} ${before === null ? "" : "aside"}"
    style="left:${card.x}px;top:${card.y}px;--c:${p.isPlayer() ? css(colorFor(p)) : "var(--soft)"}"
    aria-label=${title}
    @contextmenu=${(e: Event) => e.preventDefault()}
  >
    <div class="facts">
      <header><h2>${title}</h2></header>
      ${
        p.isPlayer()
          ? html`<dl>
                <dt>${translateText("frontz.kind")}</dt>
                <dd>${kindOf(p)}</dd>
                <dt>Crew</dt>
                <dd class="num">
                  ${crew(p.troops())} / ${crew(m.view.config().maxTroops(p))}
                </dd>
                <dt>${say("cash_owned")}</dt>
                <dd class="num">${cash(p.gold())}</dd>
                <dt>City held</dt>
                <dd class="num">${percent(m.share(p))}</dd>
                ${
                  byMe || byThem
                    ? html`<dt>${translateText("frontz.trade")}</dt>
                        <dd>
                          ${translateText(`frontz.trade_off_${byMe && byThem ? "both" : byMe ? "me" : "them"}`)}
                        </dd>`
                    : nothing
                }
              </dl>
              ${truceList(m, p)}`
          : nothing
      }
    </div>
    ${repeat(
      options,
      (o) => o.text,
      (o, i) => {
        const { path, words, x, y } = slice(i, options.length);
        const id = `rim-${options.length}-${i}`;
        return html`<button
          class="slice"
          style="clip-path:path('${path}')"
          aria-label=${o.says ?? o.text}
          ?disabled=${!o.can}
          @click=${() => {
            o.run();
            close();
          }}
        >
          <svg viewBox="0 0 ${2 * RING} ${2 * RING}" aria-hidden="true">
            ${svg`<path class="icon" transform="translate(${x - 12} ${y - 12})" d=${ICONS[o.icon]!} />
            <path id=${id} fill="none" d=${words} />
            <text><textPath href="#${id}" startOffset="50%">${o.text}${(o.crew === true || o.amount !== undefined) && o.can ? svg`<tspan class="num" dx="5">${o.amount ?? sent}</tspan>` : nothing}</textPath></text>`}
          </svg>
        </button>`;
      },
    )}
    <button
      class="hub"
      aria-label=${translateText("frontz.close")}
      @click=${close}
    >
      ${glyph("x")}
    </button>
  </section>`;
}

function hint(m: Match) {
  const v = m.view;
  if (surveying || surveyOn)
    return html`<section class="hint legend">
      <p>
        <i style="--t:var(--fast)"></i>${translateText("frontz.terrain_fast")}
      </p>
      <p>
        <i style="--t:var(--mid)"></i>${translateText("frontz.terrain_mid")}
      </p>
      <p>
        <i style="--t:var(--slow)"></i>${translateText("frontz.terrain_slow")}
      </p>
    </section>`;
  if (lobby?.lost === true && m.result === null)
    return html`<section class="hint" role="status">
      <h2>${translateText("frontz.lobby_lost")}</h2>
      <p>${translateText("frontz.lobby_lost_does")}</p>
    </section>`;
  if (m.paused && m.shared?.host === false)
    return html`<section class="hint">
      <h2>${translateText("frontz.lobby_paused")}</h2>
      <p>${translateText("frontz.lobby_paused_does")}</p>
    </section>`;
  if (m.paused && pick.urlas && !v.inSpawnPhase())
    return html`<section class="hint">
      <h2>${say("paused")}</h2>
      <p>${say("paused_does")}</p>
    </section>`;
  // Coming back to a match: where it stands is known in a moment.
  if (m.shared?.resume !== undefined && v.ticks() === 0) return nothing;
  if (v.inSpawnPhase()) {
    // The first lesson says it.
    if (course !== null) return nothing;
    const left = Math.max(
      0,
      Math.ceil((v.config().numSpawnPhaseTurns() - v.ticks()) / 10),
    );
    // Alone, the war starts as soon as you pick.
    const bar =
      m.shared === undefined
        ? nothing
        : html`<i class="countdown" style="scale:${m.countdown} 1"></i>`;
    return m.picked
      ? html`<section class="hint">
          <h2>That's your corner</h2>
          <p>
            ${touch.matches ? "Tap" : "Click"} elsewhere to move it. The war
            starts in
            <span class="num">${left}</span>s.
          </p>
          ${bar}
        </section>`
      : html`<section class="hint">
          <h2>Pick your corner</h2>
          <p>
            ${touch.matches ? "Tap" : "Click"} any area to start there.
            ${
              m.shared === undefined
                ? "The dots are your rivals."
                : html`${translateText("frontz.lobby_starts")}
                    <span class="num">${left}</span>s.
                    ${translateText("frontz.lobby_spawns")}`
            }
          </p>
          ${bar}
        </section>`;
  }
  // On a phone the tool's own description says it, next to the thumb.
  if (building !== null && !touch.matches) {
    return html`<section class="hint">
      <h2>${nameOf(building)}</h2>
      <p>
        ${
          (ghost?.flight?.stop ?? -1) !== -1
            ? say("hint_barred")
            : ghost?.far === true
              ? say("visit_far")
              : translateText(`frontz.hint_${whereTo(building)}`, {
                  does: doesOf(building),
                })
        }
      </p>
    </section>`;
  }
  if (steer !== null)
    return html`<section class="hint">
      <h2>${say("tool_speedboat")}</h2>
      <p>
        ${translateText(touch.matches ? "frontz.hint_steer_touch" : "frontz.hint_steer")}
      </p>
    </section>`;
  return nothing;
}

/** What players can say to each other, from the engine's own list. */
const TAUNTS: Emoji[] = [
  ...(["😀", "😎", "😈", "🤡", "🥱"] as const),
  ...(["😭", "😱", "😡", "🙏", "🤝"] as const),
  ...(["👋", "👏", "👍", "👎", "💪"] as const),
  ...(["🔥", "💀", "👑", "🐔", "🐀"] as const),
];
/** The knocked-out keep their say. */
const canTaunt = (m: Match) =>
  m.shared !== undefined && m.me !== null && !m.view.inSpawnPhase();

const tauntButton = (m: Match) =>
  canTaunt(m)
    ? html`<button
        type="button"
        class="icon taunt"
        data-tip=${translateText("frontz.emoji")}
        data-keys="R"
        aria-label=${translateText("frontz.emoji")}
        popovertarget="taunts"
      >
        ${glyph("taunt")}
      </button>`
    : nothing;

const tauntPanel = (m: Match) =>
  canTaunt(m)
    ? html`<section
        id="taunts"
        class="mix taunts"
        popover
        aria-label=${translateText("frontz.emoji")}
      >
        ${TAUNTS.map(
          (e) =>
            html`<button
              type="button"
              popovertarget="taunts"
              popovertargetaction="hide"
              @click=${() =>
                m.send({
                  type: "emoji",
                  recipient: AllPlayers,
                  emoji: flattenedEmojiTable.indexOf(e),
                })}
            >
              ${e}
            </button>`,
        )}
      </section>`
    : nothing;

function hud(m: Match) {
  const me = m.me;
  const v = m.view;
  const alive = me !== null && me.isAlive() && !v.inSpawnPhase();
  // Danger first, so that no tip or news pushes it down, or off a phone.
  const notes = m.notes
    .filter((n) => v.ticks() - n.tick < 120)
    .sort((a, b) => +(b.tone === "danger") - +(a.tone === "danger"));
  return html` ${v.inSpawnPhase() ? nothing : html`${control(m)}${standings(m)}`}
    <div class="clock">
      ${
        leads(m)
          ? iconButton(
              translateText(m.paused ? "frontz.resume" : "frontz.pause"),
              m.paused ? "play" : "pause",
              togglePause,
              "P",
            )
          : nothing
      }
      <time
        class="num"
        data-tip=${translateText("frontz.info")}
        data-facts=${matchFacts(m)}
        >${matchClock(m)}</time
      >
      ${
        leads(m)
          ? html`<button
              type="button"
              class="pace num"
              data-tip=${translateText("frontz.speed")}
              data-about=${translateText("frontz.speed_does")}
              data-keys="V F"
              aria-label=${`${translateText("frontz.speed")}: ${m.speed}×`}
              @click=${() => setSpeed(SPEEDS.find((s) => s > m.speed) ?? SPEEDS[0])}
            >
              ${m.speed}×
            </button>`
          : nothing
      }
      <span class="aim">${v.config().percentageTilesOwnedToWin(0)}% wins</span>
      ${iconButton(
        translateText("frontz.terrain"),
        "terrain",
        toggleTerrain,
        "T Space",
        surveyOn,
        lights("terrain"),
        translateText("frontz.terrain_does"),
      )}
      ${styleMenu()} ${dayButton()}${soundButton()}${tauntButton(m)}
      ${iconButton(
        translateText("frontz.guide_title"),
        "help",
        readGuide,
        "H",
        undefined,
        "opt",
      )}
      ${iconButton(translateText("frontz.leave_does"), "leave", askLeave)}
    </div>
    ${hint(m)}
    <div class="news">
      ${lessonPanel(m)}
      <div class="events">
        ${alive ? attacks(m, me) : nothing}
        <div class="feed" role="log">
          ${repeat(
            notes,
            (n) => n.id,
            (n) =>
              news(
                n.icon,
                withNames(m, n.text),
                n.tone,
                n.tone === "danger" ? behind(m, n.text) : undefined,
              ),
          )}
        </div>
      </div>
      ${alive ? fights(m, me) : nothing}
    </div>
    ${alive ? html`${dock(m, me)}${rivalCard(m, me)}` : nothing}
    ${hoverTip(m)}${soundPanel()}${guideDialog()}${leaveDialog(m)}
    ${tauntPanel(m)}${m.result === endSeen ? nothing : endScreen(m)}`;
}

/** Who has won how many, once anyone in the lobby has. */
const score = () =>
  lobby?.seats.some((s) => s.wins > 0) === true
    ? html`<ul class="score" aria-label=${translateText("frontz.lobby_score")}>
        ${[...lobby.seats]
          .sort((a, b) => b.wins - a.wins)
          .map(
            (s) =>
              html`<li style="--c:${css(seatColor(s))}">
                ${s.name} <b class="num">${s.wins}</b>
              </li>`,
          )}
      </ul>`
    : nothing;

/** The last win's card, made once: the map moves on, the card doesn't. */
let trophy: {
  of: Match["result"];
  card: HTMLCanvasElement;
  back: HTMLCanvasElement;
  tier: number;
  line: ReturnType<typeof shoreOf>;
} | null = null;

function trophyOf(m: Match, r: NonNullable<Match["result"]>) {
  if (trophy?.of === r) return trophy;
  const { me } = m;
  // A side wins together, even with you knocked out.
  const side = m.teams
    ? m.sides().find((s) => s.team === me?.team())?.gangs
    : undefined;
  const winners = side ?? (me === null ? [] : [me]);
  const troops = winners.reduce((sum, p) => sum + p.troops(), 0);
  const beaten = m.view
    .playerViews()
    .filter(
      (p) =>
        p.type() !== PlayerType.Bot &&
        !p.isMe() &&
        !(m.teams && p.team() === me?.team()),
    )
    .map((p) => p.displayName());
  const icons = pick.urlas ? { ...ICONS, ...URLAS_ICONS } : ICONS;
  const home = winners[0]?.nameLocation()?.x ?? renderer.w / 2;
  // Night suits a card, and it keeps the gang's own colour.
  const [art, back] = inLight("night", () => {
    recolor(m);
    return [
      renderer.photo(MAP.width * 2, MAP.height * 2, home),
      renderer.photo(STORY.width, STORY.height, home),
    ];
  });
  recolor(m);
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");
  const city = pick.city.name;
  const stat = (key: string, value: string) => ({
    label: translateText(`frontz.trophy_${key}`),
    value,
  });
  const tier = Math.max(
    0,
    LEVELS.findIndex(([l]) => l === m.info.config.difficulty),
  );
  const t: Trophy = {
    tier,
    who: translateText("frontz.trophy_runs", {
      name: me?.displayName() ?? myName(),
    }),
    city,
    color: myColor(),
    art,
    stats: [
      stat("time", clock(r.seconds)),
      stat("crew", crew(troops)),
      stat("rivals", LEVELS[tier][1]),
      stat(touch.matches ? "taps" : "clicks", clicks.toLocaleString("en-US")),
    ],
    built: TOOLS.slice(0, AIMED).flatMap((t) => {
      const count = winners.reduce(
        (sum, p) => sum + p.units(t.key as UnitType).length,
        0,
      );
      const icon = icons[t.key];
      return count === 0 || icon === undefined ? [] : [{ icon, count }];
    }),
    beaten:
      beaten.length === 0
        ? ""
        : translateText("frontz.trophy_beat", { names: beaten.join(", ") }),
    flavor: pick.urlas
      ? say("won")
      : translateText(`frontz.trophy_flavor_${r.seconds % 4}`),
    day,
    site: location.host,
  };
  const card = trophyCard(t);
  card.setAttribute("role", "img");
  card.setAttribute(
    "aria-label",
    translateText("frontz.trophy_label", { city }),
  );
  trophy = {
    of: r,
    tier,
    line: shoreOf(t),
    card,
    back,
  };
  keepWin(story(trophy), `frontz-${pick.city.key}.png`);
  return trophy;
}

/** The card of the last win, ready to share: a phone only lets a fresh tap do it. */
let win: File | null = null;

function keepWin(canvas: HTMLCanvasElement, name: string) {
  win = null;
  canvas.toBlob((blob) => {
    if (blob === null) return;
    win = new File([blob], name, { type: "image/png" });
    paint();
    // Private windows and full disks: it's only here until the page closes.
    saveWin(win).catch((e) => console.warn("Couldn't keep the card:", e));
  }, "image/png");
}

loadWin().then(
  (found) => {
    win ??= found;
    paint();
  },
  (e) => console.warn("Couldn't find the last card:", e),
);

function shareWin() {
  if (win === null) return;
  feature("save card");
  void saveCard(win);
}

/** The card leans towards the pointer, and its foil catches the light. */
function lean(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement;
  const box = el.getBoundingClientRect();
  const away = e.type !== "pointermove";
  const at = (v: number) => (away ? 0.5 : Math.min(1, Math.max(0, v)));
  el.style.setProperty("--x", String(at((e.clientX - box.x) / box.width)));
  el.style.setProperty("--y", String(at((e.clientY - box.y) / box.height)));
}

function endScreen(m: Match) {
  const r = m.result;
  if (r === null) return nothing;
  const needed = m.neededByFriends;
  const friends = m.shared !== undefined && lobby !== null;
  const rematch = friends && lobby!.host && lobby!.seats.length > 1;
  const host = lobby?.seats[0]?.name;
  // Knocked out, but the others on your side can still win it for you.
  const out =
    m.teams &&
    !r.won &&
    !m.view.gameOver() &&
    m.sides().some((s) => s.team === m.me?.team());
  // The title takes the focus, not a button: Space may be held for the terrain
  // as the match ends.
  return html`<dialog
    class="end ${r.won ? "won" : ""}"
    aria-labelledby="end"
    ${ref(openModal)}
    @close=${() => {
      endSeen = r;
      feature("keep watching");
      paint();
      input.focus();
    }}
  >
    ${
      r.won
        ? html`<div class="prize">
            <div
              class="trophy"
              style="${foilStyle(trophyOf(m, r).tier)};--map:${above(trophyOf(m, r).line)}"
              @pointermove=${lean}
              @pointerleave=${lean}
              @pointercancel=${lean}
            >
              <div>${trophyOf(m, r).card}</div>
            </div>
            <button
              class="secondary"
              ?disabled=${win === null}
              @click=${shareWin}
            >
              ${glyph("save")} ${translateText("frontz.trophy_save")}
            </button>
          </div>`
        : nothing
    }
    <div class="words">
      <header>
        <h2 id="end" tabindex="-1" autofocus>
          ${r.won ? `${pick.city.name} is yours` : out ? translateText("frontz.out") : `You lost ${pick.city.name}`}
        </h2>
        <p>
          ${r.won ? `${m.teams ? r.winner : (m.me?.displayName() ?? myName())} took it in ${clock(r.seconds)}.` : `${r.winner} ${m.view.gameOver() ? "took it" : "leads"}.`}
          ${pick.urlas ? say(r.won ? "won" : "lost") : nothing}
          ${out ? translateText("frontz.side_fights_on") : nothing}
          ${needed ? translateText("frontz.leave_friends") : nothing}
          ${
            friends && !lobby!.host && host !== undefined && m.view.gameOver()
              ? translateText("frontz.lobby_rematch_wait", { host })
              : nothing
          }
        </p>
        ${tally(m, r)} ${friends ? score() : nothing}
      </header>
      <div class="account">${graph(m, r)} ${review()}</div>
      <div class="row">
        ${
          rematch && !needed
            ? html`<button class="primary" @click=${launch}>
                ${translateText("frontz.lobby_rematch")}
              </button>`
            : nothing
        }
        <button
          class=${rematch && !needed ? "secondary" : "primary"}
          @click=${() => leave()}
        >
          ${friends ? translateText("frontz.lobby_back") : "New war"}
        </button>
        <button
          class="secondary"
          @click=${(e: Event) => (e.target as Element).closest("dialog")!.close()}
        >
          Keep watching
        </button>
      </div>
    </div>
  </dialog>`;
}

/** Dresses the page in the picked style. */
let worn = false;
function dress() {
  if (pick.urlas === worn) return;
  worn = pick.urlas;
  document.documentElement.toggleAttribute("data-urlas", worn);
  setIcons(worn ? URLAS_ICONS : {});
}

/** The tab says when a match is on, for whoever is in another one. */
function nameTab() {
  const title =
    match === null || match.result !== null
      ? "Frontz"
      : `${match.paused ? "❚❚" : "▶"} ${matchClock(match)} ${pick.city.name} · Frontz`;
  if (document.title !== title) document.title = title;
}

function paint() {
  dress();
  nameTab();
  // In the menu, whatever was just picked goes to the friends too.
  if (match === null)
    lobby?.set({
      name: myName(),
      color: pick.color,
      city: pick.city.key,
      level: pick.level,
      mode: pick.mode,
      rules: pick.rules,
    });
  const open = ui.querySelector<HTMLElement>(".card");
  render(match === null ? menu() : hud(match), ui);
  // A menu opens at once and fades when it closes: what was just taken off
  // the page goes back on, out of reach, until it has faded.
  if (open === null || open.isConnected || calm) return;
  open.inert = true;
  open.style.pointerEvents = "none";
  document.body.append(open);
  open.animate({ opacity: [1, 0] }, 140).onfinish = () => open.remove();
}

let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const cam = renderer.cam;
  if (glide !== null) {
    const k = calm ? 1 : 1 - Math.exp(-dt * (glide.rate ?? 5));
    cam.x += (glide.x - cam.x) * k;
    cam.y += (glide.y - cam.y) * k;
    cam.scale += (glide.scale - cam.scale) * k;
    if (
      Math.abs(glide.scale - cam.scale) < 0.01 &&
      Math.hypot(glide.x - cam.x, glide.y - cam.y) < 0.3
    )
      glide = null;
  }
  // The menu's camera drifts out and back.
  if (match === null && !calm) cam.x += Math.sin(now / 9000) * 2.5 * dt;
  const pan = (520 / cam.scale) * dt;
  const key = (...codes: string[]) => (codes.some((c) => held.has(c)) ? 1 : 0);
  const dx = key("KeyD", "ArrowRight") - key("KeyA", "ArrowLeft");
  const dy = key("KeyS", "ArrowDown") - key("KeyW", "ArrowUp");
  if (dx !== 0 || dy !== 0) {
    cam.x += dx * pan;
    cam.y += dy * pan;
    glide = null;
  }
  const near = key("KeyE") - key("KeyQ");
  if (near !== 0 && match !== null)
    zoom(innerWidth / 2, innerHeight / 2, Math.exp(near * dt * 1.8));
  const want = match !== null && (surveying || surveyOn) ? 1 : 0;
  renderer.survey +=
    (want - renderer.survey) * (calm ? 1 : Math.min(1, dt * 16));
  if (Math.abs(want - renderer.survey) < 0.01) renderer.survey = want;
  labels.steered = steer?.id ?? 0;
  labels.trips = match?.trips ?? [];
  // Asked every frame: a tool that goes away under the mouse never says so.
  const over = touch.matches
    ? null
    : ui.querySelector<HTMLElement>(".builds button:hover");
  const sought = TOOLS.find((t) => t.key === over?.dataset.tool);
  labels.sought = sought === undefined ? null : (unitOf(sought) ?? "sleepers");
  const spot = renderer.spot;
  if (pointed !== 0) spot.id = pointed;
  spot.on = calm
    ? +(pointed !== 0)
    : Math.min(1, Math.max(0, spot.on + (pointed !== 0 ? 6 : -4) * dt));
  lit = calm ? +!dark : Math.min(1, Math.max(0, lit + (dark ? -4 : 2) * dt));
  cityCanvas.style.opacity = String(lit);
  // Unseen, the city would only take time from the next one.
  if (lit > 0) renderer.draw(calm ? 0 : now / 1000);
  if (match !== null)
    labels.match(
      match.view,
      colors,
      pointed === 0 ? eyedGang(match) : null,
      ghost,
      pointed === 0 ? reaches(match) : [],
      places,
      now,
      pointed,
      calm,
    );
  else labels.places([]);
  requestAnimationFrame(frame);
}

try {
  renderer = new CityRenderer(cityCanvas, () => void loadCity());
  labels = new Labels(input, renderer);
  paint();
  void loadCity();
  if (linkInHash() !== undefined) void enterLobby(linkInHash());
  requestAnimationFrame(frame);
} catch (e) {
  problem = e instanceof Error ? e.message : String(e);
  paint();
}

// Dev only: lets a script or the console play and inspect the running match.
if (import.meta.env.DEV) {
  void import("./stage").then((l) => {
    lab = l;
    void jump(new URLSearchParams(location.search).get("state") ?? "");
  });
  void import("./dev").then((d) =>
    d.devPanel({
      get match() {
        return match;
      },
      get lobby() {
        return lobby;
      },
      events,
      jump,
      show(l, text = "") {
        if (match !== null) leave();
        quitLobby();
        lobby = l;
        problem = text;
        paint();
      },
      enter: enterLobby,
      paint,
    }),
  );
  Object.assign(window, {
    frontz: {
      get match() {
        return match;
      },
      get renderer() {
        return renderer;
      },
      act,
      jump,
      sound,
      costs: () => costs,
      get lobby() {
        return lobby;
      },
      get invite() {
        return lobby?.invite;
      },
    },
  });
}
