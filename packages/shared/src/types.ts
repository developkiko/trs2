export type FactionName = 'blue' | 'red' | 'green' | 'black' | 'yellow' | 'violet';

export interface TileTypeDef {
  id: number;
  stepsRequired: number;
  defenceBonus: number;
  background: string;
  foreground: string;
}

export interface TileDef {
  id: number;
  terrainType: number;
  smallTile: number;
}

export interface TilesetData {
  types: TileTypeDef[];
  tiles: TileDef[];
}

export interface UnitData {
  name: string;
  moveRange: number;
  attackMin: number;
  attackMax: number;
  defence: number;
  maxAttackRange: number;
  minAttackRange: number;
  cost: number;
  characterPositions: Array<{ x: number; y: number }>;
  properties: number[];
  abilities: number[];
}

export interface SpriteFrameDef {
  index: number;
  sourceIndex: number;
  transform: number;
  translateX: number;
  translateY: number;
}

export interface SpriteMeta {
  name: string;
  frameCount: number;
  frameWidth: number;
  frameHeight: number;
  align: number;
  frameDelayMs: number;
  frames: SpriteFrameDef[];
  sequences: number[][];
}

export interface MapUnit {
  type: number;
  faction: number;
  x: number;
  y: number;
}

export interface SkirmishMap {
  id: string;
  name: string;
  width: number;
  height: number;
  tiles: Uint8Array;
  units: MapUnit[];
}

export interface SettingsState {
  music: boolean;
  sound: boolean;
  backgroundMode: 'sea' | 'snow' | 'color' | 'image';
  backgroundColor: string;
  backgroundImage?: string;
  backgroundFit?: 'cover' | 'contain' | 'fill' | 'none';
  backgroundDarkness?: number;
  backgroundOverlay?: string;
  zoom?: number;
}

export interface RuntimeUnit extends MapUnit {
  id: number;
  hp: number;
  maxHp: number;
  level: number;
  exp: number;
  attackBonus: number;
  defenceBonus: number;
  poisonTurns: number;
  buffTurns: number;
  pixelX: number;
  pixelY: number;
  startX: number;
  startY: number;
  startPixelX: number;
  startPixelY: number;
  finished: boolean;
  moved: boolean;
  selected: boolean;
  moving: boolean;
  forcedMove: boolean;
  movePath: Array<{ x: number; y: number }>;
  moveTargetIndex: number;
  smoke: Array<{ x: number; y: number; frame: number; life: number }>;
}

export interface PathPreview {
  reachable: boolean[][];
  path: Array<{ x: number; y: number }>;
  end: { x: number; y: number } | null;
}
