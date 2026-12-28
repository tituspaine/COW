import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { BUILDINGS } from '../src/interiors.mjs';
import { rooms } from '../src/architecture.mjs';
import { advance, TICK } from './steps.mjs';
import { createMatch, addPlayer, applyInput, lineOfSight, matchMap, snapshot } from '../src/sim.mjs';

function shoot(m, player, b, panel, offset = 0) {
  Object.assign(player, {
    x: panel.x + offset,
    z: b.z + 2.6 * panel.side,
    y: panel.floor,
    grounded: true,
    cooldown: 0,
    protect: 0,
    recoil: 0,
  });
  applyInput(m, player, { seq: player.seq + 1, aim: true, fire: true, yaw: panel.side > 0 ? 0 : Math.PI });
  advance(m);
  return m.events;
}
test('every visible breaker panel cuts the correct building circuit without opening a firing lane', () => {
  for (const b of BUILDINGS) {
    const cabinets = b.panels.filter((p) => p.kind === 'cabinet');
    assert.ok(cabinets.some((p) => p.floor === 0 && p.side === -Math.sign(b.z)));
    for (const cabinet of cabinets) {
      const m = createMatch('crossing', 'offline', 0, b.id % 2 ? 'district' : 'crossing');
      const p = addPlayer(m, 'a', 'A'),
        q = addPlayer(m, 'b', 'B');
      Object.assign(q, { x: cabinet.x, z: b.z - 2 * cabinet.side, y: cabinet.floor, protect: 0 });
      const prior = snapshot(m);
      const events = shoot(m, p, b, cabinet);
      const outage = events.find((e) => e.type === 'outage');
      assert.equal(outage?.building, b.id);
      assert.equal(outage.id, p.id);
      assert.equal(events.find((e) => e.type === 'shot').surface, 'cabinet');
      assert.ok(Math.abs(outage.z - (cabinet.z + (cabinet.side * cabinet.d) / 2)) < 1e-6);
      assert.equal(prior.zone.powerOff, 0);
      assert.equal(snapshot(m).zone.powerOff, 1 << b.id);
      assert.equal(q.hp, 100);
      assert.ok(!lineOfSight(p, q, matchMap('crossing', m.zone)));
      assert.deepEqual(m.zone.broken, []);
      assert.equal(shoot(m, p, b, cabinet).filter((e) => e.type === 'outage').length, 0);
      assert.equal(q.hp, 100);
    }
  }
});
test('breaker state survives district stages, is isolated per match and resets per round', () => {
  const m = createMatch('crossing', 'team', 11, 'district'),
    other = createMatch('crossing');
  const p = addPlayer(m, 'a', 'A');
  const b = BUILDINGS[0],
    last = BUILDINGS.at(-1);
  shoot(
    m,
    p,
    b,
    b.panels.find((s) => s.kind === 'cabinet'),
  );
  shoot(
    m,
    p,
    last,
    last.panels.find((s) => s.kind === 'cabinet'),
  );
  const flags = 1 | (1 << last.id);
  assert.equal(snapshot(m).zone.powerOff, flags);
  assert.equal(other.zone.powerOff, 0);
  m.zone.remaining = TICK;
  advance(m);
  assert.equal(m.zone.phase, 1);
  assert.equal(snapshot(m).zone.powerOff, flags);
  m.finished = TICK;
  advance(m);
  assert.equal(snapshot(m).zone.powerOff, 0);
});
test('shooting a bookcase, adjacent wall or intervening player leaves the power intact', () => {
  const b = BUILDINGS.find((b) => b.panels.some((p) => p.kind === 'bookcase'));
  const m = createMatch('crossing', 'offline', 0),
    p = addPlayer(m, 'a', 'A');
  const furniture = b.panels.find((p) => p.kind === 'bookcase'),
    cabinet = b.panels.find((p) => p.kind === 'cabinet');
  assert.equal(shoot(m, p, b, furniture)[0].surface, 'wall');
  assert.equal(shoot(m, p, b, cabinet, cabinet.w / 2 + 0.13)[0].surface, 'wall');
  const q = addPlayer(m, 'b', 'B');
  Object.assign(q, { x: cabinet.x, z: b.z + 1.2 * cabinet.side, y: cabinet.floor, protect: 0 });
  assert.equal(shoot(m, p, b, cabinet)[0].hit, q.id);
  assert.equal(m.zone.powerOff, 0);
});
test('renderer reuses per-building circuits for shell, lamps and halos without rebuilding meshes', () => {
  const scene = new T.Scene(),
    noop = () => {};
  const controller = rooms({ scene, photo: () => null, box: noop, beam: noop, sign: noop, front: noop });
  const powered = scene.children.filter((o) => o.material?.uniforms?.voltage && !o.isInstancedMesh);
  assert.equal(powered.length, BUILDINGS.length + 1);
  const voltage = powered[0].material.uniforms.voltage.value;
  for (const o of powered) {
    assert.equal(o.material.uniforms.voltage.value, voltage);
    const attrs = o.geometry.attributes;
    assert.equal(attrs.position.count, attrs.circuit.count);
    if (!o.isPoints) {
      assert.equal(o.material.uniforms.flash.value, controller.flash);
      const address = o.material.uniforms.flashBuilding;
      controller.flash.set(BUILDINGS[0].x, 1.6, BUILDINGS[0].z, 1);
      assert.equal(address.value, 0);
      controller.flash.set(0, 1.6, 0, 1);
      assert.equal(address.value, -1);
      controller.flash.w = 0;
      assert.equal(address.value, -2);
      assert.ok(attrs.tile.array.includes(9));
      assert.ok(attrs.tile.array.includes(10));
      assert.equal(attrs.position.count, attrs.tile.count);
    }
  }
  const before = scene.children.length;
  controller.sync([], 1 | (1 << 21));
  for (let i = 0; i < voltage.length; i++) assert.equal(voltage[i], i === 0 || i === 21 ? 0 : 1);
  controller.sync([0, 1], 1 << 21);
  assert.equal(voltage[0], 1);
  assert.equal(voltage[21], 0);
  controller.sync([], 0);
  assert.ok(voltage.every((v) => v === 1));
  assert.equal(scene.children.length, before);
});
