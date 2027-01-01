import {
  Difficulty,
  PlayerType,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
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
  speedboat: UnitType.Warship,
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
      key === "sleepers"
        ? cfg.streetMoveCost(key, [])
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

test("the guide says what can be upgraded, as the engine has it", () => {
  const names: Record<string, string> = {
    [UnitType.City]: strings.upgrade_safehouse,
    [UnitType.Factory]: strings.upgrade_garage,
    [UnitType.Port]: strings.upgrade_docks,
    [UnitType.DefensePost]: strings.upgrade_lookout,
    [UnitType.SAMLauncher]: strings.upgrade_lawyer,
    [UnitType.MissileSilo]: strings.upgrade_insider,
  };
  for (const [type, text] of Object.entries(names))
    expect([type, !text.startsWith("Can't")]).toEqual([
      type,
      cfg.unitInfo(type as UnitType).upgradable === true,
    ]);
});
