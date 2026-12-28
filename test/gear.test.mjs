import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addPlayer, advanceFrame, applyInput, createMatch, snapshot, WEAPONS } from '../src/sim.mjs';
import { cleanGear } from '../src/gear.mjs';
import { stats } from '../src/armory.mjs';

const frames = (m, n = 1) => {
  const events = [];
  for (let i = 0; i < n; i++) {
    advanceFrame(m);
    events.push(...m.events);
  }
  return events;
};
const press = (m, p, keys = {}) => {
  applyInput(m, p, { seq: p.seq + 1, yaw: p.yaw, pitch: p.pitch, ...keys });
  applyInput(m, p, { seq: p.seq + 1, yaw: p.yaw, pitch: p.pitch });
  return frames(m);
};
function duel(gearA = '', gearB = '', weapon = 'VELA') {
  const m = createMatch('harbor', 'team', 0);
  const a = addPlayer(m, 'a', 'A', weapon, false, 0, {}, gearA),
    b = addPlayer(m, 'b', 'B', 'VELA', false, 1, {}, gearB);
  Object.assign(a, { x: 0, z: 4, yaw: 0, pitch: 0, protect: 0 });
  Object.assign(b, { x: 0, z: -4, yaw: Math.PI, pitch: 0, protect: 0 });
  return { m, a, b };
}

test('gear codes accept only known items', () => {
  assert.equal(cleanGear('mine.flash.flak'), 'mine.flash.flak');
  assert.equal(cleanGear('nuke.flash.flak'), 'frag.flash.flak');
  for (const bad of [null, 7, {}, '__proto__.constructor.toString', 'x'.repeat(500)])
    assert.equal(cleanGear(bad), 'frag.smoke.hands');
});
test('a tripwire arms, ignores friends, kills one enemy crossing the beam and is spent', () => {
  const { m, a, b } = duel('mine.smoke.flak');
  const friend = addPlayer(m, 'c', 'C', 'VELA', false, 0);
  Object.assign(friend, { x: 30, z: 30, protect: 0 });
  Object.assign(b, { x: 30, z: -30 });
  press(m, a, { frag: true });
  frames(m, 12);
  assert.equal(m.mines.length, 1);
  assert.equal(a.frags, 0);
  const [seen] = snapshot(m).mines;
  assert.equal(seen.live, false);
  assert.equal('owner' in seen, false);
  const inBeam = { x: m.mines[0].x, z: m.mines[0].z - 1.5 };
  Object.assign(b, inBeam);
  frames(m, 3);
  assert.equal(b.hp, 100, 'not armed yet');
  Object.assign(b, { x: 30, z: -30 });
  frames(m, 30);
  Object.assign(friend, inBeam);
  frames(m, 3);
  assert.equal(m.mines.length, 1);
  Object.assign(friend, { x: 30, z: 30 });
  a.z = 30;
  Object.assign(b, inBeam);
  const events = frames(m, 1);
  assert.equal(events.find((e) => e.type === 'kill').weapon, 'TRIPWIRE');
  assert.equal(events.find((e) => e.type === 'blast').kind, 'mine');
  assert.equal(b.hp, 0);
  assert.equal(m.mines.length, 0);
});
test('an enemy can shoot a mine, a third mine replaces the first, and leaving removes them', () => {
  const { m, a, b } = duel('mine.smoke.belt');
  assert.equal(a.frags, 2);
  press(m, a, { frag: true });
  frames(m, 20);
  a.x = 5;
  press(m, a, { frag: true });
  frames(m, 20);
  a.frags = 1;
  a.x = -1;
  const first = m.mines[0].id;
  press(m, a, { frag: true });
  frames(m, 20);
  assert.equal(m.mines.length, 2);
  assert.ok(!m.mines.some((v) => v.id === first));
  const mine = m.mines.at(-1);
  Object.assign(b, { x: mine.x, z: mine.z - 7, cooldown: 0 });
  b.yaw = Math.PI;
  b.pitch = Math.atan2(mine.y - 1.63, 7);
  a.x = 30;
  const out = press(m, b, { fire: true, aim: true });
  assert.ok(out.some((e) => e.type === 'disarm'));
  assert.equal(m.mines.length, 1);
  m.players.delete('a');
  frames(m, 1);
  assert.equal(m.mines.length, 0);
});
test('fire breaks on the ground, burns over time, and smoke puts it out', () => {
  const { m, a, b } = duel('fire.smoke.flak');
  a.pitch = -0.6;
  Object.assign(b, { x: 0, z: 1.5 });
  press(m, a, { frag: true });
  const events = frames(m, 45);
  assert.ok(events.some((e) => e.type === 'ignite'));
  assert.ok(events.filter((e) => e.type === 'burn' && e.hit === 'b').length >= 2);
  assert.ok(b.hp < 100 && b.hp > 0);
  assert.equal(m.fires.length, 1);
  const f = m.fires[0];
  m.smokes.push({ id: 99, x: f.x, y: f.y + 0.5, z: f.z, radius: 3, ttl: 8 });
  assert.ok(frames(m, 1).some((e) => e.type === 'douse'));
  assert.equal(m.fires.length, 0);
});
test('a flash depends on facing and cover, and a stim clears it and heals', () => {
  const { m, a, b } = duel('frag.flash.flak', 'frag.stim.flak');
  Object.assign(a, { z: 6, yaw: Math.PI });
  b.z = -3;
  m.projectiles.push({ id: 1, owner: a, kind: 'flash', x: 0, y: 1.2, z: 1.5, vx: 0, vy: 0, vz: 0, ttl: 0.01, still: true });
  frames(m, 1);
  assert.ok(b.blind > 1.2, 'facing ' + b.blind);
  assert.ok(a.blind > 0 && a.blind < b.blind * 0.5, 'looking away');
  Object.assign(b, { hp: 30, regen: 9 });
  press(m, b, { throw: true });
  frames(m, 12);
  assert.equal(b.blind, 0);
  assert.equal(Math.round(b.hp), 75);
  assert.equal(b.grenades, 0);
});
test('perks change blast damage, reload time and recovery on the server only', () => {
  const run = (gear) => {
    const { m, a } = duel(gear);
    a.ammo = 1;
    press(m, a, { reload: true });
    return a.reloading;
  };
  assert.ok(Math.abs(run('frag.smoke.hands') / run('frag.smoke.flak') - 0.82) < 0.03);
  const blast = (gear) => {
    const { m, a, b } = duel('frag.smoke.belt', gear);
    b.z = 1;
    a.z = 30;
    m.projectiles.push({ id: 1, owner: a, kind: 'frag', x: 0, y: 0.3, z: -2.4, vx: 0, vy: 0, vz: 0, ttl: 0.01, still: true });
    frames(m, 1);
    return 100 - b.hp;
  };
  const full = blast('frag.smoke.belt');
  assert.ok(full > 40);
  assert.ok(Math.abs(blast('frag.smoke.flak') / full - 0.65) < 0.03);
});
test('a shotgun fires eight rays per shell and a sniper round stops one target', () => {
  const { m, a, b } = duel('', '', 'MAKO');
  a.z = 0;
  a.pitch = -0.08;
  const events = press(m, a, { fire: true, aim: true });
  assert.equal(events.filter((e) => e.type === 'shot').length, 1);
  assert.equal(events.filter((e) => e.type === 'pellet').length, 7);
  assert.equal(a.ammo, WEAPONS.MAKO.mag - 1);
  assert.ok(b.hp <= 30, 'close range hurts: ' + b.hp);
  const far = duel('', '', 'HERON');
  far.a.pitch = -0.05;
  assert.ok(press(far.m, far.a, { fire: true, aim: true }).some((e) => e.type === 'kill'));
  assert.ok(stats(WEAPONS.HERON).delay > 1);
});
