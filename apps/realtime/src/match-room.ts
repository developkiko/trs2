import { DurableObject } from 'cloudflare:workers';
import { GameEngine, Rng, planSingleUnitStep } from '@trs/engine';
import type { AiStep, EngineResult } from '@trs/engine';
import { snapshotToWire, wireToSnapshot, type WireSnapshot } from '@trs/shared';
import { getMap, getTileset, getUnitDataByType, gameData } from './data';
import { verifyToken } from './token';

interface RoomConfig {
  matchId: string;
  name: string;
  mapId: string;
  money: number;
  maxUnits: number;
  turnSeconds: number;
  autoTimer: boolean;
  victoryMode: 'default' | 'kings' | 'castles' | 'both';
  victoryKills: number;
  createdAt: number;
}

interface SeatPlayer {
  uid: string;
  name: string;
  faction: number; // -1 = spectator (unseated)
}

interface StoredState {
  config: RoomConfig;
  players: SeatPlayer[];
  hostUid: string;
  phase: 'lobby' | 'running' | 'finished';
  snapshot: WireSnapshot | null;
  version: number;
}

interface WsMeta {
  uid: string;
  name: string;
}

const MAX_SEATS = 2;

export class MatchRoom extends DurableObject {
  private config: RoomConfig | null = null;
  private players: SeatPlayer[] = [];
  private hostUid = '';
  private phase: 'lobby' | 'running' | 'finished' = 'lobby';
  private engine: GameEngine | null = null;
  private version = 0;

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // POST https://room/init — create lobby entry (called by the worker router)
    if (url.pathname === '/init' && request.method === 'POST') {
      const body = (await request.json()) as { config: RoomConfig; host: { uid: string; name: string } };
      await this.load();
      if (this.config) {
        return new Response(JSON.stringify({ ok: true, id: this.config.matchId }), {
          headers: { 'Content-Type': 'application/json' },
        });
      }
      await this.initFromCreate(body.config, body.host);
      return new Response(JSON.stringify({ ok: true, id: body.config.matchId }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // GET https://room/info
    if (url.pathname === '/info' && request.method === 'GET') {
      await this.load();
      return new Response(JSON.stringify({
        id: this.config?.matchId ?? null,
        phase: this.phase,
        players: this.players.length,
      }), { headers: { 'Content-Type': 'application/json' } });
    }

    const upgradeHeader = request.headers.get('Upgrade');
    if (upgradeHeader !== 'websocket') {
      return new Response('expected websocket', { status: 400 });
    }
    const token = url.searchParams.get('token') ?? '';
    const payload = await verifyToken(token, this.env.REALTIME_SECRET);
    if (!payload) {
      return new Response('invalid token', { status: 401 });
    }

    await this.load();

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
    const meta: WsMeta = { uid: payload.uid, name: payload.name };
    this.ctx.acceptWebSocket(server, [`uid:${payload.uid}`]);
    // stash identity for hibernation-resumed sockets
    (server as unknown as { __meta?: WsMeta }).__meta = meta;

    this.sendWelcome(server, meta);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: unknown): Promise<void> {
    if (typeof raw !== 'string') return;
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(raw);
    } catch {
      this.sendTo(ws, { t: 'error', code: 'bad-json' });
      return;
    }
    const meta = (ws as unknown as { __meta?: WsMeta }).__meta;
    if (!meta) return;
    const type = message.t;

    if (type === 'takeSeat') {
      await this.handleTakeSeat(meta, Number(message.faction));
      return;
    }
    if (type === 'chat') {
      const text = String(message.text ?? '').slice(0, 300);
      if (!text) return;
      this.broadcast({ t: 'chat', from: meta.name, text });
      return;
    }
    if (type === 'ping') {
      this.sendTo(ws, { t: 'pong', ts: Number(message.ts ?? Date.now()) });
      return;
    }
    if (type === 'start') {
      await this.handleStart(meta);
      return;
    }
    if (type === 'intent') {
      await this.handleIntent(meta, message);
      return;
    }
    this.sendTo(ws, { t: 'error', code: 'unknown-message' });
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    void ws;
    await this.persist();
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    void ws;
  }

  async alarm(): Promise<void> {
    if (!this.engine || this.phase !== 'running' || !this.config) return;

    if (this.perUnitTimer()) {
      // per-unit auto play: finish one unit (auto-attack nearest valid), or
      // end the turn when every unit acted and nothing can be bought
      const faction = this.engine.currentFaction;
      const rng = new Rng(Math.floor(Math.random() * 2 ** 31));
      const step = planSingleUnitStep(this.engine, faction, rng);
      if (step) {
        await this.applyStep(step);
      } else if (!this.engine.canBuyAny(faction)) {
        const result = this.engine.endTurn();
        if (result.ok) {
          await this.pushUpdate(result);
        }
      }
      this.scheduleTurnTimer();
      await this.persist();
      return;
    }

    // whole-turn timer (legacy mode)
    const result = this.engine.endTurn();
    if (result.ok) {
      await this.pushUpdate(result);
    }
    this.scheduleTurnTimer();
    await this.persist();
  }

  private perUnitTimer(): boolean {
    return Boolean(this.config?.autoTimer && this.config.turnSeconds > 0);
  }

  private timerInfo(): { enabled: boolean; expiresAt: number } | undefined {
    if (!this.config || this.phase !== 'running' || this.config.turnSeconds <= 0) return undefined;
    return { enabled: true, expiresAt: Date.now() + this.config.turnSeconds * 1000 };
  }

  private async applyStep(step: AiStep): Promise<void> {
    if (!this.engine) return;
    for (const intent of step) {
      let result: EngineResult = { ok: false, events: [], error: 'noop' };
      switch (intent.kind) {
        case 'buy': result = this.engine.buyUnit(intent.type!, intent.x!, intent.y!); break;
        case 'move': result = this.engine.moveUnit(intent.unitId!, intent.x!, intent.y!); break;
        case 'attack': result = this.engine.attack(intent.unitId!, intent.targetId!); break;
        case 'siege': result = this.engine.siege(intent.unitId!, intent.x!, intent.y!); break;
        case 'wait': result = this.engine.waitUnit(intent.unitId!); break;
        case 'healAlly': result = this.engine.healAlly(intent.unitId!, intent.targetId); break;
        case 'raiseSkeleton': result = this.engine.raiseSkeleton(intent.unitId!); break;
        default: break;
      }
      if (result.ok) {
        await this.pushUpdate(result);
        if (this.engine.status === 'finished') {
          this.phase = 'finished';
          this.broadcast({ t: 'finished', winnerTeam: this.engine.winnerTeam, winnerFactions: this.engine.winnerFactions });
          await this.reportToLobby();
        }
      }
    }
  }

  // ---------------------------------------------------------------- handlers

  private async handleTakeSeat(meta: WsMeta, requestedFaction: number | undefined): Promise<void> {
    if (this.phase !== 'lobby') {
      this.broadcastLobby();
      return;
    }
    const existing = this.players.find((player) => player.uid === meta.uid);
    if (existing) {
      this.broadcastLobby();
      return;
    }
    if (this.players.length >= MAX_SEATS) {
      // allow joining as spectator
      this.players.push({ uid: meta.uid, name: meta.name, faction: -1 });
      this.broadcastLobby();
      await this.persist();
      return;
    }
    const used = new Set(this.players.map((player) => player.faction));
    const faction = requestedFaction !== undefined && requestedFaction >= 0 && requestedFaction < MAX_SEATS && !used.has(requestedFaction)
      ? requestedFaction
      : (used.has(0) ? 1 : 0);
    this.players.push({ uid: meta.uid, name: meta.name, faction });
    this.broadcastLobby();
    await this.persist();
    await this.reportToLobby();
  }

  private async handleStart(meta: WsMeta): Promise<void> {
    if (this.phase !== 'lobby' || !this.config) return;
    if (meta.uid !== this.hostUid) {
      this.sendTo(this.socketOf(meta.uid), { t: 'error', code: 'not-host' });
      return;
    }
    const seated = this.players.filter((player) => player.faction >= 0);
    if (seated.length < 2) {
      this.broadcast({ t: 'error', code: 'need-two-players' });
      return;
    }
    const map = getMap(this.config.mapId);
    if (!map) {
      this.broadcast({ t: 'error', code: 'map-not-found' });
      return;
    }
    const unitFactions = [...new Set(map.units.map((unit) => unit.faction))].sort((a, b) => a - b);
    const rawFactionMap: number[] = [];
    seated.forEach((player, index) => {
      const raw = unitFactions[index] ?? index + 1;
      rawFactionMap[raw] = player.faction;
    });

    this.engine = new GameEngine({
      map: { width: map.width, height: map.height, tiles: map.tiles, units: map.units },
      setup: {
        players: seated.map((player) => ({ faction: player.faction, team: player.faction + 1, nickname: player.name })),
        rawFactionMap,
        closedRawFactions: unitFactions.slice(seated.length),
        money: this.config.money,
        maxUnits: this.config.maxUnits,
        seed: Math.floor(Math.random() * 2 ** 31),
        victory: { mode: this.config.victoryMode, kills: this.config.victoryKills },
      },
      tileset: getTileset(),
      unitDataByType: getUnitDataByType(),
    });
    this.phase = 'running';
    this.version += 1;
    this.broadcast({ t: 'started', snapshot: this.wireSnapshot(), version: this.version, timer: this.timerInfo() });
    this.scheduleTurnTimer();
    await this.persist();
    await this.reportToLobby();
  }

  private async handleIntent(meta: WsMeta, message: Record<string, unknown>): Promise<void> {
    if (!this.engine || this.phase !== 'running') {
      this.sendTo(this.socketOf(meta.uid), { t: 'error', code: 'not-running' });
      return;
    }
    const seat = this.players.find((player) => player.uid === meta.uid);
    if (!seat || seat.faction < 0) {
      this.sendTo(this.socketOf(meta.uid), { t: 'error', code: 'spectator' });
      return;
    }
    if (this.engine.currentFaction !== seat.faction) {
      this.sendTo(this.socketOf(meta.uid), { t: 'error', code: 'not-your-turn' });
      return;
    }

    const kind = String(message.kind);
    const unitId = Number(message.unitId ?? -1);
    const x = Number(message.x ?? -1);
    const y = Number(message.y ?? -1);
    const targetId = Number(message.targetId ?? -1);
    const type = Number(message.type ?? -1);

    let result: EngineResult;
    switch (kind) {
      case 'move':
        result = this.engine.moveUnit(unitId, x, y);
        break;
      case 'attack':
        result = this.engine.attack(unitId, targetId);
        break;
      case 'siege':
        result = this.engine.siege(unitId, x, y);
        break;
      case 'buy':
        result = this.engine.buyUnit(type, x, y);
        break;
      case 'capture':
        result = this.engine.capture(unitId);
        break;
      case 'repairRuin':
        result = this.engine.repairRuin(unitId);
        break;
      case 'healAlly':
        result = this.engine.healAlly(unitId, targetId >= 0 ? targetId : undefined);
        break;
      case 'repairSelf':
        result = this.engine.repairSelf(unitId);
        break;
      case 'raiseSkeleton':
        result = this.engine.raiseSkeleton(unitId);
        break;
      case 'wait':
        result = this.engine.waitUnit(unitId);
        break;
      case 'cancelMove':
        result = this.engine.cancelMove(unitId);
        break;
      case 'endTurn':
        result = this.engine.endTurn();
        break;
      default:
        this.sendTo(this.socketOf(meta.uid), { t: 'error', code: 'unknown-intent' });
        return;
    }

    if (!result.ok) {
      this.sendTo(this.socketOf(meta.uid), { t: 'error', code: `intent:${result.error}` });
      return;
    }

    await this.pushUpdate(result);
    if (this.engine.status === 'finished') {
      this.phase = 'finished';
      this.broadcast({ t: 'finished', winnerTeam: this.engine.winnerTeam, winnerFactions: this.engine.winnerFactions });
      await this.reportToLobby();
    } else if (kind === 'endTurn' || this.perUnitTimer()) {
      // per-unit mode: every accepted intent resets the countdown
      this.scheduleTurnTimer();
    }
    await this.persist();
  }

  private async pushUpdate(result: EngineResult): Promise<void> {
    this.version += 1;
    this.broadcast({
      t: 'update',
      events: result.events,
      snapshot: this.wireSnapshot(),
      version: this.version,
      timer: this.timerInfo(),
    });
  }

  // ---------------------------------------------------------------- plumbing

  private scheduleTurnTimer(): void {
    if (!this.engine || this.phase !== 'running' || !this.config || this.config.turnSeconds <= 0) return;
    void this.ctx.storage.setAlarm(Date.now() + this.config.turnSeconds * 1000);
  }

  private wireSnapshot(): WireSnapshot {
    if (!this.engine) throw new Error('no engine');
    return snapshotToWire(this.engine.getState());
  }

  private socketOf(uid: string): WebSocket | null {
    const sockets = this.ctx.getWebSockets(`uid:${uid}`);
    return sockets[0] ?? null;
  }

  private sendTo(ws: WebSocket | null, message: unknown): void {
    if (!ws) return;
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // socket may be closed mid-flight
    }
  }

  private broadcast(message: unknown): void {
    const payload = JSON.stringify(message);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(payload);
      } catch {
        // ignore
      }
    }
  }

  private broadcastLobby(): void {
    if (!this.config) return;
    this.broadcast({
      t: 'lobbyState',
      players: this.players.map((player) => ({ uid: player.uid, name: player.name, faction: player.faction, ready: player.faction >= 0 })),
      config: {
        mapId: this.config.mapId,
        mapName: gameData.maps[this.config.mapId]?.name ?? this.config.mapId,
        turnSeconds: this.config.turnSeconds,
        money: this.config.money,
        maxUnits: this.config.maxUnits,
        victoryMode: this.config.victoryMode,
        victoryKills: this.config.victoryKills,
        autoTimer: this.config.autoTimer,
      },
    });
  }

  private sendWelcome(ws: WebSocket, meta: WsMeta): void {
    if (!this.config) return;
    const seat = this.players.find((player) => player.uid === meta.uid);
    this.sendTo(ws, {
      t: 'welcome',
      uid: meta.uid,
      seatFaction: seat?.faction ?? null,
      phase: this.phase,
      hostUid: this.hostUid,
      players: this.players.map((player) => ({ uid: player.uid, name: player.name, faction: player.faction, ready: player.faction >= 0 })),
      config: {
        mapId: this.config.mapId,
        mapName: gameData.maps[this.config.mapId]?.name ?? this.config.mapId,
        turnSeconds: this.config.turnSeconds,
        money: this.config.money,
        maxUnits: this.config.maxUnits,
        victoryMode: this.config.victoryMode,
        victoryKills: this.config.victoryKills,
        autoTimer: this.config.autoTimer,
      },
      snapshot: this.phase === 'lobby' ? null : this.engine ? this.wireSnapshot() : null,
      version: this.version,
      timer: this.timerInfo(),
    });
  }

  async initFromCreate(config: RoomConfig, host: { uid: string; name: string }): Promise<void> {
    this.config = config;
    this.players = [{ uid: host.uid, name: host.name, faction: 0 }];
    this.hostUid = host.uid;
    this.phase = 'lobby';
    await this.persist();
    await this.reportToLobby();
  }

  private async load(): Promise<void> {
    if (this.config) return;
    const stored = (await this.ctx.storage.get('state')) as StoredState | undefined;
    if (stored?.config) {
      this.config = stored.config;
      this.players = stored.players ?? [];
      this.hostUid = stored.hostUid ?? '';
      this.phase = stored.phase ?? 'lobby';
      this.version = stored.version ?? 0;
      if (stored.snapshot) {
        const deps = { tileset: getTileset(), unitDataByType: getUnitDataByType() };
        const restored = wireToSnapshot(stored.snapshot);
        this.engine = GameEngine.fromSnapshot(
          { ...restored, kingKills: restored.kingKills ?? Array.from({ length: 6 }, () => 0), victory: restored.victory ?? null },
          deps,
        );
      }
    }
  }

  private async persist(): Promise<void> {
    if (!this.config) return;
    const stored: StoredState = {
      config: this.config,
      players: this.players,
      hostUid: this.hostUid,
      phase: this.phase,
      snapshot: this.engine ? this.wireSnapshot() : null,
      version: this.version,
    };
    await this.ctx.storage.put('state', stored);
  }

  private async reportToLobby(): Promise<void> {
    if (!this.config) return;
    const seated = this.players.filter((player) => player.faction >= 0).length;
    try {
      const lobbyId = this.env.LOBBY.idFromName('global');
      const stub = this.env.LOBBY.get(lobbyId);
      await stub.fetch('https://lobby/upsert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: this.config.matchId,
          name: this.config.name,
          mapName: gameData.maps[this.config.mapId]?.name ?? this.config.mapId,
          hostName: this.players.find((player) => player.uid === this.hostUid)?.name ?? '?',
          players: seated,
          maxPlayers: MAX_SEATS,
          phase: this.phase,
          createdAt: this.config.createdAt,
        }),
      });
    } catch {
      // lobby reporting is best-effort
    }
  }
}
