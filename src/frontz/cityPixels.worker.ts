import { readStrips, type Strip } from "./cityPixels";

// First the PNG comes in, then one message for each further strip.
let strips: AsyncGenerator<Strip> | undefined;
addEventListener("message", async (e: MessageEvent<ArrayBuffer | null>) => {
  try {
    strips ??= readStrips(e.data!);
    const { value } = (await strips.next()) as { value?: Strip };
    if (value === undefined) postMessage(null);
    else postMessage(value, { transfer: [value.pix.buffer] });
  } catch (err) {
    postMessage(String(err));
  }
});
