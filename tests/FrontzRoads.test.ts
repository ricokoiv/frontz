import { GameMapSize, GameMapType } from "@openfront/engine-api/game/GameTypes";
import { loadTerrainMap } from "@openfront/engine-lib/game/TerrainMapLoader";
import { StraightRail } from "@openfront/engine/pathfinding/algorithms/Rail";
import fs from "fs";

test("vans go straight, between buildings on the same land", async () => {
  const dir = "resources/maps/frontzhongkong";
  const read = (f: string) => new Uint8Array(fs.readFileSync(`${dir}/${f}`));
  const manifest = JSON.parse(fs.readFileSync(`${dir}/manifest.json`, "utf8"));
  const { gameMap: g } = await loadTerrainMap({
    map: GameMapType.FrontzHongKong,
    mapSize: GameMapSize.Normal,
    manifest,
    mapBin: read("map.bin"),
    map4xBin: read("map4x.bin"),
  });
  const vans = new StraightRail(g);
  const homes: number[] = manifest.nations.map(
    (n: { coordinates: [number, number] }) => g.ref(...n.coordinates),
  );
  let joined = 0;
  let apart = 0;
  for (const a of homes)
    for (const b of homes) {
      const path = vans.findPath(a, b);
      if (path === null) {
        apart++;
        continue;
      }
      joined++;
      expect([path[0], path[path.length - 1]]).toEqual([a, b]);
      expect(path).toHaveLength(g.manhattanDist(a, b) + 1);
      const [dx, dy] = [g.x(b) - g.x(a), g.y(b) - g.y(a)];
      const long = Math.hypot(dx, dy) || 1;
      for (const [i, t] of path.entries()) {
        if (i > 0) expect(g.manhattanDist(path[i - 1], t)).toBe(1);
        const off = (g.x(t) - g.x(a)) * dy - (g.y(t) - g.y(a)) * dx;
        expect(Math.abs(off) / long).toBeLessThan(1);
      }
    }
  // No bridge crosses the harbour.
  expect(joined).toBeGreaterThan(homes.length);
  expect(apart).toBeGreaterThan(0);
});
