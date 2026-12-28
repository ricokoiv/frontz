/** Pixels of the detailed city layer per game tile, on each axis. */
export const DETAIL = 4;

/**
 * city.png: red is the building height in metres, green the kind below, blue a
 * per-building random byte. Shared by scripts/frontz and the renderer.
 */
export const KIND = {
  ground: 0,
  street: 1,
  avenue: 2,
  water: 3,
  park: 4,
  building: 5,
  rail: 6,
  // 7 and 8 are the shaders' walls and roofs.
  sand: 9,
} as const;
