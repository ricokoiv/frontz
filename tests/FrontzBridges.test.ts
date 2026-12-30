import { GameMapSize, GameMapType } from "@openfront/engine-api/game/GameTypes";
import { loadTerrainMap } from "@openfront/engine-lib/game/TerrainMapLoader";
import { BRIDGE_MAGNITUDE } from "@openfront/engine-lib/mapgen/TerrainBytes";
import { AStarWater } from "@openfront/engine/pathfinding/algorithms/AStar.Water";
import { MiniMapTransformer } from "@openfront/engine/pathfinding/transformers/MiniMapTransformer";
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
