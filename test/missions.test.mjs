import test from 'node:test';
import assert from 'node:assert/strict';
import { advance, TICK, justStarted } from './steps.mjs';
import { createMatch, addPlayer, syncBots, snapshot, applyInput, matchMap, blocked, routeTo } from '../src/sim.mjs';
import { AID } from '../src/interiors.mjs';
function ticks(m, n) {
  while (n-- > 0) advance(m);
}
function duel(map = 'harbor', rule = 'sabotage') {
  const m = createMatch(map, 'offline', 0, rule),
    a = addPlayer(m, 'a', 'A'),
    b = addPlayer(m, 'b', 'B');
  return { m, a, b };
}
function stand(p, site) {
  Object.assign(p, { x: site.x, z: site.z, protect: 0, vx: 0, vz: 0 });
}
function shoot(m, p, yaw = 0) {
  applyInput(m, p, { fire: true, aim: true, yaw, seq: p.seq + 1 });
  advance(m);
}
test('each map has two accessible sites, an interrupted channel resets and a successful defuse wins the leg', () => {
  for (const map of ['harbor', 'meridian', 'crossing']) {
    const { m, a, b } = duel(map),
      layout = matchMap(map, m.zone);
    assert.equal(m.time, 90);
    assert.equal(m.zone.attack, 0);
    for (const site of m.zone.sites)
      for (const p of [a, b]) {
        assert.ok(!blocked(site.x, site.z, layout));
        assert.ok(routeTo(p, site, layout).length);
      }
    const site = m.zone.sites[1];
    stand(a, site);
    ticks(m, 30);
    assert.equal(snapshot(m).zone.progress, 0.5);
    stand(b, site);
    advance(m);
    assert.ok(m.zone.contested);
    assert.equal(m.zone.progress, 0);
    b.z = -6;
    ticks(m, 59);
    assert.equal(m.zone.planted, -1);
    advance(m);
    assert.equal(m.zone.planted, 1);
    assert.equal(m.time, 35);
    assert.ok(m.events.some((e) => e.type === 'plant' && e.id === 'a' && e.site === 1));
    a.hp = 0;
    stand(b, site);
    ticks(m, 79);
    assert.equal(a.hp, 0);
    assert.deepEqual(m.score, [0, 0]);
    advance(m);
    assert.ok(m.events.some((e) => e.type === 'defuse' && e.id === 'b'));
    assert.equal(m.zone.winner, 1);
    assert.equal(m.zone.reason, 'defused');
    assert.deepEqual(m.score, [0, 1]);
    assert.equal(m.zone.pause, 4);
    const frozen = b.z;
    applyInput(m, b, { seq: 1, z: 1, fire: true });
    ticks(m, 79);
    assert.equal(b.z, frozen);
    assert.equal(a.hp, 0);
    advance(m);
    assert.equal(m.zone.leg, 2);
    assert.equal(m.zone.attack, 1);
    assert.equal(a.hp, 100);
    assert.equal(b.hp, 100);
    assert.equal(m.zone.planted, -1);
    assert.equal(m.time, 90);
    assert.equal(m.round, 1);
  }
});
test('Sabotage fuse survives loss of all attackers and never resets by a late join', () => {
  const { m, a, b } = duel();
  stand(a, m.zone.sites[0]);
  ticks(m, 60);
  a.hp = 0;
  const late = addPlayer(m, 'reserve', 'Late', 'ARK', false, 0);
  assert.equal(late.hp, 0);
  ticks(m, 699);
  assert.equal(a.hp, 0);
  assert.equal(late.hp, 0);
  assert.equal(m.zone.pause, 0);
  assert.ok(b.hp);
  advance(m);
  assert.equal(m.zone.reason, 'detonated');
  assert.ok(m.events.some((e) => e.type === 'detonate'));
  assert.deepEqual(m.score, [1, 0]);
  ticks(m, 80);
  assert.equal(late.hp, 100);
  assert.equal(a.hp, 100);
});
test('Sabotage is single-life, resolves on elimination or timeout, and awards just one best-of-five result', () => {
  const { m, a, b } = duel();
  m.time = TICK;
  advance(m);
  assert.equal(m.zone.reason, 'timeout');
  assert.deepEqual(m.score, [0, 1]);
  ticks(m, 80);
  for (const eliminated of [1, 0, 1, 1]) {
    const dead = eliminated === 1 ? b : a;
    dead.hp = 0;
    advance(m);
    assert.equal(m.zone.reason, 'eliminated');
    if (m.finished) break;
    ticks(m, 80);
    assert.equal(m.finished, 0);
  }
  assert.equal(m.zone.leg, 5);
  assert.equal(m.round, 1);
  assert.deepEqual(m.score, [3, 2]);
  justStarted(m.finished, 8);
  assert.equal(m.events.at(-1).type, 'finish');
  ticks(m, 160);
  assert.equal(m.zone.leg, 1);
  assert.equal(m.round, 2);
  assert.equal(m.zone.attack, 0);
  assert.deepEqual(m.score, [0, 0]);
});
test('a replacement inherits an active bot life without replenishing health', () => {
  const m = createMatch('harbor', 'team', 5, 'sabotage');
  addPlayer(m, 'human', 'H');
  syncBots(m);
  m.locked = true;
  const bot = [...m.players.values()].find((p) => p.team === 1);
  bot.hp = 41;
  const joining = addPlayer(m, 'other', 'O');
  syncBots(m);
  assert.equal(joining.hp, 41);
  assert.equal(joining.x, bot.x);
  assert.equal(joining.z, bot.z);
  assert.equal(m.players.size, 6);
});
test('Frontline holds team ends across lives, shields expire early on trigger, first 40 wins', () => {
  for (const map of ['harbor', 'meridian', 'crossing']) {
    const { m, a, b } = duel(map, 'frontline');
    assert.equal(m.time, 300);
    assert.equal(a.protect, 4);
    assert.equal(a.z, 35);
    assert.equal(b.z, -35);
    Object.assign(a, { x: 0, z: 4 });
    Object.assign(b, { x: 0, z: -4, hp: 1, protect: 0 });
    shoot(m, a);
    assert.equal(a.protect, 0);
    assert.equal(m.score[0], 1);
    ticks(m, 60);
    assert.equal(b.z, -35);
    justStarted(b.protect, 4);
    Object.assign(b, { x: 0, z: -4, hp: 1, protect: 0 });
    m.score[0] = 39;
    shoot(m, a);
    assert.equal(m.score[0], 40);
    justStarted(m.finished, 8);
  }
});
test('rating bands and archetypes vary within a roster and rookie AI gives a new human grace', () => {
  for (const [difficulty, low, high] of [
    ['rookie', 9, 22],
    ['regular', 39, 58],
    ['veteran', 69, 86],
  ]) {
    const m = createMatch('harbor', 'offline', 5, 'engagement', difficulty);
    addPlayer(m, 'human', 'A');
    syncBots(m);
    const bots = snapshot(m).players.filter((p) => p.bot);
    assert.ok(bots.every((p) => p.skill >= low && p.skill <= high));
    assert.equal(new Set(bots.map((b) => b.archetype)).size, 4);
    assert.ok(new Set(bots.map((b) => b.skill)).size >= 4);
  }
  const m = createMatch('harbor', 'team', 0, 'engagement', 'rookie');
  const h = addPlayer(m, 'human', 'A'),
    bot = addPlayer(m, 'bot', 'B', 'VELA', true);
  for (let i = 0; i < 210; i++) {
    Object.assign(h, { x: 0, z: -4, protect: 0 });
    Object.assign(bot, { x: 0, z: 4, yaw: 0, vx: 0, vz: 0, protect: 0 });
    advance(m);
    assert.equal(bot.lastShot, -1000);
  }
  assert.equal(h.hp, 100);
});
test('a lone mission bot plants and an opposing bot moves to defuse a live device', () => {
  for (const map of ['harbor', 'meridian', 'crossing']) {
    const m = createMatch(map, 'offline', 0, 'sabotage', 'rookie');
    const human = addPlayer(m, 'h', 'H', 'VELA', false, 1);
    Object.assign(human, { x: 0, z: -38 });
    const bot = addPlayer(m, 'b', 'B', 'ARK', true, 0);
    for (let n = 0; n < 900 && m.zone.planted < 0; n++) advance(m);
    assert.ok(m.zone.planted >= 0, map);
    const defender = addPlayer(m, 'c', 'C', 'VELA', true, 1);
    Object.assign(defender, { hp: 100, reserve: false });
    bot.hp = 0;
    for (let n = 0; n < 700 && !m.zone.pause; n++) advance(m);
    assert.equal(m.zone.reason, 'defused', map);
  }
});
test('first aid is power-dependent, shared for 30 seconds and capped to health', () => {
  const m = createMatch('crossing'),
    a = addPlayer(m, 'a', 'A'),
    b = addPlayer(m, 'b', 'B');
  const station = AID[0];
  stand(a, station);
  stand(b, station);
  Object.assign(a, { hp: 30, regen: 999 });
  Object.assign(b, { hp: 70, regen: 999 });
  m.zone.powerOff = 1;
  advance(m);
  assert.equal(a.hp, 30);
  m.zone.powerOff = 0;
  advance(m);
  assert.equal(a.hp, 75);
  assert.equal(b.hp, 70);
  assert.equal(m.zone.aidMask, 1);
  assert.ok(m.events.some((e) => e.type === 'aid' && e.hp === 45));
  a.z += 4;
  ticks(m, 599);
  assert.equal(b.hp, 70);
  advance(m);
  assert.equal(b.hp, 100);
  assert.equal(m.events.find((e) => e.type === 'aid').hp, 30);
});
