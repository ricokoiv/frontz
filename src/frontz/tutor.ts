/** Watches how you play: a tip while a mistake goes on, and the worst of them at the end. */

/** What goes on right now, looked at once a second. */
export interface Moment {
  /** How full the crew is, 0 to 1. */
  crew: number;
  /** Cash, in what the next safehouse costs. */
  safehouses: number;
  /** Attacks just sent at a gang far bigger than yours. */
  bigger: number;
  /** Gangs you're fighting. */
  fronts: number;
  /** Raids just called on your turf while you had no lawyer. */
  raids: number;
}

/** Below LOW and above FULL a crew grows at about half its best speed, or slower. */
export const LOW = 0.1;
export const FULL = 0.8;
/** A gang this many times your whole crew is too big to attack. */
export const BIGGER = 1.5;

/**
 * `now` is how much of it there is this second. The ones that last give a tip
 * after `tip` seconds in a row, the others right away. The review leaves out
 * what comes to less than `worth` over the match.
 */
const RULES = {
  full: { now: (m: Moment) => +(m.crew > FULL), tip: 10, worth: 20 },
  drained: { now: (m: Moment) => +(m.crew < LOW), tip: 5, worth: 10 },
  hoard: { now: (m: Moment) => +(m.safehouses >= 2), tip: 20, worth: 40 },
  fronts: { now: (m: Moment) => +(m.fronts >= 3), tip: 10, worth: 20 },
  bigger: { now: (m: Moment) => m.bigger, tip: 1, worth: 1 },
  raids: { now: (m: Moment) => m.raids, tip: 1, worth: 1 },
};
export type Mistake = keyof typeof RULES;
const ALL = Object.keys(RULES) as Mistake[];

/** Seconds between two tips, and before the same one comes again. */
const QUIET = 15;
const AGAIN = 90;

export class Tutor {
  private seconds = 0;
  private spokeAt = -Infinity;
  private streaks: Partial<Record<Mistake, number>> = {};
  private saidAt: Partial<Record<Mistake, number>> = {};

  /** Seconds, or times, of each mistake. A saved match brings its own. */
  constructor(readonly totals: Partial<Record<Mistake, number>> = {}) {}

  /** Call it once a second of the match. Returns what to give a tip about, if anything. */
  watch(m: Moment): Mistake | null {
    this.seconds++;
    let tip: Mistake | null = null;
    for (const what of ALL) {
      const n = RULES[what].now(m);
      if (n > 0) this.totals[what] = (this.totals[what] ?? 0) + n;
      const streak = (this.streaks[what] =
        n > 0 ? (this.streaks[what] ?? 0) + 1 : 0);
      if (
        tip === null &&
        streak >= RULES[what].tip &&
        this.seconds - this.spokeAt >= QUIET &&
        this.seconds - (this.saidAt[what] ?? -Infinity) >= AGAIN
      )
        tip = what;
    }
    if (tip !== null) this.spokeAt = this.saidAt[tip] = this.seconds;
    return tip;
  }

  /** The worst mistakes of the match, worst first. */
  review(): { what: Mistake; amount: number }[] {
    const weight = (what: Mistake) =>
      (this.totals[what] ?? 0) / RULES[what].worth;
    return ALL.filter((what) => weight(what) >= 1)
      .sort((a, b) => weight(b) - weight(a))
      .slice(0, 3)
      .map((what) => ({ what, amount: this.totals[what]! }));
  }
}
