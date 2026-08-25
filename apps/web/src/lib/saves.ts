/** Local save-slot storage, extracted from gameStore for testability. */

import type { WireSnapshot } from '@trs/shared';
import type { BattleSetup } from './gameStore';

export interface SaveRecord {
  id: string;
  name: string;
  savedAt: number;
  mapId: string;
  mapName: string;
  snapshot: WireSnapshot;
  setup: BattleSetup;
}

const SAVES_KEY = 'trs-saves';
const SAVES_LIMIT = 20;

export function loadSaves(): SaveRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SAVES_KEY);
    if (raw) return JSON.parse(raw) as SaveRecord[];
  } catch {
    // ignore broken save storage
  }
  return [];
}

export function persistSaves(saves: SaveRecord[]): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(SAVES_KEY, JSON.stringify(saves));
}

export function appendSave(saves: SaveRecord[], record: SaveRecord): SaveRecord[] {
  return [record, ...saves].slice(0, SAVES_LIMIT);
}
