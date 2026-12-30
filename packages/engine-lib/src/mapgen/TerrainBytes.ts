// The terrain byte, as map.bin stores it and GameMapImpl reads it: bit 7
// land, bit 6 shoreline, bit 5 ocean, bits 0-4 the magnitude (elevation on
// land, depth in water). Land with magnitude 31 is impassable. The authored
// part (EditorCommands.authoredTerrain) is the land bit and the magnitude
// on land; the rest is derived from it (DeriveTerrain).

export const LAND_BIT = 0x80;
export const SHORELINE_BIT = 0x40;
export const OCEAN_BIT = 0x20;
export const MAGNITUDE_MASK = 0x1f;
export const IMPASSABLE_MAGNITUDE = 31;
/**
 * Land a street runs over: vans keep to it. Its own step within the plains,
 * so it is taken as fast as the open ground beside it (magnitude 3).
 */
export const ROAD_MAGNITUDE = 4;
/**
 * A road over water: land on the full map, so crews and vans cross it, and
 * water on the smaller ones, where boats find their way, so they pass under.
 */
export const BRIDGE_MAGNITUDE = 5;
/** The authored byte of a bridge. */
export const BRIDGE_BYTE = LAND_BIT | BRIDGE_MAGNITUDE;
/** Whether land of this magnitude is a road, bridges included. */
export const isRoad = (magnitude: number) =>
  magnitude === ROAD_MAGNITUDE || magnitude === BRIDGE_MAGNITUDE;
/** Whether a terrain byte is a bridge's. */
export const isBridge = (b: number) =>
  (b & (LAND_BIT | MAGNITUDE_MASK)) === BRIDGE_BYTE;
/** The authored byte of impassable terrain. */
export const IMPASSABLE_BYTE = LAND_BIT | IMPASSABLE_MAGNITUDE;

export const KIND_WATER = 0;
export const KIND_LAND = 1;
export const KIND_IMPASSABLE = 2;

/** KIND_WATER, KIND_LAND or KIND_IMPASSABLE. */
export function terrainKind(b: number): number {
  if ((b & LAND_BIT) === 0) return KIND_WATER;
  return (b & MAGNITUDE_MASK) === IMPASSABLE_MAGNITUDE
    ? KIND_IMPASSABLE
    : KIND_LAND;
}

/** terrainKind of every byte, for the loops over whole maps. */
export const KIND = Uint8Array.from({ length: 256 }, (_, b) => terrainKind(b));

/**
 * The map generator's downscale (createMiniMap) of a map of width w: the
 * authored byte of the tile (mx, my) of the map half its size. Water if any
 * of its four tiles is or is a bridge, else impassable if any is, else land at
 * the elevation of the last, (1,1).
 */
export function downscaledTile(
  terrain: Uint8Array,
  w: number,
  mx: number,
  my: number,
): number {
  const s = 2 * my * w + 2 * mx;
  const boats = (t: number) =>
    isBridge(terrain[t]) ? KIND_WATER : KIND[terrain[t]];
  const a = boats(s);
  const b = boats(s + w);
  const c = boats(s + 1);
  const d = boats(s + w + 1);
  if (
    a === KIND_WATER ||
    b === KIND_WATER ||
    c === KIND_WATER ||
    d === KIND_WATER
  ) {
    return 0;
  }
  if (
    a === KIND_IMPASSABLE ||
    b === KIND_IMPASSABLE ||
    c === KIND_IMPASSABLE ||
    d === KIND_IMPASSABLE
  ) {
    return IMPASSABLE_BYTE;
  }
  return terrain[s + w + 1] & (LAND_BIT | MAGNITUDE_MASK);
}

/**
 * downscaledTile of every tile: a w x h map's authored terrain at
 * (w >> 1) x (h >> 1). DeriveTerrain derives the rest.
 */
export function downscaleTerrain(
  terrain: Uint8Array,
  w: number,
  h: number,
): Uint8Array {
  const mw = w >> 1;
  const mh = h >> 1;
  const out = new Uint8Array(mw * mh);
  for (let my = 0, t = 0; my < mh; my++) {
    for (let mx = 0; mx < mw; mx++, t++) {
      out[t] = downscaledTile(terrain, w, mx, my);
    }
  }
  return out;
}

/** The tiles that are land, not impassable: the manifest's num_land_tiles. */
export function countLandTiles(terrain: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < terrain.length; i++) {
    if (KIND[terrain[i]] === KIND_LAND) n++;
  }
  return n;
}
