import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { cleanName, tidy } from '../src/manners.mjs';
import { createMatch, addPlayer, syncBots, advanceFrame, applyInput, RANGE } from '../src/sim.mjs';
let mf, origin;
const open = [];
before(async () => {
  const { outputFiles } = await build({
    entryPoints: ['src/worker.mjs'], bundle: true, write: false, format: 'esm', platform: 'neutral',
    mainFields: ['module', 'main'], external: ['cloudflare:workers'], target: 'es2022',
  });
  mf = new Miniflare(
    convertV4MiniflareOptions({
      name: 'cow-lounge-test', modules: true, script: outputFiles[0].text, compatibilityDate: '2026-12-27', port: 0,
      host: '127.0.0.1', durableObjects: { MATCH: { className: 'MatchRoom', useSQLite: true } },
    }),
  );
  origin = (await mf.ready).origin.replace('http:', 'ws:');
});
after(async () => {
  for (const s of open) s.close();
  await mf?.dispose();
});
async function until(fn) {
  const end = Date.now() + 5000;
  while (!fn()) {
    if (Date.now() > end) throw Error('Timed out');
    await wait(15);
  }
  return fn();
}
async function enter(name) {
  const sock = new WebSocket(origin + '/api/lounge');
  open.push(sock);
  const c = { log: [], send: (x) => sock.send(JSON.stringify(x)), close: () => sock.close(1000), raw: sock };
  sock.onmessage = (e) => c.log.push(e.data === 'pong' ? { type: 'pong' } : JSON.parse(e.data));
  await new Promise((ok, no) => ((sock.onopen = ok), (sock.onerror = no)));
  c.last = (type) => c.log.findLast((m) => m.type === type);
  c.send({ type: 'hi', name, credential: crypto.randomUUID() });
  c.id = (await until(() => c.last('hi'))).id;
  return c;
}
test('lobby carries world chat, friend requests, presence, private messages and invites', async () => {
  const a = await enter('Ada'),
    b = await enter('Bo'),
    c = await enter('Cy');
  a.send({ type: 'say', text: 'hello all' });
  for (const who of [a, b, c]) assert.equal((await until(() => who.last('chat'))).text, 'hello all');
  a.send({ type: 'request', to: b.id.slice(0, 8).toUpperCase() });
  assert.equal((await until(() => b.last('request'))).from, a.id);
  b.send({ type: 'accept', to: a.id });
  assert.equal((await until(() => a.last('accept'))).name, 'Bo');
  a.send({ type: 'watch', ids: [b.id, 'bad'] });
  assert.deepEqual((await until(() => a.last('friends'))).list, [{ id: b.id, name: 'Bo', status: 'lobby' }]);
  b.send({ type: 'status', status: 'match' });
  assert.equal((await until(() => a.last('presence'))).status, 'match');
  b.send({ type: 'dm', to: a.id, text: 'you up?' });
  assert.equal((await until(() => a.last('dm'))).text, 'you up?');
  await until(() => b.last('dm'));
  assert.equal(c.last('dm'), undefined, 'private messages reach only two people');
  a.send({ type: 'invite', to: b.id, room: 'ABC234', map: 'crossing', rule: 'district' });
  assert.equal((await until(() => b.last('invite'))).room, 'ABC234');
  a.send({ type: 'invite', to: b.id, room: 'ABC234', map: 'crossing', rule: 'nonsense' });
  b.close();
  assert.equal((await until(() => a.last('presence')?.status === 'offline' && a.last('presence'))).id, b.id);
  a.send({ type: 'dm', to: b.id, text: 'late' });
  assert.match((await until(() => a.last('notice')?.to && a.last('notice'))).text, /offline/);
  c.raw.send('ping');
  await until(() => c.last('pong'));
});
test('a private lobby waits for its host, keeps friends together and survives a reconnect', async () => {
  const a = await enter('Host'),
    b = await enter('Pal'),
    c = await enter('Late');
  b.send({ type: 'party-join', room: 'LOBBY7', map: 'crossing', rule: 'district' });
  assert.match((await until(() => b.last('party-closed'))).text, /closed/);
  a.send({ type: 'party-open', room: 'LOBBY7', map: 'crossing', rule: 'district' });
  assert.equal((await until(() => a.last('party'))).host, a.id);
  b.send({ type: 'party-join', room: 'LOBBY7' });
  const both = await until(() => a.last('party')?.members.length === 2 && a.last('party'));
  assert.deepEqual(both.members.map((p) => p.side), [0, 0], 'friends start on one side');
  await until(() => b.last('party'));
  b.send({ type: 'party-start' });
  b.send({ type: 'party-set', map: 'harbor', rule: 'engagement' });
  b.send({ type: 'party-ready', ready: true });
  await until(() => a.last('party').members[1].ready);
  assert.equal(b.last('party-start'), undefined, 'joining never starts a match');
  assert.equal(a.last('party').map, 'crossing', 'only the host picks the map');
  b.send({ type: 'party-side', side: 1 });
  await until(() => a.last('party').members[1].side === 1);
  a.send({ type: 'party-set', map: 'harbor', rule: 'engagement' });
  await until(() => b.last('party').map === 'harbor');
  a.send({ type: 'party-start' });
  const go = await until(() => b.last('party-start'));
  assert.deepEqual([go.room, go.map, go.rule, go.side], ['LOBBY7', 'harbor', 'engagement', 1]);
  await until(() => a.last('party-start'));
  a.send({ type: 'status', status: 'match' });
  await until(() => b.last('party').live);
  c.send({ type: 'party-join', room: 'LOBBY7' });
  assert.equal((await until(() => c.last('party'))).live, true);
  a.close();
  await until(() => b.last('party').host === b.id);
  b.send({ type: 'party-kick', id: c.id });
  assert.match((await until(() => c.last('party-closed'))).text, /removed/);
});
test('lobby friends play on the side they chose', async () => {
  const seat = async (side) => {
    const s = new WebSocket(origin + '/api/match?room=SIDES1&map=harbor&rule=engagement');
    open.push(s);
    let id, state;
    s.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === 'hello') s.send(JSON.stringify({ type: 'join', name: 'P', weapon: 'VELA', side }));
      else if (m.type === 'welcome') id = m.id;
      else if (m.players) state = m;
    };
    return until(() => state?.players.find((p) => p.id === id));
  };
  assert.equal((await seat(1)).team, 1);
  assert.equal((await seat(1)).team, 1);
  assert.equal((await seat(0)).team, 0);
});
test('lobby limits floods and strips links and slurs', async () => {
  const a = await enter('Flood'),
    b = await enter('Reader');
  for (let i = 0; i < 12; i++) a.send({ type: 'say', text: 'n' + i });
  await until(() => a.last('notice'));
  assert.ok(b.log.filter((m) => m.type === 'chat').length <= 7);
  assert.equal(tidy('go to https://bad.example/x now'), 'go to [link removed] now');
  assert.equal(tidy('push the class to the scunthorpe pass'), 'push the class to the scunthorpe pass');
  assert.ok(tidy('what the fuck').includes('•'));
  assert.equal(cleanName('  Ghost<script> '), 'Ghostscript');
});
test('the firing range keeps targets on their marks, restocks and never ends', () => {
  const m = createMatch('harbor', 'solo', RANGE.targets.length, 'range');
  const p = addPlayer(m, 'local', 'Me');
  syncBots(m);
  assert.equal(m.players.size, 8);
  assert.equal(p.x, RANGE.x);
  const target = [...m.players.values()].find((q) => q.bot && q.x === -31);
  applyInput(m, p, { seq: 1, fire: true, aim: true, yaw: Math.atan2(2, 7), pitch: -0.03 });
  advanceFrame(m);
  assert.ok(target.hp < 100);
  target.hp = 0;
  target.dead = 3;
  p.frags = 0;
  for (let i = 0; i < 160; i++) advanceFrame(m);
  assert.equal(target.hp, 100);
  assert.equal(p.frags, 1);
  assert.equal(p.hp, 100);
  assert.equal(m.finished, 0);
});
