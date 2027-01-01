/** How a match went, for the graph at its end: everyone's crew through time, and what happened. */
import { z } from "zod";

/** What can be worth a mark on the graph, and how much. */
const WORTH = {
  took: 5,
  betrayed: 5,
  sweep: 4,
  broke: 3,
  raid: 3,
  attack: 2,
  truce: 1,
};
type Deed = keyof typeof WORTH;

const MomentSchema = z.object({
  /** Seconds into the match. */
  at: z.number(),
  what: z.enum(Object.keys(WORTH) as [Deed, ...Deed[]]),
  /** The other gang. */
  name: z.string(),
  /** How many they came with. */
  crew: z.number().optional(),
});
type Moment = z.infer<typeof MomentSchema>;

export const HistorySchema = z.object({
  /** Seconds between two looks. */
  every: z.number().positive(),
  /** When each look was, in seconds. */
  times: z.number().array(),
  /** The crew of each big gang at each look, by its small id. */
  crews: z.record(z.string(), z.number().array()),
  /**
   * How much the player fought each big gang, by its small id: the crew in
   * attacks between the two, either way, added up every second.
   */
  fought: z.record(z.string(), z.number()).default({}),
  /** The most of the city the player held, 0 to 1. */
  land: z.number(),
  /** Gangs the player ran out of town, small ones too. */
  taken: z.number(),
  moments: MomentSchema.array(),
});
export type Kept = z.infer<typeof HistorySchema>;

/** Looks kept. Past that every other one goes, so a long match still fits in a save. */
const MOST = 240;
/** Seconds in which the same thing from the same gang counts once. */
const SAME = 60;
/** Marks on the graph, and how close they can be, as a share of its width. */
const MARKS = 5;
const APART = 1 / 12;

export class History {
  private over = false;

  /** A saved match brings its own. */
  constructor(
    readonly kept: Kept = {
      every: 5,
      times: [],
      crews: {},
      fought: {},
      land: 0,
      taken: 0,
      moments: [],
    },
  ) {}

  /** Call it once a second, and with `last` as the match ends: nothing counts after that. */
  look(at: number, crews: Map<number, number>, land: number, last = false) {
    if (this.over) return;
    this.over = last;
    const k = this.kept;
    k.land = Math.max(k.land, land);
    const before = k.times[k.times.length - 1] ?? -Infinity;
    if (at <= before || (!last && at - before < k.every)) return;
    for (const [id, crew] of crews) {
      // One that wasn't there before had nobody.
      const line = (k.crews[id] ??= k.times.map(() => 0));
      line.push(Math.round(crew));
    }
    k.times.push(at);
    for (const line of Object.values(k.crews))
      while (line.length < k.times.length) line.push(0);
    if (k.times.length <= MOST) return;
    const half = (line: number[]) => line.filter((_, i) => i % 2 === 0);
    k.every *= 2;
    k.times = half(k.times);
    for (const id in k.crews) k.crews[id] = half(k.crews[id]);
  }

  /** Call it once a second for every attack between the player and a big gang. */
  fight(id: number, crew: number) {
    if (this.over) return;
    const { fought } = this.kept;
    fought[id] = (fought[id] ?? 0) + Math.round(crew);
  }

  /** Who of these the player fought most, or had the most crew if they fought none. */
  rival(ids: number[]): number | undefined {
    const { crews, fought } = this.kept;
    const most = (id: number) => Math.max(0, ...(crews[id] ?? []));
    return [...ids].sort(
      (a, b) => (fought[b] ?? 0) - (fought[a] ?? 0) || most(b) - most(a),
    )[0];
  }

  add(m: Moment) {
    if (this.over) return;
    const again = this.kept.moments.some(
      (o) => o.what === m.what && o.name === m.name && m.at - o.at < SAME,
    );
    if (!again) this.kept.moments.push(m);
  }

  /** What mattered most, in order, and never so close that the marks overlap. */
  highlights(): Moment[] {
    const { times, moments } = this.kept;
    const [from, to] = [times[0], times[times.length - 1]];
    const picked: Moment[] = [];
    for (const m of [...moments].sort(
      (a, b) => WORTH[b.what] - WORTH[a.what] || (b.crew ?? 0) - (a.crew ?? 0),
    ))
      if (
        picked.length < MARKS &&
        m.at >= from &&
        picked.every((o) => Math.abs(o.at - m.at) >= (to - from) * APART)
      )
        picked.push(m);
    return picked.sort((a, b) => a.at - b.at);
  }
}

/** Round steps for an axis up to `max`, `most` of them or fewer. */
export function ticks(max: number, most: number, steps: number[]) {
  const step = steps.find((s) => max / s <= most) ?? steps[steps.length - 1];
  return Array.from(
    { length: Math.floor(max / step) },
    (_, i) => (i + 1) * step,
  );
}
