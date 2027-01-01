import {
  Difficulty,
  PlayerType,
  Structures,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import { PseudoRandom } from "@openfront/engine-lib/PseudoRandom";
import { Game, Player } from "../../game/Game";
import { inReach, StreetMoveExecution } from "../StreetMoveExecution";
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
/** The crew goes in with at least this share of the target's troops. */
const MIN_VISIT_RATIO = 0.1;

/**
 * Frontz: nations pay surprise visits too, to whoever they would raid,
 * but don't pile on.
 */
export function maybeStreetMove(
  mg: Game,
  player: Player,
  random: PseudoRandom,
  nukes: NationNukeBehavior,
  attacks: NationAttackBehavior,
): void {
  const { streetMoves, disabledStreetMoves, difficulty } = mg
    .config()
    .gameConfig();
  const odds = ODDS[difficulty];
  if (streetMoves !== true || odds === null || mg.isSpawnImmunityActive())
    return;
  if (disabledStreetMoves?.includes("sleepers")) return;
  if (!random.chance(odds)) return;
  if (
    player.gold() <
    mg.config().streetMoveCost("sleepers", player.streetMovesUsed())
  )
    return;

  const target = nukes.findBestNukeTarget();
  if (
    target === null ||
    target.type() === PlayerType.Bot ||
    !player.canAttackPlayer(target) ||
    !attacks.shouldAttack(target) ||
    attackersOf(mg, target) >= ENOUGH_ATTACKERS
  ) {
    return;
  }
  const troops = attacks.strikeTroops(target);
  if (troops < target.troops() * MIN_VISIT_RATIO) return;
  // The building is the prize, and a lookout would keep it safe.
  const open = target
    .units(Structures.types)
    .filter(
      (u) =>
        inReach(mg, player, u.tile()) &&
        !mg.hasUnitNearby(
          u.tile(),
          mg.config().defensePostRange(),
          UnitType.DefensePost,
          target.id(),
        ),
    );
  if (open.length > 0)
    mg.addExecution(
      new StreetMoveExecution(
        player,
        "sleepers",
        random.randElement(open).tile(),
        troops,
      ),
    );
}

/** How many gangs are fighting a player now, or on their way through the sewers; tribes don't count. */
function attackersOf(mg: Game, target: Player): number {
  const gangs = target.incomingAttacks().map((a) => a.attacker());
  for (const e of mg.executions())
    if (e instanceof StreetMoveExecution && e.visiting() === target)
      gangs.push(e.owner());
  return new Set(gangs.filter((p) => p.type() !== PlayerType.Bot)).size;
}
