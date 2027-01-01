import { GameMapSize, GameMapType } from "@openfront/engine-api/game/GameTypes";
import { loadTerrainMap } from "@openfront/engine-lib/game/TerrainMapLoader";
import { isRoad as roadAt } from "@openfront/engine-lib/mapgen/TerrainBytes";
import { AStarRail } from "@openfront/engine/pathfinding/algorithms/AStar.Rail";
import fs from "fs";

const CITIES: [string, GameMapType][] = [
  ["frontzhongkong", GameMapType.FrontzHongKong],
  ["frontznewyork", GameMapType.FrontzNewYork],
  ["frontzparnu", GameMapType.FrontzParnu],
  ["frontztartu", GameMapType.FrontzTartu],
  ["frontztallinn", GameMapType.FrontzTallinn],
  ["frontzistanbul", GameMapType.FrontzIstanbul],
  ["frontzstockholm", GameMapType.FrontzStockholm],
  ["frontzseoul", GameMapType.FrontzSeoul],
  ["frontzpyongyang", GameMapType.FrontzPyongyang],
  ["frontzmalta", GameMapType.FrontzMalta],
  ["frontzrio", GameMapType.FrontzRio],
  ["frontzfloripa", GameMapType.FrontzFloripa],
  ["frontzbayarea", GameMapType.FrontzBayArea],
];

test.each(CITIES)("vans keep to the roads of %s", async (dir, map) => {
  const read = (f: string) =>
    new Uint8Array(fs.readFileSync(`resources/maps/${dir}/${f}`));
  const manifest = JSON.parse(
    fs.readFileSync(`resources/maps/${dir}/manifest.json`, "utf8"),
  );
  const { gameMap: g } = await loadTerrainMap({
    map,
    mapSize: GameMapSize.Normal,
    manifest,
    mapBin: read("map.bin"),
    map4xBin: read("map4x.bin"),
  });
  const vans = new AStarRail(g);
  const isRoad = (t: number) => g.isLand(t) && roadAt(g.magnitude(t));
  const homes: number[] = manifest.nations.map(
    (n: { coordinates: [number, number] }) => g.ref(...n.coordinates),
  );
  let driven = 0;
  let strayed = 0;
  for (const a of homes)
    for (const b of homes) {
      if (a >= b || g.manhattanDist(a, b) > 500) continue;
      const path = vans.findPath(a, b);
      if (path === null) continue;
      // From the first road to the last: the ends only reach the buildings.
      const on = path.map(isRoad);
      const ride = on.slice(on.indexOf(true), on.lastIndexOf(true) + 1);
      expect(path.some((t) => g.isWater(t))).toBe(false);
      driven += ride.length;
      strayed += ride.filter((r) => !r).length;
    }
  expect(driven).toBeGreaterThan(100);
  expect(strayed / driven).toBeLessThan(0.08);
});
