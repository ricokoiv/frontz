import { expect, test } from "vitest";
import { facesSeen } from "../src/frontz/chopper";
import { MOST_TILT, rise, toGround, toView } from "../src/frontz/tilt";

test("a point on the screen leads back to its spot on the ground", () => {
  for (const tilt of [0, 0.5, MOST_TILT])
    for (const turn of [0, 1, -2.5]) {
      const [x, y] = toGround({ tilt, turn }, ...toView({ tilt, turn }, 7, -3));
      expect(x).toBeCloseTo(7);
      expect(y).toBeCloseTo(-3);
    }
});

test("looking straight down, the view is the map", () => {
  const flat = { tilt: 0, turn: 0 };
  expect(toView(flat, 7, -3)).toEqual([7, -3]);
  expect(rise(flat)).toBeLessThan(rise({ tilt: 1, turn: 0 }));
});

test("from above, a helicopter shows its top, whichever way it flies", () => {
  for (const angle of [0, 1, 2.5]) {
    const seen = facesSeen({ tilt: 0, turn: 0 }, angle);
    const height = (f: (typeof seen)[number]) =>
      f.at.reduce((sum, p) => sum + p[2], 0) / f.at.length;
    expect(seen.length).toBeGreaterThan(15);
    expect(seen.every((f) => f.out[2] > 0)).toBe(true);
    // The belly is the lowest of it, and faces away.
    expect(seen.filter((f) => height(f) < -0.2)).toEqual([]);
  }
});
