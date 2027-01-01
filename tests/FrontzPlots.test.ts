import { BLOCKS, type Cols, plots } from "../src/frontz/plots";

describe("the logo's plots", () => {
  it.each([2, 3, 6] as Cols[])("fill a rectangle, %i to a row", (cols) => {
    const { w, h } = BLOCKS[cols];
    for (let from = 0; from < 40; from++)
      for (let i = 0; i < 20; i++) {
        // Poses that lean every which way, and points on the way between them.
        const to = from * 7 + i;
        const all = plots(cols, 1.1, from, to, (x, y) =>
          // A wave that has passed some points and not others.
          Math.abs(Math.sin(x * 3 + y * 7 + i)),
        );
        const has = (x: number, y: number) =>
          all.flat().some((p) => Math.hypot(p[0] - x, p[1] - y) < 1e-6);
        expect(has(0, 0) && has(w, 0) && has(w, h) && has(0, h)).toBe(true);
        for (const q of all) {
          for (const [x, y] of q) {
            expect(x).toBeGreaterThan(-1e-6);
            expect(x).toBeLessThan(w + 1e-6);
            expect(y).toBeGreaterThan(-1e-6);
            expect(y).toBeLessThan(h + 1e-6);
          }
          // Clockwise and not folded over, so the letter can be read.
          const area = q.reduce((sum, [x, y], i) => {
            const [x2, y2] = q[(i + 1) % 4];
            return sum + (x * y2 - x2 * y) / 2;
          }, 0);
          expect(area).toBeGreaterThan((w * h) / 6 / 5);
        }
      }
  });
});
