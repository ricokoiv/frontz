/**
 * The police helicopter as a solid, for the tilted view. It's a handful of
 * faces on the labels' canvas, lit and sorted here. Its nose is at x = 1, y is
 * to its side and z up.
 */
import type { Rgb } from "./render";
import { type Lean, rise, toView } from "./tilt";

type P3 = readonly [number, number, number];
interface Face {
  at: P3[];
  color: Rgb;
}

const WHITE: Rgb = [250, 251, 255];
const BLUE: Rgb = [36, 84, 225];
/** The blades. */
const BLADES = "#000";
const GLASS: Rgb = [38, 48, 70];
const SIDES = 8;
/** Where the rotor turns, and how far it reaches. */
const MAST: P3 = [0.05, 0, 0.66];
const ROTOR = 1.25;

/** Slices through the body, nose to tail: where, half as wide, half as high, middle. */
const SLICES = [
  [1, 0.05, 0.05, -0.08],
  [0.82, 0.24, 0.22, -0.03],
  [0.45, 0.36, 0.36, 0.06],
  [-0.15, 0.37, 0.38, 0.08],
  [-0.55, 0.22, 0.24, 0.16],
  [-0.85, 0.09, 0.1, 0.22],
  [-1.85, 0.04, 0.05, 0.3],
] as const;

const ring = ([x, wide, high, mid]: (typeof SLICES)[number]): P3[] =>
  Array.from({ length: SIDES }, (_, i) => {
    const a = ((i + 0.5) / SIDES) * Math.PI * 2;
    return [x, Math.cos(a) * wide, mid + Math.sin(a) * high];
  });

const BODY: Face[] = SLICES.slice(1).flatMap((slice, n) => {
  const [a, b] = [ring(SLICES[n]), ring(slice)];
  return a.map((_, i): Face => {
    const j = (i + 1) % SIDES;
    // From the right over the top: 0 to 2 are the upper ones, 3 and 7 the sides.
    const upper = i < 3;
    return {
      at: [a[i], b[i], b[j], a[j]],
      color: n < 2 && upper ? GLASS : i === 3 || i === 7 ? BLUE : WHITE,
    };
  });
});

const fin: P3[] = [
  [-1.5, 0, 0.32],
  [-1.78, 0, 0.72],
  [-1.98, 0, 0.72],
  [-1.85, 0, 0.26],
];
const tail: P3[] = [
  [-1.45, 0.34, 0.3],
  [-1.45, -0.34, 0.3],
  [-1.65, -0.34, 0.3],
  [-1.65, 0.34, 0.3],
];
// Flat ones show from both sides.
const FACES: Face[] = [
  ...BODY,
  ...[
    { at: fin, color: BLUE },
    { at: tail, color: WHITE },
  ].flatMap(({ at, color }) => [
    { at, color },
    { at: [...at].reverse(), color },
  ]),
];

/** From the upper left, like the city's. */
const LIGHT: P3 = [-0.55, -0.28, 0.79];

const normal = ([a, b, c]: P3[]): P3 => {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  const long = Math.hypot(...n) || 1;
  return [n[0] / long, n[1] / long, n[2] / long];
};
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The faces this camera sees, the furthest first. */
export function facesSeen(lean: Lean, angle: number) {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  // The camera stands down the screen from the city, and above it.
  const low = Math.sin(lean.tilt);
  const eye: P3 = [
    -Math.sin(lean.turn) * low,
    Math.cos(lean.turn) * low,
    Math.cos(lean.tilt),
  ];
  return FACES.map(({ at, color }) => {
    const placed = at.map(([x, y, z]): P3 => [x * c - y * s, x * s + y * c, z]);
    // Around the ring, then back: the map's y goes down, so this points out.
    const out = normal(placed);
    const far = placed.reduce((sum, p) => sum + dot(p, eye), 0) / at.length;
    return { at: placed, color, out, far };
  })
    .filter(({ out }) => dot(out, eye) > 0)
    .sort((a, b) => a.far - b.far);
}

/** `x` and `y`: where its middle is on the screen. `angle`: over the ground. */
export function drawChopper(
  c: CanvasRenderingContext2D,
  lean: Lean,
  x: number,
  y: number,
  angle: number,
  size: number,
  now: number,
) {
  const up = rise(lean);
  const put = ([px, py, pz]: P3): [number, number] => {
    const [vx, vy] = toView(lean, px, py);
    return [x + vx * size, y + (vy - pz * up) * size];
  };
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const own = ([px, py, pz]: P3) =>
    put([px * cos - py * sin, px * sin + py * cos, pz]);
  const line = (points: P3[], close = false) => {
    c.beginPath();
    for (const p of points) c.lineTo(...own(p));
    if (close) c.closePath();
  };
  c.save();
  c.lineCap = c.lineJoin = "round";
  c.strokeStyle = `rgb(${BLUE.join(" ")})`;
  c.lineWidth = Math.max(1, size * 0.07);
  for (const side of [-0.34, 0.34]) {
    line([
      [0.7, side, -0.48],
      [-0.6, side, -0.48],
    ]);
    c.stroke();
    for (const at of [0.35, -0.25]) {
      line([
        [at, side, -0.48],
        [at, side * 0.6, -0.2],
      ]);
      c.stroke();
    }
  }
  for (const { at, color, out } of facesSeen(lean, angle)) {
    const light = 0.72 + 0.34 * Math.max(0, dot(out, LIGHT));
    c.beginPath();
    for (const p of at) c.lineTo(...put(p));
    c.closePath();
    c.fillStyle =
      c.strokeStyle = `rgb(${color.map((v) => Math.min(255, Math.round(v * light))).join(" ")})`;
    c.fill();
    // Over the hairline that is left between two faces.
    c.lineWidth = 0.6;
    c.stroke();
  }
  // The rotor is over all of it, since nobody looks up from below.
  line([[MAST[0], 0, 0.4], MAST]);
  c.strokeStyle = BLADES;
  c.lineWidth = Math.max(1, size * 0.1);
  c.stroke();
  const tip = (a: number, r = ROTOR): P3 => [
    MAST[0] + Math.cos(a) * r,
    Math.sin(a) * r,
    MAST[2],
  ];
  line(
    Array.from({ length: 28 }, (_, i) => tip((i / 28) * Math.PI * 2)),
    true,
  );
  c.fillStyle = "rgb(200 210 230 / 0.16)";
  c.fill();
  c.lineWidth = Math.max(1.5, size * 0.14);
  for (const a of [now / 45, now / 45 + Math.PI / 2]) {
    line([tip(a), tip(a + Math.PI)]);
    c.stroke();
  }
  c.restore();
}
