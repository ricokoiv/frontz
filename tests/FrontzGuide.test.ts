import {
  Difficulty,
  PlayerType,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import type { StreetMove } from "@openfront/engine-api/Schemas";
import { EngineConfig } from "@openfront/engine/configuration/EngineConfig";
import { frontz as strings } from "../resources/lang/en.json";
import { CITIES } from "../src/frontz/cities";
import { PRICES } from "../src/frontz/guide";
import { newGame } from "../src/frontz/match";

// It reads the page, and there is none here.
vi.mock("../src/frontz/day", () => ({ isDay: () => false }));
vi.stubGlobal("location", { search: "" });

const cfg = new EngineConfig(
  newGame({ city: CITIES[0], difficulty: Difficulty.Medium }, []).config,
  false,
);
const units: Record<string, UnitType> = {
  raid: UnitType.AtomBomb,
  sweep: UnitType.HydrogenBomb,
};
/** Someone who has built nothing yet. */
const nobody = {
  type: () => PlayerType.Human,
  isLobbyCreator: () => false,
  unitsOwned: () => 0,
  unitsConstructed: () => 0,
};

test("the guide's prices are the engine's", () => {
  for (const [key, price] of Object.entries(PRICES)) {
    const real =
      key === "sleepers" || key === "gang_war"
        ? cfg.streetMoveCost(key as StreetMove, [])
        : cfg
            .unitInfo(units[key] ?? (key as UnitType))
            .cost({} as never, nobody as never);
    expect([key, real]).toEqual([key, BigInt(price)]);
  }
});

test("the guide's other numbers are the engine's", () => {
  expect(cfg.defensePostDefenseBonus()).toBe(5);
  expect(cfg.defensePostSpeedBonus()).toBe(3);
  expect(cfg.SAMCooldown() * cfg.msPerTick()).toBe(9000);
  expect(cfg.SiloCooldown() * cfg.msPerTick()).toBe(9000);
  expect(cfg.cityTroopIncrease()).toBe(250_000);
  expect(strings.guide_tool_lookout).toContain("five times");
});
