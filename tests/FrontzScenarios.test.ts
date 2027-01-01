import {
  Difficulty,
  GameMapSize,
  GameMapType,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import { GameUpdateType } from "@openfront/engine-api/game/GameUpdates";
import type { MapFiles } from "@openfront/engine-api/game/MapFiles";
import type { StampedIntent } from "@openfront/engine-api/Schemas";
import { loadTerrainMap } from "@openfront/engine-lib/game/TerrainMapLoader";
import {
  createGameRunner,
  createGameRunnerFromSnapshot,
} from "@openfront/engine/GameRunner";
import fs from "fs";
import { STANDARD } from "../src/frontz/lobby";
import { configOf, gangID, layOut, SCENARIOS } from "../src/frontz/scenarios";
import { scriptedGameStart } from "./util/ScriptedGame";

// Many small harbour pieces, and one river: the two awkward layouts.
const CITIES: [GameMapType, string][] = [
  [GameMapType.FrontzHongKong, "frontzhongkong"],
  [GameMapType.FrontzParnu, "frontzparnu"],
  [GameMapType.FrontzTartu, "frontztartu"],
  [GameMapType.FrontzIstanbul, "frontzistanbul"],
  [GameMapType.FrontzStockholm, "frontzstockholm"],
  [GameMapType.FrontzSeoul, "frontzseoul"],
  [GameMapType.FrontzPyongyang, "frontzpyongyang"],
  [GameMapType.FrontzMalta, "frontzmalta"],
  [GameMapType.FrontzRio, "frontzrio"],
  [GameMapType.FrontzFloripa, "frontzfloripa"],
  [GameMapType.FrontzBayArea, "frontzbayarea"],
];
const ME = "HUMAN001";
const FOE = "HUMAN002";

function files([map, dir]: (typeof CITIES)[number]): MapFiles {
  const read = (f: string) =>
    new Uint8Array(fs.readFileSync(`resources/maps/${dir}/${f}`));
  return {
    map,
    mapSize: GameMapSize.Normal,
    manifest: JSON.parse(
      fs.readFileSync(`resources/maps/${dir}/manifest.json`, "utf8"),
    ),
    mapBin: read("map.bin"),
    map4xBin: read("map4x.bin"),
  };
}

async function open(key: string, city: (typeof CITIES)[number]) {
  const s = SCENARIOS[key];
  const start = scriptedGameStart({
    gameMap: city[0],
    gameMapSize: GameMapSize.Normal,
    difficulty: Difficulty.Medium,
    ...configOf(s),
    infiniteGold: false,
    winThresholdTenths: STANDARD.goal * 10,
    streetMoves: true,
    disabledUnits: [UnitType.MIRV],
  });
  let winner: unknown;
  const onTick = (
    gu: Parameters<Parameters<typeof createGameRunner>[3]>[0],
  ) => {
    if ("errMsg" in gu) throw new Error(gu.errMsg);
    for (const w of gu.updates[GameUpdateType.Win]) winner ??= w.winner;
  };
  const terrain = (await loadTerrainMap(files(city))).gameMap;
  const { commands, home } = layOut(s, {
    width: terrain.width(),
    height: terrain.height(),
    isLand: (t) => terrain.isLand(t),
    isShore: (t) => terrain.isShore(t),
    gangs: files(city).manifest.nations.map((n) => ({
      name: n.name,
      at: n.coordinates as [number, number],
    })),
  });
  const editor = await createGameRunner(
    { ...start, players: [] },
    undefined,
    files(city),
    onTick,
    true,
  );
  for (const c of commands) editor.applyEditorCommand(c);
  const ids = s.foe === undefined ? [ME] : [ME, FOE];
  const gr = await createGameRunnerFromSnapshot(
    {
      ...start,
      players: ids.map((clientID) => ({
        clientID,
        username: clientID,
        clanTag: null,
      })),
      scenario: {
        id: "SCENARIO",
        version: 0,
        hash: "0".repeat(64),
        assignments: ids.map((clientID, i) => ({
          clientID,
          nationID: gangID(i),
        })),
      },
    },
    editor.snapshot(),
    ME,
    files(city),
    onTick,
  );
  let turnNumber = 0;
  const run = (ticks: number, intents: StampedIntent[] = []) => {
    for (let i = 0; i < ticks; i++) {
      gr.addTurn({ turnNumber: turnNumber++, intents: i === 0 ? intents : [] });
      gr.executeNextTick();
    }
  };
  const { game } = gr;
  return { s, game, home, run, me: game.player(gangID(0)), won: () => winner };
}

describe.each(CITIES)("Frontz test states in %s", (...city) => {
  test.each(Object.keys(SCENARIOS))("%s starts as described", async (key) => {
    const { s, game, me, run } = await open(key, city);
    run(1);
    expect(me.clientID()).toBe(ME);
    s.land.forEach((want, i) => {
      const p = game.player(gangID(i));
      expect(p.numTilesOwned() / game.numLandTiles()).toBeCloseTo(want, 1);
      expect(p.units().length).toBeGreaterThanOrEqual(
        s.built[i].filter((u) => u !== UnitType.Port).length,
      );
    });
    expect(me.allies()).toHaveLength(s.truces?.length ?? 0);
  });

  test("the win and lose screens come at once", async () => {
    for (const [key, id] of [
      ["won", ME],
      ["lost", gangID(1)],
    ]) {
      const { run, won, game } = await open(key, city);
      run(12);
      expect(won()).toEqual(
        id === ME ? ["player", ME] : ["nation", game.player(id).name()],
      );
    }
  });

  test.each([
    ["raid", UnitType.AtomBomb],
    ["sweep", UnitType.HydrogenBomb],
  ] as const)("a %s lands unless there is a lawyer", async (_, unit) => {
    for (const [key, lands] of [
      ["raided", true],
      ["lawyer", false],
    ] as const) {
      const { run, game, home } = await open(key, city);
      run(5);
      run(300, [
        {
          type: "build_unit",
          unit,
          tile: home,
          clientID: FOE,
        },
      ]);
      expect(game.stats().stats()[FOE]?.bombs).toBeDefined();
      expect(game.hasFallout(home)).toBe(lands);
      // The next one costs the same, landed or not.
      expect(game.unitInfo(unit).cost(game, game.player(gangID(1)))).toBe(
        unit === UnitType.HydrogenBomb ? 5_000_000n : 750_000n,
      );
    }
  });
});
