import { DurableObject } from 'cloudflare:workers';

interface LobbyEntryData {
  id: string;
  name: string;
  mapName: string;
  hostName: string;
  players: number;
  maxPlayers: number;
  phase: 'lobby' | 'running' | 'finished';
  createdAt: number;
}

const LIST_KEY = 'list';
const LOBBY_TTL_MS = 6 * 60 * 60 * 1000; // 6h

export class LobbyDO extends DurableObject {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/upsert' && request.method === 'POST') {
      const entry = (await request.json()) as LobbyEntryData;
      const list = await this.list();
      const next = list.filter((item) => item.id !== entry.id && Date.now() - item.createdAt < LOBBY_TTL_MS && item.phase !== 'finished');
      next.push(entry);
      await this.ctx.storage.put(LIST_KEY, next);
      return new Response('ok');
    }

    if (path === '/remove' && request.method === 'POST') {
      const { id } = (await request.json()) as { id: string };
      const list = await this.list();
      await this.ctx.storage.put(LIST_KEY, list.filter((item) => item.id !== id));
      return new Response('ok');
    }

    if (path === '/list' && request.method === 'GET') {
      const list = await this.list();
      return Response.json(list);
    }

    return new Response('not found', { status: 404 });
  }

  private async list(): Promise<LobbyEntryData[]> {
    const stored = (await this.ctx.storage.get<LobbyEntryData[]>(LIST_KEY)) ?? [];
    return stored.filter((item) => Date.now() - item.createdAt < LOBBY_TTL_MS && item.phase !== 'finished');
  }
}
