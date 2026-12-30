/**
 * Matches saved by older builds must still open: tests/saves has a real one for
 * each layout. After adding a migration, keep a new one with
 *   KEEP=<name> npm test -- FrontzSaves
 * Rebuilding Pärnu's map breaks them all, as it does its players' saves: then
 * delete them and keep a new one.
 */
import {
  Difficulty,
  GameMapSize,
  GameMapType,
} from "@openfront/engine-api/game/GameTypes";
import type { MapFiles } from "@openfront/engine-api/game/MapFiles";
import type { Intent } from "@openfront/engine-api/Schemas";
import {
  createGameRunner,
  createGameRunnerFromSnapshot,
} from "@openfront/engine/GameRunner";
import fs from "fs";
import { gunzipSync, gzipSync } from "zlib";
import { load, loadWin, save, saveWin } from "../src/frontz/saves";
import { scriptedGameStart } from "./util/ScriptedGame";

const DIR = "tests/saves";
const ME = "HUMAN001";

/** Stands in for the browser's cache. */
let stored: Response | undefined;
beforeEach(() => {
  stored = undefined;
  vi.stubGlobal("caches", {
    open: async () => ({
      put: async (_: string, r: Response) => void (stored = r),
      match: async () => stored?.clone(),
    }),
  });
});

function files(): MapFiles {
  const read = (f: string) =>
    new Uint8Array(fs.readFileSync(`resources/maps/frontzparnu/${f}`));
  return {
    map: GameMapType.FrontzParnu,
    mapSize: GameMapSize.Normal,
    manifest: JSON.parse(new TextDecoder().decode(read("manifest.json"))),
    mapBin: read("map.bin"),
    map4xBin: read("map4x.bin"),
  };
}

const fail = (gu: object) => {
  if ("errMsg" in gu) throw new Error(String(gu.errMsg));
};

test.runIf(process.env.KEEP !== undefined)("keeps a save", async () => {
  const info = scriptedGameStart({
    gameMap: GameMapType.FrontzParnu,
    gameMapSize: GameMapSize.Normal,
    difficulty: Difficulty.Medium,
    nations: "default",
    bots: 20,
    streetMoves: true,
  });
  const gr = await createGameRunner(info, ME, files(), fail);
  const land = () => {
    for (let t = 400_000; ; t++)
      if (gr.game.isLand(t) && !gr.game.hasOwner(t)) return t;
  };
  for (let turnNumber = 0; turnNumber < 900; turnNumber++) {
    const intents: Intent[] =
      turnNumber === 5 ? [{ type: "spawn", tile: land() }] : [];
    gr.addTurn({
      turnNumber,
      intents: intents.map((i) => ({ ...i, clientID: ME })),
    });
    gr.executeNextTick();
  }
  await save("match", { city: "parnu", info, snapshot: gr.snapshot() });
  const to = `${DIR}/${process.env.KEEP}`;
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(
    `${to}.json`,
    decodeURIComponent(stored!.headers.get("meta")!),
  );
  fs.writeFileSync(
    `${to}.gz`,
    gzipSync(new Uint8Array(await stored!.arrayBuffer())),
  );
});

const kept = fs.existsSync(DIR)
  ? fs.readdirSync(DIR).filter((f) => f.endsWith(".json"))
  : [];

const put = (meta: string, snapshot: Uint8Array<ArrayBuffer>) =>
  (stored = new Response(snapshot, {
    headers: { meta: encodeURIComponent(meta) },
  }));

test.each(kept)("%s still opens and plays on", async (f) => {
  put(
    fs.readFileSync(`${DIR}/${f}`, "utf8"),
    new Uint8Array(
      gunzipSync(fs.readFileSync(`${DIR}/${f.replace(".json", ".gz")}`)),
    ),
  );
  const found = (await load("match"))!;
  expect(found.city).toBe("parnu");
  const gr = await createGameRunnerFromSnapshot(
    found.info,
    found.snapshot,
    ME,
    files(),
    fail,
  );
  const from = gr.game.ticks();
  for (let turnNumber = 0; turnNumber < 50; turnNumber++) {
    gr.addTurn({ turnNumber, intents: [] });
    expect(gr.executeNextTick()).toBe(true);
  }
  expect(gr.game.ticks()).toBe(from + 50);
});

test("a save without a version is the first one, and a newer one is refused", async () => {
  const first = JSON.parse(fs.readFileSync(`${DIR}/${kept[0]}`, "utf8"));
  delete first.v;
  put(JSON.stringify(first), new Uint8Array());
  expect((await load("match"))?.city).toBe("parnu");
  put(JSON.stringify({ ...first, v: 999 }), new Uint8Array());
  await expect(load("match")).rejects.toThrow("newer than this build");
});

test("a save from before its map was redrawn is refused", async () => {
  const old = JSON.parse(fs.readFileSync(`${DIR}/${kept[0]}`, "utf8"));
  put(JSON.stringify({ ...old, map: "/assets/old.bin" }), new Uint8Array());
  await expect(load("match")).rejects.toThrow("map has changed");
  // The first saves didn't say which map they were on.
  const first = { ...old };
  delete first.map;
  put(JSON.stringify(first), new Uint8Array());
  await expect(load("match")).rejects.toThrow("map has changed");
  put(JSON.stringify({ ...first, city: "tallinn" }), new Uint8Array());
  expect((await load("match"))?.city).toBe("tallinn");
  await save("match", {
    ...first,
    city: "hongkong",
    snapshot: new Uint8Array(),
  });
  expect((await load("match"))?.city).toBe("hongkong");
});

test("a save keeps count of the clicks", async () => {
  const old = JSON.parse(fs.readFileSync(`${DIR}/${kept[0]}`, "utf8"));
  await save("match", { ...old, clicks: 42, snapshot: new Uint8Array() });
  expect((await load("match"))?.clicks).toBe(42);
});

test("the card of the last win comes back as the same file", async () => {
  expect(await loadWin()).toBeNull();
  await saveWin(new File(["card"], "frontz-parnu.png", { type: "image/png" }));
  const card = (await loadWin())!;
  expect([card.name, card.type]).toEqual(["frontz-parnu.png", "image/png"]);
  expect(await card.text()).toBe("card");
});
