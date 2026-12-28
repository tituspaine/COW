import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advance, TICK, justStarted } from './steps.mjs';
import { createMatch, addPlayer, applyInput, snapshot, lineOfSight, matchMap, WEAPONS, move, sanitizeInput } from '../src/sim.mjs';
import { BUILDINGS } from '../src/interiors.mjs';

function tick(m, n = 1) {
  const events = [];
  for (let t = 0; t < n; t++) {
    advance(m);
    events.push(...m.events);
  }
  return events;
}
function press(m, p, action) {
  // Model a complete down/up between two 20 Hz packets.
  assert.ok(applyInput(m, p, { seq: p.seq + 1, yaw: p.yaw, pitch: p.pitch, ...action }));
  assert.ok(applyInput(m, p, { seq: p.seq + 1, yaw: p.yaw, pitch: p.pitch }));
  return tick(m);
}
function pair(map = 'harbor', rule = 'engagement', mode = 'team') {
  const m = createMatch(map, mode, 0, rule);
  const a = addPlayer(m, 'a', 'Alpha', 'VELA', false, 0, { VELA: '1021112' });
  const b = addPlayer(m, 'b', 'Bravo', 'ARK', false, 1);
  Object.assign(a, { x: 0, y: 0, z: 4, yaw: 0, pitch: 0, protect: 0 });
  Object.assign(b, { x: 0, y: 0, z: -4, yaw: Math.PI, pitch: 0, protect: 0 });
  return { m, a, b };
}
test('explicit slide carries momentum for .82s, steers, stands automatically and respects held low', () => {
  for (const hz of [20, 60, 120]) {
    for (const low of [false, true]) {
      const p = { x: 0, z: 0 },
        map = { blocks: [] };
      const step = (i) => move(p, sanitizeInput(i), map, 1 / hz);
      for (let i = 0; i < hz * 0.5; i++) step({ z: 1, sprint: true });
      const start = p.z;
      step({ slide: true, z: 1 });
      assert.equal(p.slide, 0.82);
      for (let i = 0; i < hz * 0.7; i++) step({ x: 1, crouch: low });
      assert.ok(p.slide > 0 && p.crouch);
      assert.ok(start - p.z > 2.8 && p.x > 0.29);
      for (let i = 0; i < hz * 0.15; i++) step({ x: 1, crouch: low });
      assert.equal(p.slide, 0);
      assert.equal(p.crouch, low);
      assert.ok(p.slideLock > 0);
      step({ slide: true, z: 1, sprint: true });
      assert.equal(p.slide, 0);
    }
  }
});
test('slide tap survives packet coalescing, jump releases it, and idle players cannot slide', () => {
  const { m, a } = pair();
  press(m, a, { slide: true });
  assert.equal(a.slide, 0);
  Object.assign(a, { sprint: true, vz: -6 });
  press(m, a, { slide: true });
  justStarted(a.slide, 0.82);
  press(m, a, { jump: true });
  assert.equal(a.slide, 0);
  assert.ok(a.vy > 0);
  assert.equal(a.crouch, false);
});
test('pistol uses the fixed build, keeps both magazines, blocks shots while drawing and restores kit after death', () => {
  for (const mode of ['team', 'offline']) {
    const { m, a, b } = pair('harbor', 'engagement', mode);
    const before = snapshot(m).players[0];
    assert.ok(Object.keys(before).length <= 64);
    a.pitch = -0.05;
    a.ammo = 11;
    a.reloading = 0.6;
    const draw = press(m, a, { swap: true, fire: true });
    assert.deepEqual(
      draw.map((e) => e.type),
      ['swap'],
    );
    assert.equal(a.weapon, 'ROOK');
    assert.equal(a.build, '0000000');
    assert.equal(a.reloading, 0);
    assert.equal(a.ammo, 12);
    assert.equal(a.stowedAmmo, 11);
    assert.ok(snapshot(m).players[0].secondary);
    assert.deepEqual(Object.keys(snapshot(m).players[0]), Object.keys(before));
    assert.equal(press(m, a, { fire: true }).length, 0);
    tick(m, 7);
    const [e] = press(m, a, { fire: true, aim: true });
    assert.equal(e.weapon, 'ROOK');
    assert.equal(e.hit, b.id);
    assert.equal(a.ammo, 11);
    assert.equal(b.hp, 100 - WEAPONS.ROOK.damage);
    tick(m, 5);
    press(m, a, { fire: true });
    assert.equal(a.ammo, 10);
    press(m, a, { swap: true });
    assert.equal(a.weapon, 'VELA');
    assert.equal(a.build, '1021112');
    assert.equal(a.ammo, 11);
    tick(m, 8);
    press(m, a, { swap: true });
    assert.equal(a.ammo, 10);
    a.hp = 0;
    a.dead = 0.01;
    advance(m);
    assert.equal(a.weapon, 'VELA');
    assert.ok(a.ammo > 30);
    assert.equal(a.stowedAmmo, 12);
    assert.equal(a.swapping, 0);
  }
});
test('spoofed pistol loadout and equipment in locked modes are rejected', () => {
  const m = createMatch();
  assert.equal(addPlayer(m, 'x', 'X', 'ROOK').weapon, 'VELA');
  assert.deepEqual(Object.keys(WEAPONS), ['VELA', 'ARK', 'TERN', 'WASP', 'MAKO', 'HERON']);
  for (const r of ['precision', 'arsenal']) {
    const { m, a } = pair('harbor', r);
    const key = a.weapon;
    for (const action of ['throw', 'frag', 'swap', 'melee']) {
      press(m, a, { [action]: true });
      assert.equal(tick(m, 12).length, 0);
    }
    assert.equal(a.weapon, key);
    assert.equal(a.grenades + a.frags, 0);
  }
});
test('melee resolves at contact, cannot hit behind or interrupt itself, and awards one confirmed tag', () => {
  const { m, a, b } = pair('harbor', 'confirmed');
  b.z = 2.6;
  a.protect = 1;
  press(m, a, { melee: true });
  assert.equal(a.protect, 0);
  assert.equal(b.hp, 100);
  b.z = 5.4;
  assert.equal(tick(m, 3).find((e) => e.type === 'melee').hit, null);
  tick(m, 8);
  b.z = 2.6;
  press(m, a, { melee: true });
  press(m, a, { swap: true, fire: true });
  const e = tick(m, 2).find((e) => e.type === 'melee');
  assert.equal(e.damage, 64);
  assert.equal(e.hit, b.id);
  assert.equal(a.weapon, 'VELA');
  tick(m, 9);
  press(m, a, { melee: true });
  const kill = tick(m, 3).find((e) => e.type === 'kill');
  assert.equal(kill.weapon, 'MELEE');
  assert.equal(a.kills, 1);
  assert.equal(b.deaths, 1);
  assert.equal(m.drops.length, 1);
});
test('melee cracks city glass and does not damage an opponent behind the intact pane', () => {
  const { m, a, b } = pair('crossing', 'frontline');
  const f = BUILDINGS[0].pieces.find((p) => p.kind === 'glass' && p.y < 2 && p.w < p.d);
  Object.assign(a, { x: f.x + 0.7, z: f.z, yaw: Math.PI / 2 });
  Object.assign(b, { x: f.x - 0.7, z: f.z });
  press(m, a, { melee: true });
  tick(m, 3);
  assert.equal(b.hp, 100);
  assert.ok(m.zone.broken.includes(f.breakId));
});
test('smoke has real flight, grows and fades, blocks sight in 3D and never changes the bullet ray', () => {
  const { m, a, b } = pair();
  a.z = 12;
  b.z = -7;
  press(m, a, { throw: true });
  assert.equal(m.projectiles.length, 0);
  tick(m, 4);
  assert.equal(a.grenades, 0);
  const p = snapshot(m).projectiles[0];
  assert.equal(p.kind, 'smoke');
  justStarted(p.ttl, 1.12);
  tick(m, 5);
  assert.ok(snapshot(m).projectiles[0].z < p.z);
  tick(m, 35);
  const world = snapshot(m),
    c = world.smokes[0];
  assert.equal(c.radius, 3.3);
  assert.equal(lineOfSight(a, b, matchMap('harbor'), world.smokes), false);
  assert.ok(lineOfSight({ ...a, y: 6 }, { ...b, y: 6 }, matchMap('harbor'), world.smokes));
  assert.equal(press(m, a, { fire: true, aim: true })[0].hit, b.id);
  press(m, a, { throw: true });
  tick(m, 6);
  assert.equal(m.projectiles.length, 0);
  tick(m, 200);
  assert.equal(m.smokes.length, 0);
  assert.ok(lineOfSight(a, b, matchMap('harbor'), m.smokes));
  assert.equal(c.radius, 3.3);
});
test('bot aim stops through smoke and auditory memory remains at the source of the shot', () => {
  const m = createMatch('harbor', 'team', 0);
  const a = addPlayer(m, 'a', 'A'),
    b = addPlayer(m, 'b', 'B', 'VELA', true, 1);
  Object.assign(a, { x: 0, z: 4, yaw: 0, protect: 0 });
  Object.assign(b, { x: 0, z: -4, yaw: Math.PI, protect: 0 });
  m.smokes.push({ id: 1, x: 0, y: 1.4, z: 0, radius: 3.3, ttl: 8 });
  press(m, a, { fire: true, aim: true });
  a.x = 1.2;
  b.mind.scan = 0;
  advance(m);
  assert.equal(b.mind.target, null);
  assert.equal(b.mind.lastSeen.x, 0);
  assert.equal(b.lastShot, -1000);
});
test('frag damage uses distance, cover, team and spawn protection, never the client damage value', () => {
  const { m, a, b } = pair();
  a.z = 12;
  b.z = -3.2;
  const teammate = addPlayer(m, 'c', 'C', 'ARK', false, 0);
  Object.assign(teammate, { x: 0.5, z: -3.2, protect: 0 });
  const sheltered = addPlayer(m, 'd', 'D', 'ARK', false, 1);
  Object.assign(sheltered, { x: 4, z: -4.55, protect: 0 });
  const shield = addPlayer(m, 'e', 'E', 'ARK', false, 1);
  Object.assign(shield, { x: -1, z: -3.2, protect: 4 });
  press(m, a, { frag: true, damage: 999 });
  const events = tick(m, 42),
    blast = events.find((e) => e.type === 'blast');
  assert.ok(blast);
  assert.equal(a.frags, 0);
  assert.equal(b.hp, 0);
  assert.equal(teammate.hp, 100);
  assert.equal(shield.hp, 100);
  assert.equal(sheltered.hp, 100);
  assert.deepEqual(blast.hits, [{ hit: b.id, damage: 100 }]);
  assert.equal(a.kills, 1);
  assert.deepEqual(m.score, [1, 0]);
  assert.equal(events.find((e) => e.type === 'kill').weapon, 'FRAG');
});
test('the next leg clears smoke and ordnance and restores each inventory', () => {
  const { m, a } = pair('crossing', 'sabotage');
  press(m, a, { throw: true });
  tick(m, 28);
  press(m, a, { frag: true });
  tick(m, 5);
  assert.equal(m.smokes.length, 1);
  assert.equal(m.projectiles.length, 1);
  m.zone.pause = TICK;
  advance(m);
  assert.equal(m.smokes.length, 0);
  assert.equal(m.projectiles.length, 0);
  assert.equal(a.grenades + a.frags, 2);
});
test('a low-speed flight cannot tunnel through an intact pane or vanish when the player leaves', () => {
  const { m, a } = pair('crossing', 'frontline');
  const f = BUILDINGS[0].pieces.find((p) => p.kind === 'glass' && p.y < 2 && p.w < p.d);
  Object.assign(a, { x: f.x + 1, z: f.z, yaw: Math.PI / 2 });
  press(m, a, { throw: true });
  tick(m, 4);
  // Simulate an earlier rebound that has spent most of the throw's energy.
  m.projectiles[0].vx = -3.5;
  m.players.delete(a.id);
  for (let i = 0; i < 22; i++) {
    const g = m.projectiles[0];
    assert.ok(g.x > f.x);
    advance(m);
  }
  advance(m);
  assert.equal(m.projectiles.length, 0);
  assert.equal(m.smokes.length, 1);
  assert.ok(m.smokes[0].x > f.x);
  assert.ok(!m.zone.broken.includes(f.breakId));
});
test('death interrupts a windup, and firing impulses cannot replay a stale equipment action', () => {
  const { m, a } = pair();
  press(m, a, { frag: true });
  tick(m, 2);
  a.hp = 0;
  a.dead = 0.1;
  tick(m, 45);
  assert.equal(a.frags, 1);
  assert.equal(m.projectiles.length, 0);
  assert.equal(a.throwing, 0);
  const oldSeq = a.seq;
  assert.equal(applyInput(m, a, { seq: oldSeq, melee: true, swap: true }), false);
  assert.equal(tick(m, 15).length, 0);
  assert.equal(a.weapon, 'VELA');
});
test('full and delta snapshots keep one column order across bots, sidearms and an active throw', () => {
  const { m, a } = pair();
  addPlayer(m, 'bot', 'Bot', 'ARK', true, 0);
  const columns = Object.keys(snapshot(m).players[0]);
  press(m, a, { swap: true });
  tick(m, 9);
  press(m, a, { throw: true });
  for (const row of snapshot(m).players) assert.deepEqual(Object.keys(row), columns);
});
