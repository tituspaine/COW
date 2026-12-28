import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

const base =
  process.argv.slice(2).find((arg) => !arg.startsWith('--')) ||
  'https://cow-mobile.tituspainework.workers.dev';
const crossing = process.argv.includes('--crossing');
const room = 'T' + Math.random().toString(36).slice(2, 8).toUpperCase();
const health = await fetch(base + '/api/health');
assert.equal(health.status, 200);
const status = await health.json();
console.log('Server', status.version, status.voice);
const url =
  base.replace(/^http/, 'ws') +
  '/api/match?room=' +
  room +
  (crossing ? '&map=crossing&rule=crossing' : '&map=harbor&rule=engagement');
const clients = [];
async function until(test, why, ms = 15000) {
  const deadline = Date.now() + ms;
  while (!test()) {
    if (Date.now() > deadline) throw Error(why);
    await wait(50);
  }
}
async function client(name, resume) {
  const sock = new WebSocket(url);
  const c = {
    sock,
    send: (m) => sock.send(JSON.stringify(m)),
    self: () => c.state?.players.find((p) => p.id === c.id),
  };
  clients.push(c);
  sock.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'hello') c.send({ type: 'join', name, weapon: 'VELA', resume });
    if (m.type === 'welcome') {
      c.map = m.room;
      c.id = m.id;
      c.resume = m.resume;
      c.resumed = m.resumed;
    }
    if (m.type === 'state') c.state = m;
    if (m.type === 'probe') c.send({ type: 'probe', n: m.n });
    if (m.type === 'ice') c.ice = m.servers;
    if (m.type === 'signal') c.signal = m;
  });
  sock.addEventListener('error', () => {
    c.error = true;
  });
  await until(() => c.error || c.self(), 'Could not establish match');
  assert.ok(!c.error, 'Match socket failed');
  return c;
}
try {
  const [a, b] = await Promise.all([client('Smoke A'), client('Smoke B')]);
  await until(
    () => a.state.players.some((p) => p.id === b.id) && b.state.players.some((p) => p.id === a.id),
    'Shared snapshot missing',
  );
  assert.notEqual(a.self().team, b.self().team);
  assert.equal(a.map, crossing ? 'crossing' : 'harbor');
  assert.equal(b.state.rule, crossing ? 'crossing' : 'engagement');
  assert.ok(a.resume && b.resume && a.resume !== b.resume);
  assert.ok(!JSON.stringify(b.state).includes(a.resume));
  console.log('Shared room and opposing teams verified');
  const start = a.self();
  for (let seq = 1; seq <= 20; seq++) {
    a.send({ type: 'input', seq, x: 0, z: 1, yaw: start.yaw, pitch: 0, fire: true });
    await wait(50);
  }
  await until(() => a.self().seq >= 20, 'Input was not acknowledged');
  const end = a.self(),
    distance = Math.hypot(end.x - start.x, end.z - start.z);
  assert.ok(end.ammo < start.ammo, 'No authoritative firing');
  assert.ok(distance > 0.3, 'No authoritative movement');
  console.log('Server movement', distance.toFixed(2), 'ammo', start.ammo, '->', end.ammo);
  for (const c of [a, b]) {
    c.send({ type: 'voice', enabled: true });
    c.send({ type: 'ice' });
  }
  await until(() => a.ice && b.ice, 'No voice credentials');
  for (const c of [a, b]) {
    const types = c.ice.flatMap((e) => [].concat(e.urls)).map((x) => x.split(':')[0]);
    if (status.voice === 'relay available')
      assert.ok(types.includes('turn') && types.includes('turns'), 'Missing TURN candidates');
    console.log('ICE server types', types);
  }
  a.send({
    type: 'signal',
    to: b.id,
    payload: {
      candidate: {
        candidate: 'candidate:1 1 UDP 20000000 192.0.2.1 49152 typ host',
        sdpMid: '0',
        sdpMLineIndex: 0,
      },
    },
  });
  await until(() => b.signal?.from === a.id, 'Signal relay missing');
  a.sock.close(4000, 'network test');
  const c = await client('Reconnect', a.resume);
  assert.ok(c.resumed && c.id === a.id && c.self().team === start.team);
  assert.equal(c.self().voice, false);
  assert.equal(c.self().seq, 20);
  console.log('Same-seat recovery with preserved sequence and mic off. Run voice-smoke.mjs to test media.');
} finally {
  for (const c of clients) {
    if (c.sock.readyState === WebSocket.OPEN) c.send({ type: 'leave' });
    c.sock.close(1000, 'leave');
  }
}
