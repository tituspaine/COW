import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advance, TICK } from './steps.mjs';
import { addPlayer, applyInput, blocked, createMatch, lineOfSight, matchMap, move, sanitizeInput, snapshot } from '../src/sim.mjs';
import { BUILDINGS } from '../src/interiors.mjs';

function travel(name, hz, x, z, yaw = 0, slide = true) {
  const map = matchMap(name);
  const p = { x, z, vx: -6.65 * Math.sin(yaw), vz: -6.65 * Math.cos(yaw), sprint: true };
  for (let n = 0; n < hz * 0.8; n++) {
    move(p, sanitizeInput({ z: 1, yaw, slide: slide && !n }), map, 1 / hz);
  }
  return { ...p, distance: Math.hypot(x - p.x, z - p.z) };
}
test('traction changes slide carry on visible surfaces without changing walking speed or posture', () => {
  for (const hz of [20, 60, 120]) {
    const rain = travel('harbor', hz, 0, 3);
    const snow = travel('meridian', hz, 0, 3);
    const hall = travel('crossing', hz, 0, 3);
    const freight = travel('crossing', hz, -55, 3);
    const street = travel('crossing', hz, -51, 3);
    assert.ok(rain.distance - snow.distance > 0.5);
    assert.ok(Math.abs(rain.distance - street.distance) < 1e-5);
    assert.ok(street.distance > hall.distance && hall.distance > freight.distance);
    for (const p of [rain, snow, hall, freight, street]) assert.ok(p.crouch && p.slide > 0);
    assert.equal(
      travel('harbor', hz, 0, 3, 0, false).distance,
      travel('meridian', hz, 0, 3, 0, false).distance,
    );
  }
});
test('sliding into gravel or through an open doorway preserves momentum, while a closed door stops it', () => {
  for (const hz of [20, 60, 120]) {
    for (const [x, z, yaw] of [
      [-50.3, 0, Math.PI / 2],
      [-53, 0, -Math.PI / 2],
      [-16.5, -10.5, 0],
    ]) {
      const p = travel('crossing', hz, x, z, yaw);
      assert.ok(p.distance > 3.45 && p.distance < 4.06 && p.slide > 0);
      assert.ok(Math.abs(p.distance - travel('crossing', 20, x, z, yaw).distance) < 0.05);
    }
    const stopped = travel('crossing', hz, -16.5, -20, 0);
    assert.equal(stopped.slide, 0);
    assert.equal(stopped.crouch, false);
    assert.ok(stopped.distance < 1.95);
  }
});
function pair(map = 'crossing', mode = 'team') {
  const m = createMatch(map, mode, 0, 'frontline');
  const a = addPlayer(m, 'a', 'Alpha', 'VELA', false, 0);
  const b = addPlayer(m, 'b', 'Bravo', 'ARK', false, 1);
  Object.assign(a, { x: 0, y: 0, z: 0, protect: 0 });
  Object.assign(b, { x: 0, y: 0, z: 4, protect: 0 });
  return { m, a, b };
}
function ticks(m, count) {
  const events = [];
  for (let i = 0; i < count; i++) {
    advance(m);
    events.push(...m.events);
  }
  return events;
}
function canister(m, owner, params) {
  const g = {
    id: ++m.itemSerial,
    kind: 'frag',
    owner,
    x: 0,
    y: 0.044,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    ttl: TICK,
    ...params,
  };
  m.projectiles.push(g);
  return g;
}
test('identical impacts produce stronger banks off steel than plywood and less carry on snow than wet ground', () => {
  const { m, a } = pair('harbor');
  const steel = canister(m, a, { x: -6, z: -6, y: 0.9, vx: -9, ttl: 1 });
  const wood = canister(m, a, { x: -11.25, z: 3, y: 0.9, vx: -9, ttl: 1 });
  const wet = canister(m, a, { x: 0, z: 0, vz: -8, vy: -3, ttl: 1 });
  advance(m);
  assert.ok(wood.vx > 0 && steel.vx > wood.vx * 1.8);
  const cold = pair('meridian');
  const snow = canister(cold.m, cold.a, { x: 0, z: 0, vz: -8, vy: -3, ttl: 1 });
  advance(cold.m);
  assert.ok(wet.vy > 2 * snow.vy && -wet.vz > -2 * snow.vz);
});
const pane = BUILDINGS[0].pieces.find((p) => p.kind === 'glass' && p.y < 2 && p.w < p.d);
test('a direct throw breaks a single pane, loses speed and puts smoke inside, even after disconnect', () => {
  const { m, a } = pair();
  Object.assign(a, { x: pane.x + 1, z: pane.z });
  assert.ok(applyInput(m, a, { seq: 1, yaw: Math.PI / 2, throw: true }));
  ticks(m, 5);
  const speed = -m.projectiles[0].vx;
  m.players.delete(a.id);
  const impact = ticks(m, 2);
  assert.ok(m.projectiles[0].x < pane.x);
  assert.ok(-m.projectiles[0].vx < speed);
  assert.deepEqual(
    impact.map((e) => [e.type, e.id, e.breakId]),
    [['break', a.id, pane.breakId]],
  );
  ticks(m, 22);
  const state = snapshot(m);
  assert.deepEqual(state.zone.broken, [pane.breakId]);
  assert.ok(state.smokes[0].x < pane.x && state.smokes[0].x > BUILDINGS[0].x - BUILDINGS[0].w / 2);
  assert.deepEqual(pair().m.zone.broken, []);
});
test('a frag opens either shutter once, shielding the far side until breach in local and team play', () => {
  for (const mode of ['team', 'offline'])
    for (const side of [-1, 1]) {
      const { m, a, b } = pair('crossing', mode);
      Object.assign(a, { x: 2 * side, z: 0 });
      Object.assign(b, { x: 11 * side, z: 0 });
      assert.equal(lineOfSight(a, b, matchMap('crossing', m.zone)), false);
      applyInput(m, a, { seq: 1, yaw: (-side * Math.PI) / 2, pitch: -0.45, frag: true });
      const events = ticks(m, 42);
      const index = side === 1 ? 1 : 0;
      assert.deepEqual(
        events.filter((e) => e.type === 'breach').map((e) => [e.id, e.index]),
        [[a.id, index]],
      );
      assert.equal(b.hp, 100);
      assert.equal(a.frags, 0);
      const state = snapshot(m);
      assert.equal(state.zone.shutters[index], 0);
      assert.equal(state.zone.shutters[1 - index], 145);
      assert.ok(lineOfSight(a, b, matchMap('crossing', state.zone)));
      assert.ok(!blocked(side * 10, 0, matchMap('crossing', state.zone)));
      assert.ok(blocked(side * 10, 0, matchMap('crossing', pair().m.zone)));
    }
});
test('distant blasts chip a shutter, simultaneous nearby blasts never double-breach or leak damage', () => {
  const { m, a, b } = pair();
  Object.assign(b, { x: 11, z: 0 });
  canister(m, a, { x: 7 });
  advance(m);
  assert.ok(m.zone.shutters[1] > 0 && m.zone.shutters[1] < 145);
  canister(m, a, { x: 9 });
  canister(m, a, { x: 9 });
  advance(m);
  assert.equal(b.hp, 100);
  assert.equal(m.events.filter((e) => e.type === 'breach').length, 1);
  canister(m, a, { x: 9 });
  advance(m);
  assert.ok(b.hp < 100);
});
test('blast cover respects walls, windows and locked doors, and ignores client fixture requests', () => {
  const { m, a, b } = pair();
  const door = BUILDINGS[0].pieces.find((p) => p.kind === 'door');
  applyInput(m, a, { seq: 1, broken: [door.breakId, pane.breakId], shutters: [0, 0], blast: true });
  advance(m);
  assert.deepEqual(m.zone.broken, []);
  assert.deepEqual(m.zone.shutters, [145, 145]);
  Object.assign(b, { x: pane.x - 0.8, z: pane.z });
  canister(m, a, { x: pane.x + 0.8, z: pane.z });
  advance(m);
  assert.equal(b.hp, 100);
  assert.ok(m.zone.broken.includes(pane.breakId));
  assert.ok(!m.zone.broken.includes(door.breakId));
  canister(m, a, { x: door.x, z: door.z - 1 });
  advance(m);
  assert.ok(m.zone.broken.includes(door.breakId));
  assert.equal(m.events.filter((e) => e.kind === 'door').length, 1);
});
