import {
  Difficulty,
  GameMapSize,
  GameMapType,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import {
  type DisplayMessageUpdate,
  type ErrorUpdate,
  GameUpdateType,
  type GameUpdateViewData,
} from "@openfront/engine-api/game/GameUpdates";
import {
  type StampedIntent,
  STREET_MOVE_MESSAGE,
  type StreetMove,
} from "@openfront/engine-api/Schemas";
import { AttackExecution } from "@openfront/engine/execution/AttackExecution";
import type { Player } from "@openfront/engine/game/Game";
import {
  createGameRunner,
  createGameRunnerFromSnapshot,
} from "@openfront/engine/GameRunner";
import fs from "fs";
import { flight } from "../src/frontz/raids";
import { configOf, gangID, layOut, SCENARIOS } from "../src/frontz/scenarios";
import { scriptedGameStart } from "./util/ScriptedGame";

const ME = "HUMAN001";
const ZURICH = GameMapType.FrontzZurich;
const HARBOUR = GameMapType.FrontzHongKong;
const files = (map = ZURICH) => {
  const dir = `resources/maps/${map === ZURICH ? "frontzzurich" : "frontzhongkong"}`;
  const read = (f: string) => new Uint8Array(fs.readFileSync(`${dir}/${f}`));
  return {
    map,
    mapSize: GameMapSize.Normal,
    manifest: JSON.parse(fs.readFileSync(`${dir}/manifest.json`, "utf8")),
    mapBin: read("map.bin"),
    map4xBin: read("map4x.bin"),
  };
};

/** The late game, with every gang's lookouts left out of `built`. */
async function open(
  lookouts: boolean,
  difficulty = Difficulty.Medium,
  city = ZURICH,
) {
  const late = SCENARIOS.late;
  const s = {
    ...late,
    built: late.built.map((b) =>
      b.filter((u) => lookouts || u !== UnitType.DefensePost),
    ),
  };
  const start = {
    ...scriptedGameStart({
      gameMap: city,
      gameMapSize: GameMapSize.Normal,
      difficulty,
      ...configOf(s),
      infiniteGold: false,
      streetMoves: true,
    }),
    players: [{ clientID: ME, username: ME, clanTag: null }],
    scenario: {
      id: "SCENARIO",
      version: 0,
      hash: "0".repeat(64),
      assignments: [{ clientID: ME, nationID: gangID(0) }],
    },
  };
  const told: DisplayMessageUpdate[] = [];
  const quiet = (gu: GameUpdateViewData | ErrorUpdate) => {
    if ("errMsg" in gu) throw new Error(gu.errMsg);
    for (const e of gu.updates[GameUpdateType.DisplayEvent])
      if (e.message === STREET_MOVE_MESSAGE) told.push(e);
  };
  const editor = await createGameRunner(
    { ...start, players: [], scenario: undefined },
    undefined,
    files(city),
    quiet,
    true,
  );
  const map = editor.game;
  const { commands } = layOut(s, {
    width: map.width(),
    height: map.height(),
    isLand: (t) => map.isLand(t),
    isShore: (t) => map.isShore(t),
    gangs: files(city).manifest.nations.map(
      (n: { name: string; coordinates: [number, number] }) => ({
        name: n.name,
        at: n.coordinates,
      }),
    ),
  });
  for (const c of commands) editor.applyEditorCommand(c);
  const gr = await createGameRunnerFromSnapshot(
    start,
    editor.snapshot(),
    ME,
    files(city),
    quiet,
  );
  let turnNumber = 0;
  const turn = (...intents: StampedIntent[]) => {
    gr.addTurn({ turnNumber: turnNumber++, intents });
    gr.executeNextTick();
  };
  const { game } = gr;
  const me = game.player(gangID(0));
  const play = (move: StreetMove, tile: number) => {
    const before = me.gold();
    turn({ type: "street_move", move, tile, troops: 100_000, clientID: ME });
    // The move happens on the next tick, its attacks on the one after.
    turn();
    turn();
    // Income comes in meanwhile; the prices are far apart.
    return Math.round(Number(before - me.gold()) / 50_000) * 50_000;
  };
  // Nations can't be attacked in the first five seconds.
  for (let i = 0; i < 60; i++) turn();
  return { gr, game, me, foe: game.player(gangID(1)), play, turn, told };
}

const post = (p: Player) => p.units(UnitType.DefensePost)[0].tile();

test("a street move costs more every time", async () => {
  const { gr, me, foe, play } = await open(false);
  const tile = foe.units(UnitType.City)[0].tile();
  // Looked up every time: the last move may have taken the one before.
  const spot = () => [...foe.borderTiles()][0];
  expect(play("sleepers", tile)).toBe(100_000);
  expect(play("sleepers", spot())).toBe(200_000);
  expect(me.streetMovesUsed()).toEqual([2]);
  const again = await createGameRunnerFromSnapshot(
    scriptedGameStart(),
    gr.snapshot(),
    ME,
    files(),
    () => {},
  );
  expect(again.game.player(me.id()).streetMovesUsed()).toEqual([2]);
});

test("a move that can't happen is free and doesn't count", async () => {
  const { me, play } = await open(false);
  expect(play("sleepers", [...me.borderTiles()][0])).toBeLessThanOrEqual(0);
  expect(me.streetMovesUsed()).toEqual([0]);
});

test("a move the house rules leave out does nothing", async () => {
  const { game, me, foe, play } = await open(false);
  game.config().gameConfig().disabledStreetMoves = ["sleepers"];
  expect(play("sleepers", [...foe.borderTiles()][0])).toBeLessThanOrEqual(0);
  expect(me.streetMovesUsed()).toEqual([0]);
});

test("sleepers take the building they surface at, unless it has a lookout", async () => {
  const open_ = await open(false);
  const city = open_.foe.units(UnitType.City)[0];
  const had = open_.me.numTilesOwned();
  open_.play("sleepers", city.tile());
  // Ids, not players: a failed check would print the whole game.
  expect(city.owner().id()).toBe(open_.me.id());
  const sent = open_.me.outgoingAttacks().length;
  expect(sent).toBeGreaterThan(0);
  expect(open_.me.numTilesOwned() - had).toBeGreaterThan(500);

  const watched = await open(true);
  const at = post(watched.foe);
  watched.play("sleepers", at + 10);
  expect(watched.me.streetMovesUsed()).toEqual([1]);
  // Close enough for a pocket, too far for an attack that just began.
  expect(watched.game.owner(at).id()).toBe(watched.foe.id());
});

test.each(["left alone", "after another attack", "hit back at"])(
  "a surrounded sleeper pocket stands: %s",
  async (then) => {
    const { gr, game, me, foe, turn } = await open(false);
    const inland = [...foe.tiles()].filter(
      (t, i) =>
        i % 97 === 0 &&
        [...game.circleSearch(t, 40)].every((n) => game.owner(n) === foe),
    );
    const tile = inland[Math.floor(inland.length / 2)];
    const troops = 50_000;
    turn({
      type: "street_move",
      move: "sleepers",
      tile,
      troops,
      clientID: ME,
    });
    for (let i = 0; i < 10; i++) turn();
    expect(me.sleeperCells().size).toBe(3);
    if (then === "after another attack")
      turn({ type: "attack", targetID: foe.id(), troops: 1000, clientID: ME });
    if (then === "hit back at")
      game.addExecution(new AttackExecution(60_000, foe, me.id()));
    for (let i = 0; i < 250; i++) turn();
    expect(me.outgoingAttacks()).toHaveLength(0);
    expect(game.owner(tile).id()).toBe(me.id());

    const again = await createGameRunnerFromSnapshot(
      scriptedGameStart(),
      gr.snapshot(),
      ME,
      files(),
      () => {},
    );
    expect(again.game.player(me.id()).sleeperCells()).toEqual(
      me.sleeperCells(),
    );
    // Pockets that grew together stand while one middle does; with all of them
    // taken, the rest is surrounded like any other ground.
    for (const t of [...me.sleeperCells()]) foe.conquer(t);
    expect(me.sleeperCells().size).toBe(0);
    for (let i = 0; i < 45; i++) turn();
    expect(game.owner(tile + 3).id()).toBe(foe.id());
  },
);

test("whoever a move is aimed at is told who and where", async () => {
  const { me, foe, play, told } = await open(false);
  told.length = 0;
  const tile = foe.units(UnitType.City)[0].tile();
  play("sleepers", tile);
  const mine = told.filter((e) => e.params?.by === me.displayName());
  expect(mine.map((e) => [e.playerID, e.params?.move, e.params?.tile])).toEqual(
    [[foe.smallID(), "sleepers", tile]],
  );
});

test.each([
  [Difficulty.Easy, false],
  [Difficulty.Impossible, true],
])("rivals on %s play street moves: %s", async (difficulty, plays) => {
  const { game, me, turn } = await open(false, difficulty);
  for (let i = 0; i < 600; i++) turn();
  const used = game
    .allPlayers()
    .filter((p) => p !== me)
    .flatMap((p) => p.streetMovesUsed());
  expect(used.some((n) => n > 0)).toBe(plays);
});

test("aiming a raid tells whether a lawyer gets it called off", async () => {
  const { game, me, foe, turn } = await open(false);
  const type = UnitType.AtomBomb;
  const cfg = game.config();
  const said: boolean[] = [];
  // Around a lawyer, from right on top to well out of reach.
  const center = foe.units(UnitType.SAMLauncher)[0].tile();
  for (const [dx, dy] of [
    [0, 0],
    [60, 0],
    [0, 80],
    [-90, 0],
    [0, -100],
    [130, 40],
    [-160, 60],
    [-200, 0],
  ]) {
    const [x, y] = [game.x(center) + dx, game.y(center) + dy];
    if (!game.isValidCoord(x, y)) continue;
    const tile = game.ref(x, y);
    const from = me.canBuild(type, tile);
    if (from === false || game.hasFallout(tile) || !game.isLand(tile)) continue;
    const silo = me.units(UnitType.MissileSilo).find((u) => u.tile() === from)!;
    const lawyers = game
      .units(UnitType.SAMLauncher)
      .filter((u) => u.owner() !== me && !me.isFriendly(u.owner() as Player));
    const { way, stop } = flight(
      game,
      cfg,
      lawyers,
      { tile: from, lastDeparture: silo.lastDeparture() },
      tile,
      type,
      game.ticks(),
    );
    turn({ type: "build_unit", unit: type, tile, clientID: ME });
    for (let i = 0; i < 5 && me.units(type).length === 0; i++) turn();
    // It flies the way that was drawn, and that way is straight.
    expect(me.units(type)[0].trajectory()).toEqual(way);
    const [fx, fy] = [game.x(from), game.y(from)];
    const [lx, ly] = [x - fx, y - fy];
    for (const t of way)
      expect(
        Math.abs((game.x(t) - fx) * ly - (game.y(t) - fy) * lx) /
          Math.hypot(lx, ly),
      ).toBeLessThan(1.5);
    let lands = false;
    for (let i = 0; i < 120; i++) {
      turn();
      lands ||= game.hasFallout(tile);
    }
    said.push(stop === -1);
    expect({ dx, dy, lands }).toEqual({ dx, dy, lands: stop === -1 });
  }
  // Both answers came up.
  expect(new Set(said).size).toBe(2);
});

/** You at the harbour, with a speedboat right beside your docks. */
async function afloat() {
  const m = await open(true, Difficulty.Easy, HARBOUR);
  const { game, me, turn } = m;
  const docks = me.units(UnitType.Port)[0].tile();
  const water = [...game.circleSearch(docks, 60)].filter(
    (t) => game.isWater(t) && me.canBuild(UnitType.Warship, t) !== false,
  );
  const spot = water[Math.floor(water.length / 2)];
  const before = me.gold();
  turn({
    type: "build_unit",
    unit: UnitType.Warship,
    tile: spot,
    clientID: ME,
  });
  for (let i = 0; i < 4; i++) turn();
  const [boat] = me.units(UnitType.Warship);
  return { ...m, boat, spot, water, paid: Number(before - me.gold()) };
}

test("a speedboat costs its price and goes where it's sent", async () => {
  const { game, boat, water, turn, paid } = await afloat();
  // Less what came in meanwhile.
  expect(paid).toBeGreaterThan(200_000);
  expect(paid).toBeLessThanOrEqual(250_000);
  const start = boat.tile();
  const to = water.reduce((a, b) =>
    game.manhattanDist(b, start) > game.manhattanDist(a, start) ? b : a,
  );
  turn({ type: "move_warship", unitIds: [boat.id()], tile: to, clientID: ME });
  turn();
  expect(boat.warshipState().patrolTile).toBe(to);
  for (let i = 0; i < 50; i++) turn();
  expect(boat.tile()).not.toBe(start);
});

test("a speedboat sinks a rival's crew boat and robs its cargo boat", async () => {
  const { game, me, foe, boat, turn } = await afloat();
  const near = [...game.circleSearch(boat.tile(), 15)].filter((t) =>
    game.isWater(t),
  );
  const crew = foe.buildUnit(
    UnitType.TransportShip,
    near[0],
    { troops: 1000, targetTile: me.units(UnitType.Port)[0].tile() },
    true,
  );
  for (let i = 0; i < 40 && crew.isActive(); i++) turn();
  expect(crew.isActive()).toBe(false);
  expect(crew.destroyer()?.id()).toBe(me.id());

  const cargo = foe.buildUnit(
    UnitType.TradeShip,
    near[0],
    { targetUnit: foe.units(UnitType.Port)[0] },
    true,
  );
  for (let i = 0; i < 60 && cargo.owner() !== me; i++) turn();
  expect(cargo.owner().id()).toBe(me.id());
});

test("rivals buy speedboats too", async () => {
  const { game, me, turn } = await open(true, Difficulty.Hard, HARBOUR);
  const theirs = () =>
    game.units(UnitType.Warship).some((u) => u.owner() !== me);
  for (let i = 0; i < 3000 && !theirs(); i++) turn();
  expect(theirs()).toBe(true);
});
