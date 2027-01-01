import {
  Difficulty,
  GameMapSize,
  GameMapType,
  GameType,
  PlayerType,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import {
  GameUpdateType,
  type WinUpdate,
} from "@openfront/engine-api/game/GameUpdates";
import {
  type GameConfig,
  GameStartInfoSchema,
  type StampedIntent,
} from "@openfront/engine-api/Schemas";
import {
  createGameRunner,
  createGameRunnerFromSnapshot,
} from "@openfront/engine/GameRunner";
import fs from "fs";
import { CITIES } from "../src/frontz/cities";
import type { Mode, Rules } from "../src/frontz/lobby";
import { newGame } from "../src/frontz/match";

// newGame reads ?cash= off the address in development.
vi.stubGlobal("location", { search: "" });

const city = CITIES.find((c) => c.mapId === "FrontzSeoul")!;
const dir = "resources/maps/frontzseoul";
const read = (f: string) => new Uint8Array(fs.readFileSync(`${dir}/${f}`));

const files = () => ({
  map: GameMapType.FrontzSeoul,
  mapSize: GameMapSize.Normal,
  manifest: JSON.parse(fs.readFileSync(`${dir}/manifest.json`, "utf8")),
  mapBin: read("map.bin"),
  map4xBin: read("map4x.bin"),
});

/** A match in Seoul with the players on these sides. */
async function open(
  mode: Mode | undefined,
  sides: (number | undefined)[],
  own: Partial<GameConfig> = {},
  rules?: Rules,
) {
  const info = newGame(
    { city, difficulty: Difficulty.Medium },
    sides.map((teamIndex, i) => ({
      clientID: `PLAYER0${i}`,
      username: `Player ${i}`,
      clanTag: null,
      teamIndex,
    })),
    mode,
    rules,
  );
  Object.assign(info.config, own);
  // Guests get it over the wire.
  expect(GameStartInfoSchema.safeParse(info).success).toBe(true);
  const wins: WinUpdate[] = [];
  const runner = await createGameRunner(info, undefined, files(), (gu) => {
    if ("errMsg" in gu) throw new Error(gu.errMsg);
    wins.push(...gu.updates[GameUpdateType.Win]);
  });
  const { game } = runner;
  const teams = (type: PlayerType) =>
    game
      .allPlayers()
      .filter((p) => p.type() === type)
      .map((p) => p.team());
  return { info, runner, game, wins, teams };
}

test("players get the side they picked, and AI gangs even it out", async () => {
  const { game, teams } = await open("two", [1, 1, 0]);
  expect(teams(PlayerType.Human)).toEqual(["Blue", "Blue", "Red"]);
  const all = [...teams(PlayerType.Human), ...teams(PlayerType.Nation)];
  const red = all.filter((t) => t === "Red").length;
  expect(Math.abs(red - (all.length - red))).toBeLessThanOrEqual(1);
  const [a, b, c] = game
    .allPlayers()
    .filter((p) => p.type() === PlayerType.Human);
  expect(a.isFriendly(b)).toBe(true);
  expect(a.isFriendly(c)).toBe(false);
});

test("against the city there are as many AI gangs as players", async () => {
  const { teams } = await open("city", [undefined, undefined, undefined]);
  expect(teams(PlayerType.Human)).toEqual(["Humans", "Humans", "Humans"]);
  expect(teams(PlayerType.Nation)).toEqual(["Nations", "Nations", "Nations"]);
});

test("without sides everyone is alone", async () => {
  const { teams } = await open("ffa", [undefined, undefined]);
  expect(teams(PlayerType.Human)).toEqual([null, null]);
});

test("a side wins with everyone on it", async () => {
  const { runner, game, wins } = await open("two", [0, 0, 1], {
    nations: "disabled",
    bots: 0,
    maxTimerValue: 1,
  });
  const land: number[] = [];
  for (let t = 0; land.length < 3; t += 9973) if (game.isLand(t)) land.push(t);
  for (
    let turnNumber = 0;
    turnNumber < 900 && wins.length === 0;
    turnNumber++
  ) {
    runner.addTurn({
      turnNumber,
      intents:
        turnNumber === 5
          ? land.map((tile, i) => ({
              type: "spawn" as const,
              tile,
              clientID: `PLAYER0${i}`,
            }))
          : turnNumber === 230
            ? [
                {
                  type: "attack" as const,
                  targetID: null,
                  troops: 200,
                  clientID: "PLAYER00",
                },
              ]
            : [],
    });
    runner.executeNextTick();
  }
  expect(wins[0]?.winner).toEqual(["team", "Red", "PLAYER00", "PLAYER01"]);
});

test("who comes back gets the very same game", async () => {
  const { info, runner } = await open("two", [0, 1]);
  let turnNumber = 0;
  const clientID = "PLAYER01";
  const gone = (isDisconnected: boolean) =>
    [{ type: "mark_disconnected", isDisconnected, clientID }] as const;
  const play = (
    r: typeof runner,
    n: number,
    intents: readonly StampedIntent[] = [],
  ) => {
    r.addTurn({ turnNumber: n, intents: [...intents] });
    r.executeNextTick();
  };
  const land = [...Array(1200 * 900).keys()].find(
    (t) => runner.game.isLand(t) && !runner.game.hasOwner(t),
  )!;
  play(runner, turnNumber++, [{ type: "spawn", tile: land, clientID }]);
  while (turnNumber < 400) play(runner, turnNumber++);
  play(runner, turnNumber++, gone(true));
  const copy = await createGameRunnerFromSnapshot(
    info,
    runner.snapshot(),
    clientID,
    files(),
    () => {},
  );
  // As the worker does for a page that starts from a snapshot.
  copy.game.queueViewResync();
  for (let i = 0; i < 200; i++, turnNumber++)
    for (const r of [runner, copy])
      play(r, turnNumber, i === 0 ? gone(false) : []);
  expect(copy.game.playerByClientID(clientID)?.isDisconnected()).toBe(false);
  expect(copy.game.ticks()).toBe(runner.game.ticks());
  expect(Buffer.compare(copy.snapshot(), runner.snapshot())).toBe(0);
});

/** Runs a match where one player picks a corner and nobody does anything. */
function idle(runner: Awaited<ReturnType<typeof open>>["runner"], n: number) {
  const { game } = runner;
  let tile = 0;
  while (!game.isLand(tile)) tile += 9973;
  for (let turnNumber = 0; turnNumber < n; turnNumber++) {
    const spawn = { type: "spawn" as const, tile, clientID: "PLAYER00" };
    runner.addTurn({ turnNumber, intents: turnNumber === 5 ? [spawn] : [] });
    runner.executeNextTick();
  }
}

test("the house rules set the cash, the clock, the moves and the tribes", async () => {
  const { game, info, runner, teams } = await open(
    "ffa",
    [undefined, undefined],
    {},
    {
      minutes: 20,
      cash: 250_000,
      banned: ["raid", "sleepers"],
      tribes: 200,
      goal: 50,
    },
  );
  const off = (u: UnitType) => game.config().isUnitDisabled(u);
  for (const p of game.allPlayers())
    if (p.type() !== PlayerType.Bot) expect(p.gold()).toBe(250_000n);
  expect(info.config.maxTimerValue).toBe(20);
  expect(game.config().percentageTilesOwnedToWin(0)).toBe(50);
  runner.addTurn({ turnNumber: 0, intents: [] });
  runner.executeNextTick();
  runner.addTurn({ turnNumber: 1, intents: [] });
  runner.executeNextTick();
  expect(teams(PlayerType.Bot)).toHaveLength(200);
  expect(off(UnitType.AtomBomb)).toBe(true);
  expect([UnitType.HydrogenBomb, UnitType.MissileSilo].map(off)).toEqual([
    false,
    false,
  ]);
  const quiet = await open(
    "ffa",
    [undefined],
    {},
    {
      minutes: 0,
      cash: 0,
      banned: ["raid", "sweep"],
      tribes: 20,
      goal: 65,
    },
  );
  expect(quiet.game.config().isUnitDisabled(UnitType.MissileSilo)).toBe(true);
  expect(quiet.info.config.maxTimerValue).toBeUndefined();
});

test("when time runs out a side wins, even if small crews hold more", async () => {
  const { runner, game, wins } = await open("two", [0, 1], {
    nations: "disabled",
    maxTimerValue: 1,
  });
  idle(runner, 1000);
  const [me] = game.allPlayers().filter((p) => p.type() === PlayerType.Human);
  const crews = game.players().filter((p) => p.type() === PlayerType.Bot);
  const held = crews.reduce((sum, p) => sum + p.numTilesOwned(), 0);
  expect(held).toBeGreaterThan(me.numTilesOwned());
  expect(wins[0]?.winner?.slice(0, 2)).toEqual(["team", "Red"]);
});

test("alone the house rules count too, and time runs out for a gang", async () => {
  const { runner, game, info, wins } = await open(
    undefined,
    [undefined],
    {},
    { minutes: 1, cash: 250_000, banned: ["raid"], tribes: 20, goal: 65 },
  );
  expect(info.config.gameType).toBe(GameType.Singleplayer);
  const [me] = game.allPlayers().filter((p) => p.type() === PlayerType.Human);
  expect(me.gold()).toBe(250_000n);
  expect(game.config().isUnitDisabled(UnitType.AtomBomb)).toBe(true);
  idle(runner, 1000);
  expect(["player", "nation"]).toContain(wins[0]?.winner?.[0]);
});
