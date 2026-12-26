import type { Strip } from "./cityPixels";
// Inlined: a page left open past a release may need it again, and by then its
// own file would be gone.
// oxlint-disable-next-line import/default -- Vite makes the default export.
import PixelWorker from "./cityPixels.worker?worker&inline";

/** readStrips, in a worker. Stop early and the worker stops too. */
export async function* cityStrips(png: ArrayBuffer): AsyncGenerator<Strip> {
  const worker = new PixelWorker();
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
