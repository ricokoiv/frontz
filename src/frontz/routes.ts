/** The van routes as they are drawn: straight lines through the engine's tiles. */
export interface Point {
  x: number;
  y: number;
}

/** The closest spot to `p` on the line from `a` to `b`. */
function onto(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const long = dx * dx + dy * dy;
  const t = long === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / long;
  const k = Math.max(0, Math.min(1, t));
  return { x: a.x + dx * k, y: a.y + dy * k };
}
const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** How far, in tiles, a line may pass from the route: about half a street. */
const SLACK = 1.5;
/** What a corner costs, in tiles: a line takes a longer way to save one. */
const CORNER = 3;

/**
 * Routes only go up, down, left and right, so a slanted street comes as a
 * staircase, and on a wide one they wander from side to side. This is the
 * shortest way with few corners that keeps to the road or close to the route.
 */
export function straighten(
  tiles: Point[],
  isRoad: (x: number, y: number) => boolean,
): Point[] {
  if (tiles.length < 2) return tiles;
  const key = (x: number, y: number) => `${Math.floor(x)},${Math.floor(y)}`;
  const open = new Set<string>();
  const r = Math.floor(SLACK);
  for (const p of tiles)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) open.add(key(p.x + dx, p.y + dy));
  const clear = (a: Point, b: Point) => {
    const steps = Math.ceil(apart(a, b) * 2);
    for (let k = 1; k < steps; k++) {
      const x = a.x + ((b.x - a.x) * k) / steps;
      const y = a.y + ((b.y - a.y) * k) / steps;
      if (!open.has(key(x, y)) && !isRoad(x, y)) return false;
    }
    return true;
  };
  // ponytail: tries every pair of tiles, so callers keep the result.
  const cost = [0];
  const from = [0];
  for (let j = 1; j < tiles.length; j++) {
    cost[j] = Infinity;
    for (let i = 0; i < j; i++) {
      const c = cost[i] + apart(tiles[i], tiles[j]) + CORNER;
      if (c < cost[j] && clear(tiles[i], tiles[j])) [cost[j], from[j]] = [c, i];
    }
  }
  const line = [tiles[tiles.length - 1]];
  for (let i = tiles.length - 1; i > 0; i = from[i]) line.push(tiles[from[i]]);
  return line.reverse();
}

/** A way over land, tile by tile, with only the corners it needs to stay dry. */
export function corners(
  tiles: Point[],
  isLand: (x: number, y: number) => boolean,
): Point[] {
  const dry = (a: Point, b: Point) => {
    const steps = Math.ceil(apart(a, b) * 2);
    for (let k = 1; k < steps; k++)
      if (
        !isLand(
          a.x + ((b.x - a.x) * k) / steps,
          a.y + ((b.y - a.y) * k) / steps,
        )
      )
        return false;
    return true;
  };
  const line = tiles.slice(0, 1);
  for (let i = 0; i < tiles.length - 1;) {
    // A far tile in one go, halfway there if it can't. The next one is always
    // in reach. Trying every tile would take seconds on a winding coast.
    let j = tiles.length - 1;
    while (!dry(tiles[i], tiles[j])) j = i + Math.ceil((j - i) / 2);
    line.push(tiles[j]);
    i = j;
  }
  return line;
}

/** The closest spot on any of the lines, if one is near. */
function nearest(p: Point, lines: Iterable<Point[]>) {
  let best: { at: Point; line: Point[] } | null = null;
  // The route may be the width of an avenue away from its line.
  let near = 12;
  for (const line of lines)
    for (let i = 1; i < line.length; i++) {
      const at = onto(p, line[i - 1], line[i]);
      const d = apart(p, at);
      if (d < near) [near, best] = [d, { at, line }];
    }
  return best;
}

/** The closest spot on any of the lines, or `p` itself when none is near. */
export function snap(p: Point, lines: Iterable<Point[]>): Point {
  return nearest(p, lines)?.at ?? p;
}

/** Whether one line ends on the other. */
function meet(a: Point[], b: Point[]): boolean {
  const ends = (l: Point[], on: Point[]) =>
    [l[0], l[l.length - 1]].some((p) => {
      const n = nearest(p, [on]);
      return n !== null && apart(p, n.at) <= SLACK;
    });
  return ends(a, b) || ends(b, a);
}

/**
 * What a route adds to the lines already there: where one runs down the same
 * street the route shares it, and only the ways on and off are new.
 */
export function join(
  route: Point[],
  lines: Point[][],
  isRoad: (x: number, y: number) => boolean,
  lay = (tiles: Point[]) => straighten(tiles, isRoad),
): Point[][] {
  const close = route.map((p) => nearest(p, lines));
  const shared = route.map((p, i) => {
    const n = close[i];
    if (n === null) return null;
    const d = apart(p, n.at);
    if (d <= SLACK) return n;
    // A building keeps its own way to the street.
    if (i === 0 || i === route.length - 1) return null;
    const steps = Math.ceil(d * 2);
    for (let k = 0; k < steps; k++) {
      const x = p.x + ((n.at.x - p.x) * k) / steps;
      const y = p.y + ((n.at.y - p.y) * k) / steps;
      if (!isRoad(x, y)) return null;
    }
    return n;
  });
  const added: Point[][] = [];
  for (let i = 0; i < route.length; i++) {
    const on = shared[i];
    const last = shared[i - 1];
    if (on !== null) {
      // Over from one line to another that it isn't connected to.
      if (last && last.line !== on.line && !meet(last.line, on.line))
        added.push([last.at, on.at]);
      continue;
    }
    let end = i;
    while (end < route.length && shared[end] === null) end++;
    const next = shared[end];
    // Off the line and back on without ever getting away from it.
    if (
      last &&
      next &&
      (last.line === next.line || meet(last.line, next.line)) &&
      close.slice(i, end).every((n) => n !== null)
    ) {
      i = end - 1;
      continue;
    }
    const line = [...lay(route.slice(i, end))];
    if (last) line.unshift(last.at);
    if (next) line.push(next.at);
    added.push(line);
    i = end - 1;
  }
  return added;
}
