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
