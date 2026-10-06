import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { UNIT_NAMES, type TilesetData, type UnitData, type MapUnit } from '@trs/shared';
import { parseTileset, parseUnitData } from '../src/io/parsers';
import { GameEngine, type EngineSetup } from '../src/core/game';
import type { EngineOptions } from '../src/core/types';

const here = path.dirname(fileURLToPath(import.meta.url));
const assetsRoot = path.resolve(here, '../../../apps/web/public/assets');

export function loadTileset(): TilesetData {
  return parseTileset(readFileSync(path.join(assetsRoot, 'metadata/tiles/tiles0.prop'), 'utf8'));
}

export function loadUnitDataByType(): Record<number, UnitData> {
  const record: Record<number, UnitData> = {};
  UNIT_NAMES.forEach((name, type) => {
    const text = readFileSync(path.join(assetsRoot, `metadata/units/${name}.unit`), 'utf8');
    record[type] = parseUnitData(name, text);
  });
  return record;
}

export function makeMap(width: number, height: number, opts: { fill?: number; tiles?: Array<[number, number, number]>; units?: MapUnit[] } = {}): EngineOptions['map'] {
  const fill = opts.fill ?? 18; // grass (type 1, 1 step): the basic walkable terrain
  const tiles = new Uint8Array(width * height).fill(fill);
  for (const [x, y, tile] of opts.tiles ?? []) {
    tiles[y * width + x] = tile;
  }
  // Map units carry 1-based factions (same scale as .aem parser output);
  // tests write 0-based slot indexes, so shift here.
  const units = (opts.units ?? []).map((unit) => ({ ...unit, faction: unit.faction + 1 }));
  return { width, height, tiles, units };
}

export function makeSetup(overrides: Partial<EngineSetup> = {}): EngineSetup {
  return {
    players: [
      { faction: 0, team: 1 },
      { faction: 1, team: 2 },
    ],
    seed: 42,
    ...overrides,
  };
}

export function makeEngine(map: EngineOptions['map'], setup: Partial<EngineSetup> = {}): GameEngine {
  return new GameEngine({
    map,
    setup: makeSetup(setup),
    tileset: loadTileset(),
    unitDataByType: loadUnitDataByType(),
  });
}

// Unit type ids (UNIT_NAMES order)
export const T = {
  SOLDIER: 0,
  ARCHER: 1,
  LIZARD: 2,
  WIZARD: 3,
  WISP: 4,
  SPIDER: 5,
  GOLEM: 6,
  CATAPULT: 7,
  WYVERN: 8,
  KING: 9,
  SKELETON: 10,
  CRYSTALL: 11,
} as const;

// Common tile ids (original 2.5 tiles0.prop: 0-14 water, 15/16 forest,
// 17 mountain, 18 grass, 19 hill, 20-26 road, 28-30 bridge, 31/32/34 town,
// 36 ruin, 37 neutral village...)
export const TILE = {
  ROAD: 21,
  GRASS: 18,
  FOREST: 15,
  HILL: 19,
  MOUNTAIN: 17,
  WATER: 0,
  BRIDGE: 28,
  TOWN: 31,
  VILLAGE_NEUTRAL: 37,
  RUIN_NEUTRAL: 36,
  CASTLE_NEUTRAL: 99,
  SPECIAL_34: 34,
} as const;

export const castleOf = (faction: number): number => 101 + faction * 2;
export const villageOf = (faction: number): number => 100 + faction * 2;
export const ruinOf = (faction: number): number => 120 + faction;
