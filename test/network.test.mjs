import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

// Run the Worker and its actual Durable Object in a fresh, local runtime.
// No production network access, cloud secrets or real match traffic.
let mf, origin;
const clients = [];
before(async () => {
  const { outputFiles } = await build({
    entryPoints: ['src/worker.mjs'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    external: ['cloudflare:workers'],
    target: 'es2022',
  });
  const opts = convertV4MiniflareOptions({
    name: 'cow-network-test',
    modules: true,
    script: outputFiles[0].text,
    compatibilityDate: '2026-12-27',
    port: 0,
    host: '127.0.0.1',
    durableObjects: { MATCH: { className: 'MatchRoom', useSQLite: true } },
  });
  mf = new Miniflare(opts);
  origin = (await mf.ready).origin.replace('http:', 'ws:');
});
after(async () => {
  for (const c of clients) c.close();
  await mf?.dispose();
});

async function until(fn) {
  const deadline = Date.now() + 5000;
  while (!fn()) {
    if (Date.now() > deadline) throw Error('Match expectation timed out');
    await wait(15);
  }
}
async function join(room, resume) {
  const sock = new WebSocket(origin + '/api/match?room=' + room + '&map=harbor&rule=control');
  const c = {
    send: (x) => sock.send(JSON.stringify(x)),
    close: () => sock.close(1000, 'leave'),
    signals: [],
    self: () => c.state?.players.find((p) => p.id === c.welcome?.id),
  };
  clients.push(c);
  sock.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'hello') c.send({ type: 'join', name: 'Transport QA', weapon: 'VELA', resume });
    if (m.type === 'probe') c.send({ type: 'probe', n: m.n });
    if (m.type === 'state') c.state = m;
    if (m.type === 'welcome') c.welcome = m;
    if (m.type === 'full') c.full = true;
    if (m.type === 'signal') c.signals.push(m);
    if (m.type === 'ice') c.ice = m;
  };
  c.disconnect = () => sock.close(4000, 'test network loss');
  await until(() => c.full || c.self());
  return c;
}

test('scope checks prevent opposing-team and non-audio signaling', async () => {
  const a = await join('PUBLIC'),
    b = await join('PUBLIC'),
    c = await join('PUBLIC');
  assert.notEqual(a.self().team, b.self().team);
  assert.equal(a.self().team, c.self().team);
  a.send({ type: 'ice' });
  for (const peer of [a, b, c]) peer.send({ type: 'voice', enabled: true });
  await until(() => a.state.players.filter((p) => p.voice).length === 3);
  assert.equal(a.ice, undefined);
  const relay = (recipient, payload) => a.send({ type: 'signal', to: recipient.self().id, payload });
  relay(b, { restart: true });
  relay(c, { description: { type: 'offer', sdp: 'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 123\r\n' } });
  relay(c, {
    description: {
      type: 'offer',
      sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 95\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n',
    },
  });
  relay(c, { restart: true });
  await until(() => c.signals.length > 0);
  assert.equal(b.signals.length, 0);
  assert.equal(c.signals.length, 1);
  assert.equal(c.signals[0].payload.restart, true);
  assert.equal(c.signals[0].from, a.self().id);
  a.close();
  b.close();
  c.close();
});

test('a transient drop preserves the private seat and releases microphone consent', async () => {
  const [a, b] = await Promise.all([join('RECOVER'), join('RECOVER')]);
  a.send({ type: 'input', seq: 77, yaw: a.self().yaw, z: 0 });
  a.send({ type: 'voice', enabled: true });
  await until(() => a.self().seq === 77 && a.self().voice);
  const { id, resume } = a.welcome;
  assert.ok(resume && !JSON.stringify(b.state).includes(resume));
  a.disconnect();
  await until(() => b.state.players.find((p) => p.id === id)?.disconnected);
  const replacement = await join('RECOVER', resume);
  assert.ok(replacement.welcome.resumed);
  assert.equal(replacement.self().id, id);
  assert.equal(replacement.self().seq, 77);
  assert.equal(replacement.self().voice, false);
  assert.equal(replacement.self().disconnected, false);
  replacement.send({ type: 'leave' });
  await until(() => !b.state.players.some((p) => p.id === id));
  const fresh = await join('RECOVER', resume);
  assert.notEqual(fresh.self().id, id);
  fresh.close();
  b.close();
});

test('a full match still allows a returning player to recover one of ten seats', async () => {
  const clients = await Promise.all(Array.from({ length: 10 }, () => join('CAPACITY')));
  const extra = await join('CAPACITY');
  assert.ok(extra.full);
  const seat = clients[0].welcome;
  const returning = await join('CAPACITY', seat.resume);
  assert.equal(returning.self().id, seat.id);
  assert.equal(returning.state.players.length, 10);
  returning.close();
  for (const player of clients) player.close();
});
