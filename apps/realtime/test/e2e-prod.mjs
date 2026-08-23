// Production e2e: web (trs2-web.vercel.app) issues tokens, worker
// (the-real-skirmish-realtime...) runs the authoritative match.
import WebSocket from 'ws';

const WEB = 'https://trs2-web.vercel.app';
const RT = 'https://the-real-skirmish-realtime.the-real-skirmish.workers.dev';

async function getToken(name) {
  const response = await fetch(`${WEB}/api/realtime/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!response.ok) throw new Error(`token failed: ${response.status}`);
  return (await response.json()).token;
}

function connect(matchId, token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${RT.replace('https', 'wss')}/ws/room/${matchId}?token=${encodeURIComponent(token)}`);
    const messages = [];
    const waiters = [];
    ws.on('message', (raw) => {
      const message = JSON.parse(String(raw));
      messages.push(message);
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        if (waiters[i].match(message)) {
          waiters.splice(i, 1)[0].resolve(message);
          break;
        }
      }
    });
    ws.on('open', () => resolve({
      ws,
      send: (data) => ws.send(JSON.stringify(data)),
      next: (predicate, label, timeoutMs = 12000) => {
        const existing = messages.find(predicate);
        if (existing) return Promise.resolve(existing);
        return new Promise((resolve2, reject2) => {
          const timer = setTimeout(() => reject2(new Error(`timeout: ${label}`)), timeoutMs);
          waiters.push({ match: predicate, resolve: (message) => { clearTimeout(timer); resolve2(message); } });
        });
      },
    }));
    ws.on('error', reject);
  });
}

const assert = (condition, label) => {
  if (!condition) throw new Error(`ASSERT FAIL: ${label}`);
  console.log(`PASS: ${label}`);
};

const hostToken = await getToken('Alice');
const guestToken = await getToken('Bob');

const created = await fetch(`${RT}/lobbies`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ token: hostToken, name: 'prod e2e', mapId: 's0', turnSeconds: 0 }),
});
assert(created.ok, 'create lobby on prod worker');
const { id: matchId } = await created.json();

const host = await connect(matchId, hostToken);
const welcome1 = await host.next((m) => m.t === 'welcome', 'host welcome');
assert(welcome1.seatFaction === 0, 'host seat 0');

const guest = await connect(matchId, guestToken);
await guest.next((m) => m.t === 'welcome', 'guest welcome');
guest.send({ t: 'takeSeat' });
await host.next((m) => m.t === 'lobbyState' && m.players.length === 2, 'two players seated');

host.send({ t: 'start' });
const started = await host.next((m) => m.t === 'started', 'match started');
const kingBlue = started.snapshot.units.find((unit) => unit.faction === 0 && unit.type === 9);
assert(Boolean(kingBlue), 'blue king present');

host.send({ t: 'intent', kind: 'buy', type: 0, x: kingBlue.x, y: kingBlue.y });
const bought = await host.next((m) => m.t === 'update' && m.events.some((event) => event.type === 'unitBought'), 'buy via prod');
assert(bought.snapshot.gold[0] === 850, 'gold deducted');

host.send({ t: 'intent', kind: 'endTurn' });
const turn2 = await guest.next((m) => m.t === 'update' && m.snapshot.currentFaction === 1 && m.events.some((event) => event.type === 'turnStarted'), 'turn passed');
assert(turn2.snapshot.gold[1] === 1000 + turn2.events.find((event) => event.type === 'income')?.amount, 'income applied');

guest.send({ t: 'intent', kind: 'attack', unitId: kingBlue.id, targetId: kingBlue.id });
const denied = await guest.next((m) => m.t === 'error', 'invalid attack rejected');
assert(String(denied.code).length > 0, 'invalid attack rejected with error code');

console.log('\nPROD E2E PASSED');
host.ws.close();
guest.ws.close();
process.exit(0);
