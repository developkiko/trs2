import type { MapUnit, SkirmishMap, SpriteFrameDef, SpriteMeta, TilesetData, UnitData } from '@trs/shared';
import { CAMPAIGN_NAMES, SKIRMISH_NAMES, TILE_SIZE, UNIT_NAMES } from '@trs/shared';

function cleanLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/;.*/, '').trim())
    .filter(Boolean);
}

export function parseTileset(text: string): TilesetData {
  const types: TilesetData['types'] = [];
  const tiles: TilesetData['tiles'] = [];

  for (const line of cleanLines(text)) {
    const parts = line.split(/\s+/);

    if (parts[0].toLowerCase() === 'typedef') {
      const id = Number(parts[1]);
      types[id] = {
        id,
        stepsRequired: Number(parts[2]),
        defenceBonus: Number(parts[3]),
        background: parts[4],
        foreground: parts[5],
      };
    }

    if (parts[0].toLowerCase() === 'tiledef') {
      const id = Number(parts[1]);
      tiles[id] = {
        id,
        terrainType: Number(parts[2]),
        smallTile: Number(parts[3]),
      };
    }
  }

  return { types: types.filter(Boolean), tiles: tiles.filter(Boolean) };
}

export function parseUnitData(name: string, text: string): UnitData {
  const data: UnitData = {
    name,
    moveRange: 0,
    attackMin: 0,
    attackMax: 0,
    defence: 0,
    maxAttackRange: 0,
    minAttackRange: 0,
    cost: 0,
    characterPositions: [],
    properties: [],
    abilities: [],
  };

  for (const line of cleanLines(text)) {
    const parts = line.split(/\s+/);
    const command = parts[0].toLowerCase();

    if (command === 'moverange') data.moveRange = Number(parts[1]);
    if (command === 'attack') {
      data.attackMin = Number(parts[1]);
      data.attackMax = Number(parts[2]);
    }
    if (command === 'defence') data.defence = Number(parts[1]);
    if (command === 'attackrange') {
      // Original AEII writes "AttackRange <max> <min>" (max first).
      data.maxAttackRange = Number(parts[1]);
      data.minAttackRange = Number(parts[2]);
    }
    if (command === 'cost') data.cost = Number(parts[1]);
    if (command === 'charpos') {
      data.characterPositions[Number(parts[1])] = {
        x: Number(parts[2]),
        y: Number(parts[3]),
      };
    }
    if (command === 'hasproperty') {
      data.properties.push(Number(parts[1]));
      data.abilities.push(Number(parts[1]));
    }
  }

  data.characterPositions = data.characterPositions.filter(Boolean);
  return data;
}

export function parseSpriteMeta(name: string, text: string): SpriteMeta {
  let frameCount = 0;
  let frameWidth = TILE_SIZE;
  let frameHeight = TILE_SIZE;
  let align = 0;
  let frameDelayMs = 0;
  const rawFrames: Array<{ sourceIndex: number; transform: number }> = [];
  const translate = new Map<number, { x: number; y: number }>();
  const sequences: number[][] = [];

  for (const line of cleanLines(text)) {
    const parts = line.split(/\s+/);
    const command = parts[0].toLowerCase();

    if (command === 'framecount') frameCount = Number(parts[1]);
    if (command === 'framewidth') frameWidth = Number(parts[1]);
    if (command === 'frameheight') frameHeight = Number(parts[1]);
    if (command === 'align') align = Number(parts[1]);
    if (command === 'framedelay') frameDelayMs = Number(parts[1]) * 50;
    if (command === 'framedef') {
      rawFrames[Number(parts[1])] = {
        sourceIndex: Number(parts[2]),
        transform: Number(parts[3]),
      };
    }
    if (command === 'translate') {
      translate.set(Number(parts[1]), { x: Number(parts[2]), y: Number(parts[3]) });
    }
    if (command === 'frameseq') {
      const index = Number(parts[1]);
      const count = Number(parts[2]);
      sequences[index] = parts.slice(3, 3 + count).map(Number);
    }
  }

  const frames: SpriteFrameDef[] = Array.from({ length: frameCount }, (_, index) => {
    const frame = rawFrames[index] ?? { sourceIndex: index, transform: 0 };
    const shift = translate.get(index) ?? { x: 0, y: 0 };

    return {
      index,
      sourceIndex: frame.sourceIndex,
      transform: frame.transform,
      translateX: shift.x,
      translateY: shift.y,
    };
  });

  return {
    name,
    frameCount,
    frameWidth,
    frameHeight,
    align,
    frameDelayMs,
    frames,
    sequences: sequences.filter(Boolean),
  };
}

const OLD_TO_NEW_TILE: Record<number, number> = {
  // Original AE2: 37/38 = NEUTRAL village/castle; faction buildings are
  // 37 + fraction*2 + parity with fraction 1..5 (J2ME: fraction 0 is the
  // neutral grey). Runtime tiles: 100+2f = faction village, 101+2f = castle.
  37: 37, 38: 99,
  39: 100, 40: 101,
  41: 102, 42: 103,
  43: 104, 44: 105,
  45: 106, 46: 107,
};

export function remapTile(tile: number): number {
  return OLD_TO_NEW_TILE[tile] ?? tile;
}

export function parseAemMap(id: string, bytes: ArrayBuffer): SkirmishMap {
  const view = new DataView(bytes);
  const width = view.getInt32(0, false);
  const height = view.getInt32(4, false);
  const tileCount = width * height;
  const rawTiles = new Uint8Array(bytes, 8, tileCount);
  const tiles = new Uint8Array(tileCount);
  // Original AEII writes mapData[x][y]: the file is column-major.
  // The runtime stores a row-major buffer, so transpose while parsing.
  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) {
      const sourceIndex = x * height + y;
      const targetIndex = y * width + x;
      tiles[targetIndex] = remapTile(rawTiles[sourceIndex]);
    }
  }
  let offset = 8 + tileCount;
  const units: MapUnit[] = [];

  if (offset + 4 <= view.byteLength) {
    const ignoredBlockCount = view.getInt32(offset, false);
    offset += 4 + Math.max(0, ignoredBlockCount) * 4;
  }

  if (offset + 4 <= view.byteLength) {
    const unitCount = view.getInt32(offset, false);
    offset += 4;

    for (let i = 0; i < unitCount && offset + 5 <= view.byteLength; i += 1) {
      const encoded = view.getUint8(offset);
      offset += 1;
      const x = Math.floor(view.getInt16(offset, false) / TILE_SIZE);
      offset += 2;
      const y = Math.floor(view.getInt16(offset, false) / TILE_SIZE);
      offset += 2;

      // AE2 encodes unit factions 0-based while buildings are 1-based
      // (unit faction 0 owns the castle stored as owner 1). Normalizing to a
      // 1-based scale keeps units and buildings in the same coordinate system.
      units.push({
        type: encoded % UNIT_NAMES.length,
        faction: Math.floor(encoded / UNIT_NAMES.length) + 1,
        x,
        y,
      });
    }
  }

  return finalizeMap(id, { id, name: undefined, width, height, tiles, units });
}

export function parseJsonMap(id: string, text: string): SkirmishMap | null {
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const width = Number(data.width);
  const height = Number(data.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const count = width * height;
  const tiles = new Uint8Array(count);
  const rawTiles = data.tiles;
  // JSON exports preserve the original AEII column-major sequence.
  // Normalize both array and object forms to the runtime's row-major buffer.
  if (rawTiles instanceof Array) {
    for (let sourceIndex = 0; sourceIndex < count; sourceIndex += 1) {
      const x = Math.floor(sourceIndex / height);
      const y = sourceIndex % height;
      const targetIndex = y * width + x;
      tiles[targetIndex] = remapTile(Number(rawTiles[sourceIndex] ?? 0) & 0xff);
    }
  } else if (rawTiles && typeof rawTiles === 'object') {
    for (let sourceIndex = 0; sourceIndex < count; sourceIndex += 1) {
      const x = Math.floor(sourceIndex / height);
      const y = sourceIndex % height;
      const targetIndex = y * width + x;
      tiles[targetIndex] = remapTile(Number(rawTiles[sourceIndex] ?? 0) & 0xff);
    }
  }
  const units: MapUnit[] = Array.isArray(data.units)
    ? data.units
        .map((unit: any) => ({
          // JSON exports were produced from .aem with the original 0-based unit
          // factions; apply the same +1 normalization as the binary parser.
          type: Number(unit?.type) & 0xff,
          faction: (Number(unit?.faction) & 0xff) + 1,
          x: Number(unit?.x) | 0,
          y: Number(unit?.y) | 0,
        }))
        .filter((unit: MapUnit) => unit.type >= 0 && unit.type < UNIT_NAMES.length && unit.x >= 0 && unit.y >= 0)
    : [];
  return finalizeMap(id, { id, name: data.name, width, height, tiles, units });
}

function finalizeMap(id: string, partial: { id: string; name?: string; width: number; height: number; tiles: Uint8Array; units: MapUnit[] }): SkirmishMap {
  const numericId = Number(id.replace(/\D/g, ''));
  const fromSkirmish = SKIRMISH_NAMES[numericId];
  const fromCampaign = CAMPAIGN_NAMES[numericId];
  return {
    id,
    name: partial.name ?? fromSkirmish ?? fromCampaign ?? id.toUpperCase(),
    width: partial.width,
    height: partial.height,
    tiles: partial.tiles,
    units: partial.units,
  };
}
