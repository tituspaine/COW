import test from 'node:test';
import assert from 'node:assert/strict';
import { advance, TICK, justStarted } from './steps.mjs';
import { addPlayer, applyInput, blocked, createMatch, lineOfSight, MAPS, move, routeTo, sanitizeInput, sightDistance, snapshot, syncBots, WEAPONS } from '../src/sim.mjs';

const controls = (s = {}) => sanitizeInput({ seq: 1, ...s });
function pair(mode = 'offline', weapon = 'VELA') {
  const m = createMatch('harbor', mode, 0);
  const a = addPlayer(m, 'a', 'Alpha', weapon),
    b = addPlayer(m, 'b', 'Bravo');
  for (const p of [a, b]) Object.assign(p, { x: 0, z: p === a ? 4 : -4, cooldown: 0, protect: 0, yaw: 0 });
  return { m, a, b };
}

test('human joins and uneven departures backfill teams without swapping human sides', () => {
  const m = createMatch('harbor', 'team', 5);
  for (let n = 0; n < 10; n++) {
    const p = addPlayer(m, 'user' + n, 'Player');
    syncBots(m);
    assert.equal(p.team, n % 2);
    const all = [...m.players.values()];
    assert.ok(all.length <= 10);
    assert.equal(all.filter((p) => !p.bot).length, n + 1);
    assert.equal(all.filter((p) => p.team === 0).length, all.filter((p) => p.team === 1).length);
  }
  for (let n = 1; n < 10; n += 2) {
    m.players.delete('user' + n);
    syncBots(m);
  }
  assert.equal(m.players.size, 10);
  assert.equal([...m.players.values()].filter((p) => p.bot && p.team === 1).length, 5);
  const next = addPlayer(m, 'returning', 'Operator');
  syncBots(m);
  assert.equal(next.team, 1);
  assert.equal([...m.players.values()].filter((p) => p.bot).length, 4);
});

test('map and loadout inputs are limited to real game entries', () => {
  const m = createMatch('__proto__', 'team', 5, 'constructor');
  assert.equal(m.mapName, 'harbor');
  assert.equal(m.rule, 'engagement');
  const p = addPlayer(m, 'safe', 'Ranger', 'constructor');
  assert.equal(p.weapon, 'VELA');
  assert.equal(p.ammo, 30);
  assert.throws(() => addPlayer(m, 'safe', 'Other'));
  assert.throws(() => addPlayer(m, 'bad/id', 'Other'));
});

test('motion at 20Hz and 120Hz agrees under constant input', () => {
  function walk(rate) {
    const p = { x: 0, z: 39 };
    const i = controls({ z: 1, sprint: true });
    for (let t = 0; t < rate; t++) move(p, i, MAPS.harbor, 1 / rate);
    return p;
  }
  const a = walk(20),
    b = walk(120);
  assert.ok(Math.abs(a.z - b.z) < 0.002);
  assert.ok(Math.abs(a.vz - b.vz) < 0.002);
  assert.ok(a.z > 32 && a.z < 33);
});

test('slide requires an active sprint, stops on its own and cannot chain', () => {
  const p = { x: 0, z: 38 };
  for (let t = 0; t < 8; t++) move(p, controls({ z: 1, sprint: true }), MAPS.harbor, TICK);
  const z = p.z;
  move(p, controls({ crouch: true }), MAPS.harbor, TICK);
  assert.ok(p.slide > 0.4);
  assert.ok(p.crouch);
  assert.equal(p.sprint, false);
  for (let t = 0; t < 14; t++) move(p, controls(), MAPS.harbor, TICK);
  assert.ok(z - p.z > 2);
  assert.equal(p.slide, 0);
  assert.ok(p.slideLock > 0);
  move(p, controls({ crouch: true }), MAPS.harbor, TICK);
  assert.equal(p.slide, 0);
});

test('low cover blocks incoming shots at its true height, with a clear view over it', () => {
  const map = { blocks: [[0, 0, 4, 2, 1.2, 'barrier']] };
  assert.equal(sightDistance(0, 1.63, 5, 0, 0, -1, map, 10), 10);
  assert.equal(sightDistance(0, 1.63, 5, 0, -0.11, -1, map, 10), 4);
  assert.ok(lineOfSight({ x: 0, z: 4 }, { x: 0, z: -4 }, map));
  assert.equal(lineOfSight({ x: 0, z: 4, crouch: true }, { x: 0, z: -4, crouch: true }, map), false);
  assert.equal(sightDistance(0, 1, 5, 0, -1, -1, map, 10), 1);
});

test('a short trigger tap is latched for one tick, with head and body damage resolved by the server', () => {
  const { m, a, b } = pair();
  applyInput(m, a, { seq: 1, aim: true, fire: true, pitch: 0.019 });
  applyInput(m, a, { seq: 2, aim: true, fire: false, pitch: 0.019 });
  advance(m);
  const hit = m.events[0];
  assert.equal(hit.hit, b.id);
  assert.equal(hit.headshot, true);
  assert.equal(hit.y, 1.63);
  assert.equal(hit.weapon, 'VELA');
  assert.ok(hit.damage > WEAPONS.VELA.damage);
  for (let n = 0; n < 5; n++) advance(m);
  assert.equal(a.ammo, WEAPONS.VELA.mag - 1);
  applyInput(m, a, { seq: 3, aim: true, fire: true, pitch: -0.053 });
  advance(m);
  assert.equal(m.events[0].headshot, false);
  assert.equal(m.events[0].damage, WEAPONS.VELA.damage);
});

test('a full-height obstacle, a friendly, and an active shield all prevent damage', () => {
  for (const mode of ['wall', 'team', 'shield']) {
    const { m, a, b } = pair();
    if (mode === 'wall') {
      a.x = -8;
      a.z = 6;
      b.x = -8;
      b.z = -14;
    }
    if (mode === 'team') b.team = a.team;
    if (mode === 'shield') b.protect = 1;
    a.protect = 1;
    applyInput(m, a, { seq: 1, aim: true, fire: true });
    advance(m);
    assert.equal(b.hp, 100);
    assert.equal(a.protect, 0);
    assert.equal(m.events[0].hit, null);
    if (mode === 'wall') assert.equal(m.events[0].surface, 'wall');
  }
});

test('server-side history corrects a fast moving target and cannot leak into a respawn', () => {
  const { m, a, b } = pair('team');
  a.rttMs = 100000;
  for (let i = 0; i < 6; i++) {
    b.x = i;
    advance(m);
  }
  b.x = 6;
  applyInput(m, a, { seq: 1, aim: true, fire: true });
  advance(m);
  assert.equal(m.events[0].hit, null);
  applyInput(m, a, { seq: 2, fire: false });
  for (let i = 0; i < 4; i++) {
    b.x = 0;
    advance(m);
  }
  b.x = 2;
  advance(m);
  b.x = 3;
  applyInput(m, a, { seq: 3, aim: true, fire: true });
  advance(m);
  assert.equal(m.events[0].hit, b.id);
  const life = b.life;
  b.hp = 0;
  b.dead = 0.04;
  advance(m);
  assert.equal(b.life, life + 1);
  assert.equal(b.history.length, 0);
  assert.ok(b.protect > 0);
});

test('round score finalizes on the winning shot and resets neutral after intermission', () => {
  const { m, a, b } = pair('offline', 'TERN');
  m.score = [29, 0];
  applyInput(m, a, { seq: 1, aim: true, fire: true, pitch: 0.019 });
  advance(m);
  assert.equal(b.hp, 0);
  assert.equal(a.kills, 1);
  assert.equal(m.score[0], 30);
  assert.equal(m.events.at(-1).type, 'finish');
  justStarted(m.finished, 8);
  for (let t = 0; t < 160; t++) advance(m);
  assert.equal(m.round, 2);
  assert.equal(m.finished, 0);
  assert.deepEqual(m.score, [0, 0]);
  assert.equal(m.zone.owner, -1);
  assert.equal(b.hp, 100);
  assert.equal(a.kills, 0);
});

test('protected idle players, delayed healing and reload are simulation-owned', () => {
  const { m, a, b } = pair();
  b.hp = 50;
  b.regen = 5;
  a.ammo = 2;
  applyInput(m, a, { seq: 1, fire: true, yaw: 2, ammo: 999, health: 999 });
  advance(m);
  assert.equal(a.ammo, 1);
  for (let i = 0; i < 7; i++) {
    applyInput(m, a, { seq: i + 2, fire: true, yaw: 2 });
    advance(m);
  }
  assert.equal(a.ammo, 0);
  assert.ok(a.reloading > 0);
  const hp = b.hp;
  for (let i = 0; i < 55; i++) advance(m);
  assert.equal(a.ammo, WEAPONS.VELA.mag);
  assert.equal(b.hp, hp);
  for (let i = 0; i < 160; i++) advance(m);
  assert.equal(b.hp, 100);
  assert.equal('history' in snapshot(m).players[0], false);
});

test('navigation reaches the central sector and both flanks from both team spawns', () => {
  for (const map of Object.values(MAPS))
    for (const side of [-1, 1]) {
      for (const x of [-24, -13, -2, 13, 24]) {
        const start = { x: x * side, z: 34 * side };
        for (const goal of [
          { x: 0, z: 0 },
          { x: 17, z: -4 },
          { x: -17, z: 4 },
        ]) {
          const path = routeTo(start, goal, map);
          assert.ok(path.length);
          let at = start;
          for (const n of path) {
            for (let i = 0; i <= 30; i++) {
              const t = i / 30;
              assert.equal(blocked(at.x + t * (n.x - at.x), at.z + t * (n.z - at.z), map), false);
            }
            at = n;
          }
          assert.equal(at, goal);
        }
      }
    }
});

test('server and high refresh client stop at the same wall contact point', () => {
  const map = { blocks: [[0, 0, 5, 1, 2, 'wall']] };
  for (const rate of [20, 60, 120]) {
    const p = { x: 0, z: 4 };
    for (let n = 0; n < rate; n++) move(p, controls({ z: 1, sprint: true }), map, 1 / rate);
    assert.equal(p.z, 0.89);
    assert.equal(blocked(p.x, p.z, map), false);
  }
});

test('simultaneous lethal shots trade without privileging the first player to join', () => {
  const { m, a, b } = pair();
  a.hp = b.hp = 10;
  applyInput(m, a, { seq: 1, aim: true, fire: true, yaw: 0 });
  applyInput(m, b, { seq: 1, aim: true, fire: true, yaw: Math.PI });
  advance(m);
  assert.deepEqual(m.score, [1, 1]);
  assert.equal(a.hp, 0);
  assert.equal(b.hp, 0);
  assert.equal(m.events.filter((e) => e.type === 'kill').length, 2);
});

test(
  'offline worker processes input without a render loop and can restart after pause',
  { timeout: 5000 },
  async (t) => {
    const { Worker } = await import('node:worker_threads');
    const { once } = await import('node:events');
    // Exercise the real worker in a thread. Only the browser message transport is adapted.
    const entry = `
    import {parentPort,workerData} from 'node:worker_threads';
    globalThis.self={postMessage:value=>parentPort.postMessage(value)};
    await import(workerData);
    parentPort.on('message',data=>self.onmessage({data}));
  `;
    const worker = new Worker(new URL('data:text/javascript,' + encodeURIComponent(entry)), {
      workerData: new URL('../src/offline.mjs', import.meta.url).href,
    });
    t.after(() => worker.terminate());
    const receive = async () => (await once(worker, 'message'))[0];
    worker.postMessage({ type: 'start', map: 'harbor', name: 'A', weapon: 'ARK', rule: 'engagement' });
    const initial = await receive();
    assert.equal(initial.players.filter((p) => p.team === 0).length, 3);
    assert.equal(initial.players.filter((p) => p.team === 1).length, 3);
    assert.equal(initial.players.filter((p) => p.bot).length, 5);
    assert.equal(initial.players[0].weapon, 'ARK');
    worker.postMessage({ type: 'input', z: 1, seq: 1 });
    let next;
    do {
      next = await receive();
    } while (next.players[0].seq !== 1);
    assert.ok(next.time < initial.time);
    assert.ok(next.players[0].z < initial.players[0].z);
    worker.postMessage({ type: 'pause', value: true });
    worker.postMessage({
      type: 'start',
      map: 'meridian',
      name: 'A',
      weapon: 'TERN',
      rule: 'control',
      difficulty: 'rookie',
    });
    do {
      next = await receive();
    } while (next.rule !== 'control');
    assert.equal(next.tick, 0);
    assert.equal(next.players[0].weapon, 'TERN');
    assert.ok((await receive()).tick > 0);
    worker.postMessage({ type: 'stop' });
  },
);
