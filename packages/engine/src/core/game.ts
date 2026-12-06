import { customCastleTile, customVillageTile, getBuildingOwner } from '@trs/shared';
import type { UnitData } from '@trs/shared';
import { effectiveMoveRange, getMoveCost, reconstructPath, runDijkstra, type MovementContext } from './movement';
import { Rng } from './rng';
import {
  DEFAULT_RULES,
  type EngineDeps,
  type EngineOptions,
  type EngineResult,
  type EngineSetup,
  type EngineUnit,
  type GameEvent,
  type GameRules,
  type Grave,
  type PlayerSetup,
  type PublicState,
  type ReachableResult,
} from './types';

export const UNIT_TYPE = { SOLDIER: 0, ARCHER: 1, LIZARD: 2, WIZARD: 3, WISP: 4, SPIDER: 5, GOLEM: 6, CATAPULT: 7, WYVERN: 8, KING: 9, SKELETON: 10, CRYSTALL: 11 } as const;

/**
 * Original ability bits (Unit.java: HasProperty N sets bit N; the values
 * below are the bit indexes the original code checks via hasProperty(1<<N)).
 * The shipped .unit files only ever set 0-9; anything else is not in the game.
 */
export const ABILITY = {
  FLYING: 0,          // bit 0 (wyvern): every tile costs 1
  AMPHIBIAN: 1,       // bit 1 (lizard): water costs 1, +10 atk / +15 def on water
  CAPTURE_VILLAGE: 3, // bit 3 (soldier): captures villages & ruins
  KING: 4,            // bit 4 (king): captures castles
  RAISE: 5,           // bit 5 (wizard): raises a skeleton from an adjacent grave
  ARCHER_AIM: 6,      // bit 6 (archer): +15 offence against flying
  POISONOUS: 7,       // bit 7 (spider): poisons on hit (-10/-10 until poisoner's turn)
  HOLY: 8,            // bit 8 (wisp): +10 offence aura for allies within 2 on finish
  STATIONARY: 9,      // bit 9 (catapult): may not attack after moving
} as const;

const NEIGHBORS: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
/** Castle spawn ring: orthogonal cells first, then diagonals (deterministic). */
const ADJACENT_8: ReadonlyArray<readonly [number, number]> = [
  [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1],
];

export type { EngineUnit } from './types';

export class GameEngine {
  width: number;
  height: number;
  tiles: Uint8Array;
  units: EngineUnit[] = [];
  graves: Grave[] = [];
  gold: number[] = Array.from({ length: 6 }, () => 0);
  kingDeaths: number[] = Array.from({ length: 6 }, () => 0);
  kingKills: number[] = Array.from({ length: 6 }, () => 0);
  victory: import('./types').VictoryConfig;
  players: PlayerSetup[];
  turnOrder: number[];
  currentFaction: number;
  round = 1;
  status: 'running' | 'finished' = 'running';
  winnerTeam: number | null = null;
  winnerFactions: number[] = [];

  private readonly tileset: EngineOptions['tileset'];
  private readonly unitDataByType: Record<number, UnitData>;
  /** Resolved match rules (public: HUD and AI read the configured caps). */
  rules: GameRules;
  private readonly rng: Rng;
  private nextUnitId = 1;

  constructor(options: EngineOptions) {
    this.tileset = options.tileset;
    this.unitDataByType = options.unitDataByType;
    const setup = options.setup;
    this.rules = {
      money: setup.money ?? DEFAULT_RULES.money,
      maxUnits: setup.maxUnits ?? DEFAULT_RULES.maxUnits,
      graveTurns: setup.graveTurns ?? DEFAULT_RULES.graveTurns,
      maxGraves: setup.maxGraves ?? DEFAULT_RULES.maxGraves,
      maxUnitLevel: setup.maxUnitLevel ?? DEFAULT_RULES.maxUnitLevel,
      seed: setup.seed ?? 1,
    };
    this.rng = new Rng(this.rules.seed);
    this.victory = setup.victory ?? { mode: 'default', kills: 0 };

    this.players = setup.players.map((player) => ({ ...player }));
    const teams = new Set(this.players.map((player) => player.team));
    if (this.players.length < 2 || teams.size < 2) {
      throw new Error('Match requires at least 2 players on at least 2 teams');
    }
    this.turnOrder = this.players.map((player) => player.faction);

    const rawFactionMap = setup.rawFactionMap ?? [];
    const closedRawFactions = setup.closedRawFactions ?? [];
    this.width = options.map.width;
    this.height = options.map.height;
    this.tiles = new Uint8Array(options.map.tiles);

    // Raw faction scale is 1-based ("owner"): map units carry it directly and
    // building owners use the same numbers (getBuildingOwner: 0 = neutral).
    for (let i = 0; i < this.tiles.length; i += 1) {
      const tile = this.tiles[i];
      const owner = getBuildingOwner(tile);
      if (owner <= 0) continue;
      if (closedRawFactions.includes(owner)) {
        const type = this.getTileType(tile);
        this.tiles[i] = type === 9 ? 99 : type === 7 ? 37 : 36;
        continue;
      }
      const runtimeFaction = rawFactionMap[owner] ?? owner - 1;
      if (runtimeFaction !== owner - 1) {
        this.tiles[i] = this.setBuildingOwner(tile, runtimeFaction);
      }
    }

    for (const unit of options.map.units) {
      if (unit.faction >= 6 || closedRawFactions.includes(unit.faction)) continue;
      const faction = rawFactionMap[unit.faction] ?? unit.faction - 1;
      this.units.push(this.createUnit(unit.type, faction, unit.x, unit.y));
    }

    for (const player of this.players) {
      this.gold[player.faction] = this.rules.money;
    }
    this.currentFaction = this.turnOrder[0];
  }

  // ---------------------------------------------------------------- queries

  getState(): PublicState {
    return {
      width: this.width,
      height: this.height,
      tiles: new Uint8Array(this.tiles),
      units: this.units.map((unit) => ({ ...unit })),
      graves: this.graves.map((grave) => ({ ...grave })),
      gold: [...this.gold],
      kingDeaths: [...this.kingDeaths],
      kingKills: [...this.kingKills],
      victory: this.victory,
      players: this.players.map((player) => ({ ...player })),
      turnOrder: [...this.turnOrder],
      currentFaction: this.currentFaction,
      round: this.round,
      status: this.status,
      winnerTeam: this.winnerTeam,
      winnerFactions: [...this.winnerFactions],
      rngState: this.rng.getState(),
      nextUnitId: this.nextUnitId,
      rules: { ...this.rules },
    };
  }

  /**
   * Rebuild an engine from a snapshot (online mirror / DO restore).
   * The engine becomes read-write again: authoritative servers apply intents
   * and re-serialize, clients use it for queries and rendering.
   */
  static fromSnapshot(snapshot: PublicState, deps: EngineDeps): GameEngine {
    const engine = new GameEngine({
      map: { width: snapshot.width, height: snapshot.height, tiles: snapshot.tiles, units: [] },
      setup: {
        players: snapshot.players.length >= 2
          ? snapshot.players.map((player) => ({ ...player }))
          : [{ faction: 0, team: 1 }, { faction: 1, team: 2 }],
      },
      tileset: deps.tileset,
      unitDataByType: deps.unitDataByType,
    });
    engine.restoreSnapshot(snapshot);
    return engine;
  }

  restoreSnapshot(snapshot: PublicState): void {
    this.width = snapshot.width;
    this.height = snapshot.height;
    this.tiles = new Uint8Array(snapshot.tiles);
    // Configurable caps must survive save/load and online DO restores; older
    // snapshots have no `rules`, so keep the current (constructor) values.
    if (snapshot.rules) this.rules = { ...this.rules, ...snapshot.rules };
    this.units = snapshot.units.map((unit) => ({ ...unit }));
    this.graves = snapshot.graves.map((grave) => ({ ...grave }));
    this.gold = [...snapshot.gold];
    this.kingDeaths = [...snapshot.kingDeaths];
    this.kingKills = [...(snapshot.kingKills ?? Array.from({ length: 6 }, () => 0))];
    if (snapshot.victory) this.victory = snapshot.victory;
    this.players = snapshot.players.map((player) => ({ ...player }));
    this.turnOrder = [...snapshot.turnOrder];
    this.currentFaction = snapshot.currentFaction;
    this.round = snapshot.round;
    this.status = snapshot.status;
    this.winnerTeam = snapshot.winnerTeam;
    this.winnerFactions = [...snapshot.winnerFactions];
    this.nextUnitId = snapshot.nextUnitId;
    this.rng.setState(snapshot.rngState);
  }

  /** Full independent copy sharing only immutable rule data (deps). */
  clone(): GameEngine {
    return GameEngine.fromSnapshot(this.getState(), {
      tileset: this.tileset,
      unitDataByType: this.unitDataByType,
    });
  }

  getUnit(id: number): EngineUnit | null {
    return this.units.find((unit) => unit.id === id) ?? null;
  }

  unitAt(x: number, y: number, exceptId = -1): EngineUnit | null {
    for (let i = this.units.length - 1; i >= 0; i -= 1) {
      const unit = this.units[i];
      if (unit.id === exceptId) continue;
      if (unit.x === x && unit.y === y) return unit;
    }
    return null;
  }

  /**
   * Terrain type of a tile. Building types follow the original tileset:
   * 7 = town (heals anyone standing on it, not capturable, no income),
   * 8 = village/ruin (soldier-capturable, +30 income, catapult-siegeable),
   * 9 = castle (king-capturable, +50 income, buying).
   */
  getTileType(tile: number): number {
    if (tile === 99) return 9;
    if (tile >= 100 && tile < 112) return tile % 2 === 1 ? 9 : 8;
    if (tile === 36 || tile === 37) return 8;
    if (tile >= 120 && tile < 126) return 8;
    return this.tileset.tiles[tile]?.terrainType ?? 0;
  }

  setBuildingOwner(tile: number, faction: number): number {
    const type = this.getTileType(tile);
    if (type === 9) return customCastleTile(faction);
    if (type === 8) return customVillageTile(faction);
    return tile;
  }

  hasAbility(type: number, bit: number): boolean {
    return (this.unitDataByType[type]?.abilities ?? []).includes(bit);
  }

  getUnitData(type: number): UnitData | null {
    return this.unitDataByType[type] ?? null;
  }

  getTerrainDefence(tile: number): number {
    const terrainType = this.getTileType(tile);
    return this.tileset.types[terrainType]?.defenceBonus ?? 0;
  }

  computeReachable(unitId: number): ReachableResult {
    const unit = this.getUnit(unitId);
    if (!unit) return { reachable: [], cost: [] };
    const dijkstra = this.runUnitDijkstra(unit);
    return { reachable: dijkstra.reachable, cost: dijkstra.cost };
  }

  findPath(unitId: number, x: number, y: number): Array<{ x: number; y: number }> | null {
    const unit = this.getUnit(unitId);
    if (!unit) return null;
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return null;
    const dijkstra = this.runUnitDijkstra(unit);
    const cost = dijkstra.cost[x][y];
    if (!Number.isFinite(cost)) return null;
    if (x === unit.x && y === unit.y) return null;
    if (this.unitAt(x, y, unit.id)) return null;
    const from = unit.y * this.width + unit.x;
    const to = y * this.width + x;
    return reconstructPath(dijkstra.parent, this.width, from, to);
  }

  getAttackTargets(unitId: number, fromX?: number, fromY?: number): EngineUnit[] {
    const attacker = this.getUnit(unitId);
    if (!attacker) return [];
    // Catapult: move or attack, never both. Only enforced at the unit's real
    // position; a hypothetical (fromX, fromY) is a pre-move simulation.
    if (fromX === undefined && fromY === undefined && attacker.moved && this.hasAbility(attacker.type, ABILITY.STATIONARY)) return [];
    const data = this.getUnitData(attacker.type);
    const min = data?.minAttackRange ?? 1;
    const max = data?.maxAttackRange ?? 1;
    const ox = fromX ?? attacker.x;
    const oy = fromY ?? attacker.y;
    return this.units
      .filter((unit) => {
        if (unit.faction === attacker.faction) return false;
        const distance = Math.abs(ox - unit.x) + Math.abs(oy - unit.y);
        return distance >= min && distance <= max;
      })
      .sort((a, b) => {
        const da = Math.abs(ox - a.x) + Math.abs(oy - a.y);
        const db = Math.abs(ox - b.x) + Math.abs(oy - b.y);
        return da - db || a.id - b.id;
      });
  }

  computeAttackCells(unitId: number): boolean[][] {
    const unit = this.getUnit(unitId);
    const cells = Array.from({ length: this.width }, () => Array.from({ length: this.height }, () => false));
    if (!unit) return cells;
    const data = this.getUnitData(unit.type);
    const min = data?.minAttackRange ?? 1;
    const max = data?.maxAttackRange ?? 1;
    const isSiege = unit.type === UNIT_TYPE.CATAPULT;
    for (let x = 0; x < this.width; x += 1) {
      for (let y = 0; y < this.height; y += 1) {
        const distance = Math.abs(unit.x - x) + Math.abs(unit.y - y);
        if (distance < min || distance > max) continue;
        if (!isSiege) {
          cells[x][y] = true;
          continue;
        }
        // Catapults additionally target enemy villages/ruins (original
        // targets fraction-owned type 8 buildings only, never castles or
        // neutral ruins).
        const tile = this.tiles[y * this.width + x];
        const tileType = this.getTileType(tile);
        if (tileType === 8 && getBuildingOwner(tile) > 0 && getBuildingOwner(tile) !== unit.faction + 1) {
          cells[x][y] = true;
          continue;
        }
        cells[x][y] = this.units.some((other) => other.x === x && other.y === y && other.faction !== unit.faction);
      }
    }
    return cells;
  }

  getSiegeTargets(unitId: number): Array<{ x: number; y: number }> {
    const unit = this.getUnit(unitId);
    if (!unit || unit.type !== UNIT_TYPE.CATAPULT) return [];
    if (unit.moved && this.hasAbility(unit.type, ABILITY.STATIONARY)) return [];
    const data = this.getUnitData(unit.type);
    const min = data?.minAttackRange ?? 1;
    const max = data?.maxAttackRange ?? 1;
    const targets: Array<{ x: number; y: number }> = [];
    for (let x = 0; x < this.width; x += 1) {
      for (let y = 0; y < this.height; y += 1) {
        const distance = Math.abs(unit.x - x) + Math.abs(unit.y - y);
        if (distance < min || distance > max) continue;
        const tile = this.tiles[y * this.width + x];
        if (this.getTileType(tile) !== 8) continue;
        const owner = getBuildingOwner(tile);
        if (owner <= 0 || owner === unit.faction + 1) continue;
        targets.push({ x, y });
      }
    }
    return targets;
  }

  canSiegeTile(unitId: number, x: number, y: number): boolean {
    const unit = this.getUnit(unitId);
    if (!unit || unit.type !== UNIT_TYPE.CATAPULT) return false;
    if (unit.moved && this.hasAbility(unit.type, ABILITY.STATIONARY)) return false;
    const data = this.getUnitData(unit.type);
    const distance = Math.abs(unit.x - x) + Math.abs(unit.y - y);
    const min = data?.minAttackRange ?? 1;
    const max = data?.maxAttackRange ?? 1;
    if (distance < min || distance > max) return false;
    const tile = this.tiles[y * this.width + x] ?? 0;
    if (this.getTileType(tile) !== 8) return false;
    const owner = getBuildingOwner(tile);
    return owner > 0 && owner !== unit.faction + 1;
  }

  getUnitCost(type: number, faction = this.currentFaction): number {
    // Original: the king's price starts at the data cost (200) and grows by
    // 200 per death, capped at 1000 (MD.java:4298-4301).
    if (type === UNIT_TYPE.KING) {
      const base = this.getUnitData(type)?.cost ?? 200;
      return Math.min(1000, base + (this.kingDeaths[faction] ?? 0) * 200);
    }
    return this.getUnitData(type)?.cost ?? 0;
  }

  countUnits(faction: number): number {
    return this.units.filter((unit) => unit.faction === faction && unit.type !== UNIT_TYPE.SKELETON && unit.type !== UNIT_TYPE.CRYSTALL).length;
  }

  /** Whether the faction could still buy at least one unit (purchase UI/AI helper). */
  canBuyAny(faction: number): boolean {
    if (this.status !== 'running') return false;
    let castle: { x: number; y: number } | null = null;
    for (let y = 0; y < this.height && !castle; y += 1) {
      for (let x = 0; x < this.width && !castle; x += 1) {
        const tile = this.tiles[y * this.width + x];
        if (this.getTileType(tile) === 9 && getBuildingOwner(tile) === faction + 1) castle = { x, y };
      }
    }
    if (!castle) return false;
    const kingAlive = this.units.some((unit) => unit.faction === faction && unit.type === UNIT_TYPE.KING);
    for (let type = 0; type <= 9; type += 1) {
      const data = this.getUnitData(type);
      if (!data || data.cost <= 0) continue;
      if (type === UNIT_TYPE.KING && kingAlive) continue;
      if (type === UNIT_TYPE.KING && this.getUnitCost(type, faction) >= 1000) continue;
      if (type !== UNIT_TYPE.KING && this.countUnits(faction) >= this.rules.maxUnits) continue;
      if (this.gold[faction] < this.getUnitCost(type, faction)) continue;
      if (this.findBuyPlacement(type, castle.x, castle.y, faction)) return true;
    }
    return false;
  }

  getIncome(faction: number): number {
    // Original (MD.java:6412-6432): own village (type 8) +30, own castle
    // (type 9) +50; towns (type 7) and ruins give nothing.
    let income = 0;
    for (const tile of this.tiles) {
      if (getBuildingOwner(tile) !== faction + 1) continue;
      const type = this.getTileType(tile);
      if (type === 9) income += 50;
      else if (type === 8) income += 30;
    }
    return income;
  }

  hasLiveKing(faction: number): boolean {
    return this.units.some((unit) => unit.faction === faction && unit.type === UNIT_TYPE.KING);
  }

  hasOwnedCastle(faction: number): boolean {
    for (const tile of this.tiles) {
      if (getBuildingOwner(tile) === faction + 1 && this.getTileType(tile) === 9) return true;
    }
    return false;
  }

  isEliminated(faction: number): boolean {
    if (this.units.some((unit) => unit.faction === faction)) return false;
    return !this.hasOwnedCastle(faction);
  }

  isAliveForVictory(faction: number): boolean {
    return this.hasLiveKing(faction) || this.hasOwnedCastle(faction);
  }

  // ---------------------------------------------------------------- intents

  moveUnit(unitId: number, x: number, y: number): EngineResult {
    const unit = this.getUnit(unitId);
    if (!unit) return this.fail('unit not found');
    if (this.status === 'finished') return this.fail('match is finished');
    if (unit.faction !== this.currentFaction) return this.fail('not this player turn');
    if (unit.finished) return this.fail('unit already finished');
    if (unit.moved) return this.fail('unit already moved');
    const path = this.findPath(unitId, x, y);
    if (!path) return this.fail('destination unreachable');
    unit.preMoveX = unit.x;
    unit.preMoveY = unit.y;
    unit.x = x;
    unit.y = y;
    unit.moved = true;
    return { ok: true, events: [{ type: 'unitMoved', unitId, path }] };
  }

  /** Undo a move: returns the unit to its origin so it can act again. */
  cancelMove(unitId: number): EngineResult {
    const unit = this.getUnit(unitId);
    if (!unit) return this.fail('unit not found');
    if (this.status === 'finished') return this.fail('match is finished');
    if (unit.faction !== this.currentFaction) return this.fail('not this player turn');
    if (!unit.moved || unit.finished) return this.fail('nothing to cancel');
    if (unit.preMoveX === undefined || unit.preMoveY === undefined) return this.fail('no move to cancel');
    const from = { x: unit.x, y: unit.y };
    unit.x = unit.preMoveX;
    unit.y = unit.preMoveY;
    unit.moved = false;
    unit.preMoveX = undefined;
    unit.preMoveY = undefined;
    return { ok: true, events: [{ type: 'unitMoved', unitId, path: [{ x: from.x, y: from.y }, { x: unit.x, y: unit.y }] }] };
  }

  attack(attackerId: number, targetId: number): EngineResult {
    const events: GameEvent[] = [];
    const attacker = this.getUnit(attackerId);
    const target = this.getUnit(targetId);
    if (!attacker || !target) return this.fail('unit not found');
    if (this.status === 'finished') return this.fail('match is finished');
    if (attacker.faction !== this.currentFaction) return this.fail('not this player turn');
    if (attacker.finished) return this.fail('unit already finished');
    if (attacker.moved && this.hasAbility(attacker.type, ABILITY.STATIONARY)) return this.fail('cannot attack after moving');
    if (target.faction === attacker.faction) return this.fail('friendly unit');
    const data = this.getUnitData(attacker.type);
    const distance = Math.abs(attacker.x - target.x) + Math.abs(attacker.y - target.y);
    const min = data?.minAttackRange ?? 1;
    const max = data?.maxAttackRange ?? 1;
    if (distance < min || distance > max) return this.fail('target out of range');

    this.strike(attacker, target, events);

    const targetAlive = this.units.includes(target);
    const attackerAlive = this.units.includes(attacker);
    if (targetAlive && attackerAlive && this.canCounterAttack(target, attacker)) {
      this.strike(target, attacker, events);
    }

    if (this.units.includes(attacker)) {
      attacker.finished = true;
      this.onUnitFinished(attacker, events);
    }

    this.checkVictory(events);
    return { ok: true, events };
  }

  siege(unitId: number, x: number, y: number): EngineResult {
    const events: GameEvent[] = [];
    const unit = this.getUnit(unitId);
    if (!unit) return this.fail('unit not found');
    if (this.status === 'finished') return this.fail('match is finished');
    if (unit.faction !== this.currentFaction) return this.fail('not this player turn');
    if (unit.finished) return this.fail('unit already finished');
    if (unit.moved && this.hasAbility(unit.type, ABILITY.STATIONARY)) return this.fail('cannot attack after moving');
    if (!this.canSiegeTile(unitId, x, y)) return this.fail('cannot siege this tile');
    const index = y * this.width + x;
    const fromTile = this.tiles[index];
    this.tiles[index] = 36;
    unit.finished = true;
    events.push({ type: 'razed', x, y, fromTile, toTile: 36 });
    this.onUnitFinished(unit, events);
    this.checkVictory(events);
    return { ok: true, events };
  }

  buyUnit(type: number, castleX: number, castleY: number): EngineResult {
    const events: GameEvent[] = [];
    const faction = this.currentFaction;
    const data = this.getUnitData(type);
    if (!data || data.cost < 0 || type === UNIT_TYPE.SKELETON || type === UNIT_TYPE.CRYSTALL) return this.fail('unit not buyable');
    if (type === UNIT_TYPE.KING && this.units.some((unit) => unit.faction === faction && unit.type === type)) return this.fail('king already alive');
    const cost = this.getUnitCost(type);
    if (this.gold[faction] < cost) return this.fail('not enough gold');
    if (type !== UNIT_TYPE.KING && this.countUnits(faction) >= this.rules.maxUnits) return this.fail('unit cap reached');
    const tile = this.tiles[castleY * this.width + castleX] ?? 0;
    if (this.getTileType(tile) !== 9 || getBuildingOwner(tile) !== faction + 1) return this.fail('not an owned castle');
    const placement = this.findBuyPlacement(type, castleX, castleY, faction);
    if (!placement) return this.fail('no free tile around castle');

    this.gold[faction] -= cost;
    const unit = this.createUnit(type, faction, placement.x, placement.y);
    this.units.push(unit);
    events.push({ type: 'unitBought', unit: { ...unit }, cost, gold: this.gold[faction] });
    return { ok: true, events };
  }

  capture(unitId: number): EngineResult {
    const events: GameEvent[] = [];
    const unit = this.getUnit(unitId);
    if (!unit) return this.fail('unit not found');
    if (unit.faction !== this.currentFaction) return this.fail('not this player turn');
    if (unit.finished) return this.fail('unit already finished');
    const index = unit.y * this.width + unit.x;
    const tile = this.tiles[index];
    const type = this.getTileType(tile);
    // Original: castles (type 9) only by the king (bit 4); villages and
    // ruins (type 8) only by soldiers (bit 3) — the king cannot take villages.
    if (type === 9 && !this.hasAbility(unit.type, ABILITY.KING)) return this.fail('only a king can capture a castle');
    if (type === 8 && !this.hasAbility(unit.type, ABILITY.CAPTURE_VILLAGE)) return this.fail('unit cannot capture villages');
    if (type !== 9 && type !== 8) return this.fail('no capturable building here');
    if (getBuildingOwner(tile) === unit.faction + 1) return this.fail('already owned');

    const toTile = this.setBuildingOwner(tile, unit.faction);
    this.tiles[index] = toTile;
    unit.finished = true;
    events.push({ type: 'captured', x: unit.x, y: unit.y, fromTile: tile, toTile, faction: unit.faction, unitId: unit.id });
    this.onUnitFinished(unit, events);
    this.checkVictory(events);
    return { ok: true, events };
  }

  raiseSkeleton(unitId: number): EngineResult {
    const events: GameEvent[] = [];
    const unit = this.getUnit(unitId);
    if (!unit) return this.fail('unit not found');
    if (unit.faction !== this.currentFaction) return this.fail('not this player turn');
    if (unit.finished) return this.fail('unit already finished');
    if (!this.hasAbility(unit.type, ABILITY.RAISE)) return this.fail('unit cannot raise');
    const grave = this.graves.find((candidate) => Math.abs(candidate.x - unit.x) + Math.abs(candidate.y - unit.y) === 1);
    if (!grave) return this.fail('no adjacent grave');
    if (this.unitAt(grave.x, grave.y)) return this.fail('grave tile occupied');

    this.graves = this.graves.filter((candidate) => candidate !== grave);
    const skeleton = this.createUnit(UNIT_TYPE.SKELETON, unit.faction, grave.x, grave.y);
    skeleton.finished = true;
    skeleton.moved = true;
    this.units.push(skeleton);
    unit.finished = true;
    events.push({ type: 'graveRemoved', x: grave.x, y: grave.y });
    events.push({ type: 'raised', unit: { ...skeleton }, byUnitId: unit.id });
    this.onUnitFinished(unit, events);
    return { ok: true, events };
  }

  waitUnit(unitId: number): EngineResult {
    const events: GameEvent[] = [];
    const unit = this.getUnit(unitId);
    if (!unit) return this.fail('unit not found');
    if (unit.faction !== this.currentFaction) return this.fail('not this player turn');
    if (unit.finished) return this.fail('unit already finished');
    unit.finished = true;
    this.onUnitFinished(unit, events);
    return { ok: true, events };
  }

  endTurn(): EngineResult {
    const events: GameEvent[] = [];
    if (this.status === 'finished') return this.fail('match is finished');

    const decayed = this.graves
      .map((grave) => ({ ...grave, turnsLeft: grave.turnsLeft - 1 }))
      .filter((grave) => {
        if (grave.turnsLeft <= 0) {
          events.push({ type: 'graveRemoved', x: grave.x, y: grave.y });
          return false;
        }
        return true;
      });
    this.graves = decayed;

    const advanced = this.advancePlayer();
    if (!advanced) {
      this.finishMatch(events);
      return { ok: true, events };
    }

    this.applyTurnStartStatuses(this.currentFaction, events);
    const income = this.getIncome(this.currentFaction);
    if (income > 0) {
      this.gold[this.currentFaction] += income;
      events.push({ type: 'income', faction: this.currentFaction, amount: income, gold: this.gold[this.currentFaction] });
    }
    this.healUnitsOnBuildings(this.currentFaction, events);
    for (const unit of this.units) {
      if (unit.faction === this.currentFaction) {
        unit.finished = false;
        unit.moved = false;
      }
    }
    events.push({ type: 'turnStarted', faction: this.currentFaction, round: this.round });
    this.checkVictory(events);
    return { ok: true, events };
  }

  // ---------------------------------------------------------------- internals

  private fail(error: string): EngineResult {
    return { ok: false, error, events: [] };
  }

  private createUnit(type: number, faction: number, x: number, y: number): EngineUnit {
    const unit: EngineUnit = {
      id: this.nextUnitId,
      type,
      faction,
      x,
      y,
      hp: 100,
      maxHp: 100,
      level: 1,
      exp: 0,
      attackBonus: 0,
      defenceBonus: 0,
      poisonTurns: 0,
      buffTurns: 0,
      finished: false,
      moved: false,
    };
    this.nextUnitId += 1;
    return unit;
  }

  private movementContext(unit: EngineUnit): MovementContext {
    return {
      width: this.width,
      height: this.height,
      tiles: this.tiles,
      units: this.units,
      tileset: this.tileset,
      isFlying: this.hasAbility(unit.type, ABILITY.FLYING),
      isFloating: this.hasAbility(unit.type, ABILITY.AMPHIBIAN),
      isSpecial: unit.type === UNIT_TYPE.CRYSTALL,
      unitAt: (x, y, exceptId) => this.unitAt(x, y, exceptId),
      getTileType: (tile) => this.getTileType(tile),
    };
  }

  private runUnitDijkstra(unit: EngineUnit) {
    const ctx = this.movementContext(unit);
    const baseRange = this.getUnitData(unit.type)?.moveRange ?? 4;
    const moveRange = effectiveMoveRange(unit, baseRange);
    return runDijkstra(ctx, unit, moveRange);
  }

  /** Original Unit.canPerformCloseAttack: only adjacent melee (min range 1) counters. */
  private canCounterAttack(defender: EngineUnit, attacker: EngineUnit): boolean {
    const data = this.getUnitData(defender.type);
    if ((data?.minAttackRange ?? 1) !== 1) return false;
    return Math.abs(defender.x - attacker.x) + Math.abs(defender.y - attacker.y) === 1;
  }

  private tileAt(x: number, y: number): number {
    return this.tiles[y * this.width + x] ?? 0;
  }

  /**
   * Original combat (Unit.java attackUnit + bonus getters):
   * offence = random(offenceMin..offenceMax) + rankBonus*2 + bonuses
   * defence = baseDefence + rankBonus*2 + defenceBonus + terrainDefence
   * hit = max(0, (offence - defence) * attackerHealth / 100), capped at victim hp.
   * Experience is awarded per strike: victimQuality * hit.
   */
  private strike(attacker: EngineUnit, target: EngineUnit, events: GameEvent[]): void {
    const data = this.getUnitData(attacker.type);
    const targetData = this.getUnitData(target.type);
    if (!data || !targetData) return;
    const rankBonus = (attacker.level - 1) * 2;
    const roll = data.attackMin === data.attackMax
      ? data.attackMax
      : data.attackMin + this.rng.int(data.attackMax - data.attackMin + 1);
    let offence = roll + rankBonus + attacker.attackBonus;
    const targetTile = this.tileAt(target.x, target.y);
    const attackerTile = this.tileAt(attacker.x, attacker.y);
    const terrainDef = this.getTerrainDefence(targetTile);
    let defence = (targetData.defence ?? 0) + (target.level - 1) * 2 + target.defenceBonus + terrainDef;

    // Poison: -10 offence and -10 defence while active (Unit.updateEffects).
    if (attacker.poisonTurns > 0) offence -= 10;
    if (target.poisonTurns > 0) defence -= 10;

    // Archer (bit 6) gets +15 against flying (bit 0) victims.
    if (this.hasAbility(attacker.type, ABILITY.ARCHER_AIM) && this.hasAbility(target.type, ABILITY.FLYING)) {
      offence += 15;
    }
    // Wisp (type 4) gets +15 against skeletons (type 10) — hardcoded types.
    if (attacker.type === UNIT_TYPE.WISP && target.type === UNIT_TYPE.SKELETON) {
      offence += 15;
    }
    // Lizard (bit 1) attacks from water with +10 (Unit.java:197).
    if (this.hasAbility(attacker.type, ABILITY.AMPHIBIAN) && this.getTileType(attackerTile) === 5) {
      offence += 10;
    }
    // Lizard standing on water defends with +15 (Unit.java:220).
    if (this.hasAbility(target.type, ABILITY.AMPHIBIAN) && this.getTileType(targetTile) === 5) {
      defence += 15;
    }
    // Tile 34 is the original bonus tile: +25 offence attacking from it,
    // +15 defence standing on it (Unit.java:202/225).
    if (attackerTile === 34) offence += 25;
    if (targetTile === 34) defence += 15;

    let damage = Math.max(0, Math.floor(((offence - defence) * attacker.hp) / 100));
    if (damage > target.hp) damage = target.hp;
    target.hp -= damage;

    const poisoned = this.hasAbility(attacker.type, ABILITY.POISONOUS) && this.units.includes(target);
    if (poisoned) target.poisonTurns = 2;

    // Experience per strike: victim quality sum * damage dealt.
    this.addExperience(attacker, target, damage, events);

    const killed = target.hp <= 0;
    events.push({ type: 'strike', attackerId: attacker.id, defenderId: target.id, damage, dodged: false, defenderHp: Math.max(0, target.hp), killed, poisoned });
    if (killed) this.killUnit(target, events, attacker.faction);
  }

  private killUnit(unit: EngineUnit, events: GameEvent[], killerFaction?: number): void {
    const snapshot: EngineUnit = { ...unit };
    this.units = this.units.filter((candidate) => candidate.id !== unit.id);
    events.push({ type: 'unitDied', unit: snapshot });

    if (unit.type === UNIT_TYPE.KING) {
      this.kingDeaths[unit.faction] = (this.kingDeaths[unit.faction] ?? 0) + 1;
      if (killerFaction !== undefined && killerFaction !== unit.faction) {
        this.kingKills[killerFaction] = (this.kingKills[killerFaction] ?? 0) + 1;
      }
      events.push({ type: 'kingDied', faction: unit.faction, rebuyCost: this.getUnitCost(UNIT_TYPE.KING, unit.faction) });
      return;
    }

    // Original: skeletons (10) and crystals (11) leave no grave.
    if (unit.type !== UNIT_TYPE.SKELETON && unit.type !== UNIT_TYPE.CRYSTALL) {
      this.graves = this.graves.filter((grave) => !(grave.x === unit.x && grave.y === unit.y));
      if (this.graves.length >= this.rules.maxGraves) {
        const removed = this.graves.shift();
        if (removed) events.push({ type: 'graveRemoved', x: removed.x, y: removed.y });
      }
      this.graves.push({ x: unit.x, y: unit.y, turnsLeft: this.rules.graveTurns });
      events.push({ type: 'graveAdded', x: unit.x, y: unit.y, turnsLeft: this.rules.graveTurns });
    }

    // Dying on an owned ruin resets it to a neutral ruin.
    const index = unit.y * this.width + unit.x;
    const tile = this.tiles[index];
    if (tile >= 120 && tile < 126) {
      this.tiles[index] = 36;
      events.push({ type: 'razed', x: unit.x, y: unit.y, fromTile: tile, toTile: 36 });
    }
  }

  /** Original rank system: exp += victimQuality * damage; rankup threshold = ownQuality * 100 * 2/3; each rank: +2 offence, +2 defence. */
  private addExperience(unit: EngineUnit, victim: EngineUnit, damage: number, events: GameEvent[]): void {
    if (damage <= 0 || !this.units.includes(unit)) return;
    const victimData = this.getUnitData(victim.type);
    if (!victimData) return;
    const victimQuality = victimData.attackMin + victimData.attackMax + victimData.defence;
    unit.exp += Math.max(1, Math.round((victimQuality * damage) / 100));
    let threshold = this.nextRankExperience(unit);
    while (unit.exp >= threshold && unit.level < this.rules.maxUnitLevel) {
      unit.exp -= threshold;
      unit.level += 1;
      events.push({ type: 'levelUp', unitId: unit.id, level: unit.level });
      threshold = this.nextRankExperience(unit);
    }
  }

  private nextRankExperience(unit: EngineUnit): number {
    const data = this.getUnitData(unit.type);
    if (!data) return 100;
    const quality = data.attackMin + data.attackMax + data.defence;
    return Math.max(1, Math.round((quality * 100 * 2) / 3));
  }

  /** Original finishMove hook: the wisp (bit 8) blesses allies within manhattan 2 with +10 offence (Unit.java:860-869). */
  private onUnitFinished(unit: EngineUnit, events: GameEvent[]): void {
    if (!this.hasAbility(unit.type, ABILITY.HOLY)) return;
    const buffed: number[] = [];
    for (const ally of this.units) {
      if (ally.faction !== unit.faction || ally.id === unit.id) continue;
      if (Math.abs(ally.x - unit.x) + Math.abs(ally.y - unit.y) > 2) continue;
      ally.attackBonus = Math.max(ally.attackBonus, 10);
      ally.buffTurns = Math.max(ally.buffTurns, 1);
      buffed.push(ally.id);
    }
    if (buffed.length > 0) events.push({ type: 'holyBuffed', unitIds: buffed, byUnitId: unit.id });
  }

  private advancePlayer(): boolean {
    const startIndex = this.turnOrder.indexOf(this.currentFaction);
    for (let step = 1; step <= this.turnOrder.length; step += 1) {
      const nextIndex = (startIndex + step) % this.turnOrder.length;
      const faction = this.turnOrder[nextIndex];
      if (this.isEliminated(faction)) continue;
      if (nextIndex <= startIndex) this.round += 1;
      this.currentFaction = faction;
      return true;
    }
    return false;
  }

  private applyTurnStartStatuses(faction: number, events: GameEvent[]): void {
    // Original: poison deals no health damage — it only weakens (-10/-10,
    // applied in strike) and expires; the holy buff (+10 offence) expires at
    // the unit's own next turn start.
    for (const unit of [...this.units]) {
      if (unit.faction !== faction) continue;
      if (unit.poisonTurns > 0) {
        unit.poisonTurns -= 1;
        events.push({ type: 'poisonTicked', unitId: unit.id, damage: 0, died: false });
      }
      if (unit.buffTurns > 0) {
        unit.buffTurns -= 1;
        if (unit.buffTurns === 0) {
          unit.attackBonus = 0;
          unit.defenceBonus = 0;
        }
      }
    }
  }

  private healUnitsOnBuildings(faction: number, events: GameEvent[]): void {
    // Original (MD.java:4098-4118): +20 per turn on towns (type 7, anyone's)
    // and on own villages/castles.
    for (const unit of this.units) {
      if (unit.faction !== faction || unit.hp >= unit.maxHp) continue;
      const tile = this.tileAt(unit.x, unit.y);
      const type = this.getTileType(tile);
      const own = getBuildingOwner(tile) === faction + 1;
      if (type === 7 || ((type === 8 || type === 9) && own)) {
        const amount = Math.min(20, unit.maxHp - unit.hp);
        unit.hp += amount;
        events.push({ type: 'healedOnBuilding', unitId: unit.id, amount });
      }
    }
  }

  private findBuyPlacement(type: number, castleX: number, castleY: number, faction = this.currentFaction): { x: number; y: number } | null {
    const probe: EngineUnit = { id: -1, type, faction, x: castleX, y: castleY, hp: 100, maxHp: 100, level: 1, exp: 0, attackBonus: 0, defenceBonus: 0, poisonTurns: 0, buffTurns: 0, finished: false, moved: false };
    const ctx = this.movementContext(probe);
    const fits = (x: number, y: number): boolean => {
      if (x < 0 || y < 0 || x >= this.width || y >= this.height) return false;
      if (this.unitAt(x, y)) return false;
      return Number.isFinite(getMoveCost(ctx, this.tiles[y * this.width + x]));
    };
    // Original spawn: the castle tile, or the first free adjacent cell. No
    // pathfinding — a unit must never appear behind a wall of enemies.
    if (fits(castleX, castleY)) return { x: castleX, y: castleY };
    for (const [dx, dy] of ADJACENT_8) {
      if (fits(castleX + dx, castleY + dy)) return { x: castleX + dx, y: castleY + dy };
    }
    return null;
  }

  private checkVictory(events: GameEvent[]): void {
    if (this.status === 'finished') return;
    const teamOf = (faction: number) => this.players.find((player) => player.faction === faction)?.team ?? 0;

    if (this.victory.mode === 'kings' || this.victory.mode === 'both') {
      const need = this.victory.kills;
      if (need > 0) {
        const teamKills = new Map<number, number>();
        for (let faction = 0; faction < this.kingKills.length; faction += 1) {
          const team = teamOf(faction);
          teamKills.set(team, (teamKills.get(team) ?? 0) + (this.kingKills[faction] ?? 0));
        }
        for (const [team, kills] of teamKills) {
          if (kills >= need) {
            this.finishByTeam(team, events);
            return;
          }
        }
      }
    }

    if (this.victory.mode === 'castles' || this.victory.mode === 'both') {
      // win = the only team that still owns at least one castle (enemy
      // castles all captured/razed). Neutral castles never count.
      const ownerTeams = new Set<number>();
      for (let i = 0; i < this.tiles.length; i += 1) {
        if (this.getTileType(this.tiles[i]) !== 9) continue;
        const owner = getBuildingOwner(this.tiles[i]);
        if (owner > 0) ownerTeams.add(teamOf(owner - 1));
      }
      if (ownerTeams.size === 1) {
        this.finishByTeam([...ownerTeams][0], events);
        return;
      }
    }

    // classic elimination (default mode, or the fallback for kings/castles)
    const alive = this.turnOrder.filter((faction) => this.isAliveForVictory(faction));
    if (alive.length === 0) return; // nobody qualifies (e.g. kingless armies): keep running
    const teams = new Set(alive.map((faction) => teamOf(faction)));
    if (teams.size > 1) return;
    this.status = 'finished';
    this.winnerTeam = [...teams][0];
    this.winnerFactions = alive;
    events.push({ type: 'matchFinished', winnerTeam: this.winnerTeam, winnerFactions: alive });
  }

  private finishByTeam(team: number, events: GameEvent[]): void {
    this.status = 'finished';
    this.winnerTeam = team;
    this.winnerFactions = this.players.filter((player) => player.team === team).map((player) => player.faction);
    events.push({ type: 'matchFinished', winnerTeam: team, winnerFactions: this.winnerFactions });
  }

  private finishMatch(events: GameEvent[]): void {
    if (this.status === 'finished') return;
    this.status = 'finished';
    this.winnerTeam = null;
    this.winnerFactions = [];
    events.push({ type: 'matchFinished', winnerTeam: null, winnerFactions: [] });
  }
}
