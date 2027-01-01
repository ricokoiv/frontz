import {
  Difficulty,
  GameMapSize,
  GameMapType,
  GameType,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import {
  type DisplayMessageUpdate,
  type ErrorUpdate,
  GameUpdateType,
  type GameUpdateViewData,
} from "@openfront/engine-api/game/GameUpdates";
import {
  IntentSchema,
  type StampedIntent,
  STREET_MOVE_MESSAGE,
  type StreetMove,
  type StreetMoveNews,
} from "@openfront/engine-api/Schemas";
import { sewer } from "@openfront/engine-lib/game/Sewers";
import { AttackExecution } from "@openfront/engine/execution/AttackExecution";
import { StreetMoveExecution } from "@openfront/engine/execution/StreetMoveExecution";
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
const TARTU = GameMapType.FrontzTartu;
const HARBOUR = GameMapType.FrontzHongKong;
const files = (map = TARTU) => {
  const dir = `resources/maps/${map === TARTU ? "frontztartu" : "frontzhongkong"}`;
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
  city = TARTU,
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
    // They leave on the next tick.
    turn();
    // Income comes in meanwhile; the prices are far apart.
    return Math.round(Number(before - me.gold()) / 50_000) * 50_000;
  };
  /** Until the crew has come up and its attack has begun: 30 seconds at most. */
  const arrive = () => {
    for (let i = 0; i < 305 && news().slice(-1)[0]?.stage === "left"; i++)
      turn();
    turn();
    return news().slice(-1)[0];
  };
  /** What the player heard of their own visits. */
  const news = () =>
    told
      .filter((e) => e.playerID === me.smallID())
      .map((e) => e.params as StreetMoveNews)
      .filter((n) => n.stage !== "coming" && n.stage !== "in");
  // Nations can't be attacked in the first five seconds.
  for (let i = 0; i < 60; i++) turn();
  return {
    gr,
    game,
    me,
    foe: game.player(gangID(1)),
    play,
    turn,
    told,
    arrive,
  };
}

const post = (p: Player) => p.units(UnitType.DefensePost)[0].tile();

test("a street move costs more every time", async () => {
  const { gr, me, foe, play } = await open(false);
  const tile = foe.units(UnitType.City)[0].tile();
  // Looked up every time: the last move may have taken the one before.
  const spot = () => [...foe.borderTiles()][0];
  expect(play("sleepers", tile)).toBe(500_000);
  expect(play("sleepers", spot())).toBe(1_000_000);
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

test("a visit takes the building it comes up at, unless it has a lookout", async () => {
  const open_ = await open(false);
  const city = open_.foe.units(UnitType.City)[0];
  open_.play("sleepers", city.tile());
  // Ids, not players: a failed check would print the whole game.
  expect(city.owner().id()).toBe(open_.foe.id());
  const had = open_.me.numTilesOwned();
  expect(open_.arrive()?.stage).toBe("out");
  expect(city.owner().id()).toBe(open_.me.id());
  expect(open_.me.outgoingAttacks().length).toBeGreaterThan(0);
  expect(open_.me.numTilesOwned() - had).toBeGreaterThan(500);

  const watched = await open(true);
  const at = post(watched.foe);
  watched.play("sleepers", at + 10);
  watched.arrive();
  expect(watched.me.streetMovesUsed()).toEqual([1]);
  // Close enough for a pocket, too far for an attack that just began.
  expect(watched.game.owner(at).id()).toBe(watched.foe.id());
  const heard = watched.told.map((e) => e.params as StreetMoveNews);
  expect(heard.filter((n) => n.stage === "in").map((n) => n.seen)).toEqual([1]);
});

test("the further a visit goes, the longer it takes", async () => {
  const { game, me, foe, play, told } = await open(false);
  const cfg = game.config();
  const away = (t: number) =>
    sewer(game, t, (n) => game.owner(n) === me)!.length - 1;
  // Some will do: each may take a look at the whole city.
  const tiles = [...foe.tiles()]
    .filter((_, i) => i % 4999 === 0)
    .map((t) => ({ t, d: away(t) }))
    .sort((a, b) => a.d - b.d)
    .map(({ t }) => t);
  const range = cfg.visitRange();
  const near = tiles.filter((t) => away(t) <= range);
  const times = [near[0], near[near.length - 1]].map((tile) => {
    const left = cfg.visitTicks(away(tile));
    play("sleepers", tile);
    const n = told
      .map((e) => e.params as StreetMoveNews)
      .filter((n) => n.stage === "left")
      .slice(-1)[0];
    expect([n.tile, n.ticks]).toEqual([tile, left]);
    expect(game.owner(n.from).id()).toBe(me.id());
    return n.ticks;
  });
  expect(times[0]).toBeGreaterThanOrEqual(50);
  expect(times[1]).toBeGreaterThan(times[0]);
  expect(cfg.visitTicks(range)).toBe(300);

  // One step further and it's refused, for free.
  const way = sewer(
    game,
    tiles[tiles.length - 1],
    (n) => game.owner(n) === me,
  )!;
  expect(way.length - 1).toBeGreaterThan(range);
  const at = way[way.length - 1];
  const home = (n: number) => game.owner(n) === me;
  expect(sewer(game, at, home, way.length - 1)).toEqual(way);
  expect(sewer(game, at, home, way.length - 2)).toBeNull();
  const used = [...me.streetMovesUsed()];
  expect(play("sleepers", at)).toBeLessThanOrEqual(0);
  expect(me.streetMovesUsed()).toEqual(used);
});

test("a player gets one look for a way each tick", async () => {
  const { game, me, foe } = await open(false);
  const visit = (ticks: number) =>
    new StreetMoveExecution(
      me,
      "sleepers",
      foe.units(UnitType.City)[0].tile(),
      1000,
    ).init(game, ticks);
  const now = game.ticks();
  visit(now);
  visit(now);
  expect(me.streetMovesUsed()).toEqual([1]);
  visit(now + 1);
  expect(me.streetMovesUsed()).toEqual([2]);
});

test("the sewers go around water, and end where it's all around", async () => {
  const map = ["a..~b", "~~.~.", "c....", "~~~~~", "d...."].join("");
  const grid = {
    width: () => 5,
    height: () => 5,
    isLand: (t: number) => map[t] !== "~",
  };
  const from = (letter: string, to: number) =>
    sewer(grid, to, (t) => map[t] === letter);
  expect(from("a", 4)).toEqual([0, 1, 2, 7, 12, 13, 14, 9, 4]);
  expect(from("d", 4)).toBeNull();
  expect(from("a", 3)).toBeNull();

  // Hong Kong: nobody gets across the harbour, and it costs nothing to try.
  const { game, me, play } = await open(false, Difficulty.Easy, HARBOUR);
  const mine = (t: number) => game.owner(t) === me;
  const across = game
    .players()
    .filter((p) => p !== me)
    .flatMap((p) => [...p.tiles()].filter((_, i) => i % 499 === 0))
    .find((t) => sewer(game, t, mine) === null)!;
  expect(across).toBeDefined();
  expect(play("sleepers", across)).toBeLessThanOrEqual(0);
  // It's refused without a search, or sending many would slow everyone down.
  const search = vi.spyOn(game, "isLand");
  new StreetMoveExecution(me, "sleepers", across, 1000).init(
    game,
    game.ticks(),
  );
  expect(search).not.toHaveBeenCalled();
  search.mockRestore();
  expect(me.streetMovesUsed()).toEqual([0]);
});

test("a crew with nobody to visit any more comes home", async () => {
  const { game, me, foe, play, turn, arrive } = await open(false);
  const tile = foe.units(UnitType.City)[0].tile();
  const before = me.troops();
  play("sleepers", tile);
  const without = me.troops();
  expect(before - without).toBeGreaterThan(0);
  // Yours by the time they get there. A single block inside a rival's turf
  // doesn't last, so it is taken again and again.
  for (let i = 0; i < 305; i++) {
    if (game.owner(tile) !== me) me.conquer(tile);
    turn();
  }
  expect(arrive()?.stage).toBe("back");
  expect(me.troops()).toBeGreaterThan(without + (before - without) * 0.9);
  expect(me.outgoingAttacks()).toHaveLength(0);
});

test("a visit on its way carries on from a save", async () => {
  const { gr, game, me, foe, play } = await open(false);
  const tile = foe.units(UnitType.City)[0].tile();
  play("sleepers", tile);
  const again = await createGameRunnerFromSnapshot(
    scriptedGameStart(),
    gr.snapshot(),
    ME,
    files(),
    () => {},
  );
  expect(game.owner(tile).id()).toBe(foe.id());
  for (let turnNumber = 0; turnNumber < 305; turnNumber++) {
    again.addTurn({ turnNumber, intents: [] });
    again.executeNextTick();
  }
  expect(again.game.player(me.id()).sleeperCells().has(tile)).toBe(true);
});

test.each(["left alone", "after another attack", "hit back at"])(
  "a surrounded pocket stands: %s",
  async (then) => {
    const { gr, game, me, foe, turn, arrive } = await open(false);
    const inland = [...foe.tiles()].filter(
      (t, i) =>
        i % 97 === 0 &&
        [...game.circleSearch(t, 40)].every((n) => game.owner(n) === foe),
    );
    // The closest, so that it's still the rival's when they come up.
    const border = [...me.borderTiles()].filter((_, i) => i % 20 === 0);
    const away = (t: number) =>
      Math.min(...border.map((b) => game.manhattanDist(b, t)));
    const tile = inland.reduce((a, b) => (away(b) < away(a) ? b : a));
    turn({
      type: "street_move",
      move: "sleepers",
      tile,
      troops: 50_000,
      clientID: ME,
    });
    turn();
    arrive();
    for (let i = 0; i < 10; i++) turn();
    expect([...me.sleeperCells()]).toEqual([tile]);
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
    // With its middle taken, the rest is surrounded like any other ground.
    foe.conquer(tile);
    expect(me.sleeperCells().size).toBe(0);
    for (let i = 0; i < 45; i++) turn();
    expect(game.owner(tile + 3).id()).toBe(foe.id());
  },
);

test("the rival hears roughly where, and who only once they're up", async () => {
  const { game, me, foe, play, told, arrive } = await open(false);
  told.length = 0;
  const tile = foe.units(UnitType.City)[0].tile();
  play("sleepers", tile);
  arrive();
  const heard = told
    .filter((e) => e.playerID === foe.smallID())
    .map((e) => e.params as StreetMoveNews);
  const coming = heard.find((n) => n.stage === "coming")!;
  expect(Object.keys(coming).sort()).toEqual(["stage", "ticks", "x", "y"]);
  expect(
    Math.hypot(coming.x - game.x(tile), coming.y - game.y(tile)),
  ).toBeLessThan(game.config().visitWarning());
  expect(heard).toContainEqual({
    stage: "in",
    name: me.displayName(),
    tile,
    seen: 0,
  });
});

test.each([
  [Difficulty.Easy, false],
  [Difficulty.Impossible, true],
])(
  "rivals on %s play street moves: %s",
  async (difficulty, plays) => {
    const { game, me, turn } = await open(false, difficulty);
    const used = () =>
      game
        .allPlayers()
        .some((p) => p !== me && p.streetMovesUsed().some((n) => n > 0));
    // They buy other things first, so it takes them a few minutes, or more.
    const turns = plays ? 6000 : 3000;
    for (let i = 0; i < turns && !used(); i++) turn();
    expect(used()).toBe(plays);
  },
  20_000,
);

test.each([UnitType.AtomBomb, UnitType.HydrogenBomb] as const)(
  "aiming a %s tells whether and where a lawyer gets it called off",
  async (type) => {
    const { game, me, foe, turn } = await open(false);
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
      // A rival's raid passing by would keep the lawyer busy.
      for (const p of game.allPlayers()) if (p !== me) p.removeGold(p.gold());
      const [x, y] = [game.x(center) + dx, game.y(center) + dy];
      if (!game.isValidCoord(x, y)) continue;
      const tile = game.ref(x, y);
      const from = me.canBuild(type, tile);
      if (from === false || game.hasFallout(tile) || !game.isLand(tile))
        continue;
      const silo = me
        .units(UnitType.MissileSilo)
        .find((u) => u.tile() === from)!;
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
      const unit = me.units(type)[0];
      expect(unit.trajectory()).toEqual(way);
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
      // The cross is where it really ends, not a step (10 tiles) further on.
      if (stop !== -1)
        expect(
          Math.sqrt(game.euclideanDistSquared(unit.tile(), way[stop])),
        ).toBeLessThan(3);
    }
    // Both answers came up.
    expect(new Set(said).size).toBe(2);
  },
);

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

test("trade with a rival stops and starts again on your word", async () => {
  const { me, foe, turn } = await open(true, Difficulty.Easy, HARBOUR);
  const say = (action: "start" | "stop") => {
    turn({ type: "embargo", targetID: foe.id(), action, clientID: ME });
    turn();
  };
  expect(me.canTrade(foe)).toBe(true);
  say("start");
  expect(me.canTrade(foe)).toBe(false);
  expect(foe.canTrade(me)).toBe(false);
  say("stop");
  expect(me.canTrade(foe)).toBe(true);
});

test("a player can come back whatever was sent in the spawn phase", async () => {
  const start = {
    ...scriptedGameStart({
      gameMap: TARTU,
      gameMapSize: GameMapSize.Normal,
      gameType: GameType.Private,
      streetMoves: true,
    }),
    players: [{ clientID: ME, username: ME, clanTag: null }],
  };
  const most = Number.MAX_SAFE_INTEGER;
  const moves = (troops: number) => [
    { type: "attack", targetID: null, troops },
    { type: "boat", dst: most, troops },
    { type: "donate_troops", recipient: ME, troops },
    { type: "street_move", move: "sleepers", tile: most, troops },
  ];
  for (const m of moves(1e300))
    expect(IntentSchema.safeParse(m).success).toBe(false);
  const gr = await createGameRunner(start, ME, files(), () => {});
  const intents = moves(most).map((m) => ({
    ...IntentSchema.parse(m),
    clientID: ME,
  }));
  gr.addTurn({ turnNumber: 0, intents });
  gr.executeNextTick();
  expect(gr.game.inSpawnPhase()).toBe(true);
  const again = await createGameRunnerFromSnapshot(
    start,
    gr.snapshot(),
    ME,
    files(),
    () => {},
  );
  expect(again.game.ticks()).toBe(gr.game.ticks());
});
