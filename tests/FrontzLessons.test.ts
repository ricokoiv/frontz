import { UnitType } from "@openfront/engine-api/game/GameTypes";
import { frontz as strings } from "../resources/lang/en.json";
import { PRICES } from "../src/frontz/guide";
import {
  Course,
  deedOf,
  LESSON_CASH,
  LESSON_SHARE,
  LESSONS,
} from "../src/frontz/lessons";

// It reads the page, and there is none here.
vi.mock("../src/frontz/day", () => ({ isDay: () => false }));

const words = strings as Record<string, string>;

test("every lesson has its words, and none are left over", () => {
  const used = LESSONS.flatMap(({ key }) => [
    `lesson_${key}`,
    `lesson_${key}_title`,
  ]);
  for (const key of used) expect(words[key], key).toBeTruthy();
  const kept = Object.keys(words).filter((k) => k.startsWith("lesson_"));
  expect(kept.map((k) => k.replace(/_touch$/, "")).sort()).toEqual(
    expect.arrayContaining(used),
  );
  expect(new Set(kept.map((k) => k.replace(/_touch$/, ""))).size).toBe(
    used.length,
  );
  expect(words.lesson_share).toContain(`${LESSON_SHARE * 100}%`);
});

test("the cash is enough for every tool the lessons ask for", () => {
  const price = (d: string) => PRICES[d === UnitType.AtomBomb ? "raid" : d];
  const total = LESSONS.flatMap(({ waits = [] }) =>
    Math.max(0, ...waits.map((d) => price(d) ?? 0)),
  ).reduce((a, b) => a + b, 0);
  expect(total).toBeGreaterThan(0);
  expect(LESSON_CASH).toBeGreaterThanOrEqual(total);
});

test("doing what a lesson asks brings the next one", () => {
  const c = new Course();
  expect(c.ready).toBe(false);
  c.did("fight");
  expect(c.lesson?.key).toBe("corner");
  c.did("corner");
  expect(c.lesson?.key).toBe("look");
  // Only there to read: nothing but the button moves it on.
  expect(c.ready).toBe(true);
  c.did("expand");
  expect(c.lesson?.key).toBe("look");
  c.next();
  // Done early: its words still show, and doing it again doesn't take them away.
  expect(c.lesson?.key).toBe("expand");
  expect(c.ready).toBe(true);
  c.did("expand");
  expect(c.lesson?.key).toBe("expand");
});

test("it ends after the last lesson", () => {
  const c = new Course();
  LESSONS.forEach(() => c.next());
  expect(c.lesson).toBeNull();
  c.did("corner");
  expect(c.lesson).toBeNull();
});

test("open land and gangs are different lessons", () => {
  const attack = { type: "attack", troops: 1 } as const;
  expect(deedOf({ ...attack, targetID: null })).toBe("expand");
  expect(deedOf({ ...attack, targetID: "GANG0001" })).toBe("fight");
  expect(deedOf({ type: "build_unit", unit: UnitType.City, tile: 1 })).toBe(
    UnitType.City,
  );
});
