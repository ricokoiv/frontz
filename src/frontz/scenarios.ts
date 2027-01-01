/**
 * Dev only: ready-made moments of a match, so nobody has to play one to see
 * its end. Each is laid out with the engine's scenario editor commands.
 * The names are for developers, so they stay out of en.json.
 */
import type { EditorCommand } from "@openfront/engine-api/EditorCommands";
import { UnitType } from "@openfront/engine-api/game/GameTypes";

export interface Scenario {
  name: string;
  /** Share of the city each gang holds. The player's comes first. */
  land: number[];
  /** How full each gang's crew is, 0 to 1. */
  crew: number[];
  cash: number;
  /** What each gang has built. */
  built: UnitType[][];
  /** Rivals the player has a truce with, by place in `land`. */
  truces?: number[];
  truceMinutes?: number;
  /** The first rival drops its AI and does only this to the player, again and again. */
  foe?: "raid" | "attack";
}

const { City, Port, Factory, DefensePost, SAMLauncher, MissileSilo } = UnitType;
const some = [City, Port, City];
const all = [
  MissileSilo,
  City,
  SAMLauncher,
  Port,
  Factory,
  DefensePost,
  City,
  Factory,
];

export const SCENARIOS: Record<string, Scenario> = {
  late: {
    name: "Late game, $20M each",
    land: [0.24, 0.2, 0.2, 0.18, 0.18],
    crew: [0.7, 0.6, 0.6, 0.6, 0.6],
    cash: 20_000_000,
    built: [all, all, all, all, all],
  },
  truces: {
    name: "Three truces, ending in a minute",
    land: [0.2, 0.2, 0.2, 0.2, 0.2],
    crew: [0.5, 0.5, 0.5, 0.5, 0.5],
    cash: 500_000,
    built: [some, some, some, some, some],
    truces: [1, 2, 3],
    truceMinutes: 1,
  },
  raided: {
    name: "Police raids on you",
    land: [0.35, 0.25, 0.2, 0.2],
    crew: [0.6, 0.4, 0.4, 0.4],
    cash: 10_000_000,
    built: [[City, Port, Factory], [MissileSilo], some, some],
    foe: "raid",
  },
  lawyer: {
    name: "Police raids, you have a lawyer",
    land: [0.35, 0.25, 0.2, 0.2],
    crew: [0.6, 0.4, 0.4, 0.4],
    cash: 10_000_000,
    built: [[SAMLauncher, City, Port, Factory], [MissileSilo], some, some],
    foe: "raid",
  },
  winning: {
    name: "About to win",
    land: [0.63, 0.13, 0.12, 0.12],
    crew: [0.9, 0.1, 0.1, 0.1],
    cash: 2_000_000,
    built: [all, some, some, some],
  },
  losing: {
    name: "About to lose",
    land: [0.08, 0.57, 0.18, 0.17],
    crew: [0.4, 1, 0.6, 0.6],
    cash: 500_000,
    built: [some, all, [], []],
  },
  finished: {
    name: "Getting wiped out",
    land: [0.002, 0.45, 0.28, 0.268],
    crew: [0.05, 0.9, 0.3, 0.3],
    cash: 50_000,
    built: [[], some, some, some],
    foe: "attack",
  },
  won: {
    name: "Win screen",
    land: [0.81, 0.07, 0.06, 0.06],
    crew: [0.8, 0.2, 0.2, 0.2],
    cash: 2_000_000,
    built: [all, some, some, some],
  },
  lost: {
    name: "Lose screen",
    land: [0.06, 0.81, 0.07, 0.06],
    crew: [0.3, 0.8, 0.2, 0.2],
    cash: 200_000,
    built: [some, all, some, some],
  },
};

/** What a scenario changes in the match's settings. */
export const configOf = (s: Scenario) => ({
  nations: "disabled" as const,
  bots: 0,
  customAllianceDuration: s.truceMinutes,
  // The opening's protection is long over.
  spawnImmunityDuration: 0,
});

export interface CityMap {
  width: number;
  height: number;
  isLand(tile: number): boolean;
  isShore(tile: number): boolean;
  /** The gangs of the map's manifest: names and home corners. */
  gangs: { name: string; at: [number, number] }[];
}

export const gangID = (i: number) => `GANG000${i}`;

/** The commands that lay a scenario out, and the middle of the player's turf. */
export function layOut(
  s: Scenario,
  map: CityMap,
): { commands: EditorCommand[]; home: number } {
  const turf = share(s, map);
  const commands: EditorCommand[] = [];
  turf.forEach((tiles, i) => {
    const id = gangID(i);
    const max = 2 * (tiles.length ** 0.6 * 1000 + 50_000);
    commands.push(
      { type: "add_nation", id, name: map.gangs[i].name, flag: null },
      {
        type: "set_nation",
        id,
        troops: Math.floor(max * s.crew[i]),
        gold: s.cash,
        playable: true,
      },
      { type: "set_owner", tiles, owner: id },
    );
    const used = new Set<number>();
    s.built[i].forEach((unit, k) => {
      // Turf grows outwards, so an early tile is close to home.
      let at = Math.floor((k / s.built[i].length) * tiles.length * 0.7);
      while (
        at < tiles.length &&
        (used.has(tiles[at]) || (unit === Port && !map.isShore(tiles[at])))
      )
        at++;
      if (at === tiles.length) return;
      used.add(tiles[at]);
      commands.push({
        type: "place_structure",
        unit: unit as (typeof all)[number] & typeof City,
        tile: tiles[at],
        nation: id,
        level: 1,
      });
    });
  });
  for (const i of s.truces ?? [])
    commands.push({ type: "add_alliance", nations: [gangID(0), gangID(i)] });
  commands.push({ type: "finalize" });
  return { commands, home: turf[0][0] };
}

/** Grows every gang from its home corner, in step, until each has its share. */
function share(s: Scenario, map: CityMap): number[][] {
  const { width: w, height: h } = map;
  const free: number[] = [];
  for (let t = 0; t < w * h; t++) if (map.isLand(t)) free.push(t);
  const quota = s.land.map((v) => Math.ceil(v * free.length));
  const seen = new Uint8Array(w * h);
  const turf = s.land.map((): number[] => []);
  const homes = map.gangs.map(({ at: [x, y] }) => y * w + x);
  // A foe has to share a border with the player.
  if (s.foe !== undefined) homes[1] = homes[0] + 40;
  const queue = s.land.map((_, i) => [homes[i]]);
  const head = s.land.map(() => 0);
  let next = 0;
  for (;;) {
    let g = -1;
    turf.forEach((tiles, i) => {
      if (tiles.length >= quota[i]) return;
      if (g < 0 || tiles.length / quota[i] < turf[g].length / quota[g]) g = i;
    });
    if (g < 0) return turf;
    // Growth crosses water without holding it. A gang that is boxed in
    // carries on from any land that's left.
    if (head[g] >= queue[g].length) {
      while (next < free.length && seen[free[next]] === 1) next++;
      if (next === free.length) return turf;
      queue[g].push(free[next]);
    }
    const t = queue[g][head[g]++];
    if (seen[t] === 1) continue;
    seen[t] = 1;
    if (map.isLand(t)) turf[g].push(t);
    const x = t % w;
    if (x > 0) queue[g].push(t - 1);
    if (x < w - 1) queue[g].push(t + 1);
    if (t >= w) queue[g].push(t - w);
    if (t < w * (h - 1)) queue[g].push(t + w);
  }
}
