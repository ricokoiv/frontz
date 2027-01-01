/**
 * The logo's shape: each letter fills a plot of a city block, and the gaps are
 * its streets. The block is always a rectangle. Points on its edge only slide
 * along it, and neighbours lean opposite ways, so every street zigzags.
 */
type Point = [number, number];
export type Cols = 2 | 3 | 6;

/** Letters on a grid of 3 by 4, with any hole as a second outline. */
const LETTERS: Point[][][] = [
  // prettier-ignore
  [[[0, 0], [3, 0], [3, 1], [1, 1], [1, 2], [3, 2], [3, 3], [1, 3], [1, 4], [0, 4]]],
  // prettier-ignore
  [
    [[0, 0], [3, 0], [3, 2.6], [2.15, 2.6], [3, 4], [1.85, 4], [1.1, 2.8], [1, 2.8], [1, 4], [0, 4]],
    [[1, 0.9], [1, 1.75], [2, 1.75], [2, 0.9]],
  ],
  // prettier-ignore
  [[[0, 0], [3, 0], [3, 4], [0, 4]], [[1, 1], [1, 3], [2, 3], [2, 1]]],
  // prettier-ignore
  [[[0, 0], [1.1, 0], [2, 1.9], [2, 0], [3, 0], [3, 4], [1.9, 4], [1, 2.1], [1, 4], [0, 4]]],
  // prettier-ignore
  [[[0, 0], [3, 0], [3, 1], [2, 1], [2, 4], [1, 4], [1, 1], [0, 1]]],
  // prettier-ignore
  [[[0, 0], [3, 0], [3, 1.15], [1.35, 3], [3, 3], [3, 4], [0, 4], [0, 2.85], [1.65, 1], [0, 1]]],
];

/**
 * By how many letters stand side by side: the block, its streets' width, and
 * the furthest a point leans at a skew of 1, in plots. On one line both
 * neighbours can pinch a letter, and a thin one looks silly.
 */
export const BLOCKS: Record<
  Cols,
  { w: number; h: number; gap: number; lean: number }
> = {
  2: { w: 80, h: 100, gap: 1.8, lean: 0.26 },
  3: { w: 100, h: 60, gap: 2.2, lean: 0.26 },
  6: { w: 160, h: 30, gap: 2.4, lean: 0.16 },
};

/** Always the same number from 0 to 1 for the same input. */
const chance = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * Where the streets meet in one of the logo's poses, row by row. Any whole
 * number is a pose, and its last two bits say which way it leans.
 */
function pose(cols: Cols, skew: number, seed: number): Point[][] {
  const { w, h, lean } = BLOCKS[cols];
  const rows = 6 / cols;
  // Which way the first point leans, sideways and up or down.
  const flips = [seed & 1 ? 1 : -1, seed & 2 ? 1 : -1];
  return Array.from({ length: rows + 1 }, (_, r) =>
    Array.from({ length: cols + 1 }, (_, c): Point => {
      const id = seed * 101 + r * 17 + c * 3;
      const side = (r + c) % 2 === 0 ? 1 : -1;
      const by = (k: number) =>
        flips[k] * side * skew * lean * (0.3 + 0.7 * chance(id + k));
      const x = c === 0 || c === cols ? c : c + by(0);
      const y = r === 0 || r === rows ? r : r + by(1);
      return [(x / cols) * w, (y / rows) * h];
    }),
  );
}

/** How far along each point is, from 0 to 1, by where it is in the block. */
export type Progress = (x: number, y: number) => number;

/** The same on the way from one pose to another. */
function joints(
  cols: Cols,
  skew: number,
  from: number,
  to: number,
  progress: Progress,
) {
  const end = pose(cols, skew, to);
  return pose(cols, skew, from).map((row, r, rows) =>
    row.map(([x, y], c): Point => {
      const [x2, y2] = end[r][c];
      const { w, h } = BLOCKS[cols];
      const p = progress((c / cols) * w, (r / (rows.length - 1)) * h);
      return [x + (x2 - x) * p, y + (y2 - y) * p];
    }),
  );
}

/** A plot without its half of the streets around it. Corners go clockwise. */
function inset(corners: Point[], by: number[]): Point[] {
  const lines = corners.map(([x, y], i) => {
    const [x2, y2] = corners[(i + 1) % 4];
    const long = Math.hypot(x2 - x, y2 - y);
    const [dx, dy] = [(x2 - x) / long, (y2 - y) / long];
    return { x: x - dy * by[i], y: y + dx * by[i], dx, dy };
  });
  return lines.map((b, i) => {
    const a = lines[(i + 3) % 4];
    const t =
      ((b.x - a.x) * b.dy - (b.y - a.y) * b.dx) / (a.dx * b.dy - a.dy * b.dx);
    return [a.x + a.dx * t, a.y + a.dy * t];
  });
}

/** The name's six plots, in reading order. */
export function plots(
  cols: Cols,
  skew: number,
  from: number,
  to = from,
  progress: Progress = () => 0,
): Point[][] {
  const at = joints(cols, skew, from, to, progress);
  const rows = 6 / cols;
  const half = BLOCKS[cols].gap / 2;
  return LETTERS.map((_, i) => {
    const r = Math.floor(i / cols);
    const c = i % cols;
    return inset(
      [at[r][c], at[r][c + 1], at[r + 1][c + 1], at[r + 1][c]],
      [r > 0, c < cols - 1, r < rows - 1, c > 0].map((s) => (s ? half : 0)),
    );
  });
}

/** The name as an SVG path, to fill by the even-odd rule. */
export function namePath(
  cols: Cols,
  skew: number,
  from: number,
  to = from,
  progress: Progress = () => 0,
) {
  return plots(cols, skew, from, to, progress)
    .map(([tl, tr, br, bl], i) =>
      LETTERS[i]
        .map((outline) => {
          const points = outline.map(([a, b]) => {
            const [u, v] = [a / 3, b / 4];
            return [0, 1]
              .map((k) =>
                (
                  (1 - v) * ((1 - u) * tl[k] + u * tr[k]) +
                  v * ((1 - u) * bl[k] + u * br[k])
                ).toFixed(2),
              )
              .join(" ");
          });
          return `M${points.join("L")}z`;
        })
        .join(""),
    )
    .join("");
}
