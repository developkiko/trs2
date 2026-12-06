'use client';

import { create } from 'zustand';
import { AssetManager } from '@trs/renderer';
import { GameEngine, ABILITY, planAiTurn, Rng, DEFAULT_RULES, type AiStep } from '@trs/engine';
import type { EngineUnit, GameEvent, Grave } from '@trs/engine';
import { snapshotToWire, wireToSnapshot, DEFAULT_SITE_SETTINGS, sanitizeSiteSettings, type SiteSettings } from '@trs/shared';
import {
  ALL_FACTION_NAMES,
  TILE_SIZE,
  T,
  UNIT_LABELS,
  UNIT_NAMES,
  type Lang,
  type PathPreview,
  type RuntimeUnit,
  type SkirmishMap,
} from '@trs/shared';
import { ABILITIES } from '@trs/shared';
import { USER_MAPS_KEY, useEditorStore, type EditorState } from './editorStore';
import { cloudDataToMap } from './mapPreview';
import { sound } from './sound';
import { loadSaves, persistSaves, appendSave } from './saves';
import { realtimeWebSocketUrl } from './realtimeWs';

export type { SaveRecord };

export type Screen = 'loading' | 'login' | 'menu' | 'setup' | 'game' | 'settings' | 'profile' | 'admin' | 'editor' | 'online' | 'support';

export interface SessionUser {
  username: string;
  role: 'user' | 'admin';
}

export interface BattleLogEntry {
  id: number;
  time: number;
  text: string;
}

export interface FactionMatchStats {
  kills: number;
  losses: number;
  captured: number;
  raised: number;
}

export interface MatchStats {
  startedAt: number;
  rounds: number;
  perFaction: Record<string, FactionMatchStats>;
}

/** Local-battle autosave payload (sessionStorage) for refresh recovery. */
export interface RestorePayload {
  snapshot: import('@trs/shared').WireSnapshot;
  mapName: string;
  team: boolean;
  aiFactions: number[];
  matchStats: MatchStats;
}

export interface CloudMap {
  id: string;
  name: string;
  width: number;
  height: number;
  visibility: string;
  status?: string;
  reviewNote?: string | null;
  mine: boolean;
  map: SkirmishMap | null;
}

export interface OnlinePlayer {
  uid: string;
  name: string;
  faction: number;
  ready: boolean;
  connected?: boolean;
}

export interface OnlineConfig {
  mapId: string;
  mapName: string;
  turnSeconds: number;
  money: number;
  maxUnits: number;
  victoryMode?: VictoryMode;
  victoryKills?: number;
  autoTimer?: boolean;
}

export interface ChatMessage {
  from: string;
  text: string;
  at: number;
  mine: boolean;
}

export interface OnlineSession {
  ws: WebSocket | null;
  matchId: string;
  uid?: string;
  status: 'connecting' | 'lobby' | 'running' | 'finished' | 'error';
  error: string;
  chat: ChatMessage[];
  chatOpen: boolean;
  chatUnread: number;
  chatBannedUntil: number | null;
  seatFaction: number | null;
  hostUid: string;
  players: OnlinePlayer[];
  config: OnlineConfig;
  version: number;
}

export interface SetupSlot {
  color: string;
  controller: 'human' | 'ai' | 'closed';
  team: number;
  nickname?: string;
}

export interface BattleSetup {
  mapId: string;
  money: number;
  maxUnits: number;
  graveLife: number;
  maxUnitLevel: number;
  victoryMode: 'default' | 'kings' | 'castles' | 'both';
  victoryKills: number;
  slots: SetupSlot[];
}

export type VictoryMode = BattleSetup['victoryMode'];

export interface PlayerSettings {
  music: boolean;
  sound: boolean;
  backgroundMode: 'snow' | 'water' | 'color';
  backgroundColor: string;
  showFps: boolean;
  showNet: boolean;
  dblTapFinish: boolean;
}

export const DEFAULT_SETTINGS: PlayerSettings = {
  music: true,
  sound: true,
  backgroundMode: 'snow',
  backgroundColor: '#090a08',
  showFps: true,
  showNet: true,
  dblTapFinish: true,
};

import type { SaveRecord } from './saves';

interface FxTarget {
  x: number;
  y: number;
}

export type Fx =
  | { kind: 'hit'; x: number; y: number }
  | { kind: 'spark'; x: number; y: number }
  | { kind: 'text'; x: number; y: number; text: string };

interface GameStoreState {
  screen: Screen;
  lang: Lang;
  user: SessionUser | null;
  assets: AssetManager | null;
  mapList: SkirmishMap[];
  campaignList: SkirmishMap[];
  userMaps: SkirmishMap[];
  cloudMaps: CloudMap[];
  serverAuth: boolean;
  siteSettings: SiteSettings;
  setup: BattleSetup | null;
  engine: GameEngine | null;
  map: SkirmishMap | null;
  viewUnits: RuntimeUnit[];
  graves: Grave[];
  selectedUnitId: number | null;
  pathPreview: PathPreview | null;
  attackMode: boolean;
  attackTargetIndex: number;
  version: number;
  turnFlash: { faction: number; label: string; id: number } | null;
  victory: { winnerTeam: number | null; winners: string; winnerFactions: number[] } | null;
  battleLog: BattleLogEntry[];
  matchStats: MatchStats;
  restorePrompt: boolean;
  restorePayload: RestorePayload | null;
  intentError: string | null;
  intentErrorAt: number;
  fps: number;
  gameStartedAt: number;

  init(): Promise<void>;
  refreshSiteSettings(): Promise<void>;
  initOnlineSetup(): void;
  toggleOfficialMapHidden(mapId: string): Promise<boolean>;
  resolveRestore(restore: boolean): void;
  setScreen(screen: Screen): void;
  setLang(lang: Lang): void;
  login(username: string, password: string): boolean;
  loginServer(username: string, password: string): Promise<{ ok: boolean; error?: string }>;
  registerServer(username: string, password: string): Promise<{ ok: boolean; error?: string }>;
  logout(): void;
  logoutServer(): Promise<void>;
  saveUserMapFromEditor(state: EditorState): string;
  saveCloudMapFromEditor(state: EditorState): Promise<{ ok: boolean; id?: string; error?: string }>;
  openCloudMapInEditor(cloudId: string): Promise<boolean>;
  deleteUserMap(id: string): void;
  openSetup(mapId: string): void;
  updateSetup(patch: Partial<BattleSetup>): void;
  updateSlot(index: number, patch: Partial<SetupSlot>): void;
  startBattle(): void;
  selectUnit(unitId: number | null): void;
  updatePreview(x: number, y: number): void;
  confirmMove(x: number, y: number): boolean;
  cancelMove(): boolean;
  enterAttackMode(): void;
  cycleAttackTarget(dir: number): void;
  attackCurrentTarget(): void;
  doSiege(x: number, y: number): void;
  buyUnit(type: number, x: number, y: number): boolean;
  capture(): void;
  raiseSkeleton(): void;
  waitUnit(): void;
  endTurn(): void;
  bumpFx(targets?: FxTarget[]): void;
  syncFromEngine(events: GameEvent[]): void;
  fxQueue: Fx[];
  finishMoveAnimation(unitId: number): void;
  buyModal: { open: boolean; x: number; y: number } | null;
  unitInfo: { open: boolean; unitId: number } | null;
  tileInfo: { open: boolean; x: number; y: number } | null;
  closeModals(): void;
  online: OnlineSession | null;
  realtimeUrl(): string;
  createOnlineLobby(opts: { name: string; mapId: string; turnSeconds: number; money?: number; maxUnits?: number; autoTimer?: boolean }): Promise<{ ok: boolean; id?: string; error?: string }>;
  connectOnline(matchId: string): Promise<void>;
  disconnectOnline(): void;
  sendIntent(kind: string, params?: Record<string, number | undefined>): void;
  toggleChat(open?: boolean): void;
  sendChat(text: string): void;
  aiFactions: number[];
  aiBusy: boolean;
  aiFocusUnitId: number | null;
  maybeRunAi(): void;
  runNextAiStep(): void;
  stopAi(): void;
  settings: PlayerSettings;
  setSettings(patch: Partial<PlayerSettings>): void;
  cursorTile: { x: number; y: number } | null;
  setCursorTile(tile: { x: number; y: number } | null): void;
  inspect: { move: boolean[][]; attack: boolean[][] } | null;
  inspectUnit(unitId: number): void;
  clearInspect(): void;
  lockedUnitId: number | null;
  gameMenuOpen: boolean;
  setGameMenuOpen(open: boolean): void;
  saves: SaveRecord[];
  saveGame(name?: string): boolean;
  loadSave(id: string): void;
  deleteSave(id: string): void;
  copyMapToUser(mapId: string): void;
  onlinePing: number | null;
  onlineNotice: string | null;
  onlineTimerExpires: number | null;
}

let assetsSingleton: AssetManager | null = null;

function sfxTurn(engine: GameEngine): void {
  const sfx = sound();
  sfx.playSfx('turn');
  void sfx.playMusic(engine.currentFaction % 2 === 1 ? 'battle_bad' : 'battle_good');
}

// AI step executor plumbing (module-scoped timer + queue)
let aiQueue: AiStep[] = [];
let aiTimer: ReturnType<typeof setTimeout> | null = null;
let pingInterval: ReturnType<typeof setInterval> | null = null;
// hotseat results are reported once per page session
let hotseatReported = false;

function scheduleAiStep(): void {
  if (aiTimer !== null) clearTimeout(aiTimer);
  aiTimer = setTimeout(() => {
    aiTimer = null;
    useGameStore.getState().runNextAiStep();
  }, 650);
}

function applyAiIntent(intent: AiStep[number]): void {
  const store = useGameStore.getState();
  const engine = store.engine;
  if (!engine) return;
  switch (intent.kind) {
    case 'buy': {
      const result = engine.buyUnit(intent.type!, intent.x!, intent.y!);
      if (result.ok) store.syncFromEngine(result.events);
      break;
    }
    case 'move': {
      const result = engine.moveUnit(intent.unitId!, intent.x!, intent.y!);
      if (result.ok) {
        const view = store.viewUnits.find((unit) => unit.id === intent.unitId);
        const moveEvent = result.events.find((event) => event.type === 'unitMoved') as
          | { type: 'unitMoved'; path: Array<{ x: number; y: number }> }
          | undefined;
        if (view && moveEvent && moveEvent.path.length > 1) {
          view.movePath = moveEvent.path.slice(1);
          view.moveTargetIndex = 0;
          view.moving = true;
        }
        useGameStore.setState({ aiFocusUnitId: intent.unitId ?? null, version: store.version + 1 });
      }
      break;
    }
    case 'attack': {
      const result = engine.attack(intent.unitId!, intent.targetId!);
      if (result.ok) store.syncFromEngine(result.events);
      useGameStore.setState({ aiFocusUnitId: intent.unitId ?? null });
      break;
    }
    case 'wait': {
      const result = engine.waitUnit(intent.unitId!);
      if (result.ok) store.syncFromEngine(result.events);
      break;
    }
    case 'raiseSkeleton': {
      const result = engine.raiseSkeleton(intent.unitId!);
      if (result.ok) store.syncFromEngine(result.events);
      break;
    }
    case 'siege': {
      const result = engine.siege(intent.unitId!, intent.x!, intent.y!);
      if (result.ok) {
        store.map?.tiles.set(engine.tiles);
        store.syncFromEngine(result.events);
      }
      break;
    }
    case 'capture': {
      const result = engine.capture(intent.unitId!);
      if (result.ok) {
        store.map?.tiles.set(engine.tiles);
        store.syncFromEngine(result.events);
      }
      break;
    }
    default:
      break;
  }
}

interface StoredUserMap {
  mapId: string;
  name: string;
  width: number;
  height: number;
  tiles: number[];
  caps?: number[];
  units: EditorState['units'];
  savedAt?: number;
}

function readStoredStates(): StoredUserMap[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(USER_MAPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((entry) => entry && typeof entry.width === 'number' && Array.isArray(entry.tiles)) : [];
  } catch {
    return [];
  }
}

function writeStoredStates(states: StoredUserMap[]): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(USER_MAPS_KEY, JSON.stringify(states));
}

function storedToSkirmishMap(entry: StoredUserMap): SkirmishMap {
  return {
    id: entry.mapId,
    name: entry.name,
    width: entry.width,
    height: entry.height,
    tiles: new Uint8Array(entry.tiles),
    units: (entry.units ?? []).map((unit) => ({ type: unit.type, faction: unit.faction, x: unit.x, y: unit.y })),
  };
}

function loadUserMaps(): SkirmishMap[] {
  return readStoredStates().map(storedToSkirmishMap);
}

function localGuestId(): string {
  if (typeof window === 'undefined') return 'server';
  let uid = localStorage.getItem('trs-guest-uid');
  if (!uid) {
    uid = Math.random().toString(36).slice(2, 10);
    localStorage.setItem('trs-guest-uid', uid);
  }
  return uid;
}

function loadSettingsFor(username: string | undefined): PlayerSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_SETTINGS };
  const key = `trs-settings:${username ?? 'guest'}`;
  try {
    const raw = localStorage.getItem(key);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    // ignore
  }
  return { ...DEFAULT_SETTINGS };
}

function buildMirrorEngine(wire: import('@trs/shared').WireSnapshot): GameEngine | null {
  const { assets } = useGameStore.getState();
  if (!assets) return null;
  const unitDataByType: Record<number, import('@trs/shared').UnitData> = {};
  UNIT_NAMES.forEach((name, type) => {
    const data = assets.unitData.get(name);
    if (data) unitDataByType[type] = data;
  });
  const snapshot = wireToSnapshot(wire);
  return GameEngine.fromSnapshot(
    { ...snapshot, kingKills: snapshot.kingKills ?? Array.from({ length: 6 }, () => 0), victory: snapshot.victory ?? null },
    { tileset: assets.tileset, unitDataByType },
  );
}

function playSoundsForEvents(events: GameEvent[]): void {
  const sfx = sound();
  let strikeIndex = 0;
  for (const event of events) {
    switch (event.type) {
      case 'strike':
        if (!event.dodged) sfx.playSfx(strikeIndex === 0 ? 'hit' : 'counter');
        strikeIndex += 1;
        break;
      case 'unitDied':
        sfx.playSfx('death');
        break;
      case 'levelUp':
        sfx.playSfx('levelup');
        break;
      case 'captured':
        sfx.playSfx('capture');
        break;
      case 'unitBought':
        sfx.playSfx('buy');
        break;
      case 'income':
        sfx.playSfx('coin');
        break;
      case 'matchFinished':
        sfx.playSfx('victory');
        break;
      default:
        break;
    }
  }
}

function collectFxFromEvents(events: GameEvent[], engine: GameEngine): Fx[] {
  const fx: Fx[] = [];
  playSoundsForEvents(events);
  for (const event of events) {
    if (event.type === 'strike') {
      const defender = engine.getUnit(event.defenderId);
      const x = defender?.x ?? 0;
      const y = defender?.y ?? 0;
      if (event.dodged) fx.push({ kind: 'text', x, y, text: '↯' });
      else {
        fx.push({ kind: 'hit', x, y });
        fx.push({ kind: 'text', x, y, text: `-${event.damage}` });
      }
    } else if (event.type === 'unitDied') {
      fx.push({ kind: 'spark', x: event.unit.x, y: event.unit.y });
    } else if (event.type === 'levelUp') {
      const unit = engine.getUnit(event.unitId);
      if (unit) fx.push({ kind: 'text', x: unit.x, y: unit.y, text: `LVL ${event.level}` });
    } else if (event.type === 'raised') {
      fx.push({ kind: 'spark', x: event.unit.x, y: event.unit.y });
    } else if (event.type === 'healed' || event.type === 'healedOnBuilding') {
      const unit = engine.getUnit(event.unitId);
      if (unit) fx.push({ kind: 'text', x: unit.x, y: unit.y, text: `+${event.amount}` });
    } else if (event.type === 'poisonTicked') {
      const unit = engine.getUnit(event.unitId);
      if (unit) fx.push({ kind: 'hit', x: unit.x, y: unit.y });
    } else if (event.type === 'holyBuffed') {
      for (const unitId of event.unitIds) {
        const unit = engine.getUnit(unitId);
        if (unit) fx.push({ kind: 'spark', x: unit.x, y: unit.y });
      }
    }
  }
  return fx;
}

let battleLogSeq = 1;

/** Battle log + per-faction match stats accumulated from engine events. */
function absorbEvents(events: GameEvent[], engine: GameEngine): { log: BattleLogEntry[]; stats: MatchStats } {
  const state = useGameStore.getState();
  const lang = state.lang;
  const ru = lang === 'ru';
  const stats: MatchStats = { startedAt: state.matchStats.startedAt, rounds: engine.round, perFaction: { ...state.matchStats.perFaction } };
  if (!stats.startedAt) stats.startedAt = Date.now();
  const factionStats = (faction: number): FactionMatchStats => {
    const key = String(faction);
    if (!stats.perFaction[key]) stats.perFaction[key] = { kills: 0, losses: 0, captured: 0, raised: 0 };
    return stats.perFaction[key];
  };

  // unit id -> {type, faction}: living units first, then event snapshots (the dead)
  const known = new Map<number, { type: number; faction: number }>();
  for (const unit of engine.units) known.set(unit.id, { type: unit.type, faction: unit.faction });
  for (const event of events) {
    if (event.type === 'unitDied') known.set(event.unit.id, { type: event.unit.type, faction: event.unit.faction });
    if (event.type === 'raised') known.set(event.unit.id, { type: event.unit.type, faction: event.unit.faction });
  }
  const labelOf = (id: number): string => {
    const info = known.get(id);
    const name = info ? UNIT_LABELS[lang][info.type] ?? `#${id}` : `#${id}`;
    const faction = info?.faction;
    const who = faction !== undefined ? engine.players.find((player) => player.faction === faction)?.nickname ?? `P${faction + 1}` : '';
    return who ? `${who} · ${name}` : name;
  };

  const log: BattleLogEntry[] = [];
  const killerOf = new Map<number, number>();
  for (const event of events) {
    if (event.type === 'strike') {
      killerOf.set(event.defenderId, event.attackerId);
      const suffix = event.killed ? (ru ? ' — убит' : ' — killed') : event.poisoned ? (ru ? ' — отравлен' : ' — poisoned') : '';
      log.push({ id: battleLogSeq++, time: Date.now(), text: `${labelOf(event.attackerId)} → ${labelOf(event.defenderId)}: −${event.damage}${suffix}` });
    } else if (event.type === 'unitDied') {
      factionStats(event.unit.faction).losses += 1;
      const killer = killerOf.get(event.unit.id);
      if (killer !== undefined) {
        const killerFaction = known.get(killer)?.faction;
        if (killerFaction !== undefined) factionStats(killerFaction).kills += 1;
      }
      log.push({ id: battleLogSeq++, time: Date.now(), text: `${labelOf(event.unit.id)} ${ru ? 'погиб' : 'died'}` });
    } else if (event.type === 'captured') {
      factionStats(event.faction).captured += 1;
      const who = engine.players.find((player) => player.faction === event.faction)?.nickname ?? `P${event.faction + 1}`;
      const castle = event.toTile % 2 === 1;
      log.push({ id: battleLogSeq++, time: Date.now(), text: `${who}: ${ru ? (castle ? 'захвачен замок' : 'захвачена деревня') : castle ? 'captured a castle' : 'captured a village'}` });
    } else if (event.type === 'raised') {
      const raiserFaction = known.get(event.byUnitId)?.faction;
      if (raiserFaction !== undefined) factionStats(raiserFaction).raised += 1;
      log.push({ id: battleLogSeq++, time: Date.now(), text: `${labelOf(event.byUnitId)}: ${ru ? 'поднят скелет' : 'raised a skeleton'}` });
    } else if (event.type === 'levelUp') {
      log.push({ id: battleLogSeq++, time: Date.now(), text: `${labelOf(event.unitId)}: ${ru ? `уровень ${event.level}` : `level ${event.level}`}` });
    }
  }
  return { log, stats };
}

function handleServerMessage(message: Record<string, unknown>): void {  const store = useGameStore.getState();
  const type = message.t as string;

  if (type === 'pong') {
    const ts = Number(message.ts ?? 0);
    if (ts) useGameStore.setState({ onlinePing: Date.now() - ts });
    return;
  }

  if (type === 'chat') {
    const current = useGameStore.getState().online;
    if (!current) return;
    const entry = {
      from: String(message.from ?? '?').slice(0, 24),
      text: String(message.text ?? '').slice(0, 200),
      at: Date.now(),
      mine: message.from === current.players.find((p) => p.uid === current.uid)?.name,
    };
    const chat = [...current.chat, entry].slice(-60);
    useGameStore.setState({ online: { ...current, chat, chatUnread: current.chatOpen ? 0 : current.chatUnread + 1 } });
    return;
  }

  if (type === 'chatError') {
    const current = useGameStore.getState().online;
    if (!current) return;
    useGameStore.setState({ online: { ...current, chatBannedUntil: Number(message.until ?? Date.now() + 60000) } });
    return;
  }

  const timer = message.timer as { enabled: boolean; expiresAt: number } | undefined;
  const applyTimer = () => {
    if (timer && timer.enabled) useGameStore.setState({ onlineTimerExpires: timer.expiresAt });
    else useGameStore.setState({ onlineTimerExpires: null });
  };

  if (type === 'welcome') {
    const phase = message.phase as OnlineSession['status'];
    const snapshot = message.snapshot as import('@trs/shared').WireSnapshot | null;
    setOnline({
      uid: String(message.uid ?? ''),
      status: phase === 'lobby' ? 'lobby' : phase === 'finished' ? 'finished' : 'running',
      seatFaction: (message.seatFaction as number | null) ?? null,
      hostUid: message.hostUid as string,
      players: (message.players as OnlinePlayer[]) ?? [],
      config: (message.config as OnlineConfig) ?? store.online?.config ?? { mapId: '', mapName: '', turnSeconds: 0, money: 1000, maxUnits: 20 },
      version: (message.version as number) ?? 0,
    });
    // lobby join: auto-copy the official map into the player's own maps
    const mapId = (message.config as OnlineConfig | undefined)?.mapId;
    if (mapId) useGameStore.getState().copyMapToUser(mapId);
    applyTimer();
    if (snapshot && phase === 'running') {
      applyOnlineSnapshot(snapshot, []);
      useGameStore.setState({ screen: 'game' });
    }
    return;
  }

  if (type === 'lobbyState') {
    setOnline({
      players: (message.players as OnlinePlayer[]) ?? [],
      config: (message.config as OnlineConfig) ?? store.online?.config,
    });
    return;
  }

  if (type === 'started') {
    const snapshot = message.snapshot as import('@trs/shared').WireSnapshot;
    applyOnlineSnapshot(snapshot, []);
    useGameStore.setState({ battleLog: [], matchStats: { startedAt: Date.now(), rounds: 0, perFaction: {} } });
    setOnline({ status: 'running' });
    applyTimer();
    useGameStore.setState({ screen: 'game' });
    if (typeof window !== 'undefined') {
      try { sessionStorage.setItem('trs-screen', 'game'); } catch { /* best-effort */ }
    }
    return;
  }

  if (type === 'update') {
    const snapshot = message.snapshot as import('@trs/shared').WireSnapshot;
    const events = (message.events as GameEvent[]) ?? [];
    applyOnlineSnapshot(snapshot, events);
    applyTimer();
    return;
  }

  if (type === 'finished') {
    setOnline({ status: 'finished' });
    if (typeof window !== 'undefined') {
      try { sessionStorage.removeItem('trs-online-match'); } catch { /* best-effort */ }
    }
    return;
  }

  if (type === 'closed') {
    // the room died (host left / everyone left): drop the session and show why
    const ru = useGameStore.getState().lang === 'ru';
    const notice = message.reason === 'host-left'
      ? (ru ? 'Хост вышел — лобби закрыто' : 'Host left — lobby closed')
      : (ru ? 'Лобби закрыто' : 'Lobby closed');
    useGameStore.getState().disconnectOnline();
    useGameStore.setState({ onlineNotice: notice, screen: 'online' });
    return;
  }

  if (type === 'error') {
    const code = String(message.code ?? '');
    // intent rejections (not-your-turn, moved, busy...) must be visible in battle
    if (code.startsWith('intent:') || code === 'not-your-turn') {
      useGameStore.setState({ intentError: code, intentErrorAt: Date.now() });
    }
    const current = useGameStore.getState().online;
    if (current) useGameStore.setState({ online: { ...current, error: code } });
    return;
  }
}

function setOnline(patch: Partial<OnlineSession>): void {
  const current = useGameStore.getState().online;
  if (!current) return;
  useGameStore.setState({ online: { ...current, ...patch } });
}

function applyOnlineSnapshot(wire: import('@trs/shared').WireSnapshot, events: GameEvent[]): void {
  const engine = buildMirrorEngine(wire);
  if (!engine) return;
  const map: SkirmishMap = {
    id: 'online',
    name: useGameStore.getState().online?.config.mapName ?? 'Online',
    width: engine.width,
    height: engine.height,
    tiles: engine.tiles,
    units: [],
  };
  const fx = collectFxFromEvents(events, engine);
  const turnStarted = events.find((event) => event.type === 'turnStarted');
  const finished = engine.status === 'finished';
  const winnerNames = finished
    ? engine.winnerFactions
        .map((faction) => engine.players.find((player) => player.faction === faction)?.nickname ?? `P${faction + 1}`)
        .join(', ')
    : '';
  const flashFaction = turnStarted && turnStarted.type === 'turnStarted' ? turnStarted.faction : null;
  const { log: newLog, stats: newStats } = absorbEvents(events, engine);

  // animate online moves: the snapshot teleports, so walk units along the
  // unitMoved paths from their PREVIOUS sprite positions instead
  const prevViews = useGameStore.getState().viewUnits;
  const movedEvents = events.filter((event) => event.type === 'unitMoved') as Array<{ type: 'unitMoved'; unitId: number; path: Array<{ x: number; y: number }> }>;

  const freshViews = engine.units.map(toViewUnit);
  for (const moved of movedEvents) {
    const fresh = freshViews.find((unit) => unit.id === moved.unitId);
    const prev = prevViews.find((unit) => unit.id === moved.unitId);
    if (!fresh || !prev || moved.path.length < 2) continue;
    fresh.moving = true;
    fresh.movePath = moved.path.slice(1);
    fresh.moveTargetIndex = 0;
    fresh.pixelX = prev.pixelX;
    fresh.pixelY = prev.pixelY;
    fresh.startX = moved.path[0].x;
    fresh.startY = moved.path[0].y;
    fresh.startPixelX = prev.pixelX;
    fresh.startPixelY = prev.pixelY;
    fresh.x = moved.path[0].x;
    fresh.y = moved.path[0].y;
  }

  useGameStore.setState((state) => ({
    engine,
    map,
    viewUnits: freshViews,
    graves: engine.graves.map((grave) => ({ ...grave })),
    fxQueue: [...state.fxQueue, ...fx].slice(-64),
    battleLog: [...newLog, ...state.battleLog].slice(-80),
    matchStats: newStats,
    selectedUnitId: flashFaction !== null ? null : state.selectedUnitId,
    pathPreview: null,
    attackMode: false,
    turnFlash: flashFaction !== null && state.user
      ? {
          faction: flashFaction,
          label: engine.players.find((player) => player.faction === flashFaction)?.nickname ?? `P${flashFaction + 1}`,
          id: Date.now(),
        }
      : state.turnFlash,
    victory: finished ? { winnerTeam: engine.winnerTeam, winners: winnerNames, winnerFactions: [...engine.winnerFactions] } : state.victory,
  }));

  // online: bought units get selected+locked with their move grid
  const boughtEvent = events.find((event) => event.type === 'unitBought');
  if (boughtEvent && boughtEvent.type === 'unitBought') {
    const unit = engine.getUnit(boughtEvent.unit.id);
    if (unit) {
      useGameStore.setState({ selectedUnitId: unit.id, lockedUnitId: unit.id, pathPreview: null });
      useGameStore.getState().updatePreview(unit.x, unit.y);
    }
  }
  // release the lock once the locked unit finished (or died)
  const locked = useGameStore.getState().lockedUnitId;
  if (locked !== null) {
    const lockedUnit = engine.units.find((unit) => unit.id === locked);
    if (!lockedUnit || lockedUnit.finished) useGameStore.setState({ lockedUnitId: null });
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function fetchCloudMaps(): Promise<CloudMap[]> {
  try {
    const data = await fetch('/api/maps').then((response) => response.json());
    if (!Array.isArray(data?.maps)) return [];
    return data.maps.map(
      (entry: { id: string; name: string; width: number; height: number; visibility: string; status?: string; reviewNote?: string | null; mine: boolean; data: { tilesB64: string; units: Array<{ type: number; faction: number; x: number; y: number }> } }) => ({
        id: `cloud:${entry.id}`,
        name: entry.name,
        width: entry.width,
        height: entry.height,
        visibility: entry.visibility,
        status: entry.status,
        reviewNote: entry.reviewNote,
        mine: entry.mine,
        map: {
          id: `cloud:${entry.id}`,
          name: entry.name,
          width: entry.width,
          height: entry.height,
          tiles: base64ToBytes(entry.data.tilesB64),
          units: entry.data.units ?? [],
        } as SkirmishMap,
      }),
    );
  } catch {
    return [];
  }
}

async function loadAssets(): Promise<AssetManager> {
  // never let a wedged asset load hang the loading screen forever: after the
  // safety window, proceed with whatever the manager managed to load
  if (assetsSingleton) return assetsSingleton;
  const manager = new AssetManager();
  const settled = await Promise.race([
    manager.loadAll().then(() => true as const),
    new Promise<false>((resolve) => setTimeout(() => resolve(false), 60000)),
  ]);
  assetsSingleton = manager;
  if (!settled) console.warn('asset loading did not finish in 60s — continuing with partial assets');
  return manager;
}

function toViewUnit(unit: EngineUnit): RuntimeUnit {
  return {
    id: unit.id,
    type: unit.type,
    faction: unit.faction,
    x: unit.x,
    y: unit.y,
    hp: unit.hp,
    maxHp: unit.maxHp,
    level: unit.level,
    exp: unit.exp,
    attackBonus: unit.attackBonus,
    defenceBonus: unit.defenceBonus,
    poisonTurns: unit.poisonTurns,
    buffTurns: unit.buffTurns,
    pixelX: unit.x * TILE_SIZE,
    pixelY: unit.y * TILE_SIZE,
    startX: unit.x,
    startY: unit.y,
    startPixelX: unit.x * TILE_SIZE,
    startPixelY: unit.y * TILE_SIZE,
    finished: unit.finished,
    moved: unit.moved,
    selected: false,
    moving: false,
    forcedMove: false,
    movePath: [],
    moveTargetIndex: 0,
    smoke: [],
  };
}

function defaultSlotsForMap(map: SkirmishMap | undefined, assets: AssetManager | null): SetupSlot[] {
  if (!map || !assets) {
    return [
      { color: 'blue', controller: 'human', team: 1 },
      { color: 'red', controller: 'human', team: 2 },
    ];
  }
  // Units are the source of truth for starting players (1-based scale).
  // Building factions without a starting unit become neutralized castles.
  const factions = new Set<number>();
  for (const unit of map.units) if (unit.faction >= 1 && unit.faction <= 5) factions.add(unit.faction);
  const slotFactions = [...factions].sort((a, b) => a - b).slice(0, 6);
  const players = slotFactions.length >= 2 ? slotFactions : [1, 2];
  return players.map((faction, index) => ({
    color: ALL_FACTION_NAMES[faction - 1] ?? ALL_FACTION_NAMES[index],
    controller: 'human',
    team: index + 1,
    nickname: `P${index + 1}`,
  }));
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  screen: 'loading',
  lang: 'ru',
  user: null,
  assets: null,
  mapList: [],
  campaignList: [],
  userMaps: [],
  cloudMaps: [],
  serverAuth: false,
  siteSettings: DEFAULT_SITE_SETTINGS,
  setup: null,
  engine: null,
  map: null,
  viewUnits: [],
  graves: [],
  selectedUnitId: null,
  pathPreview: null,
  attackMode: false,
  attackTargetIndex: 0,
  version: 0,
  turnFlash: null,
  victory: null,
  fps: 0,
  gameStartedAt: 0,
  fxQueue: [],
  battleLog: [],
  matchStats: { startedAt: 0, rounds: 0, perFaction: {} },
  restorePrompt: false,
  restorePayload: null,
  intentError: null,
  intentErrorAt: 0,
  buyModal: null,
  unitInfo: null,
  tileInfo: null,

  closeModals() {
    set({ buyModal: null, unitInfo: null, tileInfo: null });
  },

  online: null,

  realtimeUrl() {
    const raw = process.env.NEXT_PUBLIC_REALTIME_URL;
    if (raw) return raw.replace(/\/$/, '');
    if (typeof window !== 'undefined' && window.location.hostname === 'localhost') {
      return 'http://localhost:8787';
    }
    return 'https://the-real-skirmish-realtime.develop-kiko.workers.dev';
  },

  async createOnlineLobby(opts) {
    const tokenResult = await fetch('/api/realtime/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid: localGuestId(), name: get().user?.username }),
    }).then((response) => response.json());
    if (!tokenResult?.token) return { ok: false, error: 'no-token' };
    const { setup, cloudMaps } = get();
    // cloud maps travel inline: the worker only bundles the official ones
    let mapId = opts.mapId;
    let inlineMap: { name: string; width: number; height: number; tilesB64: string; units: Array<{ type: number; faction: number; x: number; y: number }> } | undefined;
    if (mapId.startsWith('cloud:')) {
      const entry = cloudMaps.find((candidate) => candidate.id === mapId);
      if (!entry?.map) return { ok: false, error: 'cloud-map-unavailable' };
      inlineMap = {
        name: entry.name,
        width: entry.map.width,
        height: entry.map.height,
        tilesB64: bytesToBase64(entry.map.tiles),
        units: entry.map.units,
      };
      mapId = mapId.slice('cloud:'.length);
    }
    try {
      const response = await fetch(`${get().realtimeUrl()}/lobbies`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: tokenResult.token,
          name: opts.name,
          mapId,
          map: inlineMap,
          turnSeconds: opts.turnSeconds,
          money: setup?.money ?? opts.money,
          maxUnits: setup?.maxUnits ?? opts.maxUnits,
          victoryMode: setup?.victoryMode ?? 'default',
          victoryKills: setup?.victoryKills ?? 0,
          autoTimer: opts.autoTimer ?? false,
        }),
      });
      if (!response.ok) return { ok: false, error: 'create-failed' };
      const data = await response.json();
      return { ok: true, id: data.id as string };
    } catch {
      return { ok: false, error: 'network' };
    }
  },

  async connectOnline(matchId) {
    get().disconnectOnline();
    if (typeof window !== 'undefined') {
      try { sessionStorage.setItem('trs-online-match', matchId); } catch { /* best-effort */ }
    }
    const session: OnlineSession = {
      ws: null,
      matchId,
      status: 'connecting',
      error: '',
      chat: [],
      chatOpen: false,
      chatUnread: 0,
      chatBannedUntil: null,
      seatFaction: null,
      hostUid: '',
      players: [],
      config: { mapId: '', mapName: '', turnSeconds: 0, money: 1000, maxUnits: 20 },
      version: 0,
    };
    set({ online: session, screen: 'online' });

    try {
      const tokenResult = await fetch('/api/realtime/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: localGuestId(), name: get().user?.username }),
      }).then((response) => response.json());
      if (!tokenResult?.token) {
        set({ online: { ...get().online!, status: 'error', error: 'no-token' } });
        return;
      }
      const ws = new WebSocket(realtimeWebSocketUrl(get().realtimeUrl(), matchId, tokenResult.token));
      const current = () => get().online;
      ws.onopen = () => {
        ws.send(JSON.stringify({ t: 'takeSeat' }));
      };
      ws.onmessage = (event) => {
        try {
          const message = JSON.parse(String(event.data));
          handleServerMessage(message);
        } catch {
          // ignore malformed frames
        }
      };
      ws.onclose = () => {
        const s = current();
        if (s && s.status !== 'finished') {
          set({ online: { ...s, status: 'error', error: 'connection closed', ws: null } });
        }
        void s;
      };
      ws.onerror = () => {
        const s = current();
        if (s) set({ online: { ...s, status: 'error', error: 'connection failed' } });
      };
      // latency probe for the net indicator
      if (pingInterval !== null) clearInterval(pingInterval);
      pingInterval = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'ping', ts: Date.now() }));
      }, 5000);
      set({ online: { ...session, ws } });
    } catch {
      set({ online: { ...session, status: 'error', error: 'network' } });
    }
  },

  disconnectOnline() {
    if (typeof window !== 'undefined') {
      try { sessionStorage.removeItem('trs-online-match'); } catch { /* best-effort */ }
    }
    const { online } = get();
    if (pingInterval !== null) {
      clearInterval(pingInterval);
      pingInterval = null;
    }
    if (online?.ws) {
      try {
        online.ws.close();
      } catch {
        // ignore
      }
    }
    set({ online: null, onlinePing: null, onlineTimerExpires: null });
  },

  sendIntent(kind, params = {}) {
    const { online } = get();
    if (!online?.ws || online.ws.readyState !== WebSocket.OPEN) return;
    online.ws.send(JSON.stringify({ t: 'intent', kind, ...params }));
  },

  toggleChat(open) {
    const { online } = get();
    if (!online) return;
    const next = typeof open === 'boolean' ? open : !online.chatOpen;
    set({ online: { ...online, chatOpen: next, chatUnread: next ? 0 : online.chatUnread } });
  },

  sendChat(text) {
    const { online } = get();
    const trimmed = text.trim().slice(0, 200);
    if (!online || !trimmed) return;
    if (online.chatBannedUntil && online.chatBannedUntil > Date.now()) return;
    if (!online.ws || online.ws.readyState !== WebSocket.OPEN) return;
    online.ws.send(JSON.stringify({ t: 'chat', text: trimmed }));
  },

  aiFactions: [],
  aiBusy: false,
  aiFocusUnitId: null,

  maybeRunAi() {
    const { engine, aiFactions, aiBusy, online, screen } = get();
    if (!engine || engine.status !== 'running' || aiBusy) return;
    if (screen !== 'game') return;
    if (online?.status === 'running') return;
    if (!aiFactions.includes(engine.currentFaction)) return;

    set({ aiBusy: true, selectedUnitId: null, pathPreview: null, attackMode: false });
    const rng = new Rng(Date.now() % 2147483647);
    aiQueue = planAiTurn(engine, engine.currentFaction, rng);
    scheduleAiStep();
  },

  runNextAiStep() {
    const { engine, screen } = get();
    if (!engine || screen !== 'game') {
      get().stopAi();
      return;
    }
    const step = aiQueue.shift();
    if (!step) {
      set({ aiBusy: false, aiFocusUnitId: null });
      if (engine.status === 'running') get().endTurn();
      return;
    }
    for (const intent of step) applyAiIntent(intent);
    scheduleAiStep();
  },

  stopAi() {
    if (aiTimer !== null) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
    aiQueue = [];
    set({ aiBusy: false, aiFocusUnitId: null });
  },

  settings: { ...DEFAULT_SETTINGS },
  cursorTile: null,
  inspect: null,
  lockedUnitId: null,
  gameMenuOpen: false,
  saves: [],
  onlinePing: null,
  onlineNotice: null,
  onlineTimerExpires: null,

  setSettings(patch) {
    const settings = { ...get().settings, ...patch };
    set({ settings });
    if (typeof window !== 'undefined') {
      const key = `trs-settings:${get().user?.username ?? 'guest'}`;
      localStorage.setItem(key, JSON.stringify(settings));
    }
    sound().setSettings({ music: settings.music, sound: settings.sound });
    const { serverAuth, user } = get();
    if (serverAuth && user) {
      void fetch('/api/profile/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings }),
      }).catch(() => undefined);
    }
  },

  setCursorTile(tile) {
    const current = get().cursorTile;
    if (current && tile && current.x === tile.x && current.y === tile.y) return;
    set({ cursorTile: tile });
  },

  inspectUnit(unitId) {
    const { engine } = get();
    if (!engine) return;
    const unit = engine.getUnit(unitId);
    if (!unit) return;
    const move = engine.computeReachable(unitId).reachable;
    const data = engine.getUnitData(unit.type);
    const min = data?.minAttackRange ?? 1;
    const max = data?.maxAttackRange ?? 1;
    const attack: boolean[][] = Array.from({ length: engine.width }, () => Array.from({ length: engine.height }, () => false));
    const origins: Array<{ x: number; y: number }> = [{ x: unit.x, y: unit.y }];
    for (let x = 0; x < engine.width; x += 1) {
      for (let y = 0; y < engine.height; y += 1) {
        if (move[x]?.[y] && !engine.unitAt(x, y, unitId)) origins.push({ x, y });
      }
    }
    for (const origin of origins) {
      for (let x = 0; x < engine.width; x += 1) {
        for (let y = 0; y < engine.height; y += 1) {
          if (attack[x][y] || move[x]?.[y]) continue;
          const distance = Math.abs(origin.x - x) + Math.abs(origin.y - y);
          if (distance >= min && distance <= max) attack[x][y] = true;
        }
      }
    }
    set({ inspect: { move, attack }, pathPreview: null });
  },

  clearInspect() {
    if (get().inspect) set({ inspect: null });
  },

  setGameMenuOpen(open) {
    set({ gameMenuOpen: open });
  },

  saveGame(name) {
    const { engine, setup, map, online, saves } = get();
    if (!engine || !setup || !map || online?.status === 'running') return false;
    if (engine.status !== 'running') return false;
    const record: SaveRecord = {
      id: `save-${Date.now().toString(36)}`,
      name: (name ?? '').trim() || `Сохранение ${saves.length + 1}`,
      savedAt: Date.now(),
      mapId: map.id,
      mapName: map.name,
      snapshot: snapshotToWire(engine.getState()),
      setup: JSON.parse(JSON.stringify(setup)),
    };
    const next = appendSave(saves, record);
    set({ saves: next });
    persistSaves(next);
    return true;
  },

  loadSave(id) {
    const { saves, assets } = get();
    const record = saves.find((entry) => entry.id === id);
    if (!record || !assets) return;
    const unitDataByType: Record<number, import('@trs/shared').UnitData> = {};
    UNIT_NAMES.forEach((name, type) => {
      const data = assets.unitData.get(name);
      if (data) unitDataByType[type] = data;
    });
    const snapshot = wireToSnapshot(record.snapshot);
    // Saves written before snapshots carried `rules`: rebuild the caps from
    // the recorded setup so a custom maxUnits is not silently lost.
    if (!snapshot.rules) {
      snapshot.rules = {
        money: record.setup.money,
        maxUnits: record.setup.maxUnits,
        graveTurns: record.setup.graveLife,
        maxGraves: DEFAULT_RULES.maxGraves,
        maxUnitLevel: record.setup.maxUnitLevel,
        seed: 1,
      };
    }
    const engine = GameEngine.fromSnapshot(
      { ...snapshot, kingKills: snapshot.kingKills ?? Array.from({ length: 6 }, () => 0), victory: snapshot.victory ?? null },
      { tileset: assets.tileset, unitDataByType },
    );
    const map: SkirmishMap = {
      id: record.mapId,
      name: record.mapName,
      width: engine.width,
      height: engine.height,
      tiles: engine.tiles,
      units: [],
    };
    const aiFactions = record.setup.slots
      .filter((slot) => slot.controller === 'ai')
      .map((slot) => ALL_FACTION_NAMES.indexOf(slot.color as (typeof ALL_FACTION_NAMES)[number]))
      .filter((faction) => faction >= 0);
    set({
      engine,
      map,
      setup: record.setup,
      viewUnits: engine.units.map(toViewUnit),
      graves: engine.graves.map((grave) => ({ ...grave })),
      selectedUnitId: null,
      pathPreview: null,
      attackMode: false,
      inspect: null,
      lockedUnitId: null,
      victory: null,
      battleLog: [],
      matchStats: { startedAt: Date.now(), rounds: 0, perFaction: {} },
      turnFlash: {
        faction: engine.currentFaction,
        label: engine.players.find((player) => player.faction === engine.currentFaction)?.nickname ?? '',
        id: Date.now(),
      },
      gameStartedAt: Date.now(),
      screen: 'game',
      aiFactions,
      aiBusy: false,
      version: get().version + 1,
    });
    get().maybeRunAi();
  },

  deleteSave(id) {
    const next = get().saves.filter((entry) => entry.id !== id);
    set({ saves: next });
    persistSaves(next);
  },

  copyMapToUser(mapId) {
    const { assets, mapList, campaignList } = get();
    const source = mapList.find((m) => m.id === mapId) ?? campaignList.find((m) => m.id === mapId);
    if (!source || !assets) return;
    // already copied?
    if (get().userMaps.some((m) => m.id === `user:${mapId}`)) return;
    const caps = Array.from({ length: source.width * source.height }, () => 0);
    for (let y = 1; y < source.height; y += 1) {
      for (let x = 0; x < source.width; x += 1) {
        const tile = source.tiles[y * source.width + x];
        const type = tile === 99 ? 9 : tile >= 100 && tile < 112 ? (tile % 2 === 1 ? 9 : 7) : 0;
        if (type === 9) caps[(y - 1) * source.width + x] = 99;
      }
    }
    const editorState: EditorState = {
      mapId: `user:${mapId}`,
      name: `${source.name} (${mapId})`,
      width: source.width,
      height: source.height,
      tiles: Array.from(source.tiles),
      caps,
      units: source.units.map((unit) => ({ type: unit.type, faction: unit.faction, x: unit.x, y: unit.y })),
      selectedFaction: 0,
      selectedTile: 17,
      selectedUnitType: 0,
      brushMode: 'tile',
      brushSize: 1,
    };
    get().saveUserMapFromEditor(editorState);
  },

  async init() {
    if (typeof window !== 'undefined') {
      const savedLang = localStorage.getItem('trs-lang') as Lang | null;
      if (savedLang === 'ru' || savedLang === 'en') set({ lang: savedLang });
      set({ saves: loadSaves() });
    }
    const assets = await loadAssets();
    void get().refreshSiteSettings();
    let serverAuth = false;
    let user = get().user;
    let cloudMaps: CloudMap[] = [];
    try {
      const health = await fetch('/api/health').then((response) => response.json());
      serverAuth = Boolean(health?.auth);
      if (serverAuth) {
        const session = await fetch('/api/auth/session').then((response) => response.json());
        if (session?.user?.name) {
          user = { username: session.user.name, role: session.user.role === 'admin' ? 'admin' : 'user' };
        } else {
          user = null;
        }
        cloudMaps = await fetchCloudMaps();
        if (user) {
          // merge account settings (server copy wins on individual fields)
          const profile = await fetch('/api/profile').then((response) => (response.ok ? response.json() : null)).catch(() => null);
          if (profile?.settings && typeof profile.settings === 'object') {
            const localKey = `trs-settings:${user.username}`;
            const local = typeof window !== 'undefined' ? localStorage.getItem(localKey) : null;
            const localSettings = local ? JSON.parse(local) : {};
            const merged = { ...DEFAULT_SETTINGS, ...localSettings, ...profile.settings };
            if (typeof window !== 'undefined') localStorage.setItem(localKey, JSON.stringify(merged));
          }
        }
      }
    } catch {
      serverAuth = false;
    }
    if (!serverAuth && typeof window !== 'undefined') {
      const savedUser = localStorage.getItem('trs-user');
      if (savedUser) {
        try {
          user = JSON.parse(savedUser);
        } catch {
          localStorage.removeItem('trs-user');
          user = null;
        }
      }
    }
    // per-user settings: device copy merged with the account copy (if any)
    const settings = loadSettingsFor(user?.username);
    sound().setSettings({ music: settings.music, sound: settings.sound });
    set({
      assets,
      mapList: assets.getMapList(),
      campaignList: assets.getCampaignMapList(),
      userMaps: loadUserMaps(),
      cloudMaps,
      serverAuth,
      user,
      settings,
      screen: user ? 'menu' : 'login',
    });

    // -------------------------------------------------- restore after refresh
    if (typeof window === 'undefined') return;
    let savedScreen: string | null = null;
    let savedMatch: string | null = null;
    let savedBattle: string | null = null;
    try {
      savedScreen = sessionStorage.getItem('trs-screen');
      savedMatch = sessionStorage.getItem('trs-online-match');
      savedBattle = sessionStorage.getItem('trs-battle');
    } catch {
      return;
    }
    const restorable = savedScreen && !['menu', 'setup', 'editor', 'loading', 'login', 'game'].includes(savedScreen);
    if (restorable && savedScreen) {
      set({ screen: savedScreen as Screen });
      return;
    }
    if (savedScreen === 'game' && savedMatch) {
      // straight back into the online battle (WS welcome carries the snapshot)
      set({ screen: 'online' });
      void get().connectOnline(savedMatch);
      return;
    }
    if (savedScreen === 'game' && savedBattle) {
      try {
        const payload = JSON.parse(savedBattle) as RestorePayload;
        if (payload?.snapshot) {
          set({ restorePayload: payload, restorePrompt: true });
        }
      } catch {
        sessionStorage.removeItem('trs-battle');
      }
    }
  },

  setScreen(screen) {
    set({ screen });
    // remember the screen so a page refresh returns the player where he was
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem('trs-screen', screen);
        if (screen !== 'game' && screen !== 'online') sessionStorage.removeItem('trs-online-match');
      } catch {
        // storage unavailable — restore is best-effort
      }
    }
    // screen music: menu keeps the main theme, battle picks a faction mood
    const sfx = sound();
    if (screen === 'menu' || screen === 'settings' || screen === 'profile' || screen === 'admin' || screen === 'editor' || screen === 'online') {
      void sfx.playMusic('main_theme');
    } else if (screen === 'game') {
      const engine = get().engine;
      void sfx.playMusic(engine && engine.currentFaction % 2 === 1 ? 'battle_bad' : 'battle_good');
    }
  },

  setLang(lang) {
    if (typeof window !== 'undefined') localStorage.setItem('trs-lang', lang);
    set({ lang });
  },

  // Local demo auth (fallback when the database is not configured).
  login(username, password) {
    const normalized = username.trim();
    if (!normalized || !password) return false;
    const isAdmin = normalized === 'admin' && password === 'QWEzxc123!@#';
    const user: SessionUser = { username: normalized, role: isAdmin ? 'admin' : 'user' };
    if (typeof window !== 'undefined') localStorage.setItem('trs-user', JSON.stringify(user));
    const settings = loadSettingsFor(normalized);
    sound().setSettings({ music: settings.music, sound: settings.sound });
    set({ user, screen: 'menu', settings });
    return true;
  },

  async loginServer(username, password) {
    try {
      // Auth.js needs the csrf token + matching cookie (same-origin fetch
      // forwards cookies automatically)
      const { csrfToken } = await fetch('/api/auth/csrf').then((r) => r.json());
      const response = await fetch('/api/auth/callback/credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ username, password, csrfToken, redirect: 'false', json: 'true' }),
      });
      if (!response.ok) {
        return { ok: false, error: 'invalid-credentials' };
      }
      const session = await fetch('/api/auth/session').then((r) => r.json());
      if (!session?.user?.name) return { ok: false, error: 'invalid-credentials' };
      const user: SessionUser = {
        username: session.user.name,
        role: session.user.role === 'admin' ? 'admin' : 'user',
      };
      const settings = loadSettingsFor(user.username);
      sound().setSettings({ music: settings.music, sound: settings.sound });
      set({ user, screen: 'menu', cloudMaps: await fetchCloudMaps(), settings });
      return { ok: true };
    } catch {
      return { ok: false, error: 'network' };
    }
  },

  async registerServer(username, password) {
    try {
      const response = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        return { ok: false, error: data?.error ?? 'register-failed' };
      }
      return await get().loginServer(username, password);
    } catch {
      return { ok: false, error: 'network' };
    }
  },

  logout() {
    if (typeof window !== 'undefined') localStorage.removeItem('trs-user');
    // personal settings reset with the session; the next login loads its own copy
    sound().setSettings({ music: DEFAULT_SETTINGS.music, sound: DEFAULT_SETTINGS.sound });
    set({ user: null, screen: 'login', engine: null, map: null, viewUnits: [], setup: null, settings: { ...DEFAULT_SETTINGS }, lockedUnitId: null, inspect: null });
  },

  async logoutServer() {
    try {
      const csrf = await fetch('/api/auth/csrf').then((r) => r.json());
      await fetch('/api/auth/signout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ csrfToken: csrf.csrfToken }),
      });
    } catch {
      // best-effort: clear local state anyway
    }
    get().logout();
  },

  async saveCloudMapFromEditor(state) {
    const { user, serverAuth } = get();
    if (!serverAuth || !user) return { ok: false, error: 'unauthorized' };
    const tilesB64 = bytesToBase64(new Uint8Array(state.tiles));
    const payload = {
      name: state.name || 'My Map',
      width: state.width,
      height: state.height,
      tilesB64,
      units: state.units.map((unit) => ({ type: unit.type, faction: unit.faction, x: unit.x, y: unit.y })),
    };
    try {
      // cloud map open in the editor: update the SAME row (owner — own endpoint,
      // admin — admin endpoint, incl. other players' maps)
      if (state.mapId.startsWith('cloud:')) {
        const cloudId = state.mapId.slice('cloud:'.length);
        const endpoint = state.cloudMine ? `/api/maps/${cloudId}` : `/api/admin/maps/${cloudId}`;
        if (!state.cloudMine && user.role !== 'admin') return { ok: false, error: 'not-allowed' };
        const response = await fetch(endpoint, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          return { ok: false, error: data?.error ?? 'save-failed' };
        }
        set({ cloudMaps: await fetchCloudMaps() });
        return { ok: true, id: cloudId };
      }
      const response = await fetch('/api/maps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        return { ok: false, error: data?.error ?? 'save-failed' };
      }
      const data = await response.json();
      set({ cloudMaps: await fetchCloudMaps() });
      return { ok: true, id: data.id };
    } catch {
      return { ok: false, error: 'network' };
    }
  },

  async openCloudMapInEditor(cloudId) {
    const { user, cloudMaps } = get();
    const bare = cloudId.startsWith('cloud:') ? cloudId.slice('cloud:'.length) : cloudId;
    const known = cloudMaps.find((entry) => entry.id === `cloud:${bare}`);
    if (known?.map) {
      useEditorStore.getState().openCloud(known.map, { mine: known.mine, visibility: known.visibility });
      set({ screen: 'editor' });
      return true;
    }
    // not in the public/mine list (someone else's private map) — admin fetch
    if (user?.role !== 'admin') return false;
    try {
      const response = await fetch(`/api/admin/maps/${bare}`);
      if (!response.ok) return false;
      const row = await response.json();
      const map = cloudDataToMap(`cloud:${row.id}`, row.name, row.width, row.height, row.data);
      useEditorStore.getState().openCloud(map, { mine: false, visibility: row.visibility });
      set({ screen: 'editor' });
      return true;
    } catch {
      return false;
    }
  },

  saveUserMapFromEditor(state) {
    const id = state.mapId.startsWith('user:') ? state.mapId : `user:${Date.now().toString(36)}`;
    const entry: StoredUserMap = {
      mapId: id,
      name: state.name || 'My Map',
      width: state.width,
      height: state.height,
      tiles: state.tiles,
      caps: state.caps,
      units: state.units,
      savedAt: state.savedAt ?? Date.now(),
    };
    const states = readStoredStates().filter((existing) => existing.mapId !== id);
    states.push(entry);
    writeStoredStates(states);
    set({ userMaps: loadUserMaps() });
    return id;
  },

  deleteUserMap(id) {
    writeStoredStates(readStoredStates().filter((existing) => existing.mapId !== id));
    set({ userMaps: loadUserMaps() });
  },

  openSetup(mapId) {
    const { assets, mapList, campaignList, userMaps, cloudMaps, siteSettings } = get();
    const map = mapList.find((m) => m.id === mapId)
      ?? campaignList.find((m) => m.id === mapId)
      ?? userMaps.find((m) => m.id === mapId)
      ?? cloudMaps.map((entry) => entry.map).find((m): m is SkirmishMap => m !== null && m.id === mapId);
    const slots = defaultSlotsForMap(map, assets);
    const defaults = siteSettings.lobbyDefaults;
    set({
      setup: {
        mapId,
        money: defaults.money,
        maxUnits: defaults.maxUnits,
        graveLife: 3,
        maxUnitLevel: 25,
        victoryMode: defaults.victoryMode,
        victoryKills: defaults.victoryMode === 'default' ? 1 : defaults.victoryKills,
        slots,
      },
      screen: 'setup',
    });
  },

  async refreshSiteSettings() {
    try {
      const data = await fetch('/api/settings').then((response) => (response.ok ? response.json() : null));
      if (data) set({ siteSettings: sanitizeSiteSettings(data) });
    } catch {
      // keep the defaults on network errors
    }
  },

  /** Hide/show a bundled (official) map in the setup & online pickers. Admin-only, saves instantly. */
  async toggleOfficialMapHidden(mapId) {
    const current = get().siteSettings.hiddenOfficialMaps;
    const hidden = current.includes(mapId) ? current.filter((id) => id !== mapId) : [...current, mapId];
    try {
      const response = await fetch('/api/admin/site-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: { ...get().siteSettings, hiddenOfficialMaps: hidden } }),
      });
      if (!response.ok) return false;
      const payload = await response.json().catch(() => null);
      if (payload?.settings) set({ siteSettings: sanitizeSiteSettings(payload.settings) });
      return true;
    } catch {
      return false;
    }
  },

  /** Refresh-recovery: rebuild the interrupted local battle, or drop it. */
  resolveRestore(restore) {
    const payload = get().restorePayload;
    set({ restorePrompt: false, restorePayload: null });
    if (typeof window !== 'undefined') sessionStorage.removeItem('trs-battle');
    if (!restore || !payload) {
      get().setScreen('menu');
      return;
    }
    const engine = buildMirrorEngine(payload.snapshot);
    if (!engine) {
      get().setScreen('menu');
      return;
    }
    const map: SkirmishMap = {
      id: 'restored',
      name: payload.mapName || 'Battle',
      width: engine.width,
      height: engine.height,
      tiles: engine.tiles,
      units: [],
    };
    set({
      engine,
      map,
      viewUnits: engine.units.map(toViewUnit),
      graves: engine.graves.map((grave) => ({ ...grave })),
      selectedUnitId: null,
      pathPreview: null,
      attackMode: false,
      victory: null,
      turnFlash: null,
      battleLog: [],
      matchStats: payload.matchStats ?? { startedAt: Date.now(), rounds: engine.round, perFaction: {} },
      gameStartedAt: Date.now(),
      screen: 'game',
      aiFactions: payload.aiFactions ?? [],
      aiBusy: false,
      aiFocusUnitId: null,
      version: get().version + 1,
    });
    if (typeof window !== 'undefined') {
      try { sessionStorage.setItem('trs-battle', JSON.stringify(payload)); } catch { /* best-effort */ }
    }
    get().setScreen('game');
    get().maybeRunAi();
  },

  /** Create the setup object from admin-configured defaults (online screen uses it when the player came straight from the menu). */
  initOnlineSetup() {
    if (get().setup) return;
    const { mapList, siteSettings } = get();
    const defaults = siteSettings.lobbyDefaults;
    const slots = defaultSlotsForMap(mapList[0], get().assets);
    set({
      setup: {
        mapId: mapList[0]?.id ?? 's0',
        money: defaults.money,
        maxUnits: defaults.maxUnits,
        graveLife: 3,
        maxUnitLevel: 25,
        victoryMode: defaults.victoryMode,
        victoryKills: defaults.victoryMode === 'default' ? 1 : defaults.victoryKills,
        slots,
      },
    });
  },

  updateSetup(patch) {
    const { setup } = get();
    if (!setup) return;
    set({ setup: { ...setup, ...patch } });
  },

  updateSlot(index, patch) {
    const { setup } = get();
    if (!setup) return;
    const slots = setup.slots.map((slot, i) => (i === index ? { ...slot, ...patch } : slot));
    set({ setup: { ...setup, slots } });
  },

  startBattle() {
    // a stale online session (socket left open via a non-disconnect exit path)
    // would hijack every later local move through confirmMove's online branch
    if (get().online) get().disconnectOnline();
    const { assets, setup, userMaps, cloudMaps } = get();
    if (!assets || !setup) return;
    const map = [...assets.getMapList(), ...assets.getCampaignMapList(), ...userMaps, ...cloudMaps.map((entry) => entry.map).filter((entry): entry is SkirmishMap => Boolean(entry))].find((m) => m.id === setup.mapId);
    if (!map) return;

    const activeSlots = setup.slots.filter((slot) => slot.controller !== 'closed');

    // Raw unit factions are 1-based (see parsers); building owners share the
    // same 1-based scale (getBuildingOwner: 0 = neutral).
    const unitFactions: number[] = [...new Set(map.units.map((unit) => unit.faction).filter((faction): faction is number => typeof faction === 'number' && faction >= 1 && faction <= 6))].sort((a: number, b: number) => a - b);
    const buildingFactions = new Set<number>();
    for (const tile of map.tiles) {
      if (tile >= 100 && tile < 112) buildingFactions.add(((tile - 100) >> 1) + 1);
      if (tile >= 38 && tile <= 46) buildingFactions.add(((tile - 38) >> 1) + 1);
      if (tile >= 120 && tile < 126) buildingFactions.add(tile - 120 + 1);
    }

    // Pair setup slots with unit factions by order: slot i <-> unitFactions[i].
    // All values below use the 1-based raw scale.
    const rawFactionMap: number[] = [];
    const closedRawFactions: number[] = [];
    setup.slots.forEach((slot, index) => {
      const raw = unitFactions[index];
      if (raw === undefined) return;
      if (slot.controller === 'closed') {
        closedRawFactions.push(raw);
        return;
      }
      const colorIndex: number = ALL_FACTION_NAMES.indexOf(slot.color as (typeof ALL_FACTION_NAMES)[number]);
      rawFactionMap[raw] = colorIndex >= 0 ? colorIndex : raw - 1;
    });
    // Building factions that never had units are neutral territory.
    for (const raw of buildingFactions) {
      if (raw >= 1 && raw <= 6 && !(raw in rawFactionMap) && !closedRawFactions.includes(raw)) {
        closedRawFactions.push(raw);
      }
    }

    const unitDataByType: Record<number, import('@trs/shared').UnitData> = {};
    UNIT_NAMES.forEach((name, type) => {
      const data = assets.unitData.get(name);
      if (data) unitDataByType[type] = data;
    });

    try {
      const engine = new GameEngine({
        map: { width: map.width, height: map.height, tiles: map.tiles, units: map.units },
        setup: {
          players: activeSlots.map((slot) => {
            const colorIndex = ALL_FACTION_NAMES.indexOf(slot.color as (typeof ALL_FACTION_NAMES)[number]);
            return {
              faction: colorIndex >= 0 ? colorIndex : 0,
              team: slot.team,
              nickname: slot.nickname?.trim() || slot.color,
            };
          }),
          rawFactionMap,
          closedRawFactions,
          money: setup.money,
          maxUnits: setup.maxUnits,
          graveTurns: setup.graveLife,
          maxUnitLevel: setup.maxUnitLevel,
          seed: Math.floor(Math.random() * 2 ** 31),
          victory: { mode: setup.victoryMode, kills: setup.victoryKills },
        },
        tileset: assets.tileset,
        unitDataByType,
      });
      const viewUnits = engine.units.map(toViewUnit);
      const aiFactions = activeSlots
        .filter((slot) => slot.controller === 'ai')
        .map((slot) => ALL_FACTION_NAMES.indexOf(slot.color as (typeof ALL_FACTION_NAMES)[number]))
        .filter((faction) => faction >= 0);
      set({
        engine,
        map: { ...map, tiles: engine.tiles },
        viewUnits,
        graves: engine.graves.map((grave) => ({ ...grave })),
        selectedUnitId: null,
        pathPreview: null,
        attackMode: false,
        victory: null,
        turnFlash: null,
        battleLog: [],
        matchStats: { startedAt: Date.now(), rounds: 0, perFaction: {} },
        gameStartedAt: Date.now(),
        screen: 'game',
        aiFactions,
        aiBusy: false,
        aiFocusUnitId: null,
        version: get().version + 1,
      });
      if (typeof window !== 'undefined') {
        try { sessionStorage.setItem('trs-screen', 'game'); } catch { /* best-effort */ }
      }
      get().maybeRunAi();
    } catch (error) {
      console.error('failed to start battle', error);
    }
  },

  selectUnit(unitId) {
    const { engine, lockedUnitId } = get();
    if (!engine) return;
    // a moved/bought unit stays selected until it finishes its turn
    if (lockedUnitId !== null && unitId !== lockedUnitId) return;
    set({ selectedUnitId: unitId, attackMode: false, pathPreview: null, inspect: null });
    if (unitId !== null) get().updatePreview(engine.getUnit(unitId)?.x ?? 0, engine.getUnit(unitId)?.y ?? 0);
    set({ version: get().version + 1 });
  },

  updatePreview(x, y) {
    const { engine, selectedUnitId, pathPreview, online } = get();
    if (!engine || selectedUnitId === null) return;
    const mover = engine.getUnit(selectedUnitId);
    // moved units may still attack/wait, but never move again this turn
    if (!mover || mover.moved || mover.finished) {
      if (pathPreview) set({ pathPreview: null });
      return;
    }
    // online: no move grid on an opponent's turn (the server would reject it)
    if (online?.status === 'running') {
      const seat = online.seatFaction;
      if (seat === null || seat !== engine.currentFaction) {
        if (pathPreview) set({ pathPreview: null });
        return;
      }
    }
    if (pathPreview?.end && pathPreview.end.x === x && pathPreview.end.y === y) return;
    const reachable = engine.computeReachable(selectedUnitId).reachable;
    // the original draws the move grid under allied units too (they are
    // pass-through); only enemy-occupied cells are hidden
    for (let rx = 0; rx < reachable.length; rx += 1) {
      for (let ry = 0; ry < reachable[rx].length; ry += 1) {
        if (!reachable[rx][ry]) continue;
        const occupant = engine.unitAt(rx, ry, selectedUnitId);
        if (occupant && occupant.faction !== mover.faction) reachable[rx][ry] = false;
      }
    }
    const canReach = Boolean(reachable[x]?.[y]);
    const path = canReach ? engine.findPath(selectedUnitId, x, y) ?? [] : [];
    set({ pathPreview: { reachable, path, end: canReach && path.length > 1 ? { x, y } : null } });
  },

  cancelMove() {
    const { engine, selectedUnitId, online } = get();
    if (!engine || selectedUnitId === null) return false;
    const mover = engine.getUnit(selectedUnitId);
    if (!mover || !mover.moved || mover.finished) return false;
    if (online?.status === 'running') {
      get().sendIntent('cancelMove', { unitId: selectedUnitId });
      // online: the fresh state arrives with the server snapshot; drop local UI state
      set({ pathPreview: null, lockedUnitId: null, attackMode: false, version: get().version + 1 });
      return true;
    }
    const result = engine.cancelMove(selectedUnitId);
    if (!result.ok) return false;
    const { viewUnits } = get();
    const view = viewUnits.find((unit) => unit.id === selectedUnitId);
    if (view) {
      view.x = mover.x;
      view.y = mover.y;
      // the renderer draws units at pixelX/pixelY (they are only marched
      // along movePath during the walk animation), so the cancelled unit
      // must be teleported back in pixels as well — otherwise the sprite
      // stays at the cancelled destination while the engine moved it home
      view.pixelX = mover.x * TILE_SIZE;
      view.pixelY = mover.y * TILE_SIZE;
      view.startX = mover.x;
      view.startY = mover.y;
      view.startPixelX = mover.x * TILE_SIZE;
      view.startPixelY = mover.y * TILE_SIZE;
      view.moving = false;
      view.movePath = [];
      view.moveTargetIndex = 0;
    }
    // unlock the unit and rebuild its move grid from the restored position
    set({ pathPreview: null, lockedUnitId: null, attackMode: false, version: get().version + 1 });
    get().updatePreview(mover.x, mover.y);
    return true;
  },

  confirmMove(x, y) {
    const { engine, selectedUnitId } = get();
    if (!engine || selectedUnitId === null) return false;
    if (get().online?.status === 'running') {
      get().sendIntent('move', { unitId: selectedUnitId, x, y });
      set({ pathPreview: null, lockedUnitId: selectedUnitId });
      return true;
    }
    const result = engine.moveUnit(selectedUnitId, x, y);
    if (!result.ok) return false;
    const { viewUnits } = get();
    const view = viewUnits.find((unit) => unit.id === selectedUnitId);
    if (view) {
      const moveEvent = result.events.find((event) => event.type === 'unitMoved') as { type: 'unitMoved'; path: Array<{ x: number; y: number }> } | undefined;
      if (moveEvent && moveEvent.path.length > 1) {
        view.movePath = moveEvent.path.slice(1);
        view.moveTargetIndex = 0;
        view.moving = true;
        view.startX = moveEvent.path[0].x;
        view.startY = moveEvent.path[0].y;
      }
    }
    // lock selection: the moved unit must act (attack / wait) before others
    set({ pathPreview: null, lockedUnitId: selectedUnitId, version: get().version + 1 });
    return true;
  },

  enterAttackMode() {
    const { engine, selectedUnitId } = get();
    if (!engine || selectedUnitId === null) return;
    const targets = engine.getAttackTargets(selectedUnitId);
    set({
      attackMode: true,
      attackTargetIndex: 0,
      pathPreview: null,
      version: get().version + 1,
    });
    void targets;
  },

  cycleAttackTarget(dir) {
    const { engine, selectedUnitId, attackTargetIndex } = get();
    if (!engine || selectedUnitId === null) return;
    const targets = engine.getAttackTargets(selectedUnitId);
    if (targets.length === 0) return;
    const next = (attackTargetIndex + dir + targets.length) % targets.length;
    set({ attackTargetIndex: next, version: get().version + 1 });
  },

  attackCurrentTarget() {
    const { engine, selectedUnitId, attackTargetIndex } = get();
    if (!engine || selectedUnitId === null) return;
    const targets = engine.getAttackTargets(selectedUnitId);
    const target = targets[attackTargetIndex] ?? targets[0];
    if (!target) return;
    if (get().online?.status === 'running') {
      get().sendIntent('attack', { unitId: selectedUnitId, targetId: target.id });
      set({ attackMode: false, selectedUnitId: null, pathPreview: null, lockedUnitId: null });
      return;
    }
    const result = engine.attack(selectedUnitId, target.id);
    if (!result.ok) return;
    get().syncFromEngine(result.events);
    set({ attackMode: false, selectedUnitId: null, pathPreview: null, lockedUnitId: null, version: get().version + 1 });
  },

  doSiege(x, y) {
    const { engine, selectedUnitId } = get();
    if (!engine || selectedUnitId === null) return;
    if (get().online?.status === 'running') {
      get().sendIntent('siege', { unitId: selectedUnitId, x, y });
      set({ attackMode: false, selectedUnitId: null, pathPreview: null });
      return;
    }
    const result = engine.siege(selectedUnitId, x, y);
    if (!result.ok) return;
    if (get().map) {
      const map = get().map!;
      map.tiles.set(engine.tiles);
    }
    get().syncFromEngine(result.events);
    set({ attackMode: false, selectedUnitId: null, pathPreview: null, version: get().version + 1 });
  },

  buyUnit(type, x, y) {
    const { engine } = get();
    if (!engine) return false;
    if (get().online?.status === 'running') {
      get().sendIntent('buy', { type, x, y });
      useGameStore.setState({ buyModal: null });
      return true;
    }
    const result = engine.buyUnit(type, x, y);
    if (!result.ok) return false;
    get().syncFromEngine(result.events);
    // select the fresh unit and show its move grid immediately (locked)
    const bought = result.events.find((event) => event.type === 'unitBought');
    if (bought && bought.type === 'unitBought') {
      const unit = engine.getUnit(bought.unit.id);
      if (unit) {
        set({ selectedUnitId: unit.id, lockedUnitId: unit.id, attackMode: false, pathPreview: null });
        get().updatePreview(unit.x, unit.y);
      }
    }
    return true;
  },

  capture() {
    const { engine, selectedUnitId, map } = get();
    if (!engine || selectedUnitId === null) return;
    if (get().online?.status === 'running') {
      get().sendIntent('capture', { unitId: selectedUnitId });
      set({ selectedUnitId: null });
      return;
    }
    const result = engine.capture(selectedUnitId);
    if (!result.ok) return;
    map?.tiles.set(engine.tiles);
    get().syncFromEngine(result.events);
    set({ selectedUnitId: null, version: get().version + 1 });
  },

  raiseSkeleton() {
    const { engine, selectedUnitId } = get();
    if (!engine || selectedUnitId === null) return;
    if (get().online?.status === 'running') {
      get().sendIntent('raiseSkeleton', { unitId: selectedUnitId });
      set({ selectedUnitId: null });
      return;
    }
    const result = engine.raiseSkeleton(selectedUnitId);
    if (!result.ok) return;
    get().syncFromEngine(result.events);
    set({ selectedUnitId: null, version: get().version + 1 });
  },

  waitUnit() {
    const { engine, selectedUnitId } = get();
    if (!engine || selectedUnitId === null) return;
    if (get().online?.status === 'running') {
      get().sendIntent('wait', { unitId: selectedUnitId });
      set({ selectedUnitId: null, pathPreview: null, lockedUnitId: null });
      return;
    }
    const result = engine.waitUnit(selectedUnitId);
    if (!result.ok) return;
    get().syncFromEngine(result.events);
    set({ selectedUnitId: null, pathPreview: null, lockedUnitId: null, version: get().version + 1 });
  },

  endTurn() {
    const { engine, map } = get();
    if (!engine) return;
    if (get().online?.status === 'running') {
      get().sendIntent('endTurn');
      set({ selectedUnitId: null, pathPreview: null, attackMode: false, lockedUnitId: null });
      return;
    }
    const result = engine.endTurn();
    if (!result.ok) return;
    map?.tiles.set(engine.tiles);
    const player = engine.players.find((candidate) => candidate.faction === engine.currentFaction);
    const slotIndex = engine.turnOrder.indexOf(engine.currentFaction);
    get().syncFromEngine(result.events);
    set({
      selectedUnitId: null,
      pathPreview: null,
      attackMode: false,
      lockedUnitId: null,
      turnFlash: {
        faction: engine.currentFaction,
        label: `${player?.nickname ?? `P${slotIndex + 1}`}`,
        id: Date.now(),
      },
      version: get().version + 1,
    });
    sfxTurn(engine);
    if (engine.status === 'running') get().maybeRunAi();
  },

  bumpFx() {
    set({ version: get().version + 1 });
  },

  finishMoveAnimation(unitId) {
    const { viewUnits, engine } = get();
    const view = viewUnits.find((unit) => unit.id === unitId);
    if (view) {
      view.moving = false;
      view.moved = true;
    }
    void engine;
    set({ version: get().version + 1 });
  },

  syncFromEngine(events) {
    const { engine, viewUnits, fxQueue } = get();
    if (!engine) return;
    playSoundsForEvents(events);
    const { log: newLog, stats: newStats } = absorbEvents(events, engine);
    const byId = new Map(viewUnits.map((unit) => [unit.id, unit]));
    const nextFx = [...fxQueue];

    for (const event of events) {
      if (event.type === 'strike') {
        const defender = engine.getUnit(event.defenderId);
        const x = defender?.x ?? 0;
        const y = defender?.y ?? 0;
        if (event.dodged) {
          nextFx.push({ kind: 'text', x, y, text: '↯' });
        } else {
          nextFx.push({ kind: 'hit', x, y });
          nextFx.push({ kind: 'text', x, y, text: `-${event.damage}` });
        }
      }
      if (event.type === 'unitDied') {
        nextFx.push({ kind: 'spark', x: event.unit.x, y: event.unit.y });
      }
      if (event.type === 'levelUp') {
        const unit = engine.getUnit(event.unitId);
        if (unit) nextFx.push({ kind: 'text', x: unit.x, y: unit.y, text: `LVL ${event.level}` });
      }
      if (event.type === 'raised') {
        nextFx.push({ kind: 'spark', x: event.unit.x, y: event.unit.y });
      }
      if (event.type === 'healed') {
        const unit = engine.getUnit(event.unitId);
        if (unit) nextFx.push({ kind: 'text', x: unit.x, y: unit.y, text: `+${event.amount}` });
      }
      if (event.type === 'healedOnBuilding') {
        const unit = engine.getUnit(event.unitId);
        if (unit) nextFx.push({ kind: 'text', x: unit.x, y: unit.y, text: `+${event.amount}` });
      }
      if (event.type === 'poisonTicked') {
        const unit = engine.getUnit(event.unitId);
        if (unit) nextFx.push({ kind: 'hit', x: unit.x, y: unit.y });
      }
      if (event.type === 'holyBuffed') {
        for (const unitId of event.unitIds) {
          const unit = engine.getUnit(unitId);
          if (unit) nextFx.push({ kind: 'spark', x: unit.x, y: unit.y });
        }
      }
    }

    const existingIds = new Set(viewUnits.map((unit) => unit.id));
    const merged = viewUnits.filter((unit) => engine.units.some((engineUnit) => engineUnit.id === unit.id));
    for (const engineUnit of engine.units) {
      const view = byId.get(engineUnit.id);
      if (view) {
        if (!view.moving) {
          view.x = engineUnit.x;
          view.y = engineUnit.y;
          view.pixelX = engineUnit.x * TILE_SIZE;
          view.pixelY = engineUnit.y * TILE_SIZE;
        }
        view.hp = engineUnit.hp;
        view.maxHp = engineUnit.maxHp;
        view.level = engineUnit.level;
        view.exp = engineUnit.exp;
        view.finished = engineUnit.finished;
        view.moved = engineUnit.moved;
        view.poisonTurns = engineUnit.poisonTurns;
        view.buffTurns = engineUnit.buffTurns;
        view.attackBonus = engineUnit.attackBonus;
        view.defenceBonus = engineUnit.defenceBonus;
      } else if (!existingIds.has(engineUnit.id)) {
        merged.push(toViewUnit(engineUnit));
      }
    }

    const finished = engine.status === 'finished';
    let victory: GameStoreState['victory'] = null;
    if (finished) {
      const winnerNames = engine.winnerFactions
        .map((faction) => engine.players.find((player) => player.faction === faction)?.nickname ?? `P${faction + 1}`)
        .join(', ');
      victory = { winnerTeam: engine.winnerTeam, winners: winnerNames, winnerFactions: [...engine.winnerFactions] };
    }

    // release the selection lock once the locked unit finished (or died)
    const locked = get().lockedUnitId;
    const lockedUnit = locked !== null ? engine.units.find((unit) => unit.id === locked) : null;
    const stillLocked = lockedUnit ? !lockedUnit.finished : false;

    set({
      viewUnits: merged,
      graves: engine.graves.map((grave) => ({ ...grave })),
      fxQueue: nextFx.slice(-64),
      victory,
      battleLog: [...newLog, ...get().battleLog].slice(-80),
      matchStats: newStats,
      lockedUnitId: stillLocked ? locked : null,
      version: get().version + 1,
    });

    // local-battle autosave (sessionStorage): refresh recovery, best-effort
    if (!get().online && typeof window !== 'undefined') {
      try {
        if (engine.status === 'running') {
          sessionStorage.setItem('trs-battle', JSON.stringify({
            snapshot: snapshotToWire(engine.getState()),
            mapName: get().map?.name ?? '',
            team: new Set(engine.players.map((player) => player.team)).size < Math.max(1, engine.players.length),
            aiFactions: get().aiFactions,
            matchStats: newStats,
            savedAt: Date.now(),
          }));
        } else {
          sessionStorage.removeItem('trs-battle');
        }
      } catch {
        // storage full — autosave is best-effort
      }
    }

    // record the offline result for the admin stats (fire-and-forget, once);
    // online finishes are reported by the realtime worker instead
    if (finished && !get().online && !hotseatReported) {
      hotseatReported = true;
      void fetch('/api/matches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mapName: get().map?.name ?? null,
          mapId: get().setup?.mapId?.startsWith('cloud:') ? get().setup?.mapId?.slice('cloud:'.length) : null,
          winnerTeam: engine.winnerTeam,
          players: engine.players.map((player) => player.nickname || `P${player.faction + 1}`),
        }),
      }).catch(() => undefined);
    }
  },
}));

export function tr(lang: Lang, key: string): string {
  return (T[lang] as Record<string, string>)[key] ?? key;
}

export function abilityLabel(lang: Lang, bit: number): string {
  const ability = ABILITIES[bit];
  if (!ability) return String(bit);
  return lang === 'ru' ? ability.ru : ability.en;
}

export function abilityDescription(lang: Lang, bit: number): string {
  const ability = ABILITIES[bit];
  if (!ability) return '';
  return lang === 'ru' ? ability.descRu : ability.descEn;
}

export { ABILITY };

// Debug/automation hook (headless tests, console tinkering).
if (typeof window !== 'undefined') {
  (window as unknown as { __trs: typeof useGameStore }).__trs = useGameStore;
  (window as unknown as { __editor: typeof useEditorStore }).__editor = useEditorStore;
}
