/** Where a police raid would be called off, by the rules of SAMLauncherExecution. */
import type { GameMap, TileRef } from "@openfront/engine-api/game/GameMap";
import type { UnitType } from "@openfront/engine-api/game/GameTypes";
import type { Config } from "@openfront/engine-lib/configuration/Config";
import { ParabolaUniversalPathFinder } from "@openfront/engine/pathfinding/PathFinder.Parabola";

export interface Lawyer {
  tile(): TileRef;
  level(): number;
  isUnderConstruction(): boolean;
  isInCooldown(): boolean;
  missileTimerQueue(): number[];
}

/**
 * The way a raid flies from an inside man to a tile, and the step at which one
 * of the lawyers gets it called off, or -1 when it lands.
 * That's a step short of where the lawyer aims, as its answer gets there early.
 * ponytail: now and then that's a step out. It also takes lawyers as they are
 * now, so one that opens or levels up while the raid is in the air is missed.
 */
export function flight(
  map: GameMap,
  cfg: Config,
  lawyers: readonly Lawyer[],
  from: { tile: TileRef; lastDeparture: number },
  to: TileRef,
  type: UnitType.AtomBomb | UnitType.HydrogenBomb,
  now: number,
): { way: TileRef[]; stop: number } {
  const way =
    new ParabolaUniversalPathFinder(map, {
      increment: cfg.nukeSpeed(type),
      distanceBasedHeight: false,
    }).findPath(from.tile, to) ?? [];
  const last = way.length - 2;
  const wait = Math.max(0, from.lastDeparture - now);
  const seen = cfg.defaultNukeTargetableRange() ** 2;
  let stop = -1;
  for (const l of lawyers) {
    if (l.isUnderConstruction()) continue;
    const at = l.tile();
    const range = cfg.samRange(l.level()) ** 2;
    const ready = l.isInCooldown()
      ? l.missileTimerQueue()[0] + cfg.SAMCooldown() - now
      : 0;
    const inTime = (i: number) =>
      i + wait - ready >=
      Math.ceil(map.manhattanDist(at, way[i]) / cfg.defaultSamMissileSpeed());
    for (let i = 0; i <= last && (stop === -1 || i < stop); i++) {
      const t = way[i];
      // Too high up in the middle of a long way.
      const low =
        map.euclideanDistSquared(t, to) < seen ||
        map.euclideanDistSquared(t, from.tile) < seen;
      const over = low && map.euclideanDistSquared(at, t) <= range;
      // Or right above its target.
      const lands = i === last && map.euclideanDistSquared(at, to) <= range;
      if ((over || lands) && inTime(i)) stop = i;
    }
  }
  return { way, stop: stop > 0 ? stop - 1 : stop };
}
