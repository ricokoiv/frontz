import { GameMap } from "@openfront/engine-api/game/GameMap";
import { DebugSpan } from "../../utilities/DebugSpan";
import { PathFinder } from "../types";

/**
 * The line vans take between two buildings: straight, whatever is in between.
 * It only has to start and end on the same land, bridges included.
 */
export class StraightRail implements PathFinder<number> {
  private readonly lands: RailComponents;

  constructor(private readonly map: GameMap) {
    this.lands = new RailComponents(map);
  }

  findPath(from: number | number[], to: number): number[] | null {
    const start = Array.isArray(from) ? from[0] : from;
    if (!this.lands.mayConnect(start, to)) return null;
    const { map } = this;
    let [x, y] = [map.x(start), map.y(start)];
    const dx = Math.abs(map.x(to) - x);
    const dy = Math.abs(map.y(to) - y);
    const sx = Math.sign(map.x(to) - x);
    const sy = Math.sign(map.y(to) - y);
    const tiles = [start];
    // One tile across or down at a time, whichever stays closer to the line.
    for (let i = 0, j = 0; i < dx || j < dy;) {
      if ((2 * i + 1) * dy < (2 * j + 1) * dx) {
        x += sx;
        i++;
      } else {
        y += sy;
        j++;
      }
      tiles.push(map.ref(x, y));
    }
    return tiles;
  }
}

const UNLABELED = -2;
const IMPASSABLE = -1;

/**
 * Labels each stretch of land that hangs together, to tell whether there is a
 * way between two tiles without water or impassable ground, which get no label.
 * Relabels after any terrain write.
 */
export class RailComponents {
  private labels: Int32Array | null = null;
  private version = -1;

  constructor(private readonly gameMap: GameMap) {}

  /** Whether there is a way over land; impassable ground may be its end. */
  mayConnect(from: number | number[], to: number): boolean {
    const labels = this.current();
    const goal = labels[to];
    if (goal === IMPASSABLE) return true;
    if (Array.isArray(from)) return from.some((f) => labels[f] === goal);
    return labels[from] === goal;
  }

  private current(): Int32Array {
    const version = this.gameMap.terrainVersion();
    if (this.labels === null || this.version !== version) {
      this.labels = DebugSpan.wrap("Rail:components", () =>
        this.label(this.labels),
      );
      this.version = version;
    }
    return this.labels;
  }

  private label(reuse: Int32Array | null): Int32Array {
    const map = this.gameMap;
    const width = map.width();
    const numTiles = width * map.height();
    const labels = reuse ?? new Int32Array(numTiles);
    for (let t = 0; t < numTiles; t++) {
      labels[t] =
        map.isImpassable(t) || map.isWater(t) ? IMPASSABLE : UNLABELED;
    }
    const queue = new Int32Array(numTiles);
    let label = 0;
    let tail = 0;
    const visit = (tile: number) => {
      if (labels[tile] !== UNLABELED) return;
      labels[tile] = label;
      queue[tail++] = tile;
    };
    for (let seed = 0; seed < numTiles; seed++) {
      if (labels[seed] !== UNLABELED) continue;
      label++;
      labels[seed] = label;
      queue[0] = seed;
      let head = 0;
      tail = 1;
      while (head < tail) {
        const tile = queue[head++];
        const x = tile % width;
        if (tile >= width) visit(tile - width);
        if (tile < numTiles - width) visit(tile + width);
        if (x !== 0) visit(tile - 1);
        if (x !== width - 1) visit(tile + 1);
      }
    }
    return labels;
  }
}
