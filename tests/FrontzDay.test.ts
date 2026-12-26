import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Rgb } from "../src/frontz/render";

let day = false;
beforeEach(() => {
  vi.stubGlobal("document", {
    documentElement: { hasAttribute: () => day },
  });
});
afterEach(() => vi.unstubAllGlobals());

test("colours turn over by day and are left alone by night", async () => {
  const { byLight } = await import("../src/frontz/day");
  const rose: Rgb = [244, 132, 136];
  day = false;
  expect(byLight(rose)).toBe(rose);
  day = true;
  expect(byLight([255, 255, 255])).toEqual([0, 0, 0]);
  expect(byLight([240, 240, 240])).toEqual([15, 15, 15]);
  // Deeper, and still rose.
  const [r, g, b] = byLight(rose);
  expect(r).toBeLessThan(rose[0]);
  expect(r).toBeGreaterThan(2 * Math.max(g, b));
});
