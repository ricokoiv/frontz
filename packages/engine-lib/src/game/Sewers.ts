import type { GameMap, TileRef } from "@openfront/engine-api/game/GameMap";

/**
 * The shortest way under land to a tile from the closest `home`, tile by tile
 * with both ends, or null when there is water all the way around or it takes
 * more than `range` steps. Bridges are land. The server and every client must
 * agree on it, so ties go by the order of the neighbours.
 */
export function sewer(
  map: Pick<GameMap, "width" | "height" | "isLand">,
  to: TileRef,
  home: (tile: TileRef) => boolean,
  range = Infinity,
): TileRef[] | null {
  if (!map.isLand(to)) return null;
  const w = map.width();
  const size = w * map.height();
  // Each tile's next one on the way to `to`, plus one: 0 is not seen yet.
  const next = new Int32Array(size);
  const queue = new Int32Array(size);
  let end = 0;
  const look = (t: TileRef, from: TileRef) => {
    if (next[t] !== 0 || !map.isLand(t)) return;
    next[t] = from + 1;
    queue[end++] = t;
  };
  look(to, to);
  // Where the tiles that are `steps` away end in the queue.
  let ring = end;
  let steps = 0;
  for (let i = 0; i < end; i++) {
    if (i === ring) {
      if (++steps > range) return null;
      ring = end;
    }
    const t = queue[i];
    if (home(t)) {
      const way = [t];
      for (let at = t; at !== to; way.push(at)) at = next[at] - 1;
      return way;
    }
    const x = t % w;
    if (t >= w) look(t - w, t);
    if (t < size - w) look(t + w, t);
    if (x > 0) look(t - 1, t);
    if (x < w - 1) look(t + 1, t);
  }
  return null;
}
