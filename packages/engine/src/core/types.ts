import type { TilesetData, UnitData } from '@trs/shared';

export interface EngineUnit {
  id: number;
  type: number;
  faction: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  level: number;
  exp: number;
  attackBonus: number;
  defenceBonus: number;
  poisonTurns: number;
  buffTurns: number;
  finished: boolean;
  moved: boolean;
  /** Position before the current move (for cancelMove). */
  preMoveX?: number;
  preMoveY?: number;
}

export interface Grave {
  x: number;
  y: number;
  turnsLeft: number;
}

export interface PlayerSetup {
  /** Runtime faction index (0..5). */
  faction: number;
  team: number;
  nickname?: string;
}

export interface VictoryConfig {
  /** 'default' = classic elimination (kill all kings & castles). */
  mode: 'default' | 'kings' | 'castles' | 'both';
  /** King kills needed (kings/both modes). 0 = unlimited. */
  kills: number;
}

export interface EngineSetup {
  /** Active players; array order defines turn order. */
  players: PlayerSetup[];
  /** rawFactionMap[rawFaction] -> runtime faction (slot-order remap, node/ parity). */
  rawFactionMap?: number[];
  /** Raw factions whose units/buildings are removed/neutralized. */
  closedRawFactions?: number[];
  money?: number;
  maxUnits?: number;
  graveTurns?: number;
  maxGraves?: number;
  maxUnitLevel?: number;
  seed?: number;
  victory?: VictoryConfig;
}

export interface EngineDeps {
  tileset: TilesetData;
  /** Unit stats keyed by unit type index (UNIT_NAMES order). */
  unitDataByType: Record<number, UnitData>;
}

/** Resolved match rules (defaults applied). Travels with every snapshot. */
export interface GameRules {
  money: number;
  maxUnits: number;
  graveTurns: number;
  maxGraves: number;
  maxUnitLevel: number;
  seed: number;
}

export interface EngineOptions extends EngineDeps {
  map: { width: number; height: number; tiles: Uint8Array; units: Array<{ type: number; faction: number; x: number; y: number }> };
  setup: EngineSetup;
}

export type GameEvent =
  | { type: 'matchStarted'; players: PlayerSetup[] }
  | { type: 'turnStarted'; faction: number; round: number }
  | { type: 'unitBought'; unit: EngineUnit; cost: number; gold: number }
  | { type: 'unitMoved'; unitId: number; path: Array<{ x: number; y: number }> }
  | { type: 'strike'; attackerId: number; defenderId: number; damage: number; dodged: boolean; defenderHp: number; killed: boolean; poisoned: boolean }
  | { type: 'unitDied'; unit: EngineUnit }
  | { type: 'graveAdded'; x: number; y: number; turnsLeft: number }
  | { type: 'graveRemoved'; x: number; y: number }
  | { type: 'kingDied'; faction: number; rebuyCost: number }
  | { type: 'razed'; x: number; y: number; fromTile: number; toTile: number }
  | { type: 'levelUp'; unitId: number; level: number }
  | { type: 'fled'; unitId: number; path: Array<{ x: number; y: number }> }
  | { type: 'captured'; x: number; y: number; fromTile: number; toTile: number; faction: number; unitId: number }
  | { type: 'buildingRepaired'; x: number; y: number; fromTile: number; toTile: number; unitId: number }
  | { type: 'healed'; unitId: number; amount: number; byUnitId: number }
  | { type: 'selfRepaired'; unitId: number; amount: number; cost: number; gold: number }
  | { type: 'raised'; unit: EngineUnit; byUnitId: number }
  | { type: 'holyBuffed'; unitIds: number[]; byUnitId: number }
  | { type: 'poisonTicked'; unitId: number; damage: number; died: boolean }
  | { type: 'income'; faction: number; amount: number; gold: number }
  | { type: 'healedOnBuilding'; unitId: number; amount: number }
  | { type: 'matchFinished'; winnerTeam: number | null; winnerFactions: number[] };

export interface EngineResult {
  ok: boolean;
  error?: string;
  events: GameEvent[];
}

export interface PublicState {
  width: number;
  height: number;
  tiles: Uint8Array;
  units: EngineUnit[];
  graves: Grave[];
  gold: number[];
  kingDeaths: number[];
  /** enemy king kills credited to each faction (victory: kings/both) */
  kingKills: number[];
  victory: VictoryConfig | null;
  players: PlayerSetup[];
  turnOrder: number[];
  currentFaction: number;
  round: number;
  status: 'running' | 'finished';
  winnerTeam: number | null;
  winnerFactions: number[];
  rngState: number;
  nextUnitId: number;
  /** Match rules; optional for old snapshots (defaults are used then). */
  rules?: GameRules;
}

export interface ReachableResult {
  reachable: boolean[][];
  cost: number[][];
}

export const DEFAULT_RULES = {
  money: 1000,
  maxUnits: 20,
  graveTurns: 3,
  maxGraves: 16,
  maxUnitLevel: 25,
};
