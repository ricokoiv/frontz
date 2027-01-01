/** Ways over the map, as they are drawn. */
export interface Point {
  x: number;
  y: number;
}

const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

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

/**
 * Where a path of `tiles` may be drawn as straight lines: the steps to draw
 * them between. In between, each step is no further than `slack` tiles from
 * its even share of the line, so a slanted staircase is one line. Where a
 * `track` starts at a step, the line is that track's, to the step it gives.
 */
export function stretches(
  tiles: Point[],
  slack: number,
  track: (i: number) => number | undefined = () => undefined,
): number[] {
  const straight = (i: number, j: number) => {
    for (let k = i + 1; k < j; k++)
      if (apart(tiles[k], between(tiles, i, j, k)) > slack) return false;
    return true;
  };
  const ends = [0];
  const last = tiles.length - 1;
  for (let i = 0; i < last;) {
    const end = track(i);
    if (end !== undefined) {
      ends.push((i = end));
      continue;
    }
    let j = i + 1;
    while (j < last && track(j) === undefined) j++;
    // As in corners(): all of it, or half of that, and so on.
    while (!straight(i, j)) j = i + Math.ceil((j - i) / 2);
    ends.push((i = j));
  }
  return ends;
}

/**
 * For stretches(): the tracks a van's path runs down, each drawn as one line
 * from its first tile to its last. By their end tiles, as byEnds() has them.
 */
export const trackOf =
  (path: ArrayLike<number>, tracks: ReadonlyMap<number, number[][]>) =>
  (i: number) => {
    for (const t of tracks.get(path[i]) ?? []) {
      const j = i + t.length - 1;
      if (path[j] === (t[0] === path[i] ? t[t.length - 1] : t[0])) return j;
    }
  };

/** The tracks that start or end on each tile. One of a single tile is no line. */
export function byEnds(tracks: Iterable<number[]>): Map<number, number[][]> {
  const ends = new Map<number, number[][]>();
  for (const t of tracks) {
    if (t.length < 2) continue;
    for (const end of [t[0], t[t.length - 1]])
      ends.set(end, [...(ends.get(end) ?? []), t]);
  }
  return ends;
}

/** The spot of step `k` on the line from step `i` to step `j`. */
function between(tiles: Point[], i: number, j: number, k: number): Point {
  const [a, b] = [tiles[i], tiles[j]];
  const t = j === i ? 0 : (k - i) / (j - i);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** The spot `k` steps along, whole or not, on the lines between `ends`. */
export function along(tiles: Point[], ends: number[], k: number): Point {
  let n = 1;
  while (n < ends.length - 1 && ends[n] < k) n++;
  return between(tiles, ends[n - 1], ends[n] ?? 0, k);
}
