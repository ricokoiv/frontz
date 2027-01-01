/**
 * The tilted camera's maths, without the screen: a parallel view, so the scale
 * is the same all over it. Distances on the ground are in tiles, and those on
 * the screen in tiles' widths.
 */
export interface Lean {
  /** How far the camera leans over, in radians. 0 looks straight down. */
  tilt: number;
  /** How far the city is turned, in radians. */
  turn: number;
}

/** As far as it leans: lower, and a city is all walls. */
export const MOST_TILT = 1.12;

/** City pixels a metre of building stands tall: more than true, to read. */
export const TALL = 0.6;

/** Where a step over the ground goes on the screen. */
export function toView(l: Lean, dx: number, dy: number): [number, number] {
  const [c, s] = [Math.cos(l.turn), Math.sin(l.turn)];
  return [dx * c + dy * s, (dy * c - dx * s) * Math.cos(l.tilt)];
}

/** And back: the step over the ground that a step on the screen is. */
export function toGround(l: Lean, vx: number, vy: number): [number, number] {
  const [c, s] = [Math.cos(l.turn), Math.sin(l.turn)];
  const y = vy / Math.cos(l.tilt);
  return [vx * c - y * s, vx * s + y * c];
}

/**
 * How far up the screen a height is drawn. The flat view draws its buildings
 * from a little aside, 0.27 pixels a metre: tilting sets out from there.
 */
export const rise = (l: Lean) => Math.max(Math.sin(l.tilt), 0.27 / TALL);
