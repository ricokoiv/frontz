import { GameMapSize, GameMapType } from "@openfront/engine-api/game/GameTypes";
import { loadTerrainMap } from "@openfront/engine-lib/game/TerrainMapLoader";
import { BRIDGE_MAGNITUDE } from "@openfront/engine-lib/mapgen/TerrainBytes";
import { AStarWater } from "@openfront/engine/pathfinding/algorithms/AStar.Water";
import { MiniMapTransformer } from "@openfront/engine/pathfinding/transformers/MiniMapTransformer";
import { SmoothingWaterTransformer } from "@openfront/engine/pathfinding/transformers/SmoothingWaterTransformer";
import fs from "fs";

async function load(dir: string, map: GameMapType) {
  const read = (f: string) =>
    new Uint8Array(fs.readFileSync(`resources/maps/${dir}/${f}`));
  const { gameMap, miniGameMap } = await loadTerrainMap({
    map,
    mapSize: GameMapSize.Normal,
    manifest: JSON.parse(
      fs.readFileSync(`resources/maps/${dir}/manifest.json`, "utf8"),
    ),
    mapBin: read("map.bin"),
    map4xBin: read("map4x.bin"),
  });
  return { g: gameMap, mini: miniGameMap };
}

test.each([
  ["frontznewyork", GameMapType.FrontzNewYork],
  ["frontzparnu", GameMapType.FrontzParnu],
  ["frontztartu", GameMapType.FrontzTartu],
  ["frontzistanbul", GameMapType.FrontzIstanbul],
  ["frontzstockholm", GameMapType.FrontzStockholm],
  ["frontzseoul", GameMapType.FrontzSeoul],
  ["frontzpyongyang", GameMapType.FrontzPyongyang],
  ["frontzrio", GameMapType.FrontzRio],
  ["frontzfloripa", GameMapType.FrontzFloripa],
  ["frontzbayarea", GameMapType.FrontzBayArea],
])("boats pass under the bridges of %s", async (dir, map) => {
  const { g, mini } = await load(dir, map);
  const isBridge = (t: number) =>
    g.isLand(t) && g.magnitude(t) === BRIDGE_MAGNITUDE;
  const boats = new MiniMapTransformer(new AStarWater(mini), g, mini);

  // The waters as the full map has them: every bridge cuts them apart.
  const size = g.width() * g.height();
  const body = new Int32Array(size);
  const flood = (from: number, id: number) => {
    body[from] = id;
    const queue = [from];
    for (let t = queue.pop(); t !== undefined; t = queue.pop())
      for (const n of g.neighbors(t))
        if (body[n] === 0 && g.isWater(n)) {
          body[n] = id;
          queue.push(n);
        }
  };
  for (let t = 0, id = 1; t < size; t++)
    if (body[t] === 0 && g.isWater(t)) flood(t, id++);

  let bridges = 0;
  let shut = 0;
  const crossed = new Set<string>();
  for (let t = 0; t < size; t++) {
    if (!isBridge(t)) continue;
    bridges++;
    if (mini.isLand(mini.ref(g.x(t) >> 1, g.y(t) >> 1))) shut++;
    // Straight across, from the water on one side to that on the other.
    for (const step of [1, g.width()]) {
      if (t < step || !g.isWater(t - step)) continue;
      let far = t;
      while (far < size && isBridge(far)) far += step;
      if (far >= size || !g.isWater(far)) continue;
      const key = `${body[t - step]},${body[far]}`;
      if (body[t - step] === body[far] || crossed.has(key)) continue;
      crossed.add(key);
      expect(
        boats.findPath(t - step, far),
        `${g.x(t)}, ${g.y(t)}`,
      ).not.toBeNull();
    }
  }
  expect(bridges).toBeGreaterThan(0);
  expect(shut).toBe(0);
  expect(crossed.size).toBeGreaterThan(0);
});

test.each([
  ["frontztartu", GameMapType.FrontzTartu],
  ["frontzfloripa", GameMapType.FrontzFloripa],
  ["frontzbayarea", GameMapType.FrontzBayArea],
  ["frontzpyongyang", GameMapType.FrontzPyongyang],
  ["frontzistanbul", GameMapType.FrontzIstanbul],
  ["frontzparnu", GameMapType.FrontzParnu],
  ["frontznewyork", GameMapType.FrontzNewYork],
  ["frontzhongkong", GameMapType.FrontzHongKong],
  ["frontzmalta", GameMapType.FrontzMalta],
  ["frontzrio", GameMapType.FrontzRio],
  ["frontzseoul", GameMapType.FrontzSeoul],
  ["frontzstockholm", GameMapType.FrontzStockholm],
])("boats cross no land but bridges in %s", async (dir, map) => {
  const { g, mini } = await load(dir, map);
  type Map = typeof g;
  const bodies = (m: Map, wet: (t: number) => boolean) => {
    const body = new Int32Array(m.width() * m.height());
    for (let t = 0, id = 0; t < body.length; t++) {
      if (body[t] !== 0 || !wet(t)) continue;
      body[t] = ++id;
      const queue = [t];
      for (let q = queue.pop(); q !== undefined; q = queue.pop())
        for (const n of m.neighbors(q))
          if (body[n] === 0 && wet(n)) {
            body[n] = id;
            queue.push(n);
          }
    }
    return body;
  };
  const full = bodies(
    g,
    (t) => g.isWater(t) || g.magnitude(t) === BRIDGE_MAGNITUDE,
  );
  const half = bodies(mini, (t) => mini.isWater(t));
  // Each water boats sail is one on the full map, and the other way round.
  const waterOf = new Map<number, number>();
  const partsOf = new Map<number, Set<number>>();
  for (let y = 0; y < mini.height(); y++)
    for (let x = 0; x < mini.width(); x++) {
      const part = half[mini.ref(x, y)];
      if (part === 0) continue;
      const under = new Set(
        [0, 1, 2, 3]
          .map((i) => full[g.ref(2 * x + (i & 1), 2 * y + (i >> 1))])
          .filter((id) => id !== 0),
      );
      // A tile over two waters belongs to one of them, told by its neighbours.
      if (under.size !== 1) continue;
      const [id] = under;
      expect(waterOf.get(part) ?? id, `${2 * x}, ${2 * y}`).toBe(id);
      waterOf.set(part, id);
      partsOf.set(id, (partsOf.get(id) ?? new Set()).add(part));
    }
  expect([...partsOf.values()].filter((p) => p.size > 1)).toEqual([]);
});

test("boats go straight down a river", async () => {
  const { g, mini } = await load("frontzparnu", GameMapType.FrontzParnu);
  const boats = new MiniMapTransformer(
    new SmoothingWaterTransformer(new AStarWater(mini), mini),
    g,
    mini,
  );
  const river: number[] = [];
  for (let x = 340; x < 700; x += 12)
    for (let y = 420; y < 640; y += 6)
      if (g.isWater(g.ref(x, y)) && mini.isWater(mini.ref(x >> 1, y >> 1)))
        river.push(g.ref(x, y));
  let turned = 0;
  let gone = 0;
  for (let i = 0; i < river.length; i++) {
    const to = river[(i * 37 + (river.length >> 1)) % river.length];
    if (g.manhattanDist(river[i], to) < 80) continue;
    const path = boats.findPath(river[i], to)!;
    gone += path.length;
    // Averaged over a few tiles, as boats glide over the steps between them.
    const at = (k: number) => {
      const near = path.slice(Math.max(0, k - 6), k + 7);
      const mean = (f: (t: number) => number) =>
        near.reduce((sum, t) => sum + f(t), 0) / near.length;
      return [mean((t) => g.x(t)), mean((t) => g.y(t))];
    };
    let last: number | null = null;
    for (let k = 14; k < path.length; k += 14) {
      const [a, b] = [at(k - 14), at(k)];
      const heading = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const by = last === null ? 0 : heading - last;
      turned += Math.abs(Math.atan2(Math.sin(by), Math.cos(by)));
      last = heading;
    }
  }
  const degrees = ((turned * 180) / Math.PI / gone) * 100;
  expect(gone).toBeGreaterThan(1000);
  // 36 before the last pass, 19 with it: the river bends too.
  expect(degrees).toBeLessThan(27);
});
