import { MatchRoom } from './match-room';
import { LobbyDO } from './lobby';
import { verifyToken } from './token';
import { gameData, normalizeInlineMap } from './data';

export { MatchRoom, LobbyDO };

interface LobbyEntry {
  id: string;
  name: string;
  mapName: string;
  hostName: string;
  players: number;
  maxPlayers: number;
  phase: 'lobby' | 'running' | 'finished';
  createdAt: number;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        },
      });
    }

    // GET /health
    if (path === '/health') {
      return json({ ok: true, maps: Object.keys(gameData.maps).length });
    }

    // GET /lobbies -> open matches
    if (path === '/lobbies' && request.method === 'GET') {
      const lobbyId = env.LOBBY.idFromName('global');
      const response = await env.LOBBY.get(lobbyId).fetch('https://lobby/list');
      const list = (await response.json()) as LobbyEntry[];
      return json(list.filter((entry) => entry.phase === 'lobby'));
    }

    // POST /lobbies { token, name, mapId, map?, money, maxUnits, turnSeconds, autoTimer, victoryMode, victoryKills } -> { id }
    // `map` carries an inline cloud map ({name,width,height,tilesB64,units}); without it mapId must be a bundled map.
    if (path === '/lobbies' && request.method === 'POST') {
      const body = (await request.json().catch(() => null)) as
        | { token?: string; name?: string; mapId?: string; map?: unknown; money?: number; maxUnits?: number; turnSeconds?: number; autoTimer?: boolean; victoryMode?: string; victoryKills?: number }
        | null;
      if (!body?.token) return json({ error: 'no-token' }, 401);
      const payload = await verifyToken(body.token, env.REALTIME_SECRET);
      if (!payload) return json({ error: 'invalid-token' }, 401);

      let mapId = String(body.mapId ?? 's0');
      let mapData: ReturnType<typeof normalizeInlineMap> = null;
      if (body.map !== undefined) {
        mapData = normalizeInlineMap(body.map);
        if (!mapData) return json({ error: 'invalid-map' }, 400);
        if (!/^[0-9a-f-]{8,40}$/i.test(mapId)) mapId = crypto.randomUUID();
      } else if (!gameData.maps[mapId]) {
        return json({ error: 'unknown-map' }, 400);
      }

      const victoryMode = (['default', 'kings', 'castles', 'both'] as const).includes(body.victoryMode as never)
        ? (body.victoryMode as 'default' | 'kings' | 'castles' | 'both')
        : 'default';

      const matchId = crypto.randomUUID();
      const room = env.ROOM.get(env.ROOM.idFromName(matchId));
      const created = await room.fetch('https://room/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          config: {
            matchId,
            name: String(body.name ?? `${payload.name}'s match`).slice(0, 40),
            mapId,
            mapData,
            money: Math.max(100, Math.min(200000, Number(body.money ?? 1000))),
            maxUnits: Math.max(5, Math.min(200, Number(body.maxUnits ?? 20))),
            turnSeconds: Math.max(0, Math.min(600, Number(body.turnSeconds ?? 120))),
            autoTimer: Boolean(body.autoTimer),
            victoryMode,
            victoryKills: Math.max(0, Math.min(30, Math.round(Number(body.victoryKills ?? 0)))),
            createdAt: Date.now(),
          },
          host: { uid: payload.uid, name: payload.name },
        }),
      });
      if (!created.ok) return json({ error: 'init-failed' }, 500);
      return json({ id: matchId }, 201);
    }

    // GET /room-info/:id
    const roomMatch = path.match(/^\/room-info\/([a-zA-Z0-9-]+)$/);
    if (roomMatch && request.method === 'GET') {
      const room = env.ROOM.get(env.ROOM.idFromName(roomMatch[1]));
      return room.fetch('https://room/info');
    }

    // WebSocket: /ws/room/:id?token=...
    const wsMatch = path.match(/^\/ws\/room\/([a-zA-Z0-9-]+)$/);
    if (wsMatch) {
      const room = env.ROOM.get(env.ROOM.idFromName(wsMatch[1]));
      return room.fetch(request);
    }

    return new Response('not found', { status: 404 });
  },
};
