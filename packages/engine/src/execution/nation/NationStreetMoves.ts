import { TileRef } from "@openfront/engine-api/game/GameMap";
import {
  Difficulty,
  PlayerType,
  Structures,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import { StreetMove } from "@openfront/engine-api/Schemas";
import { PseudoRandom } from "@openfront/engine-lib/PseudoRandom";
import { Game, Player } from "../../game/Game";
import { StreetMoveExecution } from "../StreetMoveExecution";
import type { NationAttackBehavior } from "./NationAttackBehavior";
import type { NationNukeBehavior } from "./NationNukeBehavior";

/** One in this many attack rounds (a few seconds each) a nation considers a move. */
const ODDS: Record<Difficulty, number | null> = {
  [Difficulty.Easy]: null,
  [Difficulty.Medium]: 6,
  [Difficulty.Hard]: 4,
  [Difficulty.Impossible]: 2,
};
/** No moves against a player this many gangs are fighting already. */
const ENOUGH_ATTACKERS = 2;
/** Fewer neighbours than this aren't worth a gang war's price. */
const MIN_GANG_WAR_NEIGHBOURS = 2;
/** Sleepers go in with at least this share of the target's troops. */
const MIN_SLEEPER_RATIO = 0.1;

/**
 * Frontz: nations play street moves too, against whoever they would raid,
 * but don't pile on.
 */
export function maybeStreetMove(
  mg: Game,
  player: Player,
  random: PseudoRandom,
  nukes: NationNukeBehavior,
  attacks: NationAttackBehavior,
): void {
  const { streetMoves, difficulty } = mg.config().gameConfig();
  const odds = ODDS[difficulty];
  if (streetMoves !== true || odds === null || mg.isSpawnImmunityActive())
    return;
  if (!random.chance(odds)) return;
  const affords = (move: StreetMove) =>
    player.gold() >= mg.config().streetMoveCost(move, player.streetMovesUsed());
  if (!affords("sleepers") && !affords("gang_war")) return;

  const target = nukes.findBestNukeTarget();
  if (
    target === null ||
    target.type() === PlayerType.Bot ||
    !player.canAttackPlayer(target) ||
    !attacks.shouldAttack(target) ||
    attackersOf(target) >= ENOUGH_ATTACKERS
  ) {
    return;
  }
  const play = (move: StreetMove, tile: TileRef, troops: number) =>
    mg.addExecution(new StreetMoveExecution(player, move, tile, troops));

  if (affords("gang_war") && worthGangWar(player, target)) {
    play("gang_war", target.borderTiles().values().next().value!, 0);
    return;
  }
  const troops = attacks.strikeTroops(target);
  if (!affords("sleepers") || troops < target.troops() * MIN_SLEEPER_RATIO)
    return;
  // The building is the prize, and a lookout would keep it safe.
  const open = target
    .units(Structures.types)
    .filter(
      (u) =>
        !mg.hasUnitNearby(
          u.tile(),
          mg.config().defensePostRange(),
          UnitType.DefensePost,
          target.id(),
        ),
    );
  if (open.length > 0)
    play("sleepers", random.randElement(open).tile(), troops);
}

/** How many gangs are fighting a player now; tribes don't count. */
function attackersOf(target: Player): number {
  return new Set(
    target
      .incomingAttacks()
      .map((a) => a.attacker())
      .filter((p) => p.type() !== PlayerType.Bot),
  ).size;
}

/** Only on someone bigger, with enough neighbours to turn on them. */
function worthGangWar(player: Player, target: Player): boolean {
  if (target.numTilesOwned() <= player.numTilesOwned()) return false;
  const neighbours = target
    .nearby()
    .filter(
      (p) =>
        p.isPlayer() &&
        p !== player &&
        p.type() === PlayerType.Nation &&
        !p.isOnSameTeam(target) &&
        p.sharesBorderWith(target),
    );
  return neighbours.length >= MIN_GANG_WAR_NEIGHBOURS;
}
