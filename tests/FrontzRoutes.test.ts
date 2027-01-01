import {
  along,
  byEnds,
  corners,
  stretches,
  trackOf,
} from "../src/frontz/routes";

test("a way through the sewers stays dry, and is quick to work out", () => {
  // A comb of inlets: up and down, 40 times over.
  const isLand = (x: number, y: number) =>
    Math.floor(x) % 4 !== 2 ||
    Math.floor(y) === (Math.floor(x) % 8 === 2 ? 0 : 99);
  const tiles: { x: number; y: number }[] = [];
  let [x, y] = [0, 50];
  const go = (tx: number, ty: number) => {
    while (x !== tx || y !== ty) {
      if (y !== ty) y += Math.sign(ty - y);
      else x += Math.sign(tx - x);
      tiles.push({ x: x + 0.5, y: y + 0.5 });
    }
  };
  for (let i = 0; i < 40; i++) go(i * 4 + 3, i % 2 === 0 ? 0 : 99);
  const from = performance.now();
  const line = corners(tiles, isLand);
  expect(performance.now() - from).toBeLessThan(1000);
  expect([line[0], line[line.length - 1]]).toEqual([
    tiles[0],
    tiles[tiles.length - 1],
  ]);
  expect(line.length).toBeLessThan(tiles.length / 4);
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    for (let k = 0; k <= 200; k++) {
      const x = a.x + ((b.x - a.x) * k) / 200;
      const y = a.y + ((b.y - a.y) * k) / 200;
      // It may clip the corner of a water tile, but never cross one.
      const off = [-0.3, 0, 0.3];
      expect(off.some((d) => isLand(x + d, y) || isLand(x, y + d))).toBe(true);
    }
  }
});

describe("the lines boats and vans go by", () => {
  /** Two across, one down, over and over, then straight down. */
  const stairs = Array.from({ length: 61 }, (_, i) => ({
    x: Math.ceil((i * 2) / 3),
    y: Math.floor(i / 3),
  }));
  const down = Array.from({ length: 30 }, (_, i) => ({ x: 40, y: 21 + i }));

  test("a staircase is one line, taken at one speed", () => {
    const ends = stretches(stairs, 1);
    expect(ends).toEqual([0, 60]);
    for (let k = 0; k <= 60; k += 0.5) {
      const p = along(stairs, ends, k);
      expect(p.x).toBeCloseTo((k * 2) / 3);
      expect(p.y).toBeCloseTo(k / 3);
    }
  });

  test("a turn is kept, within the slack", () => {
    const tiles = [...stairs, ...down];
    const near = stretches(tiles, 1);
    expect(near.length).toBeGreaterThan(2);
    for (const [k, t] of tiles.entries()) {
      const p = along(tiles, near, k);
      expect(Math.hypot(p.x - t.x, p.y - t.y)).toBeLessThanOrEqual(1);
    }
  });

  test("vans turn where their tracks end, whichever way they drive them", () => {
    const tiles = [...stairs, ...down];
    const id = (p: { x: number; y: number }) => p.y * 100 + p.x;
    const path = tiles.map(id);
    // The stairs split by a building, then the way down, laid from below.
    const cut = [path.slice(0, 20), path.slice(20, 61)];
    const tracks = byEnds([...cut, path.slice(61).reverse()]);
    expect(stretches(tiles, 1, trackOf(path, tracks))).toEqual([
      0, 19, 20, 60, 61, 90,
    ]);
  });

  test("a path of one tile stays there", () => {
    expect(along([{ x: 3, y: 4 }], stretches([{ x: 3, y: 4 }], 1), 0)).toEqual({
      x: 3,
      y: 4,
    });
  });
});
