import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { BUILDINGS, AID, BREAKABLES, interiorRay } from '../src/interiors.mjs';
import { rooms } from '../src/architecture.mjs';
import { advance } from './steps.mjs';
import { addPlayer, createMatch, matchMap } from '../src/sim.mjs';

test('all 22 distinct addresses have usable powered first aid and visible stock fixtures', () => {
  assert.equal(new Set(BUILDINGS.map((b) => b.title)).size, 22);
  assert.equal(new Set(BUILDINGS.map((b) => b.trade)).size, 4);
  assert.equal(AID.length, BUILDINGS.length);
  for (const b of BUILDINGS) {
    const aid = AID[b.id];
    const m = createMatch('crossing', 'offline', 0, 'crossing');
    const p = addPlayer(m, 'runner', 'Runner');
    Object.assign(p, aid, { hp: 36, regen: 5, protect: 0 });
    advance(m);
    assert.equal(p.hp, 81);
    assert.ok(m.zone.aidMask & (1 << b.id));
    assert.equal(m.events.find((e) => e.type === 'aid').building, b.id);
    advance(m);
    assert.equal(p.hp, 81);
    assert.ok(b.pieces.filter((p) => p.kind === 'stock').length >= 4);
    assert.ok(b.pieces.some((p) => p.aid));
    for (const part of b.pieces.filter((p) => p.trade != null)) {
      assert.ok(part.w > 0 && part.d > 0 && part.h > 0);
      assert.ok(Math.abs(part.x - b.x) + part.w / 2 <= b.w / 2 - 0.19);
      assert.ok(Math.abs(part.z - b.z) + part.d / 2 <= b.d / 2 - 0.19);
      assert.ok(Math.abs(part.x - b.x) - part.w / 2 > 0.7);
    }
  }
});
test('service glass breaks independently and the solid counter remains cover', () => {
  const screens = BREAKABLES.filter((p) => p.screen);
  assert.ok(screens.length >= 10);
  for (const p of screens) {
    const ray = (y, broken = []) => {
      const contact = {};
      interiorRay(
        p.x,
        y,
        p.z + p.side * 0.8,
        0,
        0,
        -p.side,
        matchMap('crossing', { broken }),
        1.8,
        contact,
        false,
      );
      return contact.piece;
    };
    assert.equal(ray(p.y + 0.5), p);
    const hit = ray(p.y + 0.5, [p.breakId]);
    assert.ok(!hit || hit.kind === 'stock');
    const counter = ray(p.y - 0.5, [p.breakId]);
    assert.ok(['dispensary', 'till'].includes(counter?.kind));
  }
});
test('furniture and working displays stay in the static shell with one contact shadow mesh', () => {
  const scene = new T.Scene(),
    noop = () => {};
  const controller = rooms({ scene, photo: () => null, box: noop, beam: noop, sign: noop, front: noop });
  assert.ok(scene.getObjectByName('Furniture contact shadows').geometry.attributes.position.count > 500);
  for (const b of BUILDINGS) {
    const shell = scene.getObjectByName(b.title);
    const tiles = shell.geometry.attributes.tile.array;
    assert.ok(tiles.includes(20 + b.id));
    assert.ok(tiles.includes(11 + b.trade));
    assert.ok(tiles.includes(16));
    const ready = shell.material.uniforms.aidReady.value;
    controller.sync([], 0, 1 << b.id);
    assert.equal(ready[b.id], 0);
    controller.sync([], 0, 0);
    assert.equal(ready[b.id], 1);
  }
});
