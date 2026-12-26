import fs from "fs";
import { decodePNG } from "../scripts/gen-maps/png";
import { readStrips } from "../src/frontz/cityPixels";

test("a city's strips add up to its PNG", async () => {
  const png = new Uint8Array(
    fs.readFileSync("resources/frontz/skrunda/city.png"),
  );
  const { width, height, pix } = decodePNG(png);
  let rows = 0;
  let wrong = 0;
  for await (const s of readStrips(png.slice().buffer)) {
    expect([s.y, s.width, s.height]).toEqual([rows, width, height]);
    // The other decoder gives 16 bits a channel.
    for (let i = 0; i < s.pix.length; i++)
      if (s.pix[i] * 0x101 !== pix[s.y * width * 4 + i]) wrong++;
    rows += s.pix.length / 4 / width;
  }
  expect(rows).toBe(height);
  expect(wrong).toBe(0);
});
