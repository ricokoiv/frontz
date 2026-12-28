import {
  Difficulty,
  PlayerType,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import { EngineConfig } from "@openfront/engine/configuration/EngineConfig";
import { frontz as strings } from "../resources/lang/en.json";
import { CITIES } from "../src/frontz/cities";
import { newGame } from "../src/frontz/match";
import { FULL, LOW, type Moment, Tutor } from "../src/frontz/tutor";

vi.stubGlobal("location", { search: "" });

const fine: Moment = {
  crew: 0.4,
  safehouses: 0,
  bigger: 0,
  fronts: 1,
  raids: 0,
};
const play = (t: Tutor, seconds: number, m: Partial<Moment> = {}) =>
  Array.from({ length: seconds }, () => t.watch({ ...fine, ...m })).filter(
    (x) => x !== null,
  );

test("good play gets no tips and no review", () => {
  const t = new Tutor();
  expect(play(t, 600)).toEqual([]);
  expect(t.review()).toEqual([]);
});

test("a mistake that lasts gets a tip, and not again right away", () => {
  const t = new Tutor();
  expect(play(t, 9, { crew: 0.9 })).toEqual([]);
  expect(play(t, 1, { crew: 0.9 })).toEqual(["full"]);
  expect(play(t, 80, { crew: 0.9 })).toEqual([]);
  expect(play(t, 20, { crew: 0.9 })).toEqual(["full"]);
});

test("tips don't come on top of each other, but every mistake counts", () => {
  const t = new Tutor();
  expect(play(t, 1, { bigger: 1 })).toEqual(["bigger"]);
  expect(play(t, 1, { raids: 2 })).toEqual([]);
  expect(t.totals).toEqual({ bigger: 1, raids: 2 });
});

test("the review has the three worst, worst first, and goes on after a save", () => {
  const before = new Tutor();
  play(before, 100, { crew: 0.9 });
  play(before, 15, { crew: 0.05 });
  const t = new Tutor(JSON.parse(JSON.stringify(before.totals)));
  play(t, 60, { fronts: 3 });
  play(t, 80, { safehouses: 3 });
  play(t, 19, { crew: 0.9 });
  expect(t.review()).toEqual([
    { what: "full", amount: 119 },
    { what: "fronts", amount: 60 },
    { what: "hoard", amount: 80 },
  ]);
});

test("a crew grows at about half its best speed at the limits", () => {
  const cfg = new EngineConfig(
    newGame({ city: CITIES[0], difficulty: Difficulty.Medium }, []).config,
    false,
  );
  // From a small corner to half the city.
  for (const tiles of [5_000, 400_000]) {
    const player = (troops: number) =>
      ({
        type: () => PlayerType.Human,
        isLobbyCreator: () => false,
        numTilesOwned: () => tiles,
        units: (_: UnitType) => [],
        troops: () => troops,
      }) as never;
    const max = cfg.maxTroops(player(0));
    const rate = (full: number) => cfg.troopIncreaseRate(player(full * max));
    const best = Math.max(
      ...Array.from({ length: 99 }, (_, i) => rate((i + 1) / 100)),
    );
    for (const limit of [LOW, FULL]) {
      expect(rate(limit) / best).toBeGreaterThan(0.45);
      expect(rate(limit) / best).toBeLessThan(0.6);
    }
  }
  expect(strings.tutor_full).toContain(`${FULL * 100}%`);
  expect(strings.tutor_drained).toContain(`${LOW * 100}%`);
});
