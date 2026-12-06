import { z } from 'zod';

export const wireUnitSchema = z.object({
  id: z.number().int(),
  type: z.number().int(),
  faction: z.number().int(),
  x: z.number().int(),
  y: z.number().int(),
  hp: z.number(),
  maxHp: z.number(),
  level: z.number().int(),
  exp: z.number(),
  attackBonus: z.number(),
  defenceBonus: z.number(),
  poisonTurns: z.number().int(),
  buffTurns: z.number().int(),
  finished: z.boolean(),
  moved: z.boolean(),
});

export const wireSnapshotSchema = z.object({
  width: z.number().int(),
  height: z.number().int(),
  tilesB64: z.string(),
  units: z.array(wireUnitSchema),
  graves: z.array(z.object({ x: z.number().int(), y: z.number().int(), turnsLeft: z.number().int() })),
  gold: z.array(z.number()),
  kingDeaths: z.array(z.number()),
  kingKills: z.array(z.number()).optional(),
  victory: z.object({ mode: z.enum(['default', 'kings', 'castles', 'both']), kills: z.number().int() }).nullable().optional(),
  players: z.array(z.object({ faction: z.number().int(), team: z.number().int(), nickname: z.string().optional() })),
  turnOrder: z.array(z.number().int()),
  currentFaction: z.number().int(),
  round: z.number().int(),
  status: z.enum(['running', 'finished']),
  winnerTeam: z.number().int().nullable(),
  winnerFactions: z.array(z.number().int()),
  rngState: z.number().int(),
  nextUnitId: z.number().int(),
  /** Match rules; absent in snapshots produced before this field existed. */
  rules: z.object({
    money: z.number(),
    maxUnits: z.number().int(),
    graveTurns: z.number().int(),
    maxGraves: z.number().int(),
    maxUnitLevel: z.number().int(),
    seed: z.number().int(),
  }).optional(),
});

export type WireSnapshot = z.infer<typeof wireSnapshotSchema>;

export const wireEventSchema = z.object({ type: z.string() }).passthrough();
export type WireEvent = z.infer<typeof wireEventSchema>;

// ---------------------------------------------------------------- client -> server

export const clientMessageSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('hello'), token: z.string() }),
  z.object({ t: z.literal('takeSeat'), faction: z.number().int().optional() }),
  z.object({ t: z.literal('start') }),
  z.object({ t: z.literal('chat'), text: z.string().min(1).max(300) }),
  z.object({ t: z.literal('ping'), ts: z.number().optional() }),
  z.object({
    t: z.literal('intent'),
    kind: z.enum(['move', 'attack', 'siege', 'buy', 'capture', 'repairRuin', 'healAlly', 'repairSelf', 'raiseSkeleton', 'wait', 'endTurn']),
    unitId: z.number().int().optional(),
    x: z.number().int().optional(),
    y: z.number().int().optional(),
    targetId: z.number().int().optional(),
    type: z.number().int().optional(),
  }),
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;

// ---------------------------------------------------------------- server -> client

export const serverMessageSchema = z.discriminatedUnion('t', [
  z.object({
    t: z.literal('welcome'),
    uid: z.string(),
    seatFaction: z.number().int().nullable(),
    phase: z.enum(['lobby', 'running', 'finished']),
    hostUid: z.string(),
    players: z.array(z.object({ uid: z.string(), name: z.string(), faction: z.number().int(), ready: z.boolean() })),
    config: z.object({
      mapId: z.string(),
      mapName: z.string(),
      turnSeconds: z.number().int(),
      money: z.number().int(),
      maxUnits: z.number().int(),
      victoryMode: z.enum(['default', 'kings', 'castles', 'both']).optional(),
      victoryKills: z.number().int().optional(),
      autoTimer: z.boolean().optional(),
    }),
    snapshot: wireSnapshotSchema.nullable(),
    version: z.number().int(),
    timer: z.object({ enabled: z.boolean(), expiresAt: z.number() }).optional(),
  }),
  z.object({
    t: z.literal('lobbyState'),
    players: z.array(z.object({ uid: z.string(), name: z.string(), faction: z.number().int(), ready: z.boolean() })),
    config: z.object({
      mapId: z.string(),
      mapName: z.string(),
      turnSeconds: z.number().int(),
      money: z.number().int(),
      maxUnits: z.number().int(),
      victoryMode: z.enum(['default', 'kings', 'castles', 'both']).optional(),
      victoryKills: z.number().int().optional(),
      autoTimer: z.boolean().optional(),
    }),
  }),
  z.object({
    t: z.literal('started'),
    snapshot: wireSnapshotSchema,
    version: z.number().int(),
  }),
  z.object({
    t: z.literal('update'),
    events: z.array(wireEventSchema),
    snapshot: wireSnapshotSchema,
    version: z.number().int(),
    timer: z.object({ enabled: z.boolean(), expiresAt: z.number() }).optional(),
  }),
  z.object({ t: z.literal('pong'), ts: z.number().optional() }),
  z.object({ t: z.literal('error'), code: z.string() }),
  z.object({ t: z.literal('chat'), from: z.string(), text: z.string() }),
  z.object({ t: z.literal('finished'), winnerTeam: z.number().int().nullable(), winnerFactions: z.array(z.number().int()) }),
]);

export type ServerMessage = z.infer<typeof serverMessageSchema>;

// ---------------------------------------------------------------- lobby REST

export const lobbyEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  mapId: z.string(),
  mapName: z.string(),
  hostName: z.string(),
  players: z.number().int(),
  maxPlayers: z.number().int(),
  phase: z.enum(['lobby', 'running', 'finished']),
  createdAt: z.number().int(),
});

export type LobbyEntry = z.infer<typeof lobbyEntrySchema>;

// ---------------------------------------------------------------- wire helpers

export function snapshotToWire(snapshot: {
  width: number;
  height: number;
  tiles: Uint8Array;
  units: unknown[];
  graves: unknown[];
  gold: number[];
  kingDeaths: number[];
  kingKills?: number[];
  victory?: { mode: 'default' | 'kings' | 'castles' | 'both'; kills: number } | null;
  players: Array<{ faction: number; team: number; nickname?: string }>;
  turnOrder: number[];
  currentFaction: number;
  round: number;
  status: 'running' | 'finished';
  winnerTeam: number | null;
  winnerFactions: number[];
  rngState: number;
  nextUnitId: number;
  rules?: { money: number; maxUnits: number; graveTurns: number; maxGraves: number; maxUnitLevel: number; seed: number };
}): WireSnapshot {
  let binary = '';
  const chunk = 0x8000;
  const bytes = snapshot.tiles;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return {
    width: snapshot.width,
    height: snapshot.height,
    tilesB64: btoa(binary),
    units: snapshot.units as WireSnapshot['units'],
    graves: snapshot.graves as WireSnapshot['graves'],
    gold: snapshot.gold,
    kingDeaths: snapshot.kingDeaths,
    kingKills: snapshot.kingKills,
    victory: snapshot.victory ?? null,
    players: snapshot.players,
    turnOrder: snapshot.turnOrder,
    currentFaction: snapshot.currentFaction,
    round: snapshot.round,
    status: snapshot.status,
    winnerTeam: snapshot.winnerTeam,
    winnerFactions: snapshot.winnerFactions,
    rngState: snapshot.rngState,
    nextUnitId: snapshot.nextUnitId,
    rules: snapshot.rules,
  };
}

export function wireToSnapshot(wire: WireSnapshot): {
  width: number;
  height: number;
  tiles: Uint8Array;
  units: WireSnapshot['units'];
  graves: WireSnapshot['graves'];
  gold: number[];
  kingDeaths: number[];
  kingKills?: number[];
  victory?: WireSnapshot['victory'];
  players: WireSnapshot['players'];
  turnOrder: number[];
  currentFaction: number;
  round: number;
  status: 'running' | 'finished';
  winnerTeam: number | null;
  winnerFactions: number[];
  rngState: number;
  nextUnitId: number;
  rules?: WireSnapshot['rules'];
} {
  const binary = atob(wire.tilesB64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return { ...wire, tiles: bytes };
}
