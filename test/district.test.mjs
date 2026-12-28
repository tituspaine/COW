import test from 'node:test';
import assert from 'node:assert/strict';
import { advance, TICK, justStarted } from './steps.mjs';
import { createMatch, addPlayer, applyInput, syncBots, snapshot, move, matchMap, blocked, routeTo, sanitizeInput, sightDistance, WEAPONS, DISTRICT, RADIUS } from '../src/sim.mjs';
import { CITY, BUILDINGS } from '../src/interiors.mjs';
import { stats } from '../src/armory.mjs';

const district = () => createMatch('crossing', 'team', 11, 'district');
function ticks(m, count) {
  while (count-- > 0) advance(m);
}
function controls(m, p, input) {
  applyInput(m, p, { seq: p.seq + 1, ...input });
  advance(m);
}
test('District uses the expanded city and six weighted 80 s stages with a fresh round', () => {
  const m = district(),
    p = addPlayer(m, 'u', 'User');
  assert.equal(m.time, 480);
  assert.equal(createMatch('harbor', 'team', 5, 'district').rule, 'engagement');
  assert.equal(createMatch('crossing', 'team', 5, 'engagement').rule, 'crossing');
  let points = 0;
  for (const [phase, stage] of DISTRICT.entries()) {
    const before = snapshot(m);
    assert.equal(before.zone.phase, phase);
    assert.equal(before.zone.name, stage.name);
    assert.equal(before.zone.remaining, 80);
    Object.assign(p, { x: stage.x, z: stage.z });
    ticks(m, 1600);
    points += stage.weight * 80;
    assert.deepEqual(m.score, [points, 0]);
    assert.equal(m.zone.wins.length, phase + 1);
    assert.equal(before.zone.wins.length, phase);
  }
  assert.equal(m.time, 0);
  assert.equal(m.finished, 8);
  assert.equal(m.events.at(-1).winner, 0);
  ticks(m, 160);
  assert.equal(m.round, 2);
  assert.equal(m.zone.phase, 0);
  assert.equal(m.time, 480);
  assert.deepEqual(m.score, [0, 0]);
});
test('city edges clip sprinting players and bullets on each side with no change to legacy arenas', () => {
  const map = matchMap('crossing');
  assert.equal(map.bounds, CITY);
  const edges = [
    [CITY.minX + 2, 0, -1, 0, CITY.minX + RADIUS],
    [CITY.maxX - 2, 0, 1, 0, CITY.maxX - RADIUS],
    [0, CITY.minZ + 2, 0, -1, CITY.minZ + RADIUS],
    [0, CITY.maxZ - 2, 0, 1, CITY.maxZ - RADIUS],
  ];
  for (const [x, z, dx, dz, bound] of edges) {
    const p = { x, z };
    const i = sanitizeInput({ z: 1, sprint: true, yaw: Math.atan2(-dx, -dz) });
    for (let k = 0; k < 60; k++) move(p, i, map, TICK);
    assert.ok(Math.abs((dx ? p.x : p.z) - bound) < 1e-6);
    assert.equal(sightDistance(x, 1.3, z, dx, 0, dz, map), 2.75);
  }
  assert.equal(blocked(-60, 0, map), false);
  assert.equal(blocked(-60, 0, matchMap('harbor')), true);
});
test('all public entrances and rear doors connect to all six objectives on foot', () => {
  const map = matchMap('crossing');
  assert.equal(map.blocks.filter((b) => b[5] === 'warehouse').length, BUILDINGS.length);
  for (const b of BUILDINGS) {
    for (const side of [-1, 1]) {
      const entry = { x: b.x, z: b.z + side * (b.d / 2 + 1.25) };
      assert.ok(!blocked(entry.x, entry.z, map, 0.7));
      for (const zone of DISTRICT) {
        const path = routeTo(zone, entry, map);
        assert.equal(path.at(-1), entry);
        let a = zone;
        for (const end of path) {
          const count = Math.ceil(Math.hypot(end.x - a.x, end.z - a.z) * 3);
          for (let j = 0; j <= count && count; j++) {
            const t = j / count;
            assert.ok(!blocked(a.x + t * (end.x - a.x), a.z + t * (end.z - a.z), map, RADIUS - 1e-5));
          }
          a = end;
        }
      }
    }
  }
});
test('District fills 6v6, replaces bots, seats 24 humans and backfills vacated seats', () => {
  const m = district();
  for (let i = 0; i < 24; i++) {
    const p = addPlayer(m, 'person' + i, 'Player');
    syncBots(m);
    const all = [...m.players.values()];
    assert.equal(p.team, i % 2);
    assert.equal(all.length, Math.max(12, 2 * Math.ceil((i + 1) / 2)));
    assert.equal(all.filter((q) => q.team === 0).length, all.length / 2);
    assert.equal(all.filter((q) => !q.bot).length, i + 1);
    assert.equal(new Set(all.filter((q) => q.bot).map((q) => q.name)).size, all.filter((q) => q.bot).length);
  }
  assert.equal(m.players.size, 24);
  for (let i = 0; i < 20; i++) m.players.delete('person' + i);
  syncBots(m);
  assert.equal(m.players.size, 12);
  assert.equal([...m.players.values()].filter((q) => q.bot).length, 8);
});
test('all 24 simultaneous human seats have distinct legal spawn routes during each stage', () => {
  for (const [phase, zone] of DISTRICT.entries()) {
    const m = district(),
      map = matchMap('crossing');
    Object.assign(m.zone, zone, { phase });
    for (let i = 0; i < 24; i++) addPlayer(m, 'p' + i, 'Player');
    const occupied = new Set();
    for (const p of m.players.values()) {
      assert.ok(!blocked(p.x, p.z, map));
      assert.ok(routeTo(p, zone, map).length);
      occupied.add(p.x + ',' + p.z);
    }
    assert.equal(occupied.size, 24);
  }
});
test('server validates build codes, syncs capacity, reload, kick and local movement', () => {
  const m = createMatch('harbor', 'offline', 0),
    code = '1121114';
  const a = addPlayer(m, 'a', 'A', 'VELA', false, 0, { VELA: code });
  const b = addPlayer(m, 'b', 'B', 'VELA', false, 1, { VELA: { damage: 200, mag: 999 } });
  const c = addPlayer(m, 'c', 'C', 'ARK', false, 1, { ARK: '9999999' });
  const w = stats(WEAPONS.VELA, code);
  assert.equal(snapshot(m).players[0].build, code);
  assert.equal(a.ammo, w.mag);
  assert.equal(b.build, '0000000');
  assert.equal(c.build, '0000000');
  assert.equal(b.ammo, WEAPONS.VELA.mag);
  Object.assign(a, { x: 0, z: 3 });
  const pred = { ...a };
  move(pred, sanitizeInput({ z: 1 }), matchMap('harbor'), TICK);
  controls(m, a, { z: 1 });
  assert.ok(Math.abs(a.z - pred.z) < 1e-9);
  assert.ok(Math.abs(a.vz + 4.55 * w.mobility * (1 - Math.exp(-19 * TICK))) < 1e-9);
  controls(m, a, { fire: true, aim: true });
  assert.ok(a.recoil <= 0.41 * w.recoil && a.recoil > 0.3 * w.recoil);
  controls(m, a, { reload: true });
  justStarted(a.reloading, w.reload);
  ticks(m, Math.ceil(w.reload / TICK));
  assert.equal(a.ammo, w.mag);
});
test('Arsenal switches to the matching build and counts human eliminations only on the server', () => {
  const m = createMatch('harbor', 'offline', 0, 'arsenal');
  const p = addPlayer(m, 'alpha', 'A', 'VELA', false, 0, { VELA: '1111111', ARK: '0020004' });
  const q = addPlayer(m, 'beta', 'B', 'VELA', false, 1);
  Object.assign(p, { x: 0, z: 4 });
  Object.assign(q, { x: 0, z: -4, hp: 1, protect: 0 });
  controls(m, p, { fire: true, aim: true });
  assert.equal(p.humanKills, 1);
  assert.equal(p.weapon, 'ARK');
  assert.equal(p.build, '0020004');
  assert.equal(p.ammo, stats(WEAPONS.ARK, p.build).mag);
  assert.ok(!Object.hasOwn(snapshot(m).players[0], 'humanKills'));
  const bot = addPlayer(m, 'ai', 'AI', 'ARK', true, 1);
  Object.assign(bot, { x: 0, z: -4, hp: 1, protect: 0 });
  p.cooldown = 0;
  controls(m, p, { fire: true, aim: true });
  assert.equal(p.kills, 2);
  assert.equal(p.humanKills, 1);
  m.finished = TICK;
  advance(m);
  assert.equal(p.humanKills, 0);
  assert.equal(p.build, '1111111');
});
test('District reinforcements last one phase and never stack across a winning streak', () => {
  for (const [wins, expected] of [
    [[1, 1, 1], 2.6],
    [[1, 1, 0], 3],
    [[1, 1, -1], 3],
  ]) {
    const m = district(),
      p = addPlayer(m, 'a', 'A'),
      q = addPlayer(m, 'b', 'B');
    Object.assign(m.zone, { wins });
    Object.assign(p, { x: 0, z: 4, protect: 0 });
    Object.assign(q, { x: 0, z: -4, hp: 1, protect: 0 });
    controls(m, p, { fire: true, aim: true });
    justStarted(q.dead, expected);
  }
});
