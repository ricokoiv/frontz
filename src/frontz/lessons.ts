/** The tutorial: a real match that teaches one thing at a time, by doing it. */
import { UnitType } from "@openfront/engine-api/game/GameTypes";
import type { Intent } from "@openfront/engine-api/Schemas";

/** Something the player did that a lesson can wait for. */
export type Deed =
  | "corner"
  | "expand"
  | "share"
  | "fight"
  | "boat"
  | "truce"
  | UnitType;

export interface Lesson {
  /** Its words are lesson_<key> and lesson_<key>_title in en.json. */
  key: string;
  /** Any of these finishes it. Without one it's only there to read. */
  waits?: Deed[];
  /** What lights up in the interface: a tool's key, or a part's name. */
  lights?: string[];
}

export const LESSONS: Lesson[] = [
  { key: "corner", waits: ["corner"] },
  { key: "look" },
  { key: "expand", waits: ["expand"] },
  { key: "crew", lights: ["crew"] },
  { key: "share", waits: ["share"], lights: ["send"] },
  {
    key: "safehouse",
    waits: [UnitType.City],
    lights: [UnitType.City],
  },
  { key: "terrain", lights: ["terrain"] },
  { key: "fight", waits: ["fight"] },
  {
    key: "income",
    waits: [UnitType.Factory, UnitType.Port],
    lights: [UnitType.Factory, UnitType.Port],
  },
  { key: "boat", waits: ["boat"] },
  { key: "truce", waits: ["truce"] },
  { key: "defend" },
  {
    key: "lookout",
    waits: [UnitType.DefensePost],
    lights: [UnitType.DefensePost],
  },
  {
    key: "lawyer",
    waits: [UnitType.SAMLauncher],
    lights: [UnitType.SAMLauncher],
  },
  {
    key: "insider",
    waits: [UnitType.MissileSilo],
    lights: [UnitType.MissileSilo],
  },
  { key: "raid", waits: [UnitType.AtomBomb], lights: ["raid"] },
  { key: "moves", lights: ["speedboat", "sleepers", "sweep"] },
  { key: "win" },
];

/** Only the player gets it: enough for every lesson's tool, and a mistake or two. */
export const LESSON_CASH = 4_500_000;
/** The share of the crew per attack that finishes the lesson about it. */
export const LESSON_SHARE = 0.2;

/** What a move teaches, if anything. */
export function deedOf(intent: Intent): Deed | null {
  switch (intent.type) {
    case "attack":
      return intent.targetID === null ? "expand" : "fight";
    case "boat":
      return "boat";
    case "allianceRequest":
      return "truce";
    case "build_unit":
      return intent.unit;
    default:
      return null;
  }
}

/** Where the player is in the tutorial. */
export class Course {
  private at = 0;
  private done = new Set<Deed>();

  /** The lesson to show, or null once they're all done. */
  get lesson(): Lesson | null {
    return LESSONS[this.at] ?? null;
  }
  get number() {
    return this.at + 1;
  }
  /** Nothing left to do for this one but read it: it may have been done early. */
  get ready() {
    return this.lesson?.waits?.some((d) => this.done.has(d)) ?? true;
  }

  next() {
    this.at++;
  }

  /** Done while its lesson shows, it brings the next one. */
  did(deed: Deed) {
    const now = !this.ready && this.lesson?.waits?.includes(deed) === true;
    this.done.add(deed);
    if (now) this.next();
  }
}
