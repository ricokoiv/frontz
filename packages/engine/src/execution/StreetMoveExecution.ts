import { TileRef } from "@openfront/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import {
  STREET_MOVE_MESSAGE,
  StreetMove,
  StreetMoves,
} from "@openfront/engine-api/Schemas";
import { PseudoRandom } from "@openfront/engine-lib/PseudoRandom";
import {
  zNum,
  zPlayerRef,
  zTile,
} from "@openfront/engine-lib/snapshot/SnapshotType";
import { assertNever } from "@openfront/engine-lib/Util";
import { z } from "zod";
import { Execution, Game, Player } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { AttackExecution } from "./AttackExecution";

export const SLEEPER_POCKETS = 3;
/** Pockets keep at least this far apart, and never overlap. */
const SLEEPER_GAP = 12;
const SLEEPER_AIM_ATTEMPTS = 60;
/** Share of its troops, in percent, each neighbour throws into a gang war. */
export const GANG_WAR_PERCENT = 30;

/**
 * Frontz's own moves, for games with gameConfig.streetMoves. Both cost gold,
 * more with every use, and are aimed at a rival by any tile they hold:
 * - sleepers: the player's troops surface in pockets inside the rival's land.
 *   Each takes the blocks and buildings around it at once, except near a
 *   lookout (DefensePost): there it starts from a single tile. A pocket stands
 *   surrounded until a rival takes its middle (Player.sleeperCells).
 * - gang_war: every nation next door drops its truce with the rival and attacks.
 *   The rival's own AI answers; an equal attack back would only cancel out.
 */
export class StreetMoveExecution implements Execution {
  constructor(
    private player: Player,
    private move: StreetMove,
    private tile: TileRef,
    private troops: number,
  ) {}

  // Lands in init, like CrowdControlExecution: nothing is left to tick.
  init(mg: Game, ticks: number): void {
    if (mg.config().gameConfig().streetMoves !== true) {
      console.warn(`street_move intent in a game without streetMoves`);
      return;
    }
    if (!this.player.isAlive() || !mg.isValidRef(this.tile)) return;
    const target = mg.owner(this.tile);
    if (
      !target.isPlayer() ||
      target === this.player ||
      !this.player.canAttackPlayer(target)
    ) {
      return;
    }
    const cost = mg
      .config()
      .streetMoveCost(this.move, this.player.streetMovesUsed());
    if (this.player.gold() < cost) return;
    switch (this.move) {
      case "sleepers":
        if (!this.sleepers(mg, ticks, target)) return;
        break;
      case "gang_war":
        if (!this.gangWar(mg, target)) return;
        break;
      default:
        assertNever(this.move);
    }
    this.player.removeGold(cost);
    this.player.recordStreetMove(this.move);
    // Frontz's client reads the params and writes its own line (Match.hits).
    mg.displayMessage(
      STREET_MOVE_MESSAGE,
      MessageType.ATTACK_REQUEST,
      target.id(),
      undefined,
      { move: this.move, by: this.player.displayName(), tile: this.tile },
    );
  }

  private sleepers(mg: Game, ticks: number, target: Player): boolean {
    const troops = this.player.removeTroops(
      Math.min(this.troops, this.player.troops()),
    );
    if (troops < SLEEPER_POCKETS) {
      this.player.addTroops(troops);
      return false;
    }
    const random = new PseudoRandom(ticks + this.player.smallID());
    const spread = mg.config().sleeperSpread();
    const pocket = mg.config().sleeperPocket(target.numTilesOwned());
    const gap = Math.max(SLEEPER_GAP, 2 * pocket + 2);
    const spots = [this.tile];
    const x = mg.x(this.tile);
    const y = mg.y(this.tile);
    for (
      let i = 0;
      i < SLEEPER_AIM_ATTEMPTS && spots.length < SLEEPER_POCKETS;
      i++
    ) {
      const px = x + random.nextInt(-spread, spread + 1);
      const py = y + random.nextInt(-spread, spread + 1);
      if (!mg.isValidCoord(px, py)) continue;
      const spot = mg.ref(px, py);
      if (mg.owner(spot) !== target) continue;
      if (spots.some((s) => mg.manhattanDist(s, spot) < gap)) continue;
      spots.push(spot);
    }
    for (const spot of spots) {
      const watched = mg.hasUnitNearby(
        spot,
        mg.config().defensePostRange(),
        UnitType.DefensePost,
        target.id(),
      );
      // At least one tile, like a boat landing.
      const taken = watched
        ? [spot]
        : [...mg.circleSearch(spot, pocket, (t) => mg.owner(t) === target)];
      for (const t of taken) this.player.conquer(t);
      this.player.addSleeperCell(spot);
      // The attack spreads from its start's neighbours, so it starts at the edge.
      const edge = taken.find((t) =>
        mg.neighbors(t).some((n) => mg.owner(n) === target),
      );
      mg.addExecution(
        new AttackExecution(
          troops / spots.length,
          this.player,
          target.id(),
          edge ?? spot,
          false,
        ),
      );
    }
    return true;
  }

  private gangWar(mg: Game, target: Player): boolean {
    const rivals = target
      .nearby()
      .filter(
        (p): p is Player =>
          p.isPlayer() &&
          p !== this.player &&
          p.type() === PlayerType.Nation &&
          !p.isOnSameTeam(target) &&
          p.sharesBorderWith(target),
      );
    if (rivals.length === 0) return false;
    for (const rival of rivals) {
      const truce = rival.allianceWith(target);
      if (truce !== null) rival.breakAlliance(truce);
      rival.updateRelation(target, -100);
      target.updateRelation(rival, -100);
      mg.addExecution(
        new AttackExecution(
          (rival.troops() * GANG_WAR_PERCENT) / 100,
          rival,
          target.id(),
        ),
      );
    }
    return true;
  }

  tick(ticks: number): void {}

  isActive(): boolean {
    return false;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return StreetMoveExecutionSnapshot.write({
      player: w.player(this.player),
      move: this.move,
      tile: this.tile,
      troops: this.troops,
    });
  }

  restoreSnapshot(s: StreetMoveState, r: SnapshotReader): void {
    this.player = r.player(s.player);
    this.move = s.move;
    this.tile = s.tile;
    this.troops = s.troops;
  }
}

const StreetMoveStateSchema = z.object({
  player: zPlayerRef(),
  move: z.enum(StreetMoves),
  tile: zTile(),
  troops: zNum(),
});
type StreetMoveState = z.infer<typeof StreetMoveStateSchema>;

export const StreetMoveExecutionSnapshot = execSnapshotType({
  name: "StreetMove",
  version: 1,
  schema: StreetMoveStateSchema,
  cls: () => StreetMoveExecution,
});
