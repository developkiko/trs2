import { DurableObject } from 'cloudflare:workers';

interface LobbyEntryData {
  id: string;
  name: string;
  mapId: string;
  mapName: string;
  hostName: string;
  players: number;
  maxPlayers: number;
  phase: 'lobby' | 'running' | 'finished';
  createdAt: number;
}

const LIST_KEY = 'list';
/** Finished/running entries linger for hours; a waiting lobby dies fast
 *  unless the host's room keeps heartbeating it (players join / ping). */
const TTL_MS: Record<LobbyEntryData['phase'], number> = {
  lobby: 15 * 60 * 1000,
  running: 6 * 60 * 60 * 1000,
  finished: 0,
};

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
      const next = list.filter((item) => item.id !== entry.id);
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
    const fresh = stored.filter((item) => {
      const ttl = TTL_MS[item.phase] ?? 0;
      return ttl > 0 && Date.now() - item.createdAt < ttl;
    });
    if (fresh.length !== stored.length) {
      // drop dead entries so ghosts do not pile up in storage
      await this.ctx.storage.put(LIST_KEY, fresh);
    }
    return fresh;
  }
}
