/** Polygon and thick-line fills on a pixel grid, and a PNG writer. */
import { crc32, deflateSync } from "node:zlib";

export type Pt = readonly [number, number];

/**
 * Even-odd fill over loose segments, so a multipolygon's outer and inner ways
 * need no joining into rings first.
 */
export function fillPolygon(
  lines: Pt[][],
  w: number,
  h: number,
  put: (i: number) => void,
): void {
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const l of lines)
    for (const [, y] of l) {
      if (y < yMin) yMin = y;
      if (y > yMax) yMax = y;
    }
  const y0 = Math.max(0, Math.floor(yMin));
  const y1 = Math.min(h - 1, Math.ceil(yMax));
  if (y1 < y0) return;
  const rows: number[][] = Array.from({ length: y1 - y0 + 1 }, () => []);
  for (const l of lines)
    for (let k = 1; k < l.length; k++) {
      let [ax, ay] = l[k - 1];
      let [bx, by] = l[k];
      if (ay === by) continue;
      if (ay > by) [ax, ay, bx, by] = [bx, by, ax, ay];
      // Rows whose centre y + 0.5 lies in [ay, by).
      const from = Math.max(y0, Math.ceil(ay - 0.5));
      const to = Math.min(y1, Math.ceil(by - 0.5) - 1);
      for (let y = from; y <= to; y++) {
        rows[y - y0].push(ax + ((y + 0.5 - ay) * (bx - ax)) / (by - ay));
      }
    }
  rows.forEach((xs, r) => {
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil(xs[k] - 0.5));
      const to = Math.min(w - 1, Math.ceil(xs[k + 1] - 0.5) - 1);
      for (let x = from; x <= to; x++) put((r + y0) * w + x);
    }
  });
}

export function strokeLine(
  line: Pt[],
  width: number,
  w: number,
  h: number,
  put: (i: number) => void,
): void {
  const r = width / 2;
  for (let k = 1; k < line.length; k++) {
    const [ax, ay] = line[k - 1];
    const [bx, by] = line[k];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r));
    const y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + r));
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r));
    const x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + r));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5 - ax;
        const py = y + 0.5 - ay;
        const t =
          len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
        const ex = px - t * dx;
        const ey = py - t * dy;
        if (ex * ex + ey * ey <= r * r) put(y * w + x);
      }
  }
}

export function encodePng(w: number, h: number, rgb: Uint8Array): Buffer {
  const stride = w * 3;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const out = y * (stride + 1);
    raw[out] = y === 0 ? 0 : 2; // "up" filter: rows of a city repeat
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x;
      raw[out + 1 + x] = y === 0 ? rgb[i] : (rgb[i] - rgb[i - stride]) & 255;
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
