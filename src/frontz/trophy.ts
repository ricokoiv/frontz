/**
 * The card a win is remembered by: the city as it was won, over a piece of
 * turf with how it went. It's saved as it was on the screen, foil and all, in
 * the middle of a story for Instagram.
 */
import { PseudoRandom } from "@openfront/engine-lib/PseudoRandom";
import { simpleHash } from "@openfront/engine-lib/Util";
import type { Rgb } from "./render";

const W = 1000;
const H = 1400;
const NAME = `"Clash Display", "Satoshi", "Mona Sans Variable", sans-serif`;
const TEXT = `"Satoshi", "Mona Sans Variable", sans-serif`;

/** How much of the card the map gets. The turf lies over its end. */
export const MAP = { width: W, height: 860 };

interface Foil {
  colors: string[];
  blend: "color-dodge" | "screen";
  /** How strong it is. */
  much: number;
}
/** Lies over the dark sea; the other two light up what's there already. */
const SILVER: Foil = {
  colors: ["#4c5563", "#dfe5ee", "#6d7787", "#ffffff", "#4c5563"],
  blend: "screen",
  much: 0.18,
};
const RAINBOW: Foil = {
  colors: ["#ff5c8a", "#ffd36b", "#6bffb0", "#6bc7ff", "#b98cff"],
  blend: "color-dodge",
  much: 0.18,
};
const ICE: Foil = {
  colors: ["#5c6b80", "#dfe8f5", "#8493a8", "#ffffff", "#5c6b80"],
  blend: "color-dodge",
  much: 0.34,
};

/**
 * How a card looks by how hard the rivals were, from easy to brutal: how high
 * the turf reaches into the map, how far its edge glows, how thick its line is,
 * and the foil on the map. And the light behind it: how much, and its colour.
 */
const TIERS = [
  { high: 60, glow: 0, line: 3, foil: null, light: 0.05, halo: "#ffffff" },
  { high: 95, glow: 16, line: 4, foil: SILVER, light: 0.1, halo: "#ffffff" },
  { high: 135, glow: 34, line: 5, foil: RAINBOW, light: 0.16, halo: "#ffffff" },
  { high: 190, glow: 64, line: 8, foil: ICE, light: 0.3, halo: "#a9bcf0" },
];

/** Where the first and the last colour are, on the way across. */
const BANDS = [0.34, 0.66];

/** A card's foil and light as style.css needs them. */
export const foilStyle = (tier: number) => {
  const { foil, light, halo } = TIERS[tier];
  const behind = `--glow:${light};--halo:${halo}`;
  if (foil === null) return `${behind};--foil:0`;
  const bands = foil.colors.map((c, i, all) => {
    const at = BANDS[0] + ((BANDS[1] - BANDS[0]) * i) / (all.length - 1);
    return `${c} ${(at * 100).toFixed(1)}%`;
  });
  return `${behind};--foil:${foil.much};--blend:${foil.blend};--bands:${bands.join(", ")}`;
};

/** The part above a shore, for the foil on the screen. */
export const above = (line: [number, number][]) =>
  `polygon(0 0,${line.map(([x, y]) => `${((x / W) * 100).toFixed(2)}% ${((y / H) * 100).toFixed(2)}%`).join()},100% 0)`;

/** The card with its foil on, as style.css shows it when it lies flat. */
function foiled(
  card: HTMLCanvasElement,
  tier: number,
  line: [number, number][],
) {
  const { foil } = TIERS[tier];
  if (foil === null) return card;
  const { colors, blend, much } = foil;
  const layer = document.createElement("canvas");
  layer.width = W;
  layer.height = H;
  const l = layer.getContext("2d")!;
  // At 115 degrees, over 2.6 times the card.
  const angle = (115 * Math.PI) / 180;
  const [dx, dy] = [Math.sin(angle), -Math.cos(angle)];
  const half = (2.6 * (W * dx + H * dy)) / 2;
  const sheen = l.createLinearGradient(
    W / 2 - dx * half,
    H / 2 - dy * half,
    W / 2 + dx * half,
    H / 2 + dy * half,
  );
  sheen.addColorStop(0.2, `${colors[0]}00`);
  colors.forEach((color, i) =>
    sheen.addColorStop(
      BANDS[0] + ((BANDS[1] - BANDS[0]) * i) / (colors.length - 1),
      color,
    ),
  );
  sheen.addColorStop(0.8, `${colors[colors.length - 1]}00`);
  l.fillStyle = sheen;
  l.fillRect(0, 0, W, H);
  const glint = l.createRadialGradient(
    W / 2,
    H / 2,
    0,
    W / 2,
    H / 2,
    Math.hypot(W, H) / 2,
  );
  glint.addColorStop(0, "rgb(255 255 255 / 0.5)");
  glint.addColorStop(0.45, "rgb(255 255 255 / 0)");
  l.fillStyle = glint;
  l.fillRect(0, 0, W, H);

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d")!;
  c.drawImage(card, 0, 0);
  c.beginPath();
  c.roundRect(0, 0, W, H, 48);
  c.clip();
  // On the map alone.
  c.beginPath();
  c.moveTo(0, 0);
  for (const [x, y] of line) c.lineTo(x, y);
  c.lineTo(W, 0);
  c.clip();
  c.globalCompositeOperation = blend;
  c.globalAlpha = much;
  c.drawImage(layer, 0, 0);
  return canvas;
}
/** Titanium, for hard rivals: brushed, with the light in narrow streaks. */
const TITANIUM = [
  "#6b7279",
  "#a9afb5",
  "#f3f5f7",
  "#9aa1a8",
  "#5d646b",
  "#b9bec3",
  "#ffffff",
  "#8b9299",
  "#666d74",
  "#c9cdd1",
  "#eef0f2",
  "#747b82",
];
/** And for brutal ones: with the colours it takes on in a fire. */
const BURNT = [
  "#7d848c",
  "#e9ecef",
  "#c9a27a",
  "#b98bb8",
  "#6f86dc",
  "#7cc3e6",
  "#f4f8fb",
  "#8d949c",
  "#d3b08a",
  "#a97fc4",
  "#5f7fe0",
  "#a5dcef",
  "#ffffff",
  "#7d848c",
];
/** The same two for the logo, without the dark parts: it's small. */
const LOGO = [
  undefined,
  undefined,
  ["#c9cdd1", "#ffffff", "#a9afb5", "#eef0f2", "#ffffff", "#b9bec3"],
  ["#e9ecef", "#d3b08a", "#b98bb8", "#7c93ea", "#7cc3e6", "#f4f8fb", "#d3b08a"],
];

export interface Trophy {
  /** Which of the `TIERS`. */
  tier: number;
  /** Who won, as the start of a sentence that the city ends. */
  who: string;
  city: string;
  color: Rgb;
  /** The city as it was won, in the shape of `MAP`. */
  art: HTMLCanvasElement;
  stats: { label: string; value: string }[];
  /** What was built: an icon in a 24 by 24 box, and how many. */
  built: { icon: string; count: number }[];
  beaten: string;
  flavor: string;
  day: string;
  site: string;
}

/** Breaks a text into lines. What doesn't fit in `max` of them is cut off. */
export function wrap(
  text: string,
  width: number,
  max: number,
  measure: (s: string) => number,
): string[] {
  const lines = [""];
  for (const word of text.split(" ")) {
    const line = lines[lines.length - 1];
    const longer = line === "" ? word : `${line} ${word}`;
    if (line === "" || measure(longer) <= width) {
      lines[lines.length - 1] = longer;
    } else if (lines.length < max) lines.push(word);
    else {
      lines[lines.length - 1] = `${line.replace(/[,.]$/, "")}…`;
      break;
    }
  }
  return lines;
}

/** The same, with lines about as long as each other: no word left on its own. */
export function balance(...[text, width, ...rest]: Parameters<typeof wrap>) {
  const lines = wrap(text, width, ...rest);
  let best = lines;
  for (let w = width - 10; w > width / 2; w -= 10) {
    const tighter = wrap(text, w, ...rest);
    // One more line, or a cut: too tight.
    if (tighter.length > lines.length) break;
    if (tighter.join(" ") !== lines.join(" ")) break;
    best = tighter;
  }
  return best;
}

/** `k` of the way from a colour to another. */
const mix = (a: Rgb, b: Rgb, k: number) =>
  `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(" ")})`;
const WHITE: Rgb = [255, 255, 255];

/** How far down the turf's edge can go, and how far the line around the card is in. */
const GROUND = 772;
const EDGE = 28;

/** A random line that wanders between 0 and 1, with `bumps` over its length. */
function wander(random: PseudoRandom, bumps: number) {
  const at = Array.from({ length: bumps + 2 }, () => random.next());
  return (k: number) => {
    const i = Math.floor(k * bumps);
    const f = k * bumps - i;
    return at[i] + (at[i + 1] - at[i]) * f * f * (3 - 2 * f);
  };
}

/**
 * The edge of a gang's turf across the card, like the ones on the map: wide
 * bays with a rough shore. Every match has its own, by its `seed`.
 */
export function shore(seed: string, high: number): [number, number][] {
  const random = new PseudoRandom(simpleHash(seed));
  // The wider the bumps, the more they count.
  const ups = [4, 9, 21, 60].map((n) => wander(random, n));
  const sides = [7, 26].map((n) => wander(random, n));
  const line = Array.from({ length: 401 }, (_, i): [number, number] => {
    const k = i / 400;
    const up =
      ups[0](k) * 0.5 + ups[1](k) * 0.3 + ups[2](k) * 0.14 + ups[3](k) * 0.06;
    // Sideways too, so that a bay can be wider than its mouth. Not at the ends.
    const side = (sides[0](k) - 0.5) * 90 + (sides[1](k) - 0.5) * 34;
    return [k * W + side * Math.sin(k * Math.PI), up];
  });
  // Stretched, so that none comes out flat.
  const heights = line.map(([, up]) => up);
  const low = Math.min(...heights);
  const tall = Math.max(...heights) - low;
  return line.map(([x, up]) => [x, GROUND - ((up - low) / tall) * high]);
}

/** The edge on this card: its foil ends there. */
export const shoreOf = (t: Trophy) =>
  shore(
    [t.city, t.day, ...t.stats.map((s) => s.value)].join(),
    TIERS[t.tier].high,
  );

export function trophyCard(t: Trophy): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  draw(canvas, t);
  // Again in the right letters, if they weren't here yet.
  void Promise.all([
    document.fonts.load(`700 50px ${NAME}`),
    document.fonts.load(`500 30px ${TEXT}`),
  ]).then(
    () => draw(canvas, t),
    () => {},
  );
  return canvas;
}

function draw(canvas: HTMLCanvasElement, t: Trophy) {
  const c = canvas.getContext("2d")!;
  c.clearRect(0, 0, W, H);
  c.textBaseline = "alphabetic";
  const font = (f: string) => (c.font = f);
  const width = (s: string) => c.measureText(s).width;
  /** Shrinks a one-line text until it fits. */
  const fit = (
    weight: string,
    size: number,
    face: string,
    s: string,
    w: number,
  ) => {
    font(`${weight} ${size}px ${face}`);
    const k = Math.min(1, w / width(s));
    font(`${weight} ${Math.floor(size * k)}px ${face}`);
  };

  c.save();
  c.beginPath();
  c.roundRect(0, 0, W, H, 48);
  c.clip();
  c.fillStyle = "#000";
  c.fillRect(0, 0, W, H);
  c.drawImage(t.art, 0, 0, MAP.width, MAP.height);
  // Once more on top, as light: on paper the night has to be brighter.
  c.globalCompositeOperation = "lighter";
  c.globalAlpha = 0.6;
  c.drawImage(t.art, 0, 0, MAP.width, MAP.height);
  c.globalCompositeOperation = "source-over";
  c.globalAlpha = 1;
  // Dark behind the date, and where the city meets the turf.
  for (const [from, to] of [
    [170, 0],
    [GROUND - 260, GROUND],
  ]) {
    const shade = c.createLinearGradient(0, from, 0, to);
    shade.addColorStop(0, "rgb(0 0 0 / 0)");
    shade.addColorStop(1, "rgb(0 0 0 / 0.8)");
    c.fillStyle = shade;
    c.fillRect(0, Math.min(from, to), W, Math.abs(to - from));
  }

  // One line in the gang's colour goes around the card and along the turf.
  // It's metal for hard rivals.
  const { glow, line } = TIERS[t.tier];
  const best = t.tier === TIERS.length - 1;
  const colors = [undefined, undefined, TITANIUM, BURNT][t.tier];
  const trim = colors
    ? c.createLinearGradient(0, 0, W, H)
    : mix(t.color, WHITE, 0);
  if (typeof trim !== "string")
    colors!.forEach((color, i) =>
      trim.addColorStop(i / (colors!.length - 1), color),
    );
  const edge = new Path2D();
  for (const [x, y] of shoreOf(t)) edge.lineTo(x, y);
  const land = new Path2D(edge);
  land.lineTo(W, H);
  land.lineTo(0, H);
  c.fillStyle = "#000";
  c.fill(land);
  c.strokeStyle = trim;
  c.lineWidth = line;
  c.lineJoin = "round";
  if (glow > 0) {
    // Inwards only, as on the map.
    c.save();
    c.clip(land);
    c.shadowColor = mix(t.color, WHITE, 0);
    c.shadowBlur = glow;
    c.stroke(edge);
    c.stroke(edge);
    c.restore();
  }
  c.stroke(edge);
  c.beginPath();
  c.roundRect(EDGE, EDGE, W - 2 * EDGE, H - 2 * EDGE, 24);
  c.stroke();

  const left = 68;
  const room = W - 2 * left;
  const soft = "rgb(255 255 255 / 0.7)";
  /** Large letters bring their own space along: this puts their ink on the edge. */
  const flush = (s: string, y: number) =>
    c.fillText(s, left + c.measureText(s).actualBoundingBoxLeft, y);
  c.fillStyle = "#fff";
  font(`600 26px ${TEXT}`);
  c.fillText(t.site, left, 90);
  c.textAlign = "right";
  c.fillText(t.day, W - left, 90);
  c.textAlign = "left";

  c.fillStyle = mix(t.color, WHITE, 0.25);
  fit("700", 40, TEXT, t.who, room);
  flush(t.who, 820);
  if (best) {
    // The same fire, across the name alone.
    const fire = c.createLinearGradient(left, 0, left + 620, 160);
    BURNT.forEach((color, i) =>
      fire.addColorStop(i / (BURNT.length - 1), color),
    );
    c.fillStyle = fire;
  } else c.fillStyle = "#fff";
  fit("700", 138, NAME, t.city, room);
  flush(t.city, 946);

  const small = `500 27px ${TEXT}`;
  const quote = `italic 500 30px ${TEXT}`;
  font(small);
  const beaten = balance(t.beaten, room, 2, width);
  font(quote);
  const flavor = balance(t.flavor, room, 2, width);
  // There's room for two lines of each. What they leave goes between the parts,
  // but for 24 under the quote. With no line to spare the parts move closer.
  const air = ((2 - beaten.length) * 35 + (2 - flavor.length) * 38 - 24) / 4;

  // Each stat is as wide as its text. Smaller numbers if they don't all fit.
  const between = 56;
  let x = left;
  font(`700 46px ${NAME}`);
  const wide = t.stats.reduce((sum, { value }) => sum + width(value), 0);
  const size = Math.floor(
    46 * Math.min(1, (room - between * (t.stats.length - 1)) / wide),
  );
  for (const { label, value } of t.stats) {
    c.fillStyle = soft;
    font(`500 24px ${TEXT}`);
    c.fillText(label, x, 1006 + air);
    const least = width(label);
    c.fillStyle = "#fff";
    font(`700 ${size}px ${NAME}`);
    c.fillText(value, x, 1054 + air);
    x += Math.max(least, width(value)) + between;
  }

  x = left;
  font(`700 30px ${TEXT}`);
  for (const { icon, count } of t.built) {
    c.save();
    c.translate(x, 1092 + 2 * air);
    c.scale(1.6, 1.6);
    c.lineWidth = 1.7;
    c.strokeStyle = mix(t.color, WHITE, 0.25);
    c.stroke(new Path2D(icon));
    c.restore();
    c.fillText(String(count), x + 48, 1122 + 2 * air);
    x += 88 + width(String(count));
  }

  let y = 1184 + 3 * air;
  c.fillStyle = soft;
  font(small);
  for (const line of beaten) {
    c.fillText(line, left, y);
    y += 35;
  }
  c.fillStyle = "#fff";
  font(quote);
  y += 22 + air;
  for (const line of flavor) {
    c.fillText(line, left, y);
    y += 38;
  }
  // The logo, as on the start screen, in a gap in the line and of its metal.
  font(`700 38px ${NAME}`);
  c.textAlign = "center";
  if ("letterSpacing" in c) c.letterSpacing = "-1px";
  const long = width("Frontz");
  const tall = c.measureText("F").actualBoundingBoxAscent;
  const gap = long + 44;
  c.fillStyle = "#000";
  c.fillRect((W - gap) / 2, H - EDGE - 6, gap, 12);
  const metal = LOGO[t.tier];
  const [x0, y0] = [(W - long) / 2 - 10, H - EDGE - tall / 2 - 10];
  const shine = c.createLinearGradient(
    x0,
    y0,
    x0 + long + 20,
    y0 + (tall + 20) * 1.5,
  );
  metal?.forEach((color, i) =>
    shine.addColorStop(i / (metal.length - 1), color),
  );
  c.fillStyle = metal ? shine : "#fff";
  c.fillText("Frontz", W / 2, H - EDGE + tall / 2);
  c.restore();
}

/** A story on Instagram. */
export const STORY = { width: 1080, height: 1920 };

/** The card on the same city by day, washed out like behind the end screen. */
export function story({
  card,
  back,
  tier,
  line,
}: {
  card: HTMLCanvasElement;
  /** The city by night, as large as `STORY`. */
  back: HTMLCanvasElement;
  tier: number;
  /** Its `shoreOf`. */
  line: [number, number][];
}) {
  const canvas = document.createElement("canvas");
  canvas.width = STORY.width;
  canvas.height = STORY.height;
  const c = canvas.getContext("2d")!;
  c.drawImage(back, 0, 0);
  // Grey, not black: the card is black, and its corners have to show.
  c.fillStyle = "rgb(50 52 60 / 0.82)";
  c.fillRect(0, 0, canvas.width, canvas.height);
  // Instagram's own buttons cover some 250 pixels above and below.
  const width = 880;
  const height = (width * H) / W;
  // The light behind it, as on the screen, where the card is half as wide.
  const { light, halo } = TIERS[tier];
  c.shadowColor = `${halo}${Math.round(light * 255)
    .toString(16)
    .padStart(2, "0")}`;
  c.shadowBlur = 160;
  c.imageSmoothingQuality = "high";
  c.drawImage(
    foiled(card, tier, line),
    (canvas.width - width) / 2,
    (canvas.height - height) / 2,
    width,
    height,
  );
  return canvas;
}

/** To the photos on a phone, by way of its share sheet; elsewhere a download. */
export async function saveCard(card: File) {
  const files = [card];
  if (
    matchMedia("(hover: none)").matches &&
    navigator.canShare?.({ files }) === true
  ) {
    try {
      await navigator.share({ files });
      return;
    } catch (e) {
      // They closed the sheet. Any other trouble: download it after all.
      if ((e as Error).name === "AbortError") return;
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(card);
  a.download = card.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
