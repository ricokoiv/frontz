/**
 * The card a win is remembered by: the city as it was won, over a skyline with
 * how it went. It's a single picture, so what is saved is what was on the screen,
 * in the middle of a story for Instagram.
 */
import type { Rgb } from "./render";

const W = 1000;
const H = 1400;
const NAME = `"Clash Display", "Satoshi", "Mona Sans Variable", sans-serif`;
const TEXT = `"Satoshi", "Mona Sans Variable", sans-serif`;

/** How much of the card the map gets. The skyline stands in front of its end. */
export const MAP = { width: W, height: 860 };

export interface Trophy {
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

/** The skyline, from left to right: how wide and how high each roof is. */
const ROOFS = [
  [62, 34],
  [48, 70],
  [70, 46],
  [34, 104],
  [58, 62],
  [44, 88],
  [76, 28],
  [40, 76],
  [52, 128],
  [30, 96],
  [66, 50],
  [46, 112],
  [72, 40],
  [38, 82],
  [60, 58],
  [50, 92],
  [98, 36],
];
/** The ground they stand on, and how far the line around the card is in. */
const GROUND = 772;
const EDGE = 28;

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
  // Dark behind the date, and where the city meets the skyline.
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

  // One line in the gang's colour goes around the card and over the roofs.
  const foil = c.createLinearGradient(0, 0, W, H);
  [0, 0.7, 0.1, 0.8, 0].forEach((k, i) =>
    foil.addColorStop(i / 4, mix(t.color, WHITE, k)),
  );
  const roofs = new Path2D();
  let at = EDGE;
  roofs.moveTo(at, GROUND);
  for (const [w, h] of ROOFS) {
    roofs.lineTo(at, GROUND - h);
    at += w;
    roofs.lineTo(at, GROUND - h);
  }
  const land = new Path2D(roofs);
  land.lineTo(W, GROUND);
  land.lineTo(W, H);
  land.lineTo(0, H);
  land.lineTo(0, GROUND);
  c.fillStyle = "#000";
  c.fill(land);
  c.strokeStyle = foil;
  c.lineWidth = 5;
  c.stroke(roofs);
  c.beginPath();
  c.roundRect(EDGE, EDGE, W - 2 * EDGE, H - 2 * EDGE, 24);
  c.stroke();

  const left = 68;
  const room = W - 2 * left;
  const soft = "rgb(255 255 255 / 0.7)";
  c.fillStyle = "#fff";
  font(`600 26px ${TEXT}`);
  c.fillText(t.site, left, 90);
  c.textAlign = "right";
  c.fillText(t.day, W - left, 90);
  c.textAlign = "left";

  c.fillStyle = mix(t.color, WHITE, 0.25);
  fit("700", 40, TEXT, t.who, room);
  c.fillText(t.who, left, 832);
  c.fillStyle = "#fff";
  fit("700", 138, NAME, t.city, room);
  c.fillText(t.city, left - 6, 946);

  t.stats.forEach(({ label, value }, i) => {
    const x = left + (i * room) / t.stats.length;
    c.fillStyle = soft;
    font(`500 24px ${TEXT}`);
    c.fillText(label, x, 1006);
    c.fillStyle = "#fff";
    fit("700", 46, NAME, value, room / t.stats.length - 24);
    c.fillText(value, x, 1054);
  });

  let x = left;
  font(`700 30px ${TEXT}`);
  for (const { icon, count } of t.built) {
    c.save();
    c.translate(x, 1092);
    c.scale(1.6, 1.6);
    c.lineWidth = 1.7;
    c.strokeStyle = mix(t.color, WHITE, 0.25);
    c.stroke(new Path2D(icon));
    c.restore();
    c.fillText(String(count), x + 48, 1122);
    x += 88 + width(String(count));
  }

  let y = 1184;
  c.fillStyle = soft;
  font(`500 27px ${TEXT}`);
  for (const line of balance(t.beaten, room, 2, width)) {
    c.fillText(line, left, y);
    y += 35;
  }
  c.fillStyle = "#fff";
  font(`italic 500 30px ${TEXT}`);
  y += 22;
  for (const line of balance(t.flavor, room, 2, width)) {
    c.fillText(line, left, y);
    y += 38;
  }
  // The logo, as on the start screen, in a gap in the line.
  font(`700 48px ${NAME}`);
  c.textAlign = "center";
  if ("letterSpacing" in c) c.letterSpacing = "-1px";
  const gap = width("Frontz") + 44;
  c.fillStyle = "#000";
  c.fillRect((W - gap) / 2, H - EDGE - 6, gap, 12);
  c.fillStyle = "#fff";
  c.fillText("Frontz", W / 2, H - EDGE + 8);
  c.restore();
}

/** A story on Instagram. */
export const STORY = { width: 1080, height: 1920 };

/** The card on the same city by day, washed out like behind the end screen. */
export function story({
  card,
  back,
}: {
  card: HTMLCanvasElement;
  /** The city by day, as large as `STORY`. */
  back: HTMLCanvasElement;
}) {
  const canvas = document.createElement("canvas");
  canvas.width = STORY.width;
  canvas.height = STORY.height;
  const c = canvas.getContext("2d")!;
  c.drawImage(back, 0, 0);
  c.fillStyle = "rgb(255 255 255 / 0.7)";
  c.fillRect(0, 0, canvas.width, canvas.height);
  // Instagram's own buttons cover some 250 pixels above and below.
  const width = 880;
  const height = (width * H) / W;
  c.shadowColor = "rgb(0 0 0 / 0.45)";
  c.shadowBlur = 90;
  c.shadowOffsetY = 24;
  c.imageSmoothingQuality = "high";
  c.drawImage(
    card,
    (canvas.width - width) / 2,
    (canvas.height - height) / 2,
    width,
    height,
  );
  return canvas;
}

/** To the photos on a phone, by way of its share sheet; elsewhere a download. */
export async function saveCard(canvas: HTMLCanvasElement, name: string) {
  const blob = await new Promise<Blob | null>((done) =>
    canvas.toBlob(done, "image/png"),
  );
  if (blob === null) return;
  const files = [new File([blob], name, { type: "image/png" })];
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
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
