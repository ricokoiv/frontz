import { expect, test } from "vitest";
import { Sharpness } from "../src/frontz/sharpness";

/** Runs frames of `ms` for `seconds`. The chip is behind if `behind` says so. */
function run(
  s: Sharpness,
  from: number,
  seconds: number,
  ms: number,
  behind: (value: number) => boolean,
) {
  let changes = 0;
  let now = from;
  for (; now < from + seconds * 1000; now += ms) {
    const before = s.value;
    if (s.frame(now, behind(before)) !== before) changes++;
  }
  return { now, changes };
}

test("stays sharp when the browser, not the chip, holds frames back", () => {
  const s = new Sharpness();
  run(s, 0, 60, 33, () => false);
  expect(s.value).toBe(1);
});

test("stays sharp when the chip is busy but frames are quick", () => {
  const s = new Sharpness();
  run(s, 0, 60, 16, () => true);
  expect(s.value).toBe(1);
});

test("gets coarser on a slow chip, but only so far", () => {
  const s = new Sharpness();
  run(s, 0, 9, 40, () => true);
  expect(s.value).toBe(0.5);
});

test("settles where the chip keeps up, and tries again ever less often", () => {
  const s = new Sharpness();
  const early = run(s, 0, 120, 33, (v) => v > 0.7);
  expect(s.value).toBeCloseTo(0.64);
  const later = run(s, early.now, 120, 33, (v) => v > 0.7);
  expect(later.changes).toBeLessThan(early.changes);
});

test("comes back once the chip is free", () => {
  const s = new Sharpness();
  const { now } = run(s, 0, 5, 40, () => true);
  expect(s.value).toBeLessThan(1);
  run(s, now, 60, 16, () => false);
  expect(s.value).toBe(1);
});
