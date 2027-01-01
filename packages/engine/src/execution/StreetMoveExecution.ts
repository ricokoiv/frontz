import { GameMap, TileRef } from "@openfront/engine-api/game/GameMap";
import {
  MessageType,
  Tick,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import {
  STREET_MOVE_MESSAGE,
  StreetMove,
  StreetMoveNews,
  StreetMoves,
} from "@openfront/engine-api/Schemas";
import { sewer } from "@openfront/engine-lib/game/Sewers";
import { PseudoRandom } from "@openfront/engine-lib/PseudoRandom";
import {
  zInt,
  zNum,
  zPlayerRef,
} from "@openfront/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player } from "../game/Game";
import { RailComponents } from "../pathfinding/algorithms/Rail";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { AttackExecution } from "./AttackExecution";

/** Which land hangs together, for each map. Only a cache: it follows from the map. */
const lands = new WeakMap<GameMap, RailComponents>();

/**
 * When each player last had a way looked for. Not in saves: it only matters
 * within one tick, and a save is made between two.
 */
const looked = new WeakMap<Player, Tick>();

/** Whether a visit could get to a tile if nothing were in its way. */
export function inReach(mg: Game, player: Player, tile: TileRef): boolean {
  const range = mg.config().visitRange();
  for (const t of player.borderTiles())
    if (mg.manhattanDist(t, tile) <= range) return true;
  return false;
}

/** How far, per axis, the middle of the rival's warning is from the spot. */
const WARNING_OFF = 28;

/**
 * Frontz's own move, for games with gameConfig.streetMoves: a surprise visit.
 * The player's crew goes from their nearest block through the sewers, which
 * run under land and bridges but not under water, and comes up at a spot in a
 * rival's turf. It costs gold, more with every use, and takes
 * longer the further it is, up to Config.visitRange. Meanwhile the rival knows
 * roughly where.
 * The crew takes the blocks and buildings around the spot at once, except near
 * a lookout (DefensePost): there it starts from a single tile. The pocket
 * stands surrounded until a rival takes its middle (Player.sleeperCells).
 */
export class StreetMoveExecution implements Execution {
  private mg: Game;
  /** When the crew comes up, or null when it isn't on its way. */
  private arrives: Tick | null = null;

  constructor(
    private player: Player,
    private move: StreetMove,
    private tile: TileRef,
    private troops: number,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    if (mg.config().gameConfig().streetMoves !== true) {
      console.warn(`street_move intent in a game without streetMoves`);
      return;
    }
    if (mg.config().gameConfig().disabledStreetMoves?.includes(this.move))
      return;
    if (!this.player.isAlive() || !mg.isValidRef(this.tile)) return;
    const target = this.host();
    if (target === null) return;
    const cost = mg
      .config()
      .streetMoveCost(this.move, this.player.streetMovesUsed());
    if (this.player.gold() < cost) return;
    if (Math.min(this.troops, this.player.troops()) < 1) return;
    // A refused visit is free, so it has to be cheap: anyone can send any number.
    const map = mg.map();
    if (!lands.has(map)) lands.set(map, new RailComponents(map));
    if (!lands.get(map)!.mayConnect([...this.player.borderTiles()], this.tile))
      return;
    if (!inReach(mg, this.player, this.tile)) return;
    // One that turns out too far is free as well, so only one a tick.
    if (looked.get(this.player) === ticks) return;
    looked.set(this.player, ticks);
    const way = sewer(
      mg,
      this.tile,
      (t) => mg.owner(t) === this.player,
      mg.config().visitRange(),
    );
    if (way === null) return;
    this.troops = this.player.removeTroops(
      Math.min(this.troops, this.player.troops()),
    );
    this.player.removeGold(cost);
    this.player.recordStreetMove(this.move);

    const time = mg.config().visitTicks(way.length - 1);
    this.arrives = ticks + time;
    this.tell(this.player, {
      stage: "left",
      name: target.displayName(),
      from: way[0],
      tile: this.tile,
      troops: this.troops,
      ticks: time,
    });
    const random = new PseudoRandom(ticks + this.player.smallID());
    const off = () => random.nextInt(-WARNING_OFF, WARNING_OFF + 1);
    this.tell(target, {
      stage: "coming",
      x: mg.x(this.tile) + off(),
      y: mg.y(this.tile) + off(),
      ticks: time,
    });
  }

  tick(ticks: number): void {
    if (this.arrives === null || ticks < this.arrives) return;
    this.arrives = null;
    if (!this.player.isAlive()) return;
    // The block may have changed hands meanwhile: whoever holds it now gets the visit.
    const target = this.host();
    if (target === null) {
      this.player.addTroops(this.troops);
      this.tell(this.player, { stage: "back" });
      return;
    }
    this.surface(target);
  }

  /** Whoever holds the spot, if the player can fight them. */
  private host(): Player | null {
    const o = this.mg.owner(this.tile);
    return o.isPlayer() && o !== this.player && this.player.canAttackPlayer(o)
      ? o
      : null;
  }

  private surface(target: Player) {
    const mg = this.mg;
    const spot = this.tile;
    const seen = mg.hasUnitNearby(
      spot,
      mg.config().defensePostRange(),
      UnitType.DefensePost,
      target.id(),
    );
    const pocket = mg.config().visitPocket(target.numTilesOwned());
    // At least one tile, like a boat landing.
    const taken = seen
      ? [spot]
      : [...mg.circleSearch(spot, pocket, (t) => mg.owner(t) === target)];
    // The attack spreads from its start's neighbours, so it starts at the edge.
    for (const t of taken) this.player.conquer(t);
    this.player.addSleeperCell(spot);
    const edge = taken.find((t) =>
      mg.neighbors(t).some((n) => mg.owner(n) === target),
    );
    mg.addExecution(
      new AttackExecution(
        this.troops,
        this.player,
        target.id(),
        edge ?? spot,
        false,
      ),
    );
    this.tell(this.player, {
      stage: "out",
      name: target.displayName(),
      tile: spot,
    });
    this.tell(target, {
      stage: "in",
      name: this.player.displayName(),
      tile: spot,
      seen: Number(seen),
    });
  }

  /** Frontz's client reads the params and writes its own line (Match.news). */
  private tell(who: Player, news: StreetMoveNews) {
    this.mg.displayMessage(
      STREET_MOVE_MESSAGE,
      MessageType.ATTACK_REQUEST,
      who.id(),
      undefined,
      news,
    );
  }

  owner(): Player {
    return this.player;
  }

  /** Who is about to get this visit, while the crew is on its way. */
  visiting(): Player | null {
    return this.arrives === null ? null : this.host();
  }

  isActive(): boolean {
    return this.arrives !== null;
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
      arrives: this.arrives,
    });
  }

  restoreSnapshot(s: StreetMoveState, r: SnapshotReader): void {
    this.mg = r.game;
    this.player = r.player(s.player);
    this.move = s.move;
    this.tile = s.tile;
    this.troops = s.troops;
    this.arrives = s.arrives;
  }
}

const StreetMoveStateSchema = z.object({
  player: zPlayerRef(),
  move: z.enum(StreetMoves),
  // Unvalidated until init() checks it.
  tile: zInt(),
  troops: zNum(),
  arrives: zInt().nullable(),
});
type StreetMoveState = z.infer<typeof StreetMoveStateSchema>;

export const StreetMoveExecutionSnapshot = execSnapshotType({
  name: "StreetMove",
  version: 2,
  migrations: {
    // v1 landed at once, so one in a save hadn't begun.
    1: (d) => ({ ...d, arrives: null }),
  },
  schema: StreetMoveStateSchema,
  cls: () => StreetMoveExecution,
});
