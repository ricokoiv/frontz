import { UnitType } from "@openfront/engine-api/game/GameTypes";
import { feature, MatchLog } from "../src/frontz/analytics";

const sent: [string, Record<string, unknown>][] = [];
const umami = {
  track: (e: string, d: Record<string, unknown>) => sent.push([e, d]),
};
beforeEach(() => {
  sent.length = 0;
  vi.stubGlobal("window", { umami });
});

const play = (log: MatchLog, from: number, seconds: number, hidden = false) => {
  for (let t = 0; t <= seconds; t += 0.5) log.tick((from + t) * 1000, hidden);
};

test("only time spent playing counts", () => {
  const log = new MatchLog({ city: "rio" }, false);
  play(log, 0, 90);
  // In another tab, then an hour's pause.
  play(log, 90, 600, true);
  play(log, 4290, 30);
  log.end("won");
  log.end("left");
  expect(sent).toEqual([
    ["match-start", { city: "rio" }],
    ["still-playing", { after: "1 min" }],
    [
      "match-end",
      { city: "rio", outcome: "won", played: "1–5 min", seconds: 121 },
    ],
  ]);
});

test("the first and the last stretch have names too", () => {
  new MatchLog({}, true).end("left");
  const long = new MatchLog({}, true);
  play(long, 0, 3700);
  long.end("left");
  const played = sent
    .filter(([e]) => e === "match-end")
    .map(([, d]) => d.played);
  expect(played).toEqual(["under 1 min", "over 60 min"]);
});

test("a tool counts once a match, a feature once a visit", () => {
  for (let match = 0; match < 2; match++) {
    const log = new MatchLog({}, false);
    for (let i = 0; i < 3; i++) {
      log.move(
        { type: "build_unit", unit: UnitType.City, tile: 1 },
        "safehouse",
      );
      log.move({ type: "spawn", tile: 1 });
      feature("guide");
    }
  }
  const names = sent.map(([e, d]) => d.what ?? d.name ?? e);
  expect(names).toEqual([
    "match-start",
    "safehouse",
    "guide",
    "match-start",
    "safehouse",
  ]);
});

test("the game goes on without Umami", () => {
  vi.stubGlobal("window", {});
  const log = new MatchLog({}, false);
  play(log, 0, 90);
  log.end("won");
});
