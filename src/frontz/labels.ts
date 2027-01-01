/** Everything drawn over the city that isn't light: names, buildings, boats, vans. */
import {
  PlayerType,
  TrainType,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import { maxHealthWithVeterancy } from "@openfront/engine-lib/game/Veterancy";
import {
  BRIDGE_MAGNITUDE,
  isRoad as roadAt,
} from "@openfront/engine-lib/mapgen/TerrainBytes";
import type { GameView, PlayerView, UnitView } from "../client/view";
import { drawChopper } from "./chopper";
import { DETAIL } from "./cityLayer";
import { byLight } from "./day";
import type { CityRenderer, Rgb } from "./render";
import { join, type Point, snap, straighten } from "./routes";

// "heart-handshake-sharp" from Keyline Icons, like those in icons.ts.
const HANDSHAKE =
  "M15.2071 13.2071L18 16M11.7064 15.707L14.7494 18.7441M12 4.5L9.3679 7.4611C8.5998 8.3253 8.6384 9.6384 9.4559 10.4559C10.3087 11.3087 11.6913 11.3087 12.5441 10.4559L13.6409 9.3591C14.4938 8.5062 15.7275 8.0622 16.857 8.4854C18.8195 9.2209 20.1118 10.559 20.5 12.5L20.5235 12.6177M12 4.5C10.8426 3.5459 9.5 3 8 3C4.6862 3 2 5.5743 2 8.75C2 13.75 7.4376 17.1033 12 21C16.5624 17.1033 22 13.75 22 8.75C22 5.5743 19.3138 3 16 3C14.5 3 13.1574 3.5459 12 4.5Z";

/** How high the police fly in the tilted view, in metres. */
const HIGH = 90;

export const ICONS: Partial<Record<string, string>> = {
  [UnitType.City]: "M4 12 12 5l8 7M6.5 10.5V19h11v-8.5M10.5 19v-4.5h3V19",
  [UnitType.Port]:
    "M12 8v12M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4M8 11h8M4.5 14c.5 4 3.500 6 7.500 6s7-2 7.500-6",
  [UnitType.Factory]:
    "M3 8h10v8H3zM13 11h4.500l3 3v2H13M7 18.500a1.700 1.700 0 1 0 0-3.400 1.700 1.700 0 0 0 0 3.400M17 18.500a1.700 1.700 0 1 0 0-3.400 1.700 1.700 0 0 0 0 3.400",
  [UnitType.DefensePost]:
    "M3 12s3.500-5.500 9-5.500S21 12 21 12s-3.500 5.500-9 5.500S3 12 3 12M12 14.200a2.200 2.200 0 1 0 0-4.400 2.200 2.200 0 0 0 0 4.400",
  // Inside man: a badge.
  [UnitType.MissileSilo]:
    "M12 3.500l7 2.500v5.500c0 4.500-3 7.500-7 9-4-1.500-7-4.500-7-9V6zM9 11.800l2.200 2.200 4-4.200",
  // Lawyer: a briefcase.
  [UnitType.SAMLauncher]:
    "M3.500 8.500h17V19h-17zM9 8.500V5.500h6v3M3.500 13h17",
  raid: "M6 18.500v-5.500a6 6 0 0 1 12 0v5.500M4 18.500h16M12 3.500V2M4.800 6.500l-1.100-1M19.200 6.500l1.100-1",
  // The raid's siren, with a shield around it.
  sweep:
    "M12 2.500l8.500 3v6c0 5-3.500 8.500-8.500 10.500-5-2-8.500-5.500-8.500-10.500v-6zM8.500 15.500v-3a3.500 3.500 0 0 1 7 0v3M7 15.500h10M12 7V6",
  // Two eyes looking out of a manhole, with the cover on their head.
  sleepers:
    "M4.500 6a7.500 2.800 0 1 0 15 0a7.500 2.800 0 1 0-15 0M7.500 8.500v7M16.500 8.500v7M10.500 11.800v1.400M13.500 11.800v1.400M7.500 14.300c-3 .500-5 1.600-5 3 0 2.200 4.200 3.700 9.500 3.700s9.500-1.500 9.500-3.700c0-1.400-2-2.500-5-3",
  // From the side, on one long wave: more of them blur at the dock's size.
  // Not under UnitType.Warship: those are drawn as buildings.
  speedboat:
    "M2.500 9.500h19c-.700 3.700-3 6-7 6H4.500zM7 9.500V4.500h4.500l4.500 5M2.500 20c3.200 0 3.200-1.500 6.300-1.500s3.200 1.500 6.400 1.500 3.200-1.500 6.300-1.500",
  // The ring around a rival: over the border, by water, crew to a friend.
  attack: "M3.500 12h11M10.500 7.500l4.500 4.500-4.500 4.500M19.500 4v16",
  boat: "M3.500 15h17l-2.500 4.500H6zM11.500 15V4l6 7.500h-6",
  help: "M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7M3 19.500a6 6 0 0 1 12 0M18.500 8v6M15.500 11h6",
  cash: "M3 7h18v10H3zM12 14.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5",
  // The truce's heart, broken: a line across the handshake can't be read this small.
  betray:
    "M12 4.5C10.8426 3.5459 9.5 3 8 3C4.6862 3 2 5.5743 2 8.75C2 13.75 7.4376 17.1033 12 21C16.5624 17.1033 22 13.75 22 8.75C22 5.5743 19.3138 3 16 3C14.5 3 13.1574 3.5459 12 4.5L9.5 9l5 3.500-2.500 4",
  truce: HANDSHAKE,
  // For the news: a flag planted, a light bulb, a clock and a disk.
  win: "M5.500 21V4h13l-3 4.500 3 4.500h-13",
  tip: "M9 18h6M10 21h4M8.500 15a6.500 6.500 0 1 1 7 0v.500h-7z",
  time: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7v5l3.500 2",
  save: "M4 4h13l3 3v13H4zM8 4v5h7V4M8 20v-6h8v6",
  // By the name of a gang that someone plays.
  player:
    "M12 11.500a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 20.500c0-4 3.500-6 8-6s8 2 8 6",
  // The cash, with a corner cut out for a cross.
  embargo:
    "M21 11V5H3v10h9.500M12 12.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5M16 14l5.500 5.500M21.500 14l-5.500 5.500",
};
/** Another person's gang, not yours and not the computer's. */
export const isPlayed = (p: PlayerView) =>
  p.type() === PlayerType.Human && !p.isMe();

const paths = new Map<string, Path2D>();
/** What stands on the map: the plain icons, with a theme's own on top. */
export function setIcons(own: typeof ICONS = {}) {
  for (const [k, d] of Object.entries({ ...ICONS, ...own }))
    paths.set(k, new Path2D(d));
}
setIcons();

interface Wait {
  left: number;
  total: number;
}
/** Ticks until a building works: still being set up, or used and not ready again. */
function waitOf(u: UnitView, view: GameView): Wait | null {
  const cfg = view.config();
  const type = u.type();
  let from: number;
  let total: number;
  if (u.isUnderConstruction()) {
    from = u.state.constructionStartTick ?? view.ticks();
    total = cfg.unitInfo(type).constructionDuration ?? 0;
  } else if (
    (type === UnitType.MissileSilo || type === UnitType.SAMLauncher) &&
    u.isInCooldown()
  ) {
    from = Math.min(...u.missileTimerQueue());
    total =
      type === UnitType.SAMLauncher ? cfg.SAMCooldown() : cfg.SiloCooldown();
  } else return null;
  return { left: Math.max(0, from + total - view.ticks()), total };
}

/** The stretches straightened so far in the match, by their tiles. */
const laid = new WeakMap<GameView, Map<string, Point[]>>();

/** What a route from the engine adds to the lines there, in tiles. */
function lay(view: GameView, tiles: number[], lines: Point[][]): Point[][] {
  let known = laid.get(view);
  // Every spot the pointer passes with a building in hand adds a few.
  if (known === undefined || known.size > 1000)
    laid.set(view, (known = new Map()));
  const isRoad = (x: number, y: number) => {
    const t = view.ref(Math.floor(x), Math.floor(y));
    return view.isLand(t) && roadAt(view.magnitude(t));
  };
  const route = tiles.map((t) => ({ x: view.x(t) + 0.5, y: view.y(t) + 0.5 }));
  return join(route, lines, isRoad, (part) => {
    const key = part.map((p) => `${p.x},${p.y}`).join();
    let line = known.get(key);
    if (line === undefined) known.set(key, (line = straighten(part, isRoad)));
    return line;
  });
}

/** One set of lines for all the routes: each adds only what isn't there yet. */
function layAll(view: GameView, routes: Iterable<number[]>, there: Point[][]) {
  const lines = [...there];
  for (const tiles of routes) lines.push(...lay(view, tiles, lines));
  return lines.slice(there.length);
}

export interface Ghost {
  icon: string;
  x: number;
  y: number;
  ok: boolean;
  /** The van routes it would add, tile by tile. */
  routes: number[][];
  /** A raid's way there, and the step where a lawyer stops it, or -1. */
  flight?: { way: number[]; stop: number };
  /** Your crew's way through the sewers. */
  dig?: Point[];
  /** Ticks it would take to get there. */
  time?: number;
}
/** Your crew in the sewers. */
export interface Trip {
  way: Point[];
  ticks: number;
  until: number;
}
/** A circle of ground something covers, in tiles. */
export interface Reach {
  x: number;
  y: number;
  r: number;
  color: Rgb;
  /** Dashed: about to happen, not standing cover. */
  threat?: boolean;
  /** Hatched: what you're aiming comes to nothing here. */
  barred?: boolean;
}
export interface Place {
  name: string;
  x: number;
  y: number;
}

/** What can't be done. */
export const NO: Rgb = [255, 120, 100];

export const css = (c: Rgb, a = 1) => `rgb(${byLight(c).join(" ")} / ${a})`;
/** What is written, and what it stands on. By day css() swaps them. */
const INK: Rgb = [255, 255, 255];
const PAPER: Rgb = [0, 0, 0];
/** The engine counts in thousands of troops; a gang counts heads. */
export const crew = (troops: number) =>
  Math.floor(troops / 100).toLocaleString("en-US");

/** An attack you're in, by land: who sent how many, and where they fight. */
export interface Front {
  troops: number;
  color: Rgb;
  atMe: boolean;
  spots: { x: number; y: number }[];
}

/** Tiles to the side of a square of bridges. */
const PATCH = 8;

export class Labels {
  /** By attack id. */
  fronts = new Map<string, Front>();
  trips: Trip[] = [];
  /** The speedboat about to get its orders, or 0. */
  steered = 0;
  /** What the tool under the pointer makes: while there are any, the rest fades. */
  sought: UnitType | "sleepers" | null = null;
  /** Where each front's tags are drawn, on their way to its spots. */
  private tags = new Map<string, { x: number; y: number }[]>();
  private tagsAt = 0;
  private ctx: CanvasRenderingContext2D;
  /** Where each moving unit was and is, to glide it between ticks. */
  /** Where each van and boat is drawn, a little behind where it is, and its wake. */
  private readonly glides = new Map<
    number,
    { x: number; y: number; wx: number; wy: number; at: number }
  >();
  private moves = new Map<
    number,
    {
      x0: number;
      y0: number;
      x: number;
      y: number;
      at: number;
      from: { x: number; y: number };
    }
  >();

  private pulses: {
    x: number;
    y: number;
    color: Rgb;
    /** Radius it reaches, in pixels. */
    size: number;
    at: number;
    from?: { x: number; y: number };
  }[] = [];

  private payments: { x: number; y: number; text: string; at: number }[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private r: CityRenderer,
  ) {
    this.ctx = canvas.getContext("2d")!;
  }

  /** The way vans take between buildings, and the same cut up by gang. */
  private lines: Point[][] = [];
  private linesOf: { view: GameView; rails: string } | null = null;
  private ghostLines: { routes: number[][]; path: Path2D } | null = null;
  private routes = new Map<number, Path2D>();

  /** Called once a tick; the routes only move with the camera in between. */
  setRoutes(view: GameView) {
    this.routes.clear();
    const rails = [...view.railroads().keys()].join();
    if (this.linesOf?.view !== view || this.linesOf.rails !== rails) {
      this.linesOf = { view, rails };
      this.lines = layAll(view, view.railroads().values(), []);
      this.ghostLines = null;
    }
    for (const line of this.lines) {
      let id = 0;
      let path: Path2D | undefined;
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1], line[i]];
        const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y));
        for (let k = 0; k < steps; k++) {
          const x = a.x + ((b.x - a.x) * k) / steps;
          const y = a.y + ((b.y - a.y) * k) / steps;
          // It changes colour at a border, but not on a bridge, which is nobody's.
          const owner =
            view.ownerID(view.ref(Math.floor(x), Math.floor(y))) || id;
          if (path !== undefined && owner === id) continue;
          path?.lineTo(x, y);
          id = owner;
          path = this.routes.get(id);
          if (path === undefined) this.routes.set(id, (path = new Path2D()));
          path.moveTo(x, y);
        }
        path?.lineTo(b.x, b.y);
      }
    }
  }

  /** The ground where a raid would be called off, as one hatched area. */
  private drawBarred(areas: Reach[]) {
    if (areas.length === 0) return;
    const c = this.ctx;
    const s = this.r.cam.scale;
    const low = Math.cos(this.r.cam.tilt);
    const all = new Path2D();
    for (const a of areas) {
      const [x, y] = this.r.toScreen(a.x + 0.5, a.y + 0.5);
      all.moveTo(x + a.r * s, y);
      all.ellipse(x, y, a.r * s, a.r * s * low, 0, 0, Math.PI * 2);
    }
    c.save();
    c.lineWidth = 3;
    c.strokeStyle = css(NO, 0.9);
    c.stroke(all);
    // Where two overlap, the line between them goes.
    c.clip(all);
    c.fillStyle = css(NO, 0.16);
    c.fill(all);
    c.beginPath();
    const { clientWidth: w, clientHeight: h } = this.canvas;
    // Tied to the ground, so the hatching doesn't swim when the map moves.
    const [ox, oy] = this.r.toScreen(0, 0);
    const gap = 12;
    for (let x = ((ox + oy) % gap) - gap; x < w + h; x += gap) {
      c.moveTo(x, 0);
      c.lineTo(x - h, h);
    }
    c.lineWidth = 1.5;
    c.strokeStyle = css(NO, 0.45);
    c.stroke();
    c.restore();
  }

  /** The way a raid would fly, up to where it's called off. */
  private drawFlight(
    view: GameView,
    { way, stop }: { way: number[]; stop: number },
  ) {
    const c = this.ctx;
    const line = new Path2D();
    const seen = stop === -1 ? way : way.slice(0, stop + 1);
    for (const [i, t] of seen.entries()) {
      const p = { x: view.x(t) + 0.5, y: view.y(t) + 0.5 };
      if (i === 0) line.moveTo(p.x, p.y);
      else line.lineTo(p.x, p.y);
    }
    this.drawRoute(line, stop === -1 ? INK : NO, true);
    if (stop === -1) return;
    const [x, y] = this.r.toScreen(
      view.x(way[stop]) + 0.5,
      view.y(way[stop]) + 0.5,
    );
    c.beginPath();
    c.moveTo(x - 7, y - 7);
    c.lineTo(x + 7, y + 7);
    c.moveTo(x + 7, y - 7);
    c.lineTo(x - 7, y + 7);
    c.lineWidth = 7;
    c.strokeStyle = css(PAPER);
    c.stroke();
    c.lineWidth = 3;
    c.strokeStyle = css(NO);
    c.stroke();
  }

  private drawDig(way: Point[]) {
    const line = new Path2D();
    for (const [i, p] of way.entries())
      if (i === 0) line.moveTo(p.x, p.y);
      else line.lineTo(p.x, p.y);
    this.drawRoute(line, INK, true);
  }

  /** The way underground, the crew on it, and how long until they come up. */
  private drawTrip(view: GameView, t: Trip) {
    const c = this.ctx;
    const left = Math.max(0, t.until - view.ticks());
    const done = 1 - left / t.ticks;
    this.drawDig(t.way);
    const end = t.way[t.way.length - 1];
    const legs = t.way.slice(1).map((b, i) => {
      const a = t.way[i];
      return { a, b, long: Math.hypot(b.x - a.x, b.y - a.y) };
    });
    let gone = done * legs.reduce((sum, l) => sum + l.long, 0);
    let at = end;
    for (const { a, b, long } of legs) {
      if (gone <= long) {
        const k = gone / long;
        at = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
        break;
      }
      gone -= long;
    }
    const [x, y] = this.r.toScreen(at.x, at.y);
    c.beginPath();
    c.arc(x, y, 5, 0, Math.PI * 2);
    c.fillStyle = css(INK);
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = css(PAPER);
    c.stroke();
    this.plate(paths.get("sleepers")!, end.x, end.y, INK, 1, false);
    this.countdown(end.x, end.y, INK, { left, total: t.ticks });
  }

  /** Faint: always there, so it stays behind the buildings and the vans. */
  private drawRoute(path: Path2D, color: Rgb, dashed = false, faint = false) {
    const c = this.ctx;
    const s = this.r.cam.scale;
    // The path goes onto the screen, not the pen: tilted, that would be oval.
    const line = new Path2D();
    line.addPath(path, this.r.matrix());
    c.save();
    c.lineJoin = "round";
    const wide = Math.max(1.5, Math.min(faint ? 2 : 3, s * 0.5));
    c.lineWidth = wide + (faint ? 2 : 3);
    c.strokeStyle = css(PAPER, faint ? 0.45 : 0.7);
    c.stroke(line);
    c.lineWidth = wide;
    c.strokeStyle = css(color, faint ? 0.6 : 1);
    if (dashed) c.setLineDash([5, 6]);
    c.stroke(line);
    c.restore();
  }

  private begin() {
    const dpr = Math.min(devicePixelRatio, 2);
    const w = Math.round(this.canvas.clientWidth * dpr);
    const h = Math.round(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.clearRect(0, 0, w, h);
    this.ctx.textAlign = "center";
    this.ctx.textBaseline = "alphabetic";
    this.ctx.lineJoin = "round";
  }

  private text(s: string, x: number, y: number, fill: string) {
    this.ctx.strokeText(s, x, y);
    this.ctx.fillStyle = fill;
    this.ctx.fillText(s, x, y);
  }

  /** A canvas can't ask the font for equal digits, so each gets an equal cell. */
  private number(s: string, x: number, y: number, fill: string) {
    const c = this.ctx;
    const cell = c.measureText("0").width * 0.95;
    const wide = [...s].map((ch) =>
      ch >= "0" && ch <= "9" ? cell : c.measureText(ch).width,
    );
    const draw = (put: (ch: string, at: number) => void) => {
      let left = x - wide.reduce((a, b) => a + b, 0) / 2;
      [...s].forEach((ch, i) => {
        put(ch, left + wide[i] / 2);
        left += wide[i];
      });
    };
    draw((ch, at) => c.strokeText(ch, at, y));
    c.fillStyle = fill;
    draw((ch, at) => c.fillText(ch, at, y));
  }

  /** How many are fighting, on each stretch of an attack's front line. */
  private drawFronts(now: number) {
    const c = this.ctx;
    const k = 1 - Math.exp(-Math.min(0.1, (now - this.tagsAt) / 1000) * 9);
    this.tagsAt = now;
    for (const id of this.tags.keys())
      if (!this.fronts.has(id)) this.tags.delete(id);
    c.font = `700 12px "Satoshi", "Mona Sans Variable", sans-serif`;
    for (const [id, f] of this.fronts) {
      const old = this.tags.get(id) ?? [];
      const tags = f.spots.map((to) => {
        // The spots come in no fixed order: carry on from the closest tag.
        let near = -1;
        let best = 80;
        old.forEach((o, i) => {
          const d = Math.hypot(o.x - to.x, o.y - to.y);
          if (d < best) [near, best] = [i, d];
        });
        if (near < 0) return { ...to };
        const [from] = old.splice(near, 1);
        return {
          x: from.x + (to.x - from.x) * k,
          y: from.y + (to.y - from.y) * k,
        };
      });
      this.tags.set(id, tags);
      const text = crew(f.troops);
      const w = c.measureText(text.replace(/\d/g, "0")).width + 15;
      for (const t of tags) {
        const [x, y] = this.r.toScreen(t.x + 0.5, t.y + 0.5);
        const left = Math.round(x - w / 2);
        const top = Math.round(y - 9);
        c.fillStyle = css(PAPER, 0.5);
        c.fillRect(left - 1, top - 1, w + 2, 20);
        c.fillStyle = f.atMe ? css(INK) : css(PAPER);
        c.fillRect(left, top, w, 18);
        c.fillStyle = css(f.color);
        c.fillRect(left, top, 4, 18);
        c.lineWidth = 0.01;
        c.strokeStyle = "transparent";
        this.number(
          text,
          left + 2 + w / 2,
          top + 13.5,
          f.atMe ? css(PAPER) : css(INK),
        );
      }
    }
  }

  places(places: Place[]) {
    this.begin();
    this.drawPlaces(places);
  }

  /**
   * A ring that opens on a spot. With `from`, crew run there first, and the
   * ring opens when they arrive.
   */
  pulse(
    x: number,
    y: number,
    color: Rgb,
    size: number,
    from?: { x: number; y: number },
  ) {
    this.pulses.push({ x, y, color, size, from, at: performance.now() });
  }

  private drawPulses(now: number) {
    const c = this.ctx;
    this.pulses = this.pulses.filter((p) => now - p.at < 1300);
    for (const p of this.pulses) {
      const [x, y] = this.r.toScreen(p.x, p.y);
      let t = (now - p.at) / 700;
      if (p.from !== undefined) {
        const [fx, fy] = this.r.toScreen(p.from.x, p.from.y);
        const len = Math.max(1, Math.hypot(x - fx, y - fy));
        for (let i = 0; i < 9; i++) {
          const run = (now - p.at - i * 22) / 380;
          if (run <= 0 || run >= 1) continue;
          const k = 1 - (1 - run) ** 3;
          const side = (((i * 5) % 9) - 4) * 2.2 * Math.sin(k * Math.PI);
          c.beginPath();
          c.arc(
            fx + (x - fx) * k - ((y - fy) / len) * side,
            fy + (y - fy) * k + ((x - fx) / len) * side,
            2,
            0,
            Math.PI * 2,
          );
          c.fillStyle = css(p.color, 1 - run * 0.5);
          c.fill();
        }
        t = (now - p.at - 380) / 700;
      }
      if (t <= 0 || t >= 1) continue;
      const ease = 1 - (1 - t) ** 3;
      c.beginPath();
      c.arc(x, y, p.size * ease, 0, Math.PI * 2);
      c.lineWidth = 1 + 4 * (1 - t);
      c.strokeStyle = css(p.color, 1 - t);
      c.stroke();
    }
  }

  /** Cash that just came in at a building. */
  paid(x: number, y: number, text: string) {
    this.payments.push({ x, y, text, at: performance.now() });
  }

  /** Each floats up from its building and fades. `calm`: it only fades. */
  private drawPayments(now: number, calm: boolean) {
    this.payments = this.payments.filter((p) => now - p.at < 1500);
    const c = this.ctx;
    c.save();
    c.font = `700 14px "Satoshi", "Mona Sans Variable", sans-serif`;
    c.lineWidth = 4;
    c.strokeStyle = css(PAPER, 0.6);
    for (const p of this.payments) {
      const t = Math.max(0, (now - p.at) / 1500);
      const [x, y] = this.r.toScreen(p.x, p.y);
      const up = calm ? 0 : 26 * (1 - (1 - t) ** 3);
      c.globalAlpha = Math.min(1, (1 - t) * 2.5);
      this.number(p.text, x, y - this.plateSize() / 2 - 6 - up, css(INK));
    }
    c.restore();
  }

  private drawPlaces(places: Place[]) {
    const c = this.ctx;
    c.font = `600 14px "Satoshi", "Mona Sans Variable", sans-serif`;
    c.lineWidth = 4;
    c.strokeStyle = css(PAPER, 0.5);
    const drawn: { x: number; y: number; w: number }[] = [];
    for (const p of places) {
      const [x, y] = this.r.toScreen(p.x, p.y);
      const w = c.measureText(p.name).width / 2 + 6;
      if (
        drawn.some((d) => Math.abs(d.y - y) < 20 && Math.abs(d.x - x) < d.w + w)
      )
        continue;
      drawn.push({ x, y, w });
      this.text(p.name, x, y, css(INK, 0.82));
    }
  }

  match(
    view: GameView,
    colors: Map<number, Rgb>,
    eyed: PlayerView | null,
    ghost: Ghost | null,
    reaches: Reach[],
    places: Place[],
    now: number,
    /** The one gang to show, or 0 for all of them. */
    only = 0,
    calm = false,
  ) {
    this.begin();
    if (view.inSpawnPhase()) this.drawPlaces(places);
    const c = this.ctx;
    const s = this.r.cam.scale;
    const seen = new Set<number>();

    this.drawBarred(reaches.filter((a) => a.barred));
    for (const a of reaches) {
      if (a.barred) continue;
      const [x, y] = this.r.toScreen(a.x + 0.5, a.y + 0.5);
      c.beginPath();
      c.ellipse(
        x,
        y,
        a.r * s,
        a.r * s * Math.cos(this.r.cam.tilt),
        0,
        0,
        Math.PI * 2,
      );
      c.fillStyle = css(a.color, 0.09);
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = css(a.color, 0.9);
      c.setLineDash(a.threat === true ? [7, 6] : []);
      c.stroke();
    }
    c.setLineDash([]);

    const { sought } = this;
    const some =
      sought === "sleepers"
        ? this.trips.length > 0
        : sought !== null && view.units(sought).length > 0;
    const rest = some ? 0.2 : 1;
    c.globalAlpha = rest;
    // Until a match's first tick these are still the last one's.
    const routes = this.linesOf?.view === view ? this.routes : [];
    for (const [id, path] of routes)
      if (only === 0 || only === id)
        this.drawRoute(path, colors.get(id) ?? [200, 200, 200], false, true);
    if (ghost !== null && ghost.routes.length > 0) {
      if (this.ghostLines?.routes !== ghost.routes) {
        const path = new Path2D();
        for (const line of layAll(view, ghost.routes, this.lines))
          for (const [i, p] of line.entries())
            if (i === 0) path.moveTo(p.x, p.y);
            else path.lineTo(p.x, p.y);
        this.ghostLines = { routes: ghost.routes, path };
      }
      this.drawRoute(this.ghostLines.path, [255, 255, 255], true);
    }

    for (const u of view.units()) {
      if (only !== 0 && u.owner().smallID() !== only) {
        seen.add(u.id());
        continue;
      }
      const tile = u.tile();
      const x = view.x(tile) + 0.5;
      const y = view.y(tile) + 0.5;
      const color = colors.get(u.owner().smallID()) ?? [200, 200, 200];
      const type = u.type();
      c.globalAlpha = type === sought ? 1 : rest;
      const icon = paths.get(type);
      if (icon !== undefined) {
        const wait = waitOf(u, view);
        this.plate(icon, x, y, color, u.level(), wait !== null);
        if (wait !== null) this.countdown(x, y, color, wait);
        continue;
      }
      seen.add(u.id());
      let m = this.moves.get(u.id());
      if (m === undefined)
        this.moves.set(
          u.id(),
          (m = { x0: x, y0: y, x, y, at: now, from: { x, y } }),
        );
      else if (m.x !== x || m.y !== y) {
        const t = Math.min(1, (now - m.at) / 110);
        m = {
          x0: m.x0 + (m.x - m.x0) * t,
          y0: m.y0 + (m.y - m.y0) * t,
          x,
          y,
          at: now,
          from: m.from,
        };
        this.moves.set(u.id(), m);
      }
      const t = Math.min(1, (now - m.at) / 110);
      const gx = m.x0 + (m.x - m.x0) * t;
      const gy = m.y0 + (m.y - m.y0) * t;
      const [sx, sy] = this.r.toScreen(gx, gy);
      let air = { x: gx, y: gy };
      let angle = Math.atan2(m.y - m.y0, m.x - m.x0);
      const target = u.targetTile();
      if (
        target !== undefined &&
        (type === UnitType.AtomBomb || type === UnitType.HydrogenBomb)
      ) {
        // Its spots are whole tiles, a little off its line: keep it on there.
        const { from } = m;
        angle = Math.atan2(
          view.y(target) + 0.5 - from.y,
          view.x(target) + 0.5 - from.x,
        );
        const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
        const along = (gx - from.x) * ux + (gy - from.y) * uy;
        air = { x: from.x + ux * along, y: from.y + uy * along };
      }
      if (type === UnitType.Train) {
        // One van per delivery: skip the carriages.
        if (u.trainType() !== TrainType.Engine) continue;
        const to = snap({ x: gx, y: gy }, this.lines);
        const g = this.glide(u.id(), to.x, to.y, now);
        const [vx, vy] = this.r.toScreen(g.x, g.y);
        const nose = Math.atan2(to.y - g.y, to.x - g.x);
        this.vehicle(vx, vy, nose, Math.max(5, s * 1.6), color, false);
      } else if (type === UnitType.AtomBomb) {
        this.chopper(air.x, air.y, angle, Math.max(9, s * 2.4), now);
      } else if (type === UnitType.HydrogenBomb) {
        // A sweep comes as three, the outer two a little behind.
        const size = Math.max(10, s * 2.8);
        for (const side of [-1, 1, 0]) {
          const back = side === 0 ? 0 : size * 2.4;
          const out = side * size * 2.2;
          this.chopper(
            air.x - (Math.cos(angle) * back + Math.sin(angle) * out) / s,
            air.y - (Math.sin(angle) * back - Math.cos(angle) * out) / s,
            angle,
            size,
            now + side * 90,
          );
        }
      } else if (type === UnitType.Shell) {
        c.beginPath();
        c.arc(sx, sy, Math.max(1.5, s * 0.35), 0, Math.PI * 2);
        c.fillStyle = css(INK);
        c.fill();
      } else if (type === UnitType.Warship) {
        const g = this.glide(u.id(), gx, gy, now);
        const [bx, by] = this.r.toScreen(g.x, g.y);
        const nose = Math.atan2(g.y - g.wy, g.x - g.wx);
        const size = Math.max(12, s * 3);
        this.underBridges(view, bx, by, size * 2.1, () =>
          this.speedboat(bx, by, nose, size, color),
        );
        if (u.id() === this.steered) {
          c.beginPath();
          c.arc(bx, by, Math.max(18, s * 4.5), 0, Math.PI * 2);
          c.lineWidth = 2;
          c.strokeStyle = css(INK);
          c.stroke();
        }
        const max = maxHealthWithVeterancy(
          view.config().unitInfo(type).maxHealth ?? 1,
          u.veterancy(),
          view.config().warshipVeterancyHealthBonus(),
        );
        if (u.health() < max) {
          const w = Math.max(20, s * 5);
          const top = by - Math.max(12, s * 3) - 5;
          c.fillStyle = css(PAPER, 0.7);
          c.fillRect(bx - w / 2 - 1, top - 1, w + 2, 5);
          c.fillStyle = css(color);
          c.fillRect(bx - w / 2, top, (w * u.health()) / max, 3);
        }
      } else if (type === UnitType.SAMMissile) {
        c.fillStyle = css(INK);
        c.fillRect(sx - 2.5, sy - 3.5, 5, 7);
      } else if (
        type === UnitType.TransportShip ||
        type === UnitType.TradeShip
      ) {
        const raid = type === UnitType.TransportShip;
        const on = this.onCourse(view, u);
        const g = this.glide(u.id(), on?.x ?? gx, on?.y ?? gy, now);
        const [bx, by] = this.r.toScreen(g.x, g.y);
        const nose = Math.atan2(g.y - g.wy, g.x - g.wx);
        const size = Math.max(raid ? 9 : 6, s * (raid ? 2.6 : 1.8));
        this.underBridges(view, bx, by, size * 1.3, () =>
          this.vehicle(bx, by, nose, size, color, true),
        );
        if (raid && s > 1.6) {
          c.font = `700 13px "Satoshi", "Mona Sans Variable", sans-serif`;
          c.lineWidth = 4;
          c.strokeStyle = css(PAPER, 0.5);
          this.number(crew(u.troops()), bx, by - 11, css(INK));
        }
      }
    }
    for (const id of this.moves.keys())
      if (!seen.has(id)) {
        this.moves.delete(id);
        this.glides.delete(id);
      }

    c.globalAlpha = rest;
    this.drawPulses(now);
    const linked = eyed === null ? new Set<number>() : this.truces(eyed);
    for (const p of view.playerViews()) {
      if (only !== 0 && p.smallID() !== only) continue;
      const n = p.nameLocation();
      if (view.inSpawnPhase() && n !== undefined && p.numTilesOwned() > 0) {
        // Starting corners are a few tiles wide: mark them at any zoom.
        const [x, y] = this.r.toScreen(n.x, n.y);
        if (p.type() === PlayerType.Human) {
          this.badge(p, x, y, colors.get(p.smallID()) ?? [140, 140, 140]);
          continue;
        }
        const big = p.type() !== PlayerType.Bot;
        c.beginPath();
        c.arc(x, y, big ? 5.5 : 3, 0, Math.PI * 2);
        c.fillStyle = css(colors.get(p.smallID()) ?? [140, 140, 140]);
        c.fill();
        c.lineWidth = 2;
        c.strokeStyle = css(PAPER);
        c.stroke();
        continue;
      }
      if (
        !p.isAlive() ||
        p.numTilesOwned() === 0 ||
        n === undefined ||
        n.size === 0
      )
        continue;
      const me = p.isMe();
      const size = Math.min(24, n.size * s * 0.58);
      const truce = view.myPlayer()?.isAlliedWith(p) === true;
      const emoji =
        p.type() === PlayerType.Human
          ? p.outgoingEmojis()[0]?.message
          : undefined;
      if (
        size < 9 &&
        !me &&
        !isPlayed(p) &&
        !truce &&
        view.myPlayer()?.isOnSameTeam(p) !== true &&
        emoji === undefined &&
        only === 0 &&
        !linked.has(p.smallID())
      )
        continue;
      const px = Math.max(me ? 13 : 10, size);
      const [x, y] = this.r.toScreen(n.x, n.y);
      if (
        x < -200 ||
        y < -60 ||
        x > this.canvas.clientWidth + 200 ||
        y > this.canvas.clientHeight + 60
      )
        continue;
      c.strokeStyle = css(PAPER, 0.5);
      c.lineWidth = Math.max(2, px * 0.12);
      c.font = `${p.type() === PlayerType.Bot ? 500 : 700} expanded ${px}px "Satoshi", "Mona Sans Variable", sans-serif`;
      this.text(p.displayName(), x, y, css(INK));
      const signs: string[] = [];
      if (isPlayed(p)) signs.push("player");
      if (truce) signs.push("truce");
      if (view.myPlayer()?.hasEmbargo(p) === true) signs.push("embargo");
      const side = px * 1.25;
      const left = x - c.measureText(p.displayName()).width / 2;
      for (const [i, sign] of signs.entries())
        this.sign(sign, left - side * (0.7 + i * 1.15), y - px * 0.36, side);
      if (emoji !== undefined) {
        c.font = `${Math.max(30, px * 1.6)}px sans-serif`;
        c.fillStyle = css(INK);
        c.fillText(emoji, x, y - px * 1.2);
      }
      const small = Math.max(10, px * 0.6);
      c.font = `500 ${small}px "Satoshi", "Mona Sans Variable", sans-serif`;
      c.lineWidth = Math.max(2, small * 0.18);
      this.number(crew(p.troops()), x, y + small * 1.35, css(INK, 0.9));
    }

    if (only === 0) this.drawFronts(now);
    if (only === 0) this.drawPayments(now, calm);

    c.globalAlpha = sought === "sleepers" ? 1 : rest;
    if (only === 0) for (const t of this.trips) this.drawTrip(view, t);
    c.globalAlpha = 1;
    if (ghost?.flight !== undefined) this.drawFlight(view, ghost.flight);
    if (ghost?.dig !== undefined) this.drawDig(ghost.dig);
    if (ghost !== null) {
      this.plate(
        paths.get(ghost.icon)!,
        ghost.x + 0.5,
        ghost.y + 0.5,
        ghost.ok ? [255, 255, 255] : NO,
        1,
        !ghost.ok,
      );
      if (ghost.time !== undefined)
        this.countdown(ghost.x + 0.5, ghost.y + 0.5, INK, {
          left: ghost.time,
          total: 0,
        });
    }
  }

  /** Ties a gang to everyone it has a truce with. Returns all their ids. */
  private truces(p: PlayerView): Set<number> {
    const c = this.ctx;
    const ids = new Set([p.smallID()]);
    const from = p.nameLocation();
    for (const o of p.allies()) {
      const to = o.nameLocation();
      if (from === undefined || to === undefined || !o.isAlive()) continue;
      ids.add(o.smallID());
      const [ax, ay] = this.r.toScreen(from.x, from.y);
      const [bx, by] = this.r.toScreen(to.x, to.y);
      c.beginPath();
      c.moveTo(ax, ay);
      c.lineTo(bx, by);
      c.lineWidth = 5;
      c.strokeStyle = css(PAPER, 0.6);
      c.stroke();
      c.lineWidth = 2;
      c.strokeStyle = css(INK);
      c.stroke();
      // On a short line it would sit on the names.
      if (Math.hypot(bx - ax, by - ay) < 180) continue;
      const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
      c.beginPath();
      c.arc(mx, my, 13, 0, Math.PI * 2);
      c.fillStyle = css(PAPER);
      c.fill();
      this.sign("truce", mx, my, 16);
    }
    return ids;
  }

  private sign(key: string, x: number, y: number, side: number) {
    const c = this.ctx;
    const icon = paths.get(key)!;
    c.save();
    c.translate(x - side / 2, y - side / 2);
    c.scale(side / 24, side / 24);
    c.lineCap = "round";
    c.strokeStyle = css(PAPER, 0.5);
    c.lineWidth = 5;
    c.stroke(icon);
    c.lineWidth = 2.2;
    c.strokeStyle = css(INK);
    c.stroke(icon);
    c.restore();
  }

  /** A player's starting corner: a ring around the dot, and a name. */
  private badge(p: PlayerView, x: number, y: number, color: Rgb) {
    const c = this.ctx;
    const r = p.isMe() ? 9 : 8;
    const disc = (size: number, fill: string) => {
      c.beginPath();
      c.arc(x, y, size, 0, Math.PI * 2);
      c.fillStyle = fill;
      c.fill();
    };
    // A dot with a ring around it, edged so it stands out on any ground.
    disc(r + 1.5, css(PAPER));
    disc(r, css(color));
    disc(r - 2, css(PAPER));
    disc(r - 4, css(color));
    c.font = `700 expanded 14px "Satoshi", "Mona Sans Variable", sans-serif`;
    c.strokeStyle = css(PAPER, 0.7);
    c.lineWidth = 4;
    this.text(p.displayName(), x, y - r - 7, css(INK));
  }

  /**
   * Hangs under a building that doesn't work yet: the seconds to go, on a tag
   * that fills up with the gang's colour.
   */
  private countdown(x: number, y: number, color: Rgb, { left, total }: Wait) {
    const c = this.ctx;
    const [sx, sy] = this.r.toScreen(x, y);
    const size = this.plateSize();
    const w = Math.max(size, 24);
    const h = 14;
    const line = Math.max(1.5, size * 0.08);
    const x0 = sx - w / 2;
    const top = sy + size / 2 + line + 1;
    c.fillStyle = css(PAPER);
    c.fillRect(x0, top, w, h);
    c.fillStyle = css(color, 0.4);
    c.fillRect(x0, top, total === 0 ? w : w * (1 - left / total), h);
    c.lineWidth = line;
    c.strokeStyle = css(color);
    c.strokeRect(x0, top, w, h);
    c.font = `700 10.5px "Satoshi", "Mona Sans Variable", sans-serif`;
    // The tag is backing enough: no outline around the digits.
    c.strokeStyle = "transparent";
    this.number(
      `${Math.max(1, Math.ceil(left / 10))}s`,
      sx,
      top + h / 2 + 3.7,
      css(INK),
    );
  }

  /** How wide a building's icon is, in pixels. */
  plateSize() {
    return Math.max(14, Math.min(24, this.r.cam.scale * 4));
  }

  private plate(
    icon: Path2D,
    x: number,
    y: number,
    color: Rgb,
    level: number,
    faint: boolean,
  ) {
    const c = this.ctx;
    const [sx, sy] = this.r.toScreen(x, y);
    const size = this.plateSize();
    c.save();
    c.translate(sx, sy);
    if (faint) c.globalAlpha *= 0.55;
    c.beginPath();
    c.rect(-size / 2, -size / 2, size, size);
    c.fillStyle = css(PAPER);
    c.fill();
    c.lineWidth = Math.max(1.5, size * 0.08);
    c.strokeStyle = css(color);
    c.stroke();
    c.strokeStyle = css(INK);
    c.scale(size / 24, size / 24);
    c.translate(-12, -12);
    c.lineCap = "round";
    c.lineWidth = 2.2;
    c.stroke(icon);
    c.restore();
    if (level > 1) {
      c.font = `800 ${size * 0.5}px "Satoshi", "Mona Sans Variable", sans-serif`;
      c.lineWidth = 4;
      c.strokeStyle = css(PAPER);
      this.number(String(level), sx + size * 0.52, sy - size * 0.28, css(INK));
    }
  }

  /**
   * Where a boat is on its route with the steps between tiles evened out: a
   * line that is only a little slanted goes in long, low stairs, which the
   * glide would follow. Null if it isn't on a route we know.
   */
  private onCourse(view: GameView, u: UnitView): Point | null {
    const plan = view.motionPlans().get(u.id());
    if (plan === undefined) return null;
    const { path, startTick, ticksPerStep } = plan;
    const at = Math.min(
      path.length - 1,
      Math.max(0, Math.floor((view.ticks() - startTick) / ticksPerStep)),
    );
    if (view.manhattanDist(path[at], u.tile()) > 3) return null;
    // As far ahead as behind, so it leaves and lands where it should.
    const reach = Math.min(10, at, path.length - 1 - at);
    let x = 0;
    let y = 0;
    for (let i = at - reach; i <= at + reach; i++) {
      x += view.x(path[i]);
      y += view.y(path[i]);
    }
    const n = reach * 2 + 1;
    return { x: x / n + 0.5, y: y / n + 0.5 };
  }

  /**
   * Vans and boats go tile by tile, so a slanted route would be a staircase:
   * they glide after their spot instead. A boat also points away from its wake,
   * a second point gliding after it, which turns it slower still.
   */
  private glide(id: number, x: number, y: number, now: number) {
    const g = this.glides.get(id) ?? { x, y, wx: x, wy: y, at: now };
    const k = 1 - Math.exp((g.at - now) / 160);
    g.x += (x - g.x) * k;
    g.y += (y - g.y) * k;
    // The wake never catches up, so a boat keeps its heading when paused.
    if (Math.hypot(g.x - g.wx, g.y - g.wy) > 0.5) {
      const w = 1 - Math.exp((g.at - now) / 300);
      g.wx += (g.x - g.wx) * w;
      g.wy += (g.y - g.wy) * w;
    }
    g.at = now;
    this.glides.set(id, g);
    return g;
  }

  /** The bridges' city pixels, in squares of PATCH tiles that have any. */
  private bridges = new Map<number, HTMLCanvasElement>();
  private bridgesOf: GameView | null = null;
  /** Where a boat near a bridge is drawn first, to cut it. */
  private scratch = document.createElement("canvas").getContext("2d")!;

  /** Once a match: cutting along the pixels themselves is slow. */
  private findBridges(view: GameView) {
    this.bridgesOf = view;
    this.bridges.clear();
    const [w, h] = [view.width(), view.height()];
    const over = new Set<number>();
    for (let t = 0; t < w * h; t++) {
      if (view.magnitude(t) !== BRIDGE_MAGNITUDE || !view.isLand(t)) continue;
      const [x, y] = [view.x(t), view.y(t)];
      // Its edge runs through the tiles beside it.
      for (let ty = Math.max(0, y - 1); ty <= Math.min(h - 1, y + 1); ty++)
        for (let tx = Math.max(0, x - 1); tx <= Math.min(w - 1, x + 1); tx++)
          over.add(view.ref(tx, ty));
    }
    for (const t of over) {
      const [x, y] = [view.x(t), view.y(t)];
      const key = Math.floor(y / PATCH) * w + Math.floor(x / PATCH);
      let patch = this.bridges.get(key);
      if (patch === undefined) {
        patch = document.createElement("canvas");
        patch.width = patch.height = PATCH * DETAIL;
        this.bridges.set(key, patch);
      }
      const c = patch.getContext("2d")!;
      for (let i = 0; i < DETAIL * DETAIL; i++) {
        const [px, py] = [i % DETAIL, Math.floor(i / DETAIL)];
        if (this.r.isRoad(x * DETAIL + px, y * DETAIL + py))
          c.fillRect(
            (x % PATCH) * DETAIL + px,
            (y % PATCH) * DETAIL + py,
            1,
            1,
          );
      }
    }
  }

  /**
   * Draws a boat, which reaches no further than `reach` pixels from its spot,
   * faintly where a bridge covers it. The bridge is on the canvas below this
   * one, so it shows where the boat is cut out.
   */
  private underBridges(
    view: GameView,
    x: number,
    y: number,
    reach: number,
    draw: () => void,
  ) {
    if (this.bridgesOf !== view) this.findBridges(view);
    const patchOf = (sx: number, sy: number) =>
      this.r.toWorld(sx, sy).map((p) => Math.floor(p / PATCH));
    const corners = [
      patchOf(x - reach, y - reach),
      patchOf(x + reach, y - reach),
      patchOf(x - reach, y + reach),
      patchOf(x + reach, y + reach),
    ];
    const [x0, x1, y0, y1] = [0, 1].flatMap((i) => [
      Math.min(...corners.map((p) => p[i])),
      Math.max(...corners.map((p) => p[i])),
    ]);
    const near: [number, number, HTMLCanvasElement][] = [];
    for (let py = Math.max(0, y0); py <= y1; py++)
      for (let px = Math.max(0, x0); px <= x1; px++) {
        const patch = this.bridges.get(py * view.width() + px);
        if (patch !== undefined) near.push([px, py, patch]);
      }
    const away =
      x + reach < 0 ||
      y + reach < 0 ||
      x - reach > this.canvas.clientWidth ||
      y - reach > this.canvas.clientHeight;
    if (away || near.length === 0) return draw();
    const main = this.ctx;
    const s = this.scratch;
    const dpr = main.getTransform().a;
    const snapped = (p: number) => Math.round(p * dpr) / dpr;
    const [left, top] = [snapped(x - reach), snapped(y - reach)];
    const side = Math.ceil(reach * 2 * dpr);
    if (s.canvas.width < side) s.canvas.width = s.canvas.height = side;
    s.setTransform(dpr, 0, 0, dpr, -left * dpr, -top * dpr);
    s.clearRect(left, top, side / dpr, side / dpr);
    this.ctx = s;
    draw();
    this.ctx = main;
    s.save();
    s.globalCompositeOperation = "destination-out";
    s.globalAlpha = 0.82;
    s.imageSmoothingEnabled = false;
    const { tilt, turn } = this.r.cam;
    const tilted = tilt !== 0 || turn !== 0;
    if (tilted) {
      const m = this.r.matrix();
      s.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    }
    for (const [px, py, patch] of near) {
      if (tilted) {
        s.drawImage(patch, px * PATCH, py * PATCH, PATCH, PATCH);
        continue;
      }
      // On whole pixels, so no boat shows through between two.
      const [l, t] = this.r.toScreen(px * PATCH, py * PATCH).map(snapped);
      const [r, b] = this.r
        .toScreen((px + 1) * PATCH, (py + 1) * PATCH)
        .map(snapped);
      s.drawImage(patch, l, t, r - l, b - t);
    }
    s.restore();
    const on = side / dpr;
    main.drawImage(s.canvas, 0, 0, side, side, left, top, on, on);
  }

  /** Puts the pen on the ground there, facing that way: what it draws lies flat. */
  private lay(x: number, y: number, angle: number) {
    const { a, b, c, d } = this.r.matrix();
    const s = this.r.cam.scale;
    this.ctx.translate(x, y);
    this.ctx.transform(a / s, b / s, c / s, d / s, 0, 0);
    this.ctx.rotate(angle);
  }

  /** The police fly in. Over the roofs, once the camera tilts to show it. */
  private chopper(
    tx: number,
    ty: number,
    angle: number,
    size: number,
    now: number,
  ) {
    const c = this.ctx;
    const { cam } = this.r;
    const solid = cam.tilt > 0.001;
    const [x, y] = this.r.toScreen(tx, ty, solid ? HIGH : 0);
    if (solid) {
      c.save();
      this.lay(...this.r.toScreen(tx, ty), angle);
      c.fillStyle = "rgb(0 0 0 / 0.38)";
      c.beginPath();
      c.ellipse(0, 0, size * 0.9, size * 0.36, 0, 0, Math.PI * 2);
      c.rect(-size * 1.9, -size * 0.07, size * 1.2, size * 0.14);
      c.fill();
      c.restore();
    }
    const red = Math.floor(now / 260) % 2 === 0;
    const glow = c.createRadialGradient(x, y, 0, x, y, size * 3);
    glow.addColorStop(0, red ? "rgb(255 40 40 / 0.6)" : "rgb(50 90 255 / 0.7)");
    glow.addColorStop(1, "rgb(0 0 0 / 0)");
    c.fillStyle = glow;
    c.fillRect(x - size * 3, y - size * 3, size * 6, size * 6);
    if (solid) {
      drawChopper(c, cam, x, y, angle, size * 1.3, now);
      return;
    }
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.strokeStyle = c.fillStyle = css(INK);
    c.lineCap = "round";
    c.lineWidth = size * 0.18;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(-size * 1.3, 0);
    c.moveTo(-size * 1.3, -size * 0.25);
    c.lineTo(-size * 1.3, size * 0.25);
    c.stroke();
    c.beginPath();
    c.ellipse(0, 0, size * 0.6, size * 0.34, 0, 0, Math.PI * 2);
    c.fill();
    c.rotate(now / 45);
    c.lineWidth = size * 0.1;
    c.beginPath();
    c.moveTo(-size, 0);
    c.lineTo(size, 0);
    c.moveTo(0, -size);
    c.lineTo(0, size);
    c.stroke();
    c.restore();
  }

  private speedboat(
    x: number,
    y: number,
    angle: number,
    size: number,
    color: Rgb,
  ) {
    const c = this.ctx;
    c.save();
    this.lay(x, y, angle);
    // Its wake, so it reads as fast next to a cargo boat.
    c.beginPath();
    c.moveTo(-size * 1.9, -size * 0.6);
    c.lineTo(-size * 0.8, -size * 0.15);
    c.moveTo(-size * 1.9, size * 0.6);
    c.lineTo(-size * 0.8, size * 0.15);
    c.lineWidth = Math.max(1, size * 0.1);
    c.strokeStyle = css(INK, 0.5);
    c.stroke();
    c.beginPath();
    c.moveTo(size * 1.1, 0);
    c.lineTo(size * 0.1, size * 0.38);
    c.lineTo(-size * 0.85, size * 0.34);
    c.lineTo(-size * 0.85, -size * 0.34);
    c.lineTo(size * 0.1, -size * 0.38);
    c.closePath();
    c.fillStyle = css(color);
    c.fill();
    c.lineWidth = Math.max(1.5, size * 0.12);
    c.strokeStyle = css(INK);
    c.stroke();
    // The windscreen.
    c.fillStyle = css(PAPER);
    c.fillRect(-size * 0.25, -size * 0.2, size * 0.3, size * 0.4);
    c.restore();
  }

  private vehicle(
    x: number,
    y: number,
    angle: number,
    size: number,
    color: Rgb,
    boat: boolean,
  ) {
    const c = this.ctx;
    c.save();
    this.lay(x, y, angle);
    c.beginPath();
    if (boat) {
      c.moveTo(size, 0);
      c.quadraticCurveTo(size * 0.3, size * 0.5, -size * 0.8, size * 0.4);
      c.lineTo(-size * 0.8, -size * 0.4);
      c.quadraticCurveTo(size * 0.3, -size * 0.5, size, 0);
    } else {
      c.roundRect(
        -size * 0.7,
        -size * 0.36,
        size * 1.4,
        size * 0.72,
        size * 0.16,
      );
    }
    // A van drives on turf of its own colour, so it needs a centre to stand out.
    c.fillStyle = css(boat ? color : INK);
    c.fill();
    c.lineWidth = Math.max(1.5, size * 0.22);
    c.strokeStyle = css(color);
    c.stroke();
    c.restore();
  }
}
