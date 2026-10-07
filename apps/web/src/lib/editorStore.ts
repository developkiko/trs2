'use client';

import { create } from 'zustand';
import {
  ALL_FACTION_NAMES,
  UNIT_NAMES,
  customCastleTile,
  customVillageTile,
  getBuildingOwner,
  type SkirmishMap,
} from '@trs/shared';

export interface EditorUnit {
  type: number;
  faction: number; // 1-based, same scale as engine MapUnit
  x: number;
  y: number;
  locked?: boolean;
}

export interface EditorState {
  mapId: string; // 'new' | 'official:<id>' | 'user:<id>' | 'cloud:<uuid>'
  name: string;
  width: number;
  height: number;
  tiles: number[];
  caps: number[];
  units: EditorUnit[];
  selectedFaction: number; // 0..5 (slot index; tiles use custom*(faction))
  selectedTile: number;
  selectedUnitType: number;
  brushMode: 'tile' | 'unit';
  brushSize: 1 | 2;
  savedAt?: number;
  // cloud-only metadata (never persisted to localStorage — only user: maps are)
  cloudMine?: boolean;
  cloudVisibility?: string;
}

export const USER_MAPS_KEY = 'trs-user-maps';
const MIN_SIZE = 5;
const MAX_SIZE = 50;

export function tileTypeOfEditor(tile: number): number {
  if (tile === 99) return 9;
  if (tile >= 100 && tile < 112) return tile % 2 === 1 ? 9 : 7;
  if (tile >= 120 && tile < 126) return 8;
  if (tile === 36) return 8;
  if (tile === 37) return 7;
  if (tile >= 38 && tile <= 46) return tile % 2 === 1 ? 9 : 8;
  if (tile >= 31 && tile <= 35) return 7;
  if (tile === 28 || tile === 29 || tile === 30) return 6;
  if (tile === 17) return 11;
  if (tile === 47) return 10;
  if (tile >= 0 && tile <= 14) return 5;
  if (tile === 15 || tile === 16) return 2;
  if (tile === 18 || tile === 33 || tile === 35) return 3;
  if (tile === 19 || tile === 20) return 4;
  if (tile >= 21 && tile <= 27) return 0;
  return 0;
}

function editorOwner(tile: number): number {
  // 0-based faction scale, -1 = neutral
  if (tile >= 100 && tile < 112) return (tile - 100) >> 1;
  if (tile >= 38 && tile <= 46) return (tile - 38) >> 1;
  if (tile >= 120 && tile < 126) return tile - 120;
  return -1;
}

export function editorStateToMap(state: EditorState, id: string): SkirmishMap {
  return {
    id,
    name: state.name || id,
    width: state.width,
    height: state.height,
    tiles: new Uint8Array(state.tiles),
    units: state.units.map((unit) => ({ type: unit.type, faction: unit.faction, x: unit.x, y: unit.y })),
  };
}

function index(x: number, y: number, width: number): number {
  return y * width + x;
}

interface EditorSnapshot {
  width: number;
  height: number;
  tiles: number[];
  caps: number[];
  units: EditorUnit[];
}

function snapshotOf(editor: EditorState): EditorSnapshot {
  return { width: editor.width, height: editor.height, tiles: [...editor.tiles], caps: [...editor.caps], units: editor.units.map((unit) => ({ ...unit })) };
}

const HISTORY_LIMIT = 100;
const STROKE_COALESCE_MS = 500;

export interface EditorSelection {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface EditorClipboard {
  w: number;
  h: number;
  tiles: number[];
  caps: number[];
  units: EditorUnit[];
}

interface EditorStoreState {
  editor: EditorState | null;
  dirty: boolean;
  selection: EditorSelection | null;
  clipboard: EditorClipboard | null;
  pasteArmed: boolean;
  setBrushSize(size: 1 | 2): void;
  setSelection(rect: EditorSelection | null): void;
  copySelection(): { w: number; h: number } | null;
  armPaste(): boolean;
  cancelSelectTools(): void;
  pasteAt(x: number, y: number): boolean;
  undoStack: EditorSnapshot[];
  redoStack: EditorSnapshot[];
  lastHistoryAt: number;
  pushHistory(): void;
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  openNew(): void;
  openOfficial(map: SkirmishMap): void;
  openUser(state: EditorState): void;
  openCloud(map: SkirmishMap, opts?: { mine?: boolean; visibility?: string }): void;
  close(): void;
  setName(name: string): void;
  resize(width: number, height: number): void;
  setFaction(faction: number): void;
  selectTile(tile: number): void;
  selectUnit(type: number): void;
  paint(x: number, y: number, erase: boolean): void;
  normalizedSave(): EditorState;
  exportJson(): string;
  validate(): { playable: boolean; castleFactions: number[]; issues: string[] };
}

function blankState(): EditorState {
  return {
    mapId: 'new',
    name: 'My Map',
    width: 15,
    height: 15,
    tiles: Array.from({ length: 15 * 15 }, () => 17),
    caps: Array.from({ length: 15 * 15 }, () => 0),
    units: [],
    selectedFaction: 0,
    selectedTile: 17,
    selectedUnitType: 0,
    brushMode: 'tile',
    brushSize: 1,
  };
}

export const useEditorStore = create<EditorStoreState>((set, get) => ({
  editor: null,
  dirty: false,
  undoStack: [],
  redoStack: [],
  lastHistoryAt: 0,
  selection: null,
  clipboard: null,
  pasteArmed: false,

  setBrushSize(size) {
    const { editor } = get();
    if (!editor) return;
    set({ editor: { ...editor, brushSize: size } });
  },

  setSelection(rect) {
    set({ selection: rect });
  },

  copySelection() {
    const { editor, selection } = get();
    if (!editor || !selection) return null;
    const x0 = Math.max(0, Math.min(selection.x0, selection.x1));
    const x1 = Math.min(editor.width - 1, Math.max(selection.x0, selection.x1));
    const y0 = Math.max(0, Math.min(selection.y0, selection.y1));
    const y1 = Math.min(editor.height - 1, Math.max(selection.y0, selection.y1));
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    if (w < 1 || h < 1) return null;
    const tiles: number[] = [];
    const caps: number[] = [];
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const i = index(x, y, editor.width);
        tiles.push(editor.tiles[i]);
        caps.push(editor.caps[i]);
      }
    }
    const units = editor.units
      .filter((unit) => unit.x >= x0 && unit.x <= x1 && unit.y >= y0 && unit.y <= y1)
      .map((unit) => ({ ...unit, x: unit.x - x0, y: unit.y - y0 }));
    const clipboard = { w, h, tiles, caps, units };
    set({ clipboard, pasteArmed: false });
    return { w, h };
  },

  armPaste() {
    const { clipboard } = get();
    if (!clipboard) return false;
    set({ pasteArmed: true });
    return true;
  },

  cancelSelectTools() {
    set({ selection: null, pasteArmed: false });
  },

  pasteAt(x, y) {
    const { editor, clipboard } = get();
    if (!editor || !clipboard) return false;
    // a paste is one discrete undo step (ignore stroke coalescing)
    const { undoStack } = get();
    set({
      undoStack: [...undoStack.slice(-HISTORY_LIMIT + 1), snapshotOf(editor)],
      redoStack: [],
      lastHistoryAt: 0,
    });
    const tiles = [...editor.tiles];
    const caps = [...editor.caps];
    let units = [...editor.units];
    for (let dy = 0; dy < clipboard.h; dy += 1) {
      for (let dx = 0; dx < clipboard.w; dx += 1) {
        const tx = x + dx;
        const ty = y + dy;
        if (tx < 0 || ty < 0 || tx >= editor.width || ty >= editor.height) continue;
        const si = dy * clipboard.w + dx;
        const ti = index(tx, ty, editor.width);
        if (tileTypeOfEditor(tiles[ti]) === 9 && ty > 0) caps[index(tx, ty - 1, editor.width)] = 0;
        tiles[ti] = clipboard.tiles[si];
        caps[ti] = clipboard.caps[si];
        if (tileTypeOfEditor(clipboard.tiles[si]) === 9 && ty > 0) caps[index(tx, ty - 1, editor.width)] = 99;
      }
    }
    // buffer units land on their relative spots; targets inside the paste area are replaced
    for (const unit of clipboard.units) {
      const tx = x + unit.x;
      const ty = y + unit.y;
      if (tx < 0 || ty < 0 || tx >= editor.width || ty >= editor.height) continue;
      units = units.filter((existing) => !(existing.x === tx && existing.y === ty));
      units.push({ ...unit, x: tx, y: ty });
    }
    set({ editor: { ...editor, tiles, caps, units }, dirty: true });
    return true;
  },

  pushHistory() {
    const { editor, undoStack, lastHistoryAt } = get();
    if (!editor) return;
    const now = Date.now();
    if (now - lastHistoryAt <= STROKE_COALESCE_MS) return; // same brush stroke: undo returns to pre-stroke
    set({
      undoStack: [...undoStack.slice(-HISTORY_LIMIT + 1), snapshotOf(editor)],
      redoStack: [],
      lastHistoryAt: now,
    });
  },

  canUndo() {
    return get().undoStack.length > 0;
  },

  canRedo() {
    return get().redoStack.length > 0;
  },

  undo() {
    const { editor, undoStack, redoStack } = get();
    if (!editor || undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    set({
      editor: { ...editor, ...previous, tiles: [...previous.tiles], caps: [...previous.caps], units: previous.units.map((unit) => ({ ...unit })) },
      undoStack: undoStack.slice(0, -1),
      redoStack: [...redoStack.slice(-HISTORY_LIMIT + 1), snapshotOf(editor)],
      dirty: true,
    });
  },

  redo() {
    const { editor, undoStack, redoStack } = get();
    if (!editor || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    set({
      editor: { ...editor, ...next, tiles: [...next.tiles], caps: [...next.caps], units: next.units.map((unit) => ({ ...unit })) },
      redoStack: redoStack.slice(0, -1),
      undoStack: [...undoStack.slice(-HISTORY_LIMIT + 1), snapshotOf(editor)],
      dirty: true,
    });
  },

  openNew() {
    set({ undoStack: [], redoStack: [], lastHistoryAt: 0, editor: blankState(), dirty: false });
  },

  openOfficial(map) {
    const state: EditorState = {
      mapId: `official:${map.id}`,
      name: map.name,
      width: map.width,
      height: map.height,
      tiles: Array.from(map.tiles),
      caps: Array.from({ length: map.width * map.height }, () => 0),
      units: map.units.map((unit) => ({ type: unit.type, faction: unit.faction, x: unit.x, y: unit.y })),
      selectedFaction: 0,
      selectedTile: 17,
      selectedUnitType: 0,
      brushMode: 'tile',
    brushSize: 1,
    };
    // rebuild castle caps from castle tiles
    for (let y = 1; y < state.height; y += 1) {
      for (let x = 0; x < state.width; x += 1) {
        if (tileTypeOfEditor(state.tiles[index(x, y, state.width)]) === 9) {
          state.caps[index(x, y - 1, state.width)] = 99;
        }
      }
    }
    set({ undoStack: [], redoStack: [], lastHistoryAt: 0, editor: state, dirty: false });
  },

  openUser(saved) {
    set({ undoStack: [], redoStack: [], lastHistoryAt: 0, editor: { ...saved }, dirty: false });
  },

  openCloud(map, opts) {
    const state: EditorState = {
      mapId: map.id.startsWith('cloud:') ? map.id : `cloud:${map.id}`,
      name: map.name,
      width: map.width,
      height: map.height,
      tiles: Array.from(map.tiles),
      caps: Array.from({ length: map.width * map.height }, () => 0),
      units: map.units.map((unit) => ({ type: unit.type, faction: unit.faction, x: unit.x, y: unit.y })),
      selectedFaction: 0,
      selectedTile: 17,
      selectedUnitType: 0,
      brushMode: 'tile',
      brushSize: 1,
      cloudMine: opts?.mine,
      cloudVisibility: opts?.visibility,
    };
    // rebuild castle caps from castle tiles
    for (let y = 1; y < state.height; y += 1) {
      for (let x = 0; x < state.width; x += 1) {
        if (tileTypeOfEditor(state.tiles[index(x, y, state.width)]) === 9) {
          state.caps[index(x, y - 1, state.width)] = 99;
        }
      }
    }
    set({ undoStack: [], redoStack: [], lastHistoryAt: 0, editor: state, dirty: false });
  },

  close() {
    set({ undoStack: [], redoStack: [], lastHistoryAt: 0, editor: null, dirty: false });
  },

  setName(name) {
    const { editor } = get();
    if (!editor) return;
    set({ editor: { ...editor, name }, dirty: true });
  },

  resize(width, height) {
    const { editor } = get();
    if (!editor) return;
    const w = Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(width) || editor.width));
    const h = Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(height) || editor.height));
    if (w === editor.width && h === editor.height) return;
    const tiles = Array.from({ length: w * h }, (_, i) => {
      const x = i % w;
      const y = Math.floor(i / w);
      return x < editor.width && y < editor.height ? editor.tiles[index(x, y, editor.width)] : 17;
    });
    const caps = Array.from({ length: w * h }, (_, i) => {
      const x = i % w;
      const y = Math.floor(i / w);
      return x < editor.width && y < editor.height ? editor.caps[index(x, y, editor.width)] : 0;
    });
    const units = editor.units.filter((unit) => unit.x < w && unit.y < h);
    set({
      editor: { ...editor, width: w, height: h, tiles, caps, units },
      undoStack: [...get().undoStack.slice(-HISTORY_LIMIT + 1), snapshotOf(editor)],
      redoStack: [],
      lastHistoryAt: Date.now(),
      dirty: true,
    });
  },

  setFaction(faction) {
    const { editor } = get();
    if (!editor) return;
    set({ editor: { ...editor, selectedFaction: faction } });
  },

  selectTile(tile) {
    const { editor } = get();
    if (!editor) return;
    set({ editor: { ...editor, selectedTile: tile, brushMode: 'tile' } });
  },

  selectUnit(type) {
    const { editor } = get();
    if (!editor) return;
    set({ editor: { ...editor, selectedUnitType: type, brushMode: 'unit' } });
  },

  paint(x, y, erase) {
    const { editor } = get();
    if (!editor) return;
    if (x < 0 || y < 0 || x >= editor.width || y >= editor.height) return;
    get().pushHistory();
    const width = editor.width;
    const tiles = [...editor.tiles];
    const caps = [...editor.caps];
    let units = [...editor.units];
    // the 2x2 brush applies to tiles only; units are always placed singly
    const size = editor.brushMode === 'tile' && editor.brushSize === 2 ? 2 : 1;
    const cells: Array<{ x: number; y: number }> = [];
    for (let dy = 0; dy < size; dy += 1) {
      for (let dx = 0; dx < size; dx += 1) {
        const cx = x + dx;
        const cy = y + dy;
        if (cx < editor.width && cy < editor.height) cells.push({ x: cx, y: cy });
      }
    }

    if (erase) {
      // right-click: remove units first, otherwise reset tiles to snow
      let removedUnit = false;
      for (const cell of cells) {
        if (units.some((unit) => unit.x === cell.x && unit.y === cell.y)) {
          removedUnit = true;
          break;
        }
      }
      if (removedUnit) {
        units = units.filter((unit) => !cells.some((cell) => cell.x === unit.x && cell.y === unit.y));
      } else {
        for (const cell of cells) {
          const i = index(cell.x, cell.y, width);
          if (tileTypeOfEditor(tiles[i]) === 9 && cell.y > 0) caps[index(cell.x, cell.y - 1, width)] = 0;
          tiles[i] = 17;
        }
        units = units.filter((unit) => !cells.some((cell) => cell.x === unit.x && cell.y === unit.y));
      }
      set({ editor: { ...editor, tiles, caps, units }, dirty: true });
      return;
    }

    if (editor.brushMode === 'unit') {
      // place/toggle unit (not on colored castles: kings are auto-locked there)
      const i = index(x, y, width);
      const tile = tiles[i];
      const isColoredCastle = tileTypeOfEditor(tile) === 9 && editorOwner(tile) >= 0;
      if (isColoredCastle) return;
      const faction = editor.selectedFaction + 1;
      const existing = units.find((unit) => unit.x === x && unit.y === y);
      if (existing && !existing.locked && existing.type === editor.selectedUnitType && existing.faction === faction) {
        units = units.filter((unit) => !(unit.x === x && unit.y === y));
      } else if (!existing?.locked) {
        units = units.filter((unit) => !(unit.x === x && unit.y === y));
        units.push({ type: editor.selectedUnitType, faction, x, y });
      }
      set({ editor: { ...editor, units }, dirty: true });
      return;
    }

    const raw = editor.selectedTile;
    const tile = raw === 100
      ? customVillageTile(editor.selectedFaction)
      : raw === 101
        ? customCastleTile(editor.selectedFaction)
        : raw;

    for (const cell of cells) {
      const i = index(cell.x, cell.y, width);
      // maintain caps (castle tops)
      if (tileTypeOfEditor(tiles[i]) === 9 && cell.y > 0) caps[index(cell.x, cell.y - 1, width)] = 0;
      tiles[i] = tile;
      if (tileTypeOfEditor(tile) === 9 && cell.y > 0) caps[index(cell.x, cell.y - 1, width)] = 99;

      // colored castle auto-places a locked king; other placements clear it
      const owner = editorOwner(tile);
      if (tileTypeOfEditor(tile) === 9 && owner >= 0) {
        units = units.filter((unit) => !(unit.x === cell.x && unit.y === cell.y));
        units.push({ type: 9, faction: owner + 1, x: cell.x, y: cell.y, locked: true });
      } else {
        units = units.filter((unit) => !(unit.x === cell.x && unit.y === cell.y && unit.locked));
      }
    }

    set({ editor: { ...editor, tiles, caps, units }, dirty: true });
  },

  normalizedSave(): EditorState {
    const { editor } = get();
    if (!editor) return blankState();
    const state: EditorState = { ...editor, tiles: [...editor.tiles], caps: [...editor.caps], units: [...editor.units] };
    const width = state.width;

    // factions that own at least one castle
    const castleFactions = new Set<number>();
    for (const tile of state.tiles) {
      if (tileTypeOfEditor(tile) === 9) {
        const owner = editorOwner(tile);
        if (owner >= 0) castleFactions.add(owner);
      }
    }
    // neutralize owned buildings without a castle
    for (let i = 0; i < state.tiles.length; i += 1) {
      const tile = state.tiles[i];
      const type = tileTypeOfEditor(tile);
      const owner = editorOwner(tile);
      if (owner >= 0 && !castleFactions.has(owner)) {
        state.tiles[i] = type === 9 ? 99 : type === 7 ? 37 : 36;
      }
    }
    // drop units of castleless factions
    state.units = state.units.filter((unit) => castleFactions.has(unit.faction - 1));
    void width;
    state.savedAt = Date.now();
    return state;
  },

  exportJson(): string {
    const state = get().normalizedSave();
    // JSON maps keep the original AE2 column-major layout and 0-based unit factions.
    const columnMajor: number[] = new Array(state.width * state.height);
    for (let x = 0; x < state.width; x += 1) {
      for (let y = 0; y < state.height; y += 1) {
        columnMajor[x * state.height + y] = state.tiles[index(x, y, state.width)];
      }
    }
    return JSON.stringify(
      {
        id: state.mapId === 'new' ? 'user' : state.mapId.replace(/^(official|user|cloud):/, ''),
        name: state.name,
        width: state.width,
        height: state.height,
        tiles: columnMajor,
        units: state.units.map((unit) => ({ type: unit.type, faction: unit.faction - 1, x: unit.x, y: unit.y })),
      },
      null,
      2,
    );
  },

  validate() {
    const { editor } = get();
    if (!editor) return { playable: false, castleFactions: [], issues: ['no editor state'] };
    const castleFactions = new Set<number>();
    for (const tile of editor.tiles) {
      if (tileTypeOfEditor(tile) === 9) {
        const owner = editorOwner(tile);
        if (owner >= 0) castleFactions.add(owner);
      }
    }
    const factions = [...castleFactions].sort((a, b) => a - b);
    const issues: string[] = [];
    if (factions.length < 2) issues.push('need2castles');
    for (const faction of factions) {
      const hasKing = editor.units.some((unit) => unit.faction === faction + 1 && unit.type === 9);
      if (!hasKing) issues.push(`noking:${faction}`);
    }
    return { playable: factions.length >= 2 && issues.length === 0, castleFactions: factions, issues };
  },
}));

export const EDITOR_PALETTE: Array<{ id: string; tiles: number[] }> = [
  { id: 'water', tiles: [5, 7, 14, 11, 13, 10, 12, 9, 1, 3, 0, 2, 8, 6, 4] },
  { id: 'land', tiles: [17, 18, 27, 24, 30, 15, 19, 22, 23, 21, 16, 20, 26, 25, 29] },
  { id: 'buildings', tiles: [36, 37, 100, 99, 101, 31, 32, 33, 34, 35] },
];

export function factionColorOf(faction: number): string {
  return ALL_FACTION_NAMES[faction] ?? 'blue';
}

export function unitNameOf(type: number): string {
  return UNIT_NAMES[type] ?? 'soldier';
}
