import type { TilesetData } from '@trs/shared';
import type { EngineUnit } from './types';

const NEIGHBORS: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];

class MinHeap {
  private items: number[] = [];
  private priorities: number[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: number, priority: number): void {
    this.items.push(item);
    this.priorities.push(priority);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.priorities[parent] <= this.priorities[i]) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  pop(): number | undefined {
    if (this.items.length === 0) return undefined;
    const top = this.items[0];
    const lastItem = this.items.pop()!;
    const lastPriority = this.priorities.pop()!;
    if (this.items.length > 0) {
      this.items[0] = lastItem;
      this.priorities[0] = lastPriority;
      let i = 0;
      for (;;) {
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        if (left < this.items.length && this.priorities[left] < this.priorities[smallest]) smallest = left;
        if (right < this.items.length && this.priorities[right] < this.priorities[smallest]) smallest = right;
        if (smallest === i) break;
        this.swap(i, smallest);
        i = smallest;
      }
    }
    return top;
  }

  private swap(a: number, b: number): void {
    [this.items[a], this.items[b]] = [this.items[b], this.items[a]];
    [this.priorities[a], this.priorities[b]] = [this.priorities[b], this.priorities[a]];
  }
}

export interface MovementContext {
  width: number;
  height: number;
  tiles: Uint8Array;
  units: EngineUnit[];
  tileset: TilesetData;
  isFlying: boolean;
  isFloating: boolean;
  /** Crystall: cannot enter mountains (original unitType==11 rule). */
  isSpecial: boolean;
  /** Occupant lookup ignoring a unit id (usually the mover). */
  unitAt(x: number, y: number, exceptId?: number): EngineUnit | null;
  getTileType(tile: number): number;
}

export function effectiveMoveRange(unit: EngineUnit, baseRange: number, units: EngineUnit[], hasAbility: (type: number, bit: number) => boolean): number {
  let moveRange = baseRange;
  if (unit.poisonTurns > 0) moveRange = Math.max(1, moveRange - 1);
  for (const other of units) {
    if (other.faction === unit.faction || !hasAbility(other.type, 17)) continue;
    if (Math.abs(other.x - unit.x) + Math.abs(other.y - unit.y) <= 1) {
      moveRange = Math.max(1, moveRange - 2);
      break;
    }
  }
  return moveRange;
}

/**
 * Terrain step cost, faithful to the original getRequiredSteps:
 * - flying (wyvern): every tile costs 1 (flies over water, mountains, units)
 * - crystall: mountains impassable
 * - floating (wisp, crystall): water costs 1
 * - everyone else: plain terrain cost — water/mountain cost 3 and are
 *   passable (units wade through water), roads/bridges cost 1
 */
export function getMoveCost(ctx: MovementContext, tile: number): number {
  const terrainType = ctx.getTileType(tile);
  if (ctx.isFlying) return 1;
  const steps = Math.max(1, ctx.tileset.types[terrainType]?.stepsRequired ?? 1);
  if (ctx.isSpecial && terrainType === 4) return Number.POSITIVE_INFINITY;
  if (ctx.isFloating && terrainType === 5) return 1;
  return steps;
}

export interface DijkstraResult {
  cost: number[][];
  reachable: boolean[][];
  parent: Array<number | undefined>;
}

export function runDijkstra(ctx: MovementContext, unit: EngineUnit, moveRange: number): DijkstraResult {
  const { width, height } = ctx;
  const cost: number[][] = Array.from({ length: width }, () => Array.from({ length: height }, () => Number.POSITIVE_INFINITY));
  const reachable: boolean[][] = Array.from({ length: width }, () => Array.from({ length: height }, () => false));
  const parent: Array<number | undefined> = new Array(width * height).fill(undefined);
  const heap = new MinHeap();
  const startIndex = unit.y * width + unit.x;
  cost[unit.x][unit.y] = 0;
  heap.push(startIndex, 0);

  while (heap.size > 0) {
    const current = heap.pop()!;
    const cx = current % width;
    const cy = Math.floor(current / width);
    const currentCost = cost[cx][cy];
    if (!Number.isFinite(currentCost)) continue;
    reachable[cx][cy] = true;

    for (const [dx, dy] of NEIGHBORS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const occupant = ctx.unitAt(nx, ny, unit.id);
      if (occupant) {
        // Allies are passable but cannot host the destination; enemies block
        // ground units, while flying and floating units pass over them.
        if (occupant.faction !== unit.faction && !ctx.isFlying && !ctx.isFloating) continue;
      }
      const step = getMoveCost(ctx, ctx.tiles[ny * width + nx]);
      if (!Number.isFinite(step)) continue;
      const spent = currentCost + step;
      if (spent > moveRange || spent >= cost[nx][ny]) continue;
      cost[nx][ny] = spent;
      parent[ny * width + nx] = current;
      heap.push(ny * width + nx, spent);
    }
  }

  reachable[unit.x][unit.y] = false;
  return { cost, reachable, parent };
}

export function reconstructPath(parent: Array<number | undefined>, width: number, fromIndex: number, toIndex: number): Array<{ x: number; y: number }> | null {
  const path: Array<{ x: number; y: number }> = [];
  let cursor = toIndex;
  let guard = 0;
  const limit = parent.length + 1;
  while (cursor !== undefined && guard < limit) {
    path.unshift({ x: cursor % width, y: Math.floor(cursor / width) });
    if (cursor === fromIndex) break;
    cursor = parent[cursor]!;
    guard += 1;
  }
  if (cursor === undefined && path[0] && (path[0].y * width + path[0].x) !== fromIndex) return null;
  return path.length > 1 ? path : null;
}
