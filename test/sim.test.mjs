import test from 'node:test';
import assert from 'node:assert/strict';
import { advance } from './steps.mjs';
import { createMatch, addPlayer, applyInput, MAPS, blocked, syncBots, move, sanitizeInput, wallDistance, WEAPONS, snapshot } from '../src/sim.mjs';
test('invalid numeric inputs and diagonal acceleration rejected', () => {
  const i = sanitizeInput({ x: 999, z: 999, yaw: Infinity, pitch: NaN });
  assert.equal(i.yaw, 0);
  assert.equal(i.pitch, 0);
  assert.ok(Math.hypot(i.x, i.z) <= 1.00001);
});
test('authoritative speed, collision and map bounds', () => {
  const p = { x: 0, z: 38 };
  for (let i = 0; i < 1000; i++) move(p, sanitizeInput({ z: -1 }), MAPS.harbor, 0.05);
  assert.ok(p.z <= 41);
  assert.ok(!blocked(p.x, p.z, MAPS.harbor));
});
test('ammo and shooting server-owned; repeated seq ignored', () => {
  const m = createMatch();
  const p = addPlayer(m, 'a', 'A');
  assert.equal(applyInput(m, p, { seq: 1, fire: true, yaw: 0 }), true);
  assert.equal(applyInput(m, p, { seq: 1, fire: true }), false);
  for (let t = 2; t < 100; t++) {
    applyInput(m, p, { seq: t, fire: true, yaw: 0, ammo: 9999 });
    advance(m);
  }
  assert.ok(p.ammo >= 0 && p.ammo <= WEAPONS[p.weapon].mag);
});
test('walls occlude rays', () => {
  assert.ok(wallDistance(-8, 9, 0, -1, MAPS.harbor) < 10);
});
test('offline bots share authoritative match loop and cannot leave bounds', () => {
  let m = createMatch('harbor', 'solo', 5);
  addPlayer(m, 'local', 'A');
  syncBots(m);
  assert.equal(m.players.size, 6);
  for (let i = 0; i < 1000; i++) advance(m);
  assert.ok(
    snapshot(m).players.every(
      (p) => Number.isFinite(p.x) && Number.isFinite(p.z) && !blocked(p.x, p.z, MAPS.harbor),
    ),
  );
});
test('jump returns to ground', () => {
  let p = { x: 0, z: 35 };
  move(p, sanitizeInput({ jump: true }), MAPS.harbor, 0.05);
  assert.ok(p.y > 0);
  for (let i = 0; i < 60; i++) move(p, sanitizeInput(), MAPS.harbor, 0.05);
  assert.equal(p.y, 0);
});
test('sector control score is based on occupancy; contested zone does not score', () => {
  let m = createMatch('harbor', 'team', 0, 'control');
  let a = addPlayer(m, 'a', 'A'),
    b = addPlayer(m, 'b', 'B');
  a.x = 0;
  a.z = 0;
  b.x = 0;
  b.z = -20;
  for (let i = 0; i < 20; i++) advance(m);
  assert.deepEqual(m.score, [1, 0]);
  b.x = 1;
  b.z = 0;
  for (let i = 0; i < 20; i++) advance(m);
  assert.deepEqual(m.score, [1, 0]);
  assert.equal(m.zone.contested, true);
});
