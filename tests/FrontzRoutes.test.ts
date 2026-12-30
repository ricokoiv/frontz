import { corners, join, snap, straighten } from "../src/frontz/routes";

const noRoad = () => false;

/** Two across, one down, over and over: a street at a slant. */
const stairs = Array.from({ length: 61 }, (_, i) => ({
  x: Math.ceil((i * 2) / 3),
  y: Math.floor(i / 3),
}));

test("a slanted street is one straight line", () => {
  expect(straighten(stairs, noRoad)).toEqual([stairs[0], stairs[60]]);
});

test("wandering across a wide street is one straight line", () => {
  // Along one kerb, over to the other, and on.
  const wander = Array.from({ length: 47 }, (_, i) => ({
    x: i < 20 ? i : Math.max(20, i - 6),
    y: Math.max(0, Math.min(6, i - 20)),
  }));
  const ends = [wander[0], wander[46]];
  expect(straighten(wander, (_, y) => y >= 0 && y <= 6)).toEqual(ends);
  // With buildings between, it has to go round.
  expect(straighten(wander, noRoad).length).toBeGreaterThan(2);
});

test("a corner stays a corner", () => {
  const bend = Array.from({ length: 41 }, (_, i) => ({
    x: Math.min(i, 20),
    y: Math.max(0, i - 20),
  }));
  const line = straighten(bend, noRoad);
  expect(line.length).toBeGreaterThan(2);
  for (const p of bend) {
    const q = snap(p, [line]);
    expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(3);
  }
});

test("a van near a line is put on it, one far away is left alone", () => {
  const line = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ];
  expect(snap({ x: 5, y: 2 }, [line])).toEqual({ x: 5, y: 0 });
  expect(snap({ x: 5, y: 19 }, [line])).toEqual({ x: 5, y: 19 });
});

describe("a route next to a line", () => {
  const line = [
    { x: 0, y: 0 },
    { x: 40, y: 0 },
  ];
  const street = (_: number, y: number) => y >= -3 && y <= 3;

  test("joins it instead of running alongside", () => {
    // A garage above the street, then down the other lane to the same end.
    const route = [
      ...Array.from({ length: 8 }, (_, i) => ({ x: 10, y: 10 - i })),
      ...Array.from({ length: 30 }, (_, i) => ({ x: 11 + i, y: 3 })),
      { x: 40, y: 2 },
      { x: 40, y: 1 },
      { x: 40, y: 0 },
    ];
    expect(join(route, [line], street)).toEqual([
      [
        { x: 10, y: 10 },
        { x: 10, y: 4 },
        { x: 10, y: 0 },
      ],
    ]);
  });

  test("adds nothing when it is all there", () => {
    const route = Array.from({ length: 41 }, (_, x) => ({ x, y: 0 }));
    expect(join(route, [line], street)).toEqual([]);
  });

  test("adds nothing for a swing round a corner of a building", () => {
    const route = Array.from({ length: 41 }, (_, x) => ({
      x,
      y: x > 15 && x < 25 ? 5 : 0,
    }));
    expect(join(route, [line], street)).toEqual([]);
  });

  test("keeps its own line in the next street", () => {
    const route = Array.from({ length: 41 }, (_, x) => ({ x, y: 8 }));
    const roads = (x: number, y: number) => street(x, y) || y >= 7;
    expect(join(route, [line], roads)).toEqual([[route[0], route[40]]]);
  });

  test("leaves no gap between two lines it links", () => {
    const other = [
      { x: 0, y: 6 },
      { x: 40, y: 6 },
    ];
    const route = Array.from({ length: 7 }, (_, y) => ({ x: 20, y }));
    const added = join(route, [line, other], () => true);
    expect(added).toHaveLength(1);
    expect(added[0][0]).toEqual({ x: 20, y: 0 });
    expect(added[0][added[0].length - 1]).toEqual({ x: 20, y: 6 });
  });
});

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
