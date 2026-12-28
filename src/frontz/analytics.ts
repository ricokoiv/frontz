/**
 * What Frontz tells Umami: how matches go and what gets used. Never names,
 * messages or invites. Umami counts how often each value comes up, so values
 * are words, and each tool counts once a match: a plan has only so many events.
 */
import type { Intent } from "@openfront/engine-api/Schemas";

const track = (event: string, data: Record<string, unknown>) =>
  void window.umami?.track(event, data);

const tried = new Set<string>();
/** Something outside the fighting was used. Counts once a visit. */
export function feature(name: string) {
  if (tried.has(name)) return;
  tried.add(name);
  track("feature", { name });
}

/** The moves that aren't a tool from the dock. The rest isn't worth counting. */
const MOVES: Partial<Record<Intent["type"], string>> = {
  attack: "attack",
  boat: "boat",
  move_warship: "steer speedboat",
  cancel_attack: "pull back",
  cancel_boat: "pull back",
  allianceRequest: "offer truce",
  allianceExtension: "renew truce",
  breakAlliance: "break truce",
  donate_gold: "gift cash",
  donate_troops: "gift crew",
  emoji: "taunt",
  upgrade_structure: "upgrade",
};

/** Minutes of play worth knowing about. */
const MARKS = [1, 5, 10, 20, 30, 60];

export type Outcome =
  | "won"
  | "lost"
  | "saved"
  | "left"
  | "closed the page"
  | "cut off"
  | "broke";

/** One sitting at a match. */
export class MatchLog {
  private used = new Set<string>();
  private seconds = 0;
  private last: number | undefined;
  private passed = 0;
  private over = false;

  constructor(
    private about: Record<string, string>,
    resumed: boolean,
  ) {
    track(resumed ? "match-resume" : "match-start", about);
  }

  /** `tool` is the one from the dock that the move is for, if any. */
  move(intent: Intent, tool?: string) {
    for (const what of [MOVES[intent.type], tool]) {
      if (what === undefined || this.used.has(what) || this.over) continue;
      this.used.add(what);
      track("used", { what });
    }
  }

  /** Runs with the match, so a pause doesn't count. Nor does a hidden page. */
  tick(now: number, hidden: boolean) {
    if (this.over) return;
    if (!hidden && this.last !== undefined)
      this.seconds += Math.min(1, (now - this.last) / 1000);
    this.last = now;
    // Sent on the way: a phone may close the page without a word.
    if (this.seconds >= MARKS[this.passed] * 60)
      track("still-playing", { after: `${MARKS[this.passed++]} min` });
  }

  /** Only the first one counts: a won match is also left. */
  end(outcome: Outcome) {
    if (this.over) return;
    this.over = true;
    const [from, to] = [MARKS[this.passed - 1], MARKS[this.passed]];
    track("match-end", {
      ...this.about,
      outcome,
      played:
        from === undefined
          ? `under ${to} min`
          : to === undefined
            ? `over ${from} min`
            : `${from}–${to} min`,
      seconds: Math.round(this.seconds),
    });
  }
}
