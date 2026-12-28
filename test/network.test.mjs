import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { unpackPlayers } from '../src/voice.mjs';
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
    mainFields: ['module', 'main'],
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
async function join(room, resume, map = 'harbor', rule = 'control', pairCheck = false, options = {}) {
  const sock = new WebSocket(origin + '/api/match?room=' + room + '&map=' + map + '&rule=' + rule);
  const c = {
    send: (x) => sock.send(JSON.stringify(x)),
    close: () => sock.close(1000, 'leave'),
    messages: [],
    errors: [],
    signals: [],
    radio: [],
    self: () => c.state?.players.find((p) => p.id === c.welcome?.id),
  };
  clients.push(c);
  sock.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'hello')
      c.send({ type: 'join', name: 'Transport QA', weapon: 'VELA', resume, pairCheck, ...options });
    if (m.type === 'probe') c.send({ type: 'probe', n: m.n });
    if (m.type === 'patch' || m.type === 'state') {
      c.previous = unpackPlayers(m, c.previous);
      if (m.type === 'patch') {
        c.patchBytes = e.data.length;
        c.patches = (c.patches || 0) + 1;
      } else c.fullBytes = e.data.length;
      c.state = { ...c.previous.match, players: c.previous.players };
    }
    if (m.type === 'welcome') c.welcome = m;
    if (m.type === 'full') c.full = true;
    if (m.type === 'pair-network') c.network = m;
    if (m.type === 'chat') c.messages.push(m);
    if (m.type === 'chat-error') c.errors.push(m.message);
    if (m.type === 'world') c.world = m;
    if (m.type === 'signal') c.signals.push(m);
    if (m.type === 'radio') c.radio.push(m);
    if (m.type === 'pong') c.pong = m.at;
    if (m.type === 'ice') c.ice = m;
  };
  c.disconnect = () => sock.close(4000, 'test network loss');
  await until(() => c.full || c.self());
  return c;
}

test('Crossing requires its own ruleset and remains isolated from existing matches', async () => {
  for (const [map, rule] of [
    ['crossing', 'precision'],
    ['crossing', 'patrol'],
    ['crossing', 'arsenal'],
    ['crossing', 'confirmed'],
    ['crossing', 'control'],
    ['crossing', 'engagement'],
    ['harbor', 'district'],
    ['meridian', 'district'],
    ['harbor', 'crossing'],
    ['meridian', 'crossing'],
  ]) {
    const response = await mf.dispatchFetch(
      'http://localhost/api/match?room=GATE&map=' + map + '&rule=' + rule,
      { headers: { Upgrade: 'websocket' } },
    );
    assert.equal(response.status, 400);
  }
  const a = await join('GATE', null, 'crossing', 'crossing');
  const b = await join('GATE', null, 'crossing', 'crossing');
  const c = await join('GATE', null, 'meridian', 'engagement');
  assert.equal(a.welcome.room, 'crossing');
  assert.equal(a.state.rule, 'crossing');
  assert.equal(a.state.zone.phase, 0);
  assert.equal(b.state.players.filter((p) => !p.bot).length, 2);
  assert.equal(c.state.players.filter((p) => !p.bot).length, 1);
  for (const client of [a, b, c]) client.close();
});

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
  await Promise.all([a, b, c].map((p) => consent(p, true)));
  relay(b, { sid: 'radio-1', radio: true });
  relay(c, { sid: 'radio-1', radio: true });
  a.send({ type: 'radio', to: [a.self().id, b.self().id, c.self().id, c.self().id], data: frame });
  await until(() => c.radio.length > 0);
  assert.equal(c.signals[1]?.payload.radio, true);
  assert.equal(b.signals.length, 0);
  assert.equal(a.radio.length + b.radio.length, 0);
  assert.deepEqual(c.radio, [{ type: 'radio', from: a.self().id, data: frame }]);
  a.close();
  b.close();
  c.close();
});

const frame = Buffer.alloc(720, 255).toString('base64');
test('timed radio packets are scoped and reject duplicate or malformed sequence data', async () => {
  const a = await join('TIMED'),
    b = await join('TIMED');
  await Promise.all([consent(a, true), consent(b, true)]);
  const send = (seq, at) => a.send({ type: 'radio', to: [b.self().id], data: frame, seq, at });
  send(2, 100);
  send(2, 100);
  send(1, 130);
  send(3, -1);
  send(4.2, 190);
  send(5, 220);
  await until(() => b.radio.at(-1)?.seq === 5);
  assert.deepEqual(
    b.radio.map((m) => [m.seq, m.at]),
    [
      [2, 100],
      [5, 220],
    ],
  );
  a.close();
  b.close();
});
async function consent(peer, radio, enabled = true) {
  const at = (peer.pong || 0) + 1;
  peer.send({ type: 'voice', enabled, radio });
  peer.send({ type: 'ping', at });
  await until(() => peer.pong === at);
}
test('radio requires mutual consent, exact frames and explicit private recipients', async () => {
  const a = await join('PRIVACY'),
    b = await join('PRIVACY'),
    c = await join('PRIVACY');
  const radio = (data = frame) => a.send({ type: 'radio', to: [b.self().id], data });
  const handshake = () => a.send({ type: 'signal', to: b.self().id, payload: { sid: 'check', radio: true } });
  await Promise.all([consent(a, true), consent(b, false), consent(c, true)]);
  radio();
  handshake();
  await consent(a, false);
  await consent(b, true);
  radio();
  handshake();
  await consent(a, true);
  radio(frame.slice(1));
  radio(frame + 'A');
  radio(frame.slice(1) + '=');
  radio({ nested: frame });
  handshake();
  radio();
  await until(() => b.radio.length > 0);
  assert.equal(b.signals.length, 1);
  assert.deepEqual(b.radio, [{ type: 'radio', from: a.self().id, data: frame }]);
  await consent(b, true, false);
  radio();
  handshake();
  await consent(a, true);
  await consent(b, true);
  await wait(80);
  assert.equal(b.signals.length, 1);
  assert.equal(b.radio.length, 1);
  assert.equal(c.radio.length, 0);
  assert.ok(!JSON.stringify(c.state).includes(frame));
  for (const peer of [a, b, c]) peer.close();
});

test('bursting radio drops excess frames without starving gameplay or exhausting input tokens', async () => {
  const a = await join('BURST'),
    b = await join('BURST');
  await Promise.all([consent(a, true), consent(b, true)]);
  const packet = { type: 'radio', to: [b.self().id], data: frame };
  const start = performance.now();
  for (let i = 0; i < 180; i++) a.send(packet);
  a.send({ type: 'input', seq: 51, yaw: a.self().yaw, z: 0 });
  await until(() => a.self().seq === 51 && b.radio.length > 0);
  const count = b.radio.length;
  assert.ok(count <= 8 + Math.ceil((performance.now() - start) / 50));
  assert.ok(count < 180);
  await wait(100);
  a.send(packet);
  await until(() => b.radio.length > count);
  a.close();
  b.close();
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
  assert.ok(a.state.matchId);
  assert.equal(replacement.state.matchId, a.state.matchId);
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

test('Arsenal and Confirmed use isolated matches with server-controlled elevation', async () => {
  const a = await join('NEWRULES', null, 'harbor', 'arsenal');
  const b = await join('NEWRULES', null, 'harbor', 'confirmed');
  assert.equal(a.state.rule, 'arsenal');
  assert.equal(b.state.rule, 'confirmed');
  assert.ok(Array.isArray(b.state.drops));
  assert.equal(a.self().weapon, 'VELA');
  assert.notEqual(a.state.matchId, b.state.matchId);
  for (const client of [a, b]) {
    client.send({ type: 'input', seq: 5, y: 500, grounded: false, yaw: client.self().yaw });
    await until(() => client.self().seq === 5);
    assert.ok(Number.isFinite(client.self().y) && client.self().y < 500);
    assert.equal(typeof client.self().grounded, 'boolean');
    client.close();
  }
});

async function enableChat(peer, enabled = true, muted = []) {
  const at = (peer.pong || 0) + 1;
  peer.send({ type: 'chat-settings', enabled, muted });
  peer.send({ type: 'ping', at });
  await until(() => peer.pong === at);
}

test('team, all, and direct text use actual membership, sender and an explicit private recipient', async () => {
  const a = await join('CHATA'),
    b = await join('CHATA'),
    c = await join('CHATA'),
    d = await join('CHATB');
  await Promise.all([a, b, c, d].map((p) => enableChat(p)));
  assert.equal(a.self().team, c.self().team);
  assert.notEqual(a.self().team, b.self().team);
  a.send({ type: 'chat', channel: 'team', text: '  Up\n\u202e stairs ', name: 'Fake', from: d.self().id });
  a.send({ type: 'chat', channel: 'all', text: 'Hello everyone' });
  a.send({ type: 'chat', channel: 'direct', to: b.self().id, text: 'Direct <img src=x>' });
  a.send({ type: 'chat', channel: 'direct', text: 'Missing' });
  await until(() => a.errors.length && b.messages.length >= 2 && c.messages.length >= 2);
  assert.deepEqual(
    c.messages.map((x) => x.channel),
    ['team', 'all'],
  );
  assert.deepEqual(
    b.messages.map((x) => x.channel),
    ['all', 'direct'],
  );
  assert.equal(c.messages[0].text, 'Up stairs');
  assert.equal(c.messages[0].name, a.self().name);
  assert.equal(c.messages[0].from, a.self().id);
  assert.equal(b.messages[1].to, b.self().id);
  assert.equal(b.messages[1].recipient, b.self().name);
  assert.equal(a.messages.length, 3);
  assert.equal(d.messages.length, 0);
  assert.ok(!JSON.stringify(c.state).includes('Direct <img'));
  for (const client of [a, b, c, d]) client.close();
});

test('chat consent, mute, length and per-seat rate limit survive connection churn without replay', async () => {
  const a = await join('CHATC'),
    b = await join('CHATC');
  await enableChat(a);
  const send = (target, text = 'Hello') => target.send({ type: 'chat', channel: 'all', text });
  send(a);
  await until(() => a.errors.length === 1);
  await enableChat(b, true, [a.self().id]);
  send(a);
  await until(() => a.errors.length === 2);
  await enableChat(b);
  send(a, 'X'.repeat(141));
  send(a, 'hello');
  await until(() => b.messages.length === 1 && a.errors.length === 3);
  const c = await join('CHATC', a.welcome.resume);
  await enableChat(c);
  assert.equal(c.messages.length, 0);
  for (let i = 0; i < 8; i++) send(c);
  c.send({ type: 'input', seq: 88, yaw: c.self().yaw });
  await until(() => c.errors.length && c.self().seq === 88);
  assert.match(c.errors[0], /Slow down/);
  assert.equal(b.messages.length, 1);
  await enableChat(c, false);
  send(b);
  await until(() => b.errors.length === 1);
  b.close();
  c.close();
});

test('World is opt-in across matches, pseudonymous, blockable, rate-limited and ephemeral', async () => {
  const a = await join('WORLD1'),
    b = await join('WORLD2'),
    c = await join('WORLD3');
  await Promise.all([a, b, c].map((p) => enableChat(p)));
  const credential = crypto.randomUUID();
  a.send({ type: 'world', enabled: true, credential });
  b.send({ type: 'world', enabled: true, credential: crypto.randomUUID() });
  await until(() => a.world && b.world);
  assert.ok(a.world.enabled && b.world.enabled);
  const post = (p) => p.send({ type: 'chat', channel: 'world', text: 'Test public post' });
  post(a);
  await until(() => b.messages.length === 1);
  const message = b.messages[0];
  assert.equal(message.from, a.world.id);
  assert.notEqual(message.from, a.self().id);
  assert.ok(!JSON.stringify(message).includes(credential));
  assert.deepEqual(Object.keys(message).sort(), ['channel', 'from', 'name', 'text', 'type']);
  assert.equal(c.messages.length, 0);
  await enableChat(b, true, [message.from]);
  post(a);
  post(a);
  await until(() => a.errors.length === 1 && a.messages.length === 2);
  assert.equal(b.messages.length, 1);
  c.send({ type: 'world', enabled: true, credential: crypto.randomUUID() });
  await until(() => c.world?.enabled);
  assert.equal(c.messages.length, 0);
  b.send({ type: 'world', enabled: false });
  await until(() => !b.world?.enabled);
  post(c);
  await until(() => a.messages.length === 3);
  assert.equal(b.messages.length, 1);
  for (const p of [a, b, c]) p.close();
});

test('Patrol and Precision maintain unique rooms and honor forced loadouts', async () => {
  const a = await join('EXTRA', null, 'meridian', 'patrol');
  const b = await join('EXTRA', null, 'meridian', 'precision');
  assert.equal(a.state.rule, 'patrol');
  assert.ok(a.state.zone.remaining > 0 && a.state.zone.remaining <= 40);
  assert.equal(b.state.rule, 'precision');
  assert.equal(b.self().weapon, 'TERN');
  assert.notEqual(a.state.matchId, b.state.matchId);
  a.close();
  b.close();
});

test('anonymous pair checks require a private room, exactly two testers, and mutual voice consent', async () => {
  const tester = (room) => join(room, null, 'harbor', 'engagement', true);
  const a = await tester('PAIR'),
    b = await tester('PAIR'),
    bystander = await join('PAIR', null, 'harbor', 'engagement');
  await consent(a, true);
  await consent(bystander, true);
  assert.equal(a.network, undefined);
  await consent(b, true);
  await until(() => a.network && b.network);
  assert.deepEqual(a.network, b.network);
  assert.deepEqual(Object.keys(a.network).sort(), ['differentAS', 'differentIP', 'type']);
  for (const key of ['differentAS', 'differentIP']) assert.ok([null, true, false].includes(a.network[key]));
  const third = await tester('PAIR');
  a.network = b.network = undefined;
  await consent(third, true);
  assert.equal(a.network, undefined);
  assert.equal(third.network, undefined);
  assert.equal(bystander.network, undefined);
  const x = await tester('PUBLIC'),
    y = await tester('PUBLIC');
  await consent(x, true);
  await consent(y, true);
  assert.equal(x.network, undefined);
  assert.equal(y.network, undefined);
  for (const peer of [a, b, bystander, third, x, y]) peer.close();
});

test('District 24 seats, negotiated deltas, builds and bounded mixed-team private voice squads', async () => {
  const joinDistrict = (build = '1120001') =>
    join('MIXED', null, 'crossing', 'district', false, { codec: 'patch1', builds: { VELA: build } });
  const a = await joinDistrict();
  assert.equal(a.state.players.length, 12);
  assert.equal(a.state.rule, 'district');
  assert.equal(a.self().build, '1120001');
  const b = await joinDistrict('not-valid');
  assert.equal(b.self().build, '0000000');
  assert.equal(a.welcome.squad, b.welcome.squad);
  assert.notEqual(a.self().team, b.self().team);
  assert.equal(a.welcome.voiceScope, 'squad');
  assert.equal(a.welcome.mixedSquad, true);
  const others = await Promise.all(Array.from({ length: 22 }, () => joinDistrict()));
  await until(() => a.state.players.length === 24);
  assert.ok((await joinDistrict()).full);
  const peers = [a, b, ...others];
  assert.equal(a.state.players.filter((p) => p.team === 0).length, 12);
  assert.equal(a.state.players.filter((p) => p.team === 1).length, 12);
  for (const n of [1, 2, 3, 4]) assert.equal(a.state.players.filter((p) => p.squad === n).length, 6);
  const c = others.find((p) => p.self().squad !== a.self().squad);
  const old = a.patches || 0;
  for (const peer of peers) peer.send({ type: 'input', seq: 123, z: 0.8, yaw: peer.self().yaw, jump: true });
  await until(() => a.state.players.every((p) => p.seq === 123) && a.patches > old);
  assert.ok(a.patchBytes < a.fullBytes * 0.55);
  await Promise.all([a, b, c].map((p) => consent(p, true)));
  for (const peer of [b, c]) a.send({ type: 'signal', to: peer.self().id, payload: { restart: true } });
  a.send({ type: 'radio', to: [b.self().id, c.self().id], data: frame });
  await until(() => b.radio.length && b.signals.length);
  assert.equal(c.signals.length + c.radio.length, 0);
  for (const peer of peers) peer.close();
});

test('District public squads exclude opposing humans even with the same squad number', async () => {
  const joinDistrict = () => join('PUBLIC', null, 'crossing', 'district');
  const a = await joinDistrict(),
    b = await joinDistrict(),
    c = await joinDistrict();
  assert.equal(a.welcome.mixedSquad, false);
  assert.equal(a.self().squad, b.self().squad);
  assert.notEqual(a.self().team, b.self().team);
  await Promise.all([a, b, c].map((p) => consent(p, true)));
  a.send({ type: 'radio', to: [b.self().id, c.self().id], data: frame });
  await until(() => c.radio.length);
  assert.equal(b.radio.length, 0);
  for (const peer of [a, b, c]) peer.close();
});

test('a full public match opens another one and returns a dropped player to the right seat', async () => {
  const url = '/api/match?room=PUBLIC&map=meridian&rule=control';
  const enter = (shard, resume) =>
    new Promise((resolve, reject) => {
      const sock = new WebSocket(origin + url + (shard ? '&shard=' + shard : ''));
      const c = { sock };
      sock.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.type === 'hello') {
          c.shard = m.shard;
          sock.send(JSON.stringify({ type: 'join', name: 'Crowd', weapon: 'VELA', resume }));
        }
        if (m.type === 'welcome') resolve(Object.assign(c, { id: m.id, token: m.resume, resumed: m.resumed }));
        if (m.type === 'full') resolve(Object.assign(c, { full: true }));
      };
      sock.onerror = () => reject(Error('Connection refused'));
    });
  const crowd = [];
  for (let i = 0; i < 30; i++) crowd.push(await enter());
  const sizes = [1, 2, 3].map((n) => crowd.filter((c) => c.shard === n).length);
  assert.deepEqual(sizes, [10, 10, 10]);
  assert.ok(crowd.every((c) => !c.full));
  const dropped = crowd[14];
  assert.equal(dropped.shard, 2);
  dropped.sock.close(4000, 'signal lost');
  await wait(60);
  const back = await enter(2, dropped.token);
  assert.equal(back.id, dropped.id);
  assert.equal(back.resumed, true);
  assert.equal(back.shard, 2);
  for (const c of [...crowd, back]) c.sock.close(1000, 'leave');
});
