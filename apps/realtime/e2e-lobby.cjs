// E2E: host leaves lobby -> lobby is deleted, the other player gets {t:'closed'}
const BASE = 'http://localhost:8787';
const SECRET = 'e2e-test-secret';

const b64url = (bytes) => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sign = async (payload) => {
  const payloadPart = b64url(JSON.stringify(payload));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadPart));
  return `${payloadPart}.${b64url(new Uint8Array(sig))}`;
};

const listLobbies = async () => (await fetch(`${BASE}/lobbies`).then((r) => r.json()));

(async () => {
  const token = await sign({ uid: 'host-1', name: 'Host', role: 'user', exp: Math.floor(Date.now() / 1000) + 600 });
  const guestToken = await sign({ uid: 'guest-1', name: 'Guest', role: 'user', exp: Math.floor(Date.now() / 1000) + 600 });

  // 1. create lobby
  const created = await fetch(`${BASE}/lobbies`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, name: 'e2e room', mapId: 's0', turnSeconds: 120 }),
  }).then((r) => r.json());
  console.log('created:', created);
  if (!created.id) throw new Error('no lobby id');

  let lobbies = await listLobbies();
  console.log('list after create:', lobbies.map((l) => `${l.id} phase=${l.phase} players=${l.players}`));
  if (lobbies.length !== 1) throw new Error('lobby not listed');

  // 2. host + guest connect
  const hostWs = new WebSocket(`ws://localhost:8787/ws/room/${created.id}?token=${token}`);
  const guestWs = new WebSocket(`ws://localhost:8787/ws/room/${created.id}?token=${guestToken}`);
  const guestMessages = [];
  guestWs.onmessage = (event) => guestMessages.push(JSON.parse(String(event.data)));
  await new Promise((resolve, reject) => { hostWs.onopen = resolve; hostWs.onerror = reject; });
  await new Promise((resolve, reject) => { guestWs.onopen = resolve; guestWs.onerror = reject; });
  hostWs.send(JSON.stringify({ t: 'takeSeat' }));
  guestWs.send(JSON.stringify({ t: 'takeSeat' }));
  await new Promise((resolve) => setTimeout(resolve, 800));
  console.log('guest got welcome/lobbyState:', guestMessages.map((m) => m.t));

  // 3. host disconnects (close tab) -> lobby must die
  hostWs.close();
  await new Promise((resolve) => setTimeout(resolve, 1500));

  const closedMsg = guestMessages.find((m) => m.t === 'closed');
  console.log('guest received closed:', closedMsg ?? 'NO');
  lobbies = await listLobbies();
  console.log('list after host left:', lobbies);
  const roomInfo = await fetch(`${BASE}/rooms/${created.id}/info`).then((r) => r.json()).catch(() => null);
  console.log('room info:', roomInfo);

  const ok = closedMsg && lobbies.length === 0;
  console.log(ok ? 'E2E PASS: host-leave kills the lobby' : 'E2E FAIL');
  process.exit(ok ? 0 : 1);
})().catch((error) => { console.error('E2E ERROR', error); process.exit(1); });
