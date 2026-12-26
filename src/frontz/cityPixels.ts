/** Some whole rows of a city.png, as RGBA. */
export interface Strip {
  /** Its first row, and the size of the whole image. */
  y: number;
  width: number;
  height: number;
  pix: Uint8Array<ArrayBuffer>;
}

const ROWS = 300;

/**
 * Reads a city.png from top to bottom. The browser's own decoder would block
 * the page: Safari decodes on the main thread, and converts the image again
 * for every upload. Only what scripts/frontz writes is read: 8-bit RGB.
 */
export async function* readStrips(png: ArrayBuffer): AsyncGenerator<Strip> {
  const v = new DataView(png);
  const width = v.getUint32(16);
  const height = v.getUint32(20);
  // Depth 8, colour type 2, and nothing special after it.
  if (v.getUint32(24) !== 0x08020000 || v.getUint8(28) !== 0)
    throw new Error("Not an 8-bit RGB PNG");
  const data: ArrayBuffer[] = [];
  for (let at = 8; at < png.byteLength;) {
    const size = v.getUint32(at);
    if (v.getUint32(at + 4) === 0x49444154)
      data.push(png.slice(at + 8, at + 8 + size)); // IDAT
    at += 12 + size;
  }
  const reader = new Blob(data)
    .stream()
    .pipeThrough(new DecompressionStream("deflate"))
    .getReader();

  const stride = width * 3;
  let row = new Uint8Array(stride);
  let above = new Uint8Array(stride);
  let filter = -1;
  let filled = 0;
  let y = 0;
  const strip = () => ({
    y,
    width,
    height,
    pix: new Uint8Array(Math.min(ROWS, height - y) * width * 4),
  });
  let out = strip();
  while (y < height) {
    const { value, done } = await reader.read();
    if (done) throw new Error("The PNG ends early");
    for (let i = 0; i < value.length && y < height;) {
      if (filter === -1) {
        filter = value[i++];
        continue;
      }
      const n = Math.min(stride - filled, value.length - i);
      row.set(value.subarray(i, i + n), filled);
      i += n;
      filled += n;
      if (filled < stride) break;
      unfilter(filter, row, above);
      let to = (y - out.y) * width * 4;
      for (let x = 0; x < stride; x += 3) {
        out.pix[to++] = row[x];
        out.pix[to++] = row[x + 1];
        out.pix[to++] = row[x + 2];
        out.pix[to++] = 255;
      }
      [row, above] = [above, row];
      filter = -1;
      filled = 0;
      y++;
      if (to < out.pix.length) continue;
      yield out;
      out = strip();
    }
  }
}

function unfilter(filter: number, row: Uint8Array, above: Uint8Array) {
  const n = row.length;
  if (filter === 1) for (let i = 3; i < n; i++) row[i] += row[i - 3];
  else if (filter === 2) for (let i = 0; i < n; i++) row[i] += above[i];
  else if (filter === 3)
    for (let i = 0; i < n; i++)
      row[i] += ((i < 3 ? 0 : row[i - 3]) + above[i]) >> 1;
  else if (filter === 4)
    for (let i = 0; i < n; i++) {
      const a = i < 3 ? 0 : row[i - 3];
      const b = above[i];
      const c = i < 3 ? 0 : above[i - 3];
      const pa = Math.abs(b - c);
      const pb = Math.abs(a - c);
      const pc = Math.abs(a + b - 2 * c);
      row[i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    }
  else if (filter !== 0) throw new Error("Bad PNG filter");
}

/** The same, read in a worker. Stop early and the worker stops too. */
export async function* cityStrips(png: ArrayBuffer): AsyncGenerator<Strip> {
  const worker = new Worker(
    new URL("./cityPixels.worker.ts", import.meta.url),
    { type: "module" },
  );
  const next = (send: ArrayBuffer | null) => {
    const strip = new Promise<Strip | null>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<Strip | string | null>) => {
        if (typeof e.data === "string") reject(new Error(e.data));
        else resolve(e.data);
      };
      worker.onerror = (e) => reject(new Error(e.message));
      worker.postMessage(send, send === null ? [] : [send]);
    });
    // Asked for ahead of time: it's only looked at when its turn comes.
    strip.catch(() => {});
    return strip;
  };
  try {
    let coming = next(png);
    for (;;) {
      const strip = await coming;
      if (strip === null) return;
      coming = next(null);
      yield strip;
    }
  } finally {
    worker.terminate();
  }
}
