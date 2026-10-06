import rawData from '../data/game-data.json';
import type { UnitData, TilesetData } from '@trs/shared';

export interface BundledMap {
  id: string;
  name: string;
  width: number;
  height: number;
  tilesB64: string;
  units: Array<{ type: number; faction: number; x: number; y: number }>;
}

interface BundledData {
  unitDataByType: Record<string, UnitData & { name: string }>;
  tileset: TilesetData;
  maps: Record<string, BundledMap>;
}

export const gameData = rawData as unknown as BundledData;

export function getUnitDataByType(): Record<number, UnitData> {
  const record: Record<number, UnitData> = {};
  for (const [type, data] of Object.entries(gameData.unitDataByType)) {
    record[Number(type)] = data;
  }
  return record;
}

export function getTileset(): TilesetData {
  return gameData.tileset;
}

export function getMap(mapId: string): { width: number; height: number; tiles: Uint8Array; units: BundledMap['units'] } | null {
  const map = gameData.maps[mapId];
  if (!map) return null;
  const binary = atob(map.tilesB64);
  const tiles = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) tiles[i] = binary.charCodeAt(i);
  return { width: map.width, height: map.height, tiles, units: map.units };
}

/**
 * Inline (cloud) map accepted with lobby creation: mirrors the web app's
 * mapUploadSchema. Returns a normalized copy, or null when the payload is
 * malformed/hostile.
 */
export interface InlineMap {
  name: string;
  width: number;
  height: number;
  tilesB64: string;
  units: Array<{ type: number; faction: number; x: number; y: number }>;
}

const isInt = (value: unknown, min: number, max: number): boolean =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

export function normalizeInlineMap(input: unknown): InlineMap | null {
  if (!input || typeof input !== 'object') return null;
  const map = input as Record<string, unknown>;
  const name = typeof map.name === 'string' && map.name.trim().length > 0 ? map.name.trim().slice(0, 40) : null;
  if (!name) return null;
  if (!isInt(map.width, 5, 50) || !isInt(map.height, 5, 50)) return null;
  if (typeof map.tilesB64 !== 'string' || map.tilesB64.length === 0 || map.tilesB64.length > 16384) return null;
  if (map.tilesB64.length < (map.width as number) * (map.height as number)) return null;
  if (!Array.isArray(map.units) || map.units.length > 200) return null;
  const units: InlineMap['units'] = [];
  for (const raw of map.units) {
    if (!raw || typeof raw !== 'object') return null;
    const unit = raw as Record<string, unknown>;
    if (!isInt(unit.type, 0, 11) || !isInt(unit.faction, 1, 6)) return null;
    if (!isInt(unit.x, 0, 50) || !isInt(unit.y, 0, 50)) return null;
    units.push({ type: unit.type as number, faction: unit.faction as number, x: unit.x as number, y: unit.y as number });
  }
  return { name, width: map.width as number, height: map.height as number, tilesB64: map.tilesB64, units };
}

/** Decode a normalized inline map into engine-shaped tiles (validates base64). */
export function decodeInlineMap(map: InlineMap): { width: number; height: number; tiles: Uint8Array; units: InlineMap['units'] } | null {
  let binary: string;
  try {
    binary = atob(map.tilesB64);
  } catch {
    return null;
  }
  if (binary.length < map.width * map.height) return null;
  const tiles = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) tiles[i] = binary.charCodeAt(i);
  return { width: map.width, height: map.height, tiles, units: map.units };
}
