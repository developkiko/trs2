import { customCastleTile, customRuinsTile, customVillageTile, getBuildingOwner } from '@trs/shared';
import type { UnitData } from '@trs/shared';
import { effectiveMoveRange, getMoveCost, reconstructPath, runDijkstra, type MovementContext } from './movement';
import { Rng } from './rng';
import {
  DEFAULT_RULES,
  getLevelBonus,
  type EngineDeps,
  type EngineOptions,
  type EngineResult,
  type EngineSetup,
  type EngineUnit,
  type GameEvent,
  type Grave,
  type PlayerSetup,
  type PublicState,
  type ReachableResult,
} from './types';

export const UNIT_TYPE = { SOLDIER: 0, ARCHER: 1, LIZARD: 2, WIZARD: 3, WISP: 4, SPIDER: 5, GOLEM: 6, CATAPULT: 7, WYVERN: 8, KING: 9, SKELETON: 10, CRYSTALL: 11 } as const;

export const ABILITY = {
  FLYING: 0,
  FLOATING: 1,
  SKILLED_REPAIR: 2,
  CAPTURE_VILLAGE: 3,
  KING: 4,
  ACCURATE: 5,
  SUMMON: 6,
  HEAL: 7,
  HOLY: 8,
  UNDEAD: 9,
  POISONOUS: 10,
  SIEGE: 11,
  SON_OF_WATER: 12,
  SON_OF_FOREST: 13,
  SON_OF_MOUNTAIN: 14,
  SON_OF_SKY: 15,
  SON_OF_LIGHT: 16,
  WEAKEN: 17,
  SPECIAL: 18,
  NO_MOVE_ATTACK: 19,
} as const;

const NEIGHBORS: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];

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
  private readonly rules: Required<Omit<EngineSetup, 'players' | 'rawFactionMap' | 'closedRawFactions' | 'victory'>>;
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

  getTileType(tile: number): number {
    if (tile === 99) return 9;
    if (tile >= 100 && tile < 112) return tile % 2 === 1 ? 9 : 7;
    if (tile >= 120 && tile < 126) return 8;
    return this.tileset.tiles[tile]?.terrainType ?? 0;
  }

  setBuildingOwner(tile: number, faction: number): number {
    const type = this.getTileType(tile);
    if (type === 9) return customCastleTile(faction);
    if (type === 7) return customVillageTile(faction);
    if (type === 8) return customRuinsTile(faction);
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
    if (!attacker || this.hasAbility(attacker.type, ABILITY.SPECIAL)) return [];
    const data = this.getUnitData(attacker.type);
    const min = data?.minAttackRange ?? 1;
    const max = data?.maxAttackRange ?? 1;
    const ox = fromX ?? attacker.x;
    const oy = fromY ?? attacker.y;
    return this.units
      .filter((unit) => {
        if (unit.faction === attacker.faction) return false;
        if (this.hasAbility(unit.type, ABILITY.SPECIAL)) return false;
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
    const isSiege = this.hasAbility(unit.type, ABILITY.SIEGE);
    for (let x = 0; x < this.width; x += 1) {
      for (let y = 0; y < this.height; y += 1) {
        const distance = Math.abs(unit.x - x) + Math.abs(unit.y - y);
        if (distance < min || distance > max) continue;
        if (!isSiege) {
          cells[x][y] = true;
          continue;
        }
        const tile = this.tiles[y * this.width + x];
        const tileType = this.getTileType(tile);
        if (tileType !== 7 && tileType !== 9) continue;
        if (tile === 36) continue;
        if ((tileType === 7 || tileType === 9) && getBuildingOwner(tile) !== unit.faction + 1) {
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
    if (!unit || !this.hasAbility(unit.type, ABILITY.SIEGE)) return [];
    const data = this.getUnitData(unit.type);
    const min = data?.minAttackRange ?? 1;
    const max = data?.maxAttackRange ?? 1;
    const targets: Array<{ x: number; y: number }> = [];
    for (let x = 0; x < this.width; x += 1) {
      for (let y = 0; y < this.height; y += 1) {
        const distance = Math.abs(unit.x - x) + Math.abs(unit.y - y);
        if (distance < min || distance > max) continue;
        const tile = this.tiles[y * this.width + x];
        const tileType = this.getTileType(tile);
        if (tileType !== 7 && tileType !== 9) continue;
        if (tile === 36) continue;
        if (getBuildingOwner(tile) === unit.faction + 1) continue;
        targets.push({ x, y });
      }
    }
    return targets;
  }

  canSiegeTile(unitId: number, x: number, y: number): boolean {
    const unit = this.getUnit(unitId);
    if (!unit || !this.hasAbility(unit.type, ABILITY.SIEGE)) return false;
    const data = this.getUnitData(unit.type);
    const distance = Math.abs(unit.x - x) + Math.abs(unit.y - y);
    const min = data?.minAttackRange ?? 1;
    const max = data?.maxAttackRange ?? 1;
    if (distance < min || distance > max) return false;
    const tile = this.tiles[y * this.width + x] ?? 0;
    const tileType = this.getTileType(tile);
    if (tileType !== 7 && tileType !== 9) return false;
    if (tile === 36) return false;
    return getBuildingOwner(tile) !== unit.faction + 1;
  }

  getUnitCost(type: number, faction = this.currentFaction): number {
    if (type === UNIT_TYPE.KING) return 400 + (this.kingDeaths[faction] ?? 0) * 200;
    return this.getUnitData(type)?.cost ?? 0;
  }

  countUnits(faction: number): number {
    return this.units.filter((unit) => unit.faction === faction && unit.type !== UNIT_TYPE.SKELETON && unit.type !== UNIT_TYPE.CRYSTALL).length;
  }

  /** Whether the faction could still buy at least one unit (auto-turn-end check). */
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
      if (this.findBuyPlacement(type, castle.x, castle.y)) return true;
    }
    return false;
  }

  getIncome(faction: number): number {
    let income = 0;
    for (const tile of this.tiles) {
      if (getBuildingOwner(tile) !== faction + 1) continue;
      const type = this.getTileType(tile);
      if (type === 9) income += 50;
      else if (type === 7) income += 30;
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
    if (attacker.moved && this.hasAbility(attacker.type, ABILITY.NO_MOVE_ATTACK)) return this.fail('cannot attack after moving');
    if (this.hasAbility(attacker.type, ABILITY.SPECIAL)) return this.fail('unit cannot attack');
    if (target.faction === attacker.faction) return this.fail('friendly unit');
    if (this.hasAbility(target.type, ABILITY.SPECIAL)) return this.fail('target cannot be attacked');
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
      if (this.hasAbility(attacker.type, ABILITY.SON_OF_FOREST)) {
        this.flee(attacker, events);
      } else {
        attacker.finished = true;
      }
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
    if (!this.canSiegeTile(unitId, x, y)) return this.fail('cannot siege this tile');
    const index = y * this.width + x;
    const fromTile = this.tiles[index];
    this.tiles[index] = 36;
    unit.finished = true;
    events.push({ type: 'razed', x, y, fromTile, toTile: 36 });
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
    const placement = this.findBuyPlacement(type, castleX, castleY);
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
    if (type === 9 && !this.hasAbility(unit.type, ABILITY.KING)) return this.fail('only a king can capture a castle');
    if (type === 7 && !this.hasAbility(unit.type, ABILITY.CAPTURE_VILLAGE) && !this.hasAbility(unit.type, ABILITY.KING)) return this.fail('unit cannot capture villages');
    if (type !== 9 && type !== 7) return this.fail('no capturable building here');
    if (getBuildingOwner(tile) === unit.faction + 1) return this.fail('already owned');

    const toTile = this.setBuildingOwner(tile, unit.faction);
    this.tiles[index] = toTile;
    unit.finished = true;
    events.push({ type: 'captured', x: unit.x, y: unit.y, fromTile: tile, toTile, faction: unit.faction, unitId: unit.id });
    this.checkVictory(events);
    return { ok: true, events };
  }

  repairRuin(unitId: number): EngineResult {
    const events: GameEvent[] = [];
    const unit = this.getUnit(unitId);
    if (!unit) return this.fail('unit not found');
    if (unit.faction !== this.currentFaction) return this.fail('not this player turn');
    if (unit.finished) return this.fail('unit already finished');
    if (!this.hasAbility(unit.type, ABILITY.SKILLED_REPAIR)) return this.fail('unit cannot repair');
    const index = unit.y * this.width + unit.x;
    if (this.tiles[index] !== 36) return this.fail('no ruin here');
    this.tiles[index] = 37;
    unit.finished = true;
    events.push({ type: 'buildingRepaired', x: unit.x, y: unit.y, fromTile: 36, toTile: 37, unitId: unit.id });
    return { ok: true, events };
  }

  healAlly(unitId: number, targetId?: number): EngineResult {
    const events: GameEvent[] = [];
    const unit = this.getUnit(unitId);
    if (!unit) return this.fail('unit not found');
    if (unit.faction !== this.currentFaction) return this.fail('not this player turn');
    if (unit.finished) return this.fail('unit already finished');
    if (!this.hasAbility(unit.type, ABILITY.HEAL)) return this.fail('unit cannot heal');
    const ally = targetId !== undefined
      ? this.getUnit(targetId)
      : this.units.find((candidate) => candidate.faction === unit.faction && candidate.id !== unit.id && Math.abs(candidate.x - unit.x) + Math.abs(candidate.y - unit.y) === 1 && candidate.hp < candidate.maxHp) ?? null;
    if (!ally || ally.faction !== unit.faction || ally.id === unit.id) return this.fail('no ally target');
    if (Math.abs(ally.x - unit.x) + Math.abs(ally.y - unit.y) !== 1) return this.fail('ally not adjacent');
    if (ally.hp >= ally.maxHp) return this.fail('ally at full health');

    const amount = Math.min(15, ally.maxHp - ally.hp);
    ally.hp += amount;
    unit.finished = true;
    events.push({ type: 'healed', unitId: ally.id, amount, byUnitId: unit.id });
    return { ok: true, events };
  }

  repairSelf(unitId: number): EngineResult {
    const events: GameEvent[] = [];
    const unit = this.getUnit(unitId);
    if (!unit) return this.fail('unit not found');
    if (unit.faction !== this.currentFaction) return this.fail('not this player turn');
    if (unit.finished) return this.fail('unit already finished');
    if (unit.hp >= unit.maxHp) return this.fail('unit at full health');
    const tile = this.tiles[unit.y * this.width + unit.x];
    const type = this.getTileType(tile);
    const owner = getBuildingOwner(tile);
    if ((type !== 7 && type !== 9) || (owner !== unit.faction + 1 && owner !== 0)) return this.fail('not on an owned or neutral building');
    const cost = 20;
    if (this.gold[unit.faction] < cost) return this.fail('not enough gold');

    this.gold[unit.faction] -= cost;
    const amount = Math.min(30, unit.maxHp - unit.hp);
    unit.hp += amount;
    unit.finished = true;
    events.push({ type: 'selfRepaired', unitId: unit.id, amount, cost, gold: this.gold[unit.faction] });
    return { ok: true, events };
  }

  raiseSkeleton(unitId: number): EngineResult {
    const events: GameEvent[] = [];
    const unit = this.getUnit(unitId);
    if (!unit) return this.fail('unit not found');
    if (unit.faction !== this.currentFaction) return this.fail('not this player turn');
    if (unit.finished) return this.fail('unit already finished');
    if (!this.hasAbility(unit.type, ABILITY.SUMMON)) return this.fail('unit cannot raise');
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
    return { ok: true, events };
  }

  waitUnit(unitId: number): EngineResult {
    const events: GameEvent[] = [];
    const unit = this.getUnit(unitId);
    if (!unit) return this.fail('unit not found');
    if (unit.faction !== this.currentFaction) return this.fail('not this player turn');
    if (unit.finished) return this.fail('unit already finished');
    unit.finished = true;
    if (this.hasAbility(unit.type, ABILITY.HOLY)) {
      this.applyHolyBuffsFrom(unit, events);
    }
    return { ok: true, events };
  }

  endTurn(): EngineResult {
    const events: GameEvent[] = [];
    if (this.status === 'finished') return this.fail('match is finished');
    this.autoCaptureBuildings(this.currentFaction, events);
    this.applyHolyBuffs(this.currentFaction, events);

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
      isFloating: this.hasAbility(unit.type, ABILITY.FLOATING),
      isSpecial: this.hasAbility(unit.type, ABILITY.SPECIAL),
      unitAt: (x, y, exceptId) => this.unitAt(x, y, exceptId),
      getTileType: (tile) => this.getTileType(tile),
    };
  }

  private runUnitDijkstra(unit: EngineUnit) {
    const ctx = this.movementContext(unit);
    const baseRange = this.getUnitData(unit.type)?.moveRange ?? 4;
    const moveRange = effectiveMoveRange(unit, baseRange, this.units, (type, bit) => this.hasAbility(type, bit));
    return runDijkstra(ctx, unit, moveRange);
  }

  private canCounterAttack(defender: EngineUnit, attacker: EngineUnit): boolean {
    if (this.hasAbility(defender.type, ABILITY.SPECIAL)) return false;
    if (this.hasAbility(defender.type, ABILITY.FLYING) || this.hasAbility(defender.type, ABILITY.FLOATING)) {
      return this.inRangeOf(defender, attacker);
    }
    if (!this.inRangeOf(defender, attacker)) return false;
    if (this.hasAbility(defender.type, ABILITY.SIEGE)) return false;
    const distance = Math.abs(defender.x - attacker.x) + Math.abs(defender.y - attacker.y);
    if (this.hasAbility(defender.type, ABILITY.ACCURATE) && distance > 1) return false;
    return true;
  }

  private inRangeOf(attacker: EngineUnit, target: EngineUnit): boolean {
    const data = this.getUnitData(attacker.type);
    const distance = Math.abs(attacker.x - target.x) + Math.abs(attacker.y - target.y);
    const min = data?.minAttackRange ?? 1;
    const max = data?.maxAttackRange ?? 1;
    return distance >= min && distance <= max;
  }

  private tileAt(x: number, y: number): number {
    return this.tiles[y * this.width + x] ?? 0;
  }

  private strike(attacker: EngineUnit, target: EngineUnit, events: GameEvent[]): void {
    const data = this.getUnitData(attacker.type);
    const targetData = this.getUnitData(target.type);
    const atkLv = getLevelBonus(attacker.level);
    const defLv = getLevelBonus(target.level);
    let base = (data ? Math.floor((data.attackMin + data.attackMax) / 2) : 35) + attacker.attackBonus + atkLv.attack;
    const targetTile = this.tileAt(target.x, target.y);
    const terrainDef = this.getTerrainDefence(targetTile);
    let targetDef = (targetData?.defence ?? 0) + target.defenceBonus + defLv.defence;

    if (attacker.poisonTurns > 0) base = Math.max(5, base - 15);
    if (target.poisonTurns > 0) targetDef = Math.max(0, targetDef - 10);

    if (this.hasAbility(attacker.type, ABILITY.ACCURATE) && (this.hasAbility(target.type, ABILITY.FLYING) || this.hasAbility(target.type, ABILITY.FLOATING))) {
      base += 20;
    }

    if (this.hasAbility(attacker.type, ABILITY.SON_OF_LIGHT) && this.hasAbility(target.type, ABILITY.UNDEAD)) {
      base += 20;
    }

    if (this.hasAbility(attacker.type, ABILITY.SON_OF_WATER) && this.getTileType(this.tileAt(attacker.x, attacker.y)) === 5) {
      base += this.getTileType(targetTile) === 5 ? 5 : 10;
    }

    if (this.hasAbility(target.type, ABILITY.SON_OF_MOUNTAIN)) {
      const defTerrainType = this.getTileType(targetTile);
      if (defTerrainType === 9 || defTerrainType === 7) {
        targetDef += 20;
      } else if (defTerrainType === 8 || defTerrainType === 3) {
        const bldOwner = getBuildingOwner(targetTile);
        if (bldOwner === target.faction + 1 || bldOwner === 0) {
          targetDef += 15;
        }
      }
    }

    let attackerWeaken = 0;
    let targetWeaken = 0;
    for (const unit of this.units) {
      if (!this.hasAbility(unit.type, ABILITY.WEAKEN)) continue;
      if (unit.faction !== attacker.faction && Math.abs(unit.x - attacker.x) + Math.abs(unit.y - attacker.y) <= 1) {
        attackerWeaken = Math.max(attackerWeaken, 10);
      }
      if (unit.faction !== target.faction && Math.abs(unit.x - target.x) + Math.abs(unit.y - target.y) <= 1) {
        targetWeaken = Math.max(targetWeaken, 10);
      }
    }
    base -= attackerWeaken;
    targetDef = Math.max(0, targetDef - targetWeaken);

    if (this.tileAt(attacker.x, attacker.y) === 34) base += 25;

    const dodged = this.hasAbility(target.type, ABILITY.SON_OF_SKY) && this.rng.chance(0.3);
    let damage = 0;
    let poisoned = false;
    let killed = false;

    if (!dodged) {
      if (this.hasAbility(target.type, ABILITY.SON_OF_WATER) && this.getTileType(targetTile) === 5) targetDef += 15;
      if (targetTile === 34) targetDef += 15;
      damage = Math.max(5, base - targetDef - terrainDef);
      target.hp -= damage;

      if (this.hasAbility(attacker.type, ABILITY.POISONOUS)) {
        target.poisonTurns = 2;
        poisoned = true;
      }

      if (target.hp <= 0) {
        killed = true;
        events.push({ type: 'strike', attackerId: attacker.id, defenderId: target.id, damage, dodged, defenderHp: 0, killed, poisoned });
        this.killUnit(target, events, attacker.faction);
        if (!this.hasAbility(target.type, ABILITY.UNDEAD)) this.awardKillExp(attacker, target, events);
        return;
      }
    }

    events.push({ type: 'strike', attackerId: attacker.id, defenderId: target.id, damage, dodged, defenderHp: Math.max(0, target.hp), killed, poisoned });
  }

  private killUnit(unit: EngineUnit, events: GameEvent[], killerFaction?: number): void {
    const snapshot: EngineUnit = { ...unit };
    this.units = this.units.filter((candidate) => candidate.id !== unit.id);
    events.push({ type: 'unitDied', unit: snapshot });

    if (this.hasAbility(unit.type, ABILITY.KING)) {
      this.kingDeaths[unit.faction] = (this.kingDeaths[unit.faction] ?? 0) + 1;
      if (killerFaction !== undefined && killerFaction !== unit.faction) {
        this.kingKills[killerFaction] = (this.kingKills[killerFaction] ?? 0) + 1;
      }
      events.push({ type: 'kingDied', faction: unit.faction, rebuyCost: this.getUnitCost(UNIT_TYPE.KING, unit.faction) });
      return;
    }

    if (!this.hasAbility(unit.type, ABILITY.UNDEAD)) {
      this.graves = this.graves.filter((grave) => !(grave.x === unit.x && grave.y === unit.y));
      if (this.graves.length >= this.rules.maxGraves) {
        const removed = this.graves.shift();
        if (removed) events.push({ type: 'graveRemoved', x: removed.x, y: removed.y });
      }
      this.graves.push({ x: unit.x, y: unit.y, turnsLeft: this.rules.graveTurns });
      events.push({ type: 'graveAdded', x: unit.x, y: unit.y, turnsLeft: this.rules.graveTurns });
    }

    const index = unit.y * this.width + unit.x;
    const tile = this.tiles[index];
    if (tile !== 36 && this.getTileType(tile) === 8) {
      this.tiles[index] = 36;
      events.push({ type: 'razed', x: unit.x, y: unit.y, fromTile: tile, toTile: 36 });
    }
  }

  private awardKillExp(killer: EngineUnit, victim: EngineUnit, events: GameEvent[]): void {
    if (killer.level >= this.rules.maxUnitLevel) return;
    if (!this.units.includes(killer)) return;
    killer.exp += victim.level * 15;
    let threshold = killer.level * 100;
    while (killer.exp >= threshold && killer.level < this.rules.maxUnitLevel) {
      killer.exp -= threshold;
      killer.level += 1;
      killer.maxHp += 5;
      killer.hp = Math.min(killer.hp + 5, killer.maxHp);
      events.push({ type: 'levelUp', unitId: killer.id, level: killer.level });
      threshold = killer.level * 100;
    }
  }

  private flee(unit: EngineUnit, events: GameEvent[]): void {
    const dijkstra = this.runUnitDijkstra(unit);
    const candidates: Array<{ x: number; y: number }> = [];
    for (let dx = -4; dx <= 4; dx += 1) {
      for (let dy = -4; dy <= 4; dy += 1) {
        const manhattan = Math.abs(dx) + Math.abs(dy);
        if (manhattan > 4 || manhattan < 1) continue;
        const fx = unit.x + dx;
        const fy = unit.y + dy;
        if (fx < 0 || fy < 0 || fx >= this.width || fy >= this.height) continue;
        if (!dijkstra.reachable[fx][fy]) continue;
        if (this.unitAt(fx, fy, unit.id)) continue;
        candidates.push({ x: fx, y: fy });
      }
    }
    unit.finished = true;
    unit.moved = true;
    if (candidates.length === 0) return;

    const target = candidates[this.rng.int(candidates.length)];
    const from = unit.y * this.width + unit.x;
    const to = target.y * this.width + target.x;
    const path = reconstructPath(dijkstra.parent, this.width, from, to);
    unit.x = target.x;
    unit.y = target.y;
    events.push({ type: 'fled', unitId: unit.id, path: path ?? [{ x: from % this.width, y: Math.floor(from / this.width) }, target] });
  }

  private applyHolyBuffsFrom(unit: EngineUnit, events: GameEvent[]): void {
    const buffed: number[] = [];
    for (const ally of this.units) {
      if (ally.faction !== unit.faction || ally.id === unit.id) continue;
      if (Math.abs(ally.x - unit.x) + Math.abs(ally.y - unit.y) > 2) continue;
      ally.attackBonus = Math.max(ally.attackBonus, 15);
      ally.defenceBonus = Math.max(ally.defenceBonus, 10);
      ally.buffTurns = Math.max(ally.buffTurns, 2);
      buffed.push(ally.id);
    }
    if (buffed.length > 0) events.push({ type: 'holyBuffed', unitIds: buffed, byUnitId: unit.id });
  }

  private applyHolyBuffs(faction: number, events: GameEvent[]): void {
    for (const unit of [...this.units]) {
      if (unit.faction !== faction || !this.hasAbility(unit.type, ABILITY.HOLY)) continue;
      this.applyHolyBuffsFrom(unit, events);
    }
  }

  private autoCaptureBuildings(faction: number, events: GameEvent[]): void {
    for (const unit of [...this.units]) {
      if (unit.faction !== faction) continue;
      const index = unit.y * this.width + unit.x;
      const tile = this.tiles[index];
      const type = this.getTileType(tile);
      if (type !== 7 && type !== 9) continue;
      if (type === 9 && !this.hasAbility(unit.type, ABILITY.KING)) continue;
      if (type === 7 && !this.hasAbility(unit.type, ABILITY.CAPTURE_VILLAGE) && !this.hasAbility(unit.type, ABILITY.KING)) continue;
      if (getBuildingOwner(tile) === faction + 1) continue;
      const toTile = this.setBuildingOwner(tile, faction);
      this.tiles[index] = toTile;
      events.push({ type: 'captured', x: unit.x, y: unit.y, fromTile: tile, toTile, faction, unitId: unit.id });
    }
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
    for (const unit of [...this.units]) {
      if (unit.faction !== faction) continue;
      if (unit.poisonTurns > 0) {
        unit.hp -= 10;
        unit.poisonTurns -= 1;
        const died = unit.hp <= 0;
        events.push({ type: 'poisonTicked', unitId: unit.id, damage: 10, died });
        if (died) this.killUnit(unit, events);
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
    for (const unit of this.units) {
      if (unit.faction !== faction || unit.hp >= unit.maxHp) continue;
      const tile = this.tileAt(unit.x, unit.y);
      const type = this.getTileType(tile);
      if (type === 9 && getBuildingOwner(tile) !== faction + 1) continue;
      if (type !== 7 && type !== 9) continue;
      const amount = Math.min(20, unit.maxHp - unit.hp);
      unit.hp += amount;
      events.push({ type: 'healedOnBuilding', unitId: unit.id, amount });
    }
  }

  private findBuyPlacement(type: number, castleX: number, castleY: number): { x: number; y: number } | null {
    const probe: EngineUnit = { id: -1, type, faction: this.currentFaction, x: castleX, y: castleY, hp: 100, maxHp: 100, level: 1, exp: 0, attackBonus: 0, defenceBonus: 0, poisonTurns: 0, buffTurns: 0, finished: false, moved: false };
    const ctx = this.movementContext(probe);
    if (!this.unitAt(castleX, castleY)) return { x: castleX, y: castleY };
    const seen = new Set<number>([castleY * this.width + castleX]);
    const queue: Array<{ x: number; y: number }> = [{ x: castleX, y: castleY }];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const [dx, dy] of NEIGHBORS) {
        const nx = current.x + dx;
        const ny = current.y + dy;
        if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height) continue;
        const key = ny * this.width + nx;
        if (seen.has(key)) continue;
        seen.add(key);
        if (!Number.isFinite(getMoveCost(ctx, this.tiles[key]))) continue;
        if (!this.unitAt(nx, ny)) return { x: nx, y: ny };
        queue.push({ x: nx, y: ny });
      }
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
          if (kills >= need && team !== teamOf(-1)) {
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
