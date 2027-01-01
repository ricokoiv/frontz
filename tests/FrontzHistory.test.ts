import {
  History,
  HistorySchema,
  type Kept,
  ticks,
} from "../src/frontz/history";

const ME = 1;
const crews = (mine: number, theirs = 0) =>
  new Map([
    [ME, mine],
    [2, theirs],
  ]);

test("a long match is thinned out, and keeps its shape and its end", () => {
  const h = new History();
  for (let s = 0; s < 7200; s++) h.look(s, crews(s < 3600 ? s : 7200 - s), 0.1);
  h.look(7200, crews(0), 0.1, true);
  const { times, crews: lines } = h.kept;
  expect(times.length).toBeLessThanOrEqual(241);
  expect(lines[ME].length).toBe(times.length);
  expect(times[times.length - 1]).toBe(7200);
  expect(times[lines[ME].indexOf(Math.max(...lines[ME]))]).toBe(3600);
  expect(times.every((t, i) => i === 0 || t > times[i - 1])).toBe(true);
});

test("a gang that shows up late or drops out has nobody the rest of the time", () => {
  const h = new History();
  h.look(0, new Map([[ME, 10]]), 0);
  h.look(5, crews(10, 20), 0);
  h.look(10, new Map([[ME, 10]]), 0);
  expect(h.kept.crews[2]).toEqual([0, 20, 0]);
});

test("the marks are the most important, apart and in order", () => {
  const h = new History();
  h.add({ at: 20, what: "truce", name: "A" });
  h.add({ at: 22, what: "betrayed", name: "B" });
  for (const at of [300, 310, 500])
    h.add({ at, what: "attack", name: "A", crew: 100 });
  for (let s = 0; s <= 600; s += 5) h.look(s, crews(s), 0);
  expect(h.highlights().map((m) => [m.at, m.what])).toEqual([
    [22, "betrayed"],
    [300, "attack"],
    [500, "attack"],
  ]);
});

test("nothing counts once it's over, and it goes on after a save", () => {
  const h = new History();
  h.look(0, crews(5), 0.2);
  h.add({ at: 1, what: "raid", name: "A" });
  const again = new History(
    HistorySchema.parse(JSON.parse(JSON.stringify(h.kept))),
  );
  again.look(6, crews(7), 0.1, true);
  again.look(12, crews(9), 0.9);
  again.add({ at: 12, what: "sweep", name: "A" });
  expect(again.kept).toMatchObject({
    times: [0, 6],
    land: 0.2,
    moments: [{ what: "raid" }],
  });
});

test("the rival is who you fought most, or the biggest if nobody", () => {
  const h = new History();
  h.look(
    0,
    new Map([
      [ME, 5],
      [2, 90],
      [3, 40],
      [4, 10],
    ]),
    0,
  );
  expect(h.rival([2, 3, 4])).toBe(2);
  h.fight(4, 10);
  h.fight(3, 6);
  h.fight(3, 6);
  expect(h.rival([2, 3, 4])).toBe(3);
  expect(h.rival([2, 4])).toBe(4);
  expect(h.rival([])).toBeUndefined();
});

test("a save from before fights were counted still opens", () => {
  const old: Partial<Kept> = { ...new History().kept };
  delete old.fought;
  expect(HistorySchema.parse(old).fought).toEqual({});
});

test("an axis has a few round steps", () => {
  expect(ticks(730, 4, [60, 120, 300, 600])).toEqual([300, 600]);
  expect(ticks(50, 4, [60])).toEqual([]);
});
