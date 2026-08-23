// E2E test for the realtime worker: host + guest play a match over WS.
// Requires `wrangler dev` on :8787 and the web token secret default.
import WebSocket from 'ws';

const BASE = 'http://localhost:8787';
const SECRET = 'trs-dev-secret-change-me';
const encoder = new TextEncoder();

function b64url(bytes) {
  return Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function signToken(payload) {
  const payloadPart = b64url(encoder.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey('raw', encoder.encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(payloadPart));
  return `${payloadPart}.${b64url(signature)}`;
}

function connect(matchId, token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:8787/ws/room/${matchId}?token=${encodeURIComponent(token)}`);
    const messages = [];
    const waiters = [];
    ws.on('message', (raw) => {
      const message = JSON.parse(String(raw));
      messages.push(message);
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        if (waiters[i].match(message)) {
          const waiter = waiters.splice(i, 1)[0];
          waiter.resolve(message);
          break;
        }
      }
    });
    ws.on('open', () => resolve({
      ws,
      send: (data) => ws.send(JSON.stringify(data)),
      next: (predicate, label, timeoutMs = 8000) => {
        const existing = messages.find(predicate);
        if (existing) return Promise.resolve(existing);
        return new Promise((resolve2, reject2) => {
          const timer = setTimeout(() => reject2(new Error(`timeout waiting: ${label}`)), timeoutMs);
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

async function main() {
  const hostToken = await signToken({ uid: 'host-1', name: 'Alice', role: 'user', exp: Math.floor(Date.now() / 1000) + 3600 });
  const guestToken = await signToken({ uid: 'guest-1', name: 'Bob', role: 'user', exp: Math.floor(Date.now() / 1000) + 3600 });

  // create lobby via REST
  const created = await fetch(`${BASE}/lobbies`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: hostToken, name: 'e2e match', mapId: 's0', turnSeconds: 0 }),
  });
  assert(created.ok, 'POST /lobbies ok');
  const { id: matchId } = await created.json();
  assert(Boolean(matchId), `matchId ${matchId}`);

  // lobby list contains it
  const lobbies = await (await fetch(`${BASE}/lobbies`)).json();
  assert(lobbies.some((entry) => entry.id === matchId && entry.players === 1), 'lobby listed with 1 player');

  // host connects
  const host = await connect(matchId, hostToken);
  const welcome1 = await host.next((m) => m.t === 'welcome', 'host welcome');
  assert(welcome1.seatFaction === 0, 'host seat faction 0');
  assert(welcome1.hostUid === 'host-1', 'host is host-1');

  // guest connects and takes seat 1
  const guest = await connect(matchId, guestToken);
  await guest.next((m) => m.t === 'welcome', 'guest welcome');
  guest.send({ t: 'takeSeat' });
  const lobbyForHost = await host.next((m) => m.t === 'lobbyState' && m.players.length === 2, 'host sees 2 players');
  assert(lobbyForHost.players.some((player) => player.uid === 'guest-1' && player.faction === 1), 'guest seated faction 1');

  // host starts
  host.send({ t: 'start' });
  const startedHost = await host.next((m) => m.t === 'started', 'host started');
  const startedGuest = await guest.next((m) => m.t === 'started', 'guest started');
  assert(startedHost.snapshot.units.length === 2, `snapshot has 2 units, got ${startedHost.snapshot.units.length}`);
  assert(startedGuest.version === startedHost.version, 'both same version');
  const kingBlue = startedHost.snapshot.units.find((unit) => unit.faction === 0 && unit.type === 9);
  const kingRed = startedHost.snapshot.units.find((unit) => unit.faction === 1 && unit.type === 9);
  assert(kingBlue && kingRed, 'both kings present');
  assert(startedHost.snapshot.currentFaction === 0, 'blue starts');

  // guest cannot move blue unit
  guest.send({ t: 'intent', kind: 'move', unitId: kingBlue.id, x: kingBlue.x - 1, y: kingBlue.y });
  const denied = await guest.next((m) => m.t === 'error' && String(m.code).includes('not-your-turn'), 'guest denied');
  assert(Boolean(denied), 'not-your-turn enforced');

  // host buys a soldier on own castle (king stands on it)
  host.send({ t: 'intent', kind: 'buy', type: 0, x: kingBlue.x, y: kingBlue.y });
  const bought = await host.next((m) => m.t === 'update' && m.events.some((event) => event.type === 'unitBought'), 'buy event');
  const boughtUnit = bought.snapshot.units.find((unit) => unit.type === 0 && unit.faction === 0);
  assert(Boolean(boughtUnit), 'soldier bought');
  assert(bought.snapshot.gold[0] === 850, `gold 850, got ${bought.snapshot.gold[0]}`);

  // host ends turn -> red turn + income (map-dependent: castle 50 + villages 30)
  host.send({ t: 'intent', kind: 'endTurn' });
  const turn2 = await guest.next((m) => m.t === 'update' && m.snapshot.currentFaction === 1, 'red turn');
  assert(turn2.snapshot.round === 1, 'still round 1');
  const incomeEvent = turn2.events.find((event) => event.type === 'income');
  assert(incomeEvent && incomeEvent.amount >= 50, `red income event ${incomeEvent?.amount}`);
  assert(turn2.snapshot.gold[1] === 1000 + incomeEvent.amount, `red gold ${turn2.snapshot.gold[1]}`);

  // red ends turn -> back to blue, round 2
  guest.send({ t: 'intent', kind: 'endTurn' });
  const turn3 = await host.next((m) => m.t === 'update' && m.events.some((event) => event.type === 'turnStarted' && event.faction === 0), 'blue turn 2');
  assert(turn3.snapshot.round === 2, `round 2, got ${turn3.snapshot.round}`);

  // blue attacks red king? out of range -> rejected
  host.send({ t: 'intent', kind: 'attack', unitId: kingBlue.id, targetId: kingRed.id });
  const atkDenied = await host.next((m) => m.t === 'error' && String(m.code).includes('out of range'), 'attack out of range denied');
  assert(Boolean(atkDenied), 'attack range enforced');

  console.log('\nALL E2E CHECKS PASSED');
  host.ws.close();
  guest.ws.close();
  process.exit(0);
}

main().catch((error) => {
  console.error('E2E FAIL:', error.message);
  process.exit(1);
});
