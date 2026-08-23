export type Lang = 'ru' | 'en';

export interface BattleSetup {
  mapId: string;
  money: number;
  maxUnits: number;
  graveLife: number;
  turnTime: number;
  maxUnitLevel: number;
  slots: Array<{ color: string; controller: 'human' | 'ai' | 'closed'; team: number; nickname?: string }>;
}

export interface EditorState {
  id?: string;
  name: string;
  width: number;
  height: number;
  tiles: number[];
  caps: number[];
  units: Array<{ type: number; faction: number; x: number; y: number; locked?: boolean }>;
  selectedFaction: number;
  selectedTile: number;
  selectedUnitType: number;
  activeLayer: 'tiles' | 'units';
  brushMode: 'tile' | 'unit';
  mapId?: string;
  savedAt?: number;
}

export interface Grave {
  x: number;
  y: number;
  turnsLeft: number;
}
