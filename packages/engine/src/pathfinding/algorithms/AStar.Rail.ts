import { GameMap } from "@openfront/engine-api/game/GameMap";
import { ROAD_MAGNITUDE } from "@openfront/engine-lib/mapgen/TerrainBytes";
import { DebugSpan } from "../../utilities/DebugSpan";
import { PathFinder } from "../types";
import { AStar, AStarAdapter } from "./AStar";

/**
 * Tiles one search may visit. A route within railroadMaxSize takes fewer; past
 * that the search would only wander the map for a road too long to use.
 */
const MAX_TILES = 200_000;

export class AStarRail implements PathFinder<number> {
  private readonly aStar: AStar;
  private readonly components: RailComponents;

  constructor(gameMap: GameMap) {
    const adapter = new RailAdapter(gameMap);
    this.aStar = new AStar({ adapter, maxIterations: MAX_TILES });
    this.components = new RailComponents(gameMap);
  }

  findPath(from: number | number[], to: number): number[] | null {
    // A search with no path explores everything the start reaches before it
    // fails: a few milliseconds each on a large map, and a scenario's first
    // tick connects thousands of stations, many across straits.
    if (!this.components.mayConnect(from, to)) return null;
    return DebugSpan.wrap("AStar.Rail:findPath", () =>
      this.aStar.findPath(from, to),
    );
  }
}

const UNLABELED = -2;
const IMPASSABLE = -1;

/**
 * Labels each stretch of land a van can drive around on, so a search that can't
 * succeed (across a river with no bridge) is answered without running it.
 * Impassable tiles and water get no label: a search never steps out of
 * impassable ground or into water. Relabels after any terrain write.
 */
export class RailComponents {
  private labels: Int32Array | null = null;
  private version = -1;

  constructor(private readonly gameMap: GameMap) {}

  /** False only when the search would find no path. */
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
      this.labels = DebugSpan.wrap("AStar.Rail:components", () =>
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

// Exported for tests only
export class RailAdapter implements AStarAdapter {
  private readonly gameMap: GameMap;
  private readonly width: number;
  private readonly height: number;
  private readonly _numNodes: number;
  // Trains are vans: a tile off the road costs as much as a long way round on
  // one, so they leave it only to reach a building or cross a gap.
  private readonly offRoadPenalty = 11;
  // Never more than the true cost, or the search would cut corners off-road.
  private readonly heuristicWeight = 1;
  private readonly directionChangePenalty = 1;

  constructor(gameMap: GameMap) {
    this.gameMap = gameMap;
    this.width = gameMap.width();
    this.height = gameMap.height();
    this._numNodes = this.width * this.height;
  }

  numNodes(): number {
    return this._numNodes;
  }

  maxNeighbors(): number {
    return 4;
  }

  maxPriority(): number {
    const maxCost = 1 + this.offRoadPenalty + this.directionChangePenalty;
    return this.heuristicWeight * (this.width + this.height) * maxCost;
  }

  neighbors(node: number, buffer: Int32Array): number {
    // Impassable ground may be reached, never left.
    if (this.gameMap.isImpassable(node)) return 0;
    let count = 0;
    const x = node % this.width;
    const add = (n: number) => {
      // Vans cross water on bridges, which are land.
      if (!this.gameMap.isWater(n)) buffer[count++] = n;
    };
    if (node >= this.width) add(node - this.width);
    if (node < this._numNodes - this.width) add(node + this.width);
    if (x !== 0) add(node - 1);
    if (x !== this.width - 1) add(node + 1);
    return count;
  }

  cost(from: number, to: number, prev?: number): number {
    let c = 1;
    if (this.gameMap.magnitude(to) !== ROAD_MAGNITUDE) c += this.offRoadPenalty;

    if (prev !== undefined) {
      const d1 = from - prev;
      const d2 = to - from;
      if (d1 !== d2) {
        c += this.directionChangePenalty;
      }
    }

    return c;
  }

  heuristic(node: number, goal: number): number {
    const nx = node % this.width;
    const ny = (node / this.width) | 0;
    const gx = goal % this.width;
    const gy = (goal / this.width) | 0;
    return this.heuristicWeight * (Math.abs(nx - gx) + Math.abs(ny - gy));
  }
}
