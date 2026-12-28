import test from 'node:test';
import assert from 'node:assert/strict';
import { TICK, advance } from './steps.mjs';
import { MAPS, CROSSING, WEAPONS, matchMap, blocked, routeTo, lineOfSight, createMatch, addPlayer, applyInput, snapshot, move, sanitizeInput } from '../src/sim.mjs';
import { traceBody } from '../src/hitbox.mjs';

function ticks(m, n) {
  for (let i = 0; i < n; i++) advance(m);
}
function player(m, id = 'self', weapon = 'VELA', x = 0, z = 4) {
  const p = addPlayer(m, id, id, weapon);
  Object.assign(p, { cooldown: 0, protect: 0, x, z });
  return p;
}

test('five minutes, three weighted stages, lasting wins, round restart', () => {
  const m = createMatch('crossing', 'team', 0);
  const a = player(m, 'a', 'VELA', -29, 0),
    b = player(m, 'b', 'VELA', 0, 0);
  assert.equal(m.rule, 'crossing');
  assert.equal(m.time, 300);
  const initial = snapshot(m);
  ticks(m, 2000);
  assert.deepEqual(m.score, [100, 0]);
  assert.equal(m.zone.phase, 1);
  assert.equal(m.events.at(-1).type, 'phase');
  assert.deepEqual(m.zone.wins, [0]);
  assert.equal(m.zone.remaining, 100);
  assert.equal(m.zone.x, 0);
  assert.deepEqual(initial.zone.wins, []);
  ticks(m, 2000);
  assert.deepEqual(m.score, [100, 150]);
  assert.equal(m.events.at(-1).winner, 1);
  assert.equal(m.zone.x, 31);
  a.x = 31;
  ticks(m, 2000);
  assert.equal(m.time, 0);
  assert.deepEqual(m.score, [300, 150]);
  assert.deepEqual(m.zone.wins, [0, 1, 0]);
  assert.equal(m.finished, 8);
  assert.deepEqual(m.events.at(-1), { type: 'finish', winner: 0 });
  assert.equal(snapshot(m).players.find((p) => p.id === a.id).held, 200);
  ticks(m, 160);
  assert.equal(m.zone.phase, 0);
  assert.equal(m.time, 300);
  assert.deepEqual(m.zone.wins, []);
  assert.deepEqual(m.zone.shutters, [145, 145]);
  assert.equal(a.held, 0);
  assert.equal(b.held, 0);
});

test('stage advantage reduces redeployment by 400 ms for its winning side only', () => {
  const m = createMatch('crossing', 'offline', 0);
  const a = player(m, 'a', 'VELA', -29, 0),
    b = player(m, 'b', 'VELA', 0, 0);
  ticks(m, 2000);
  Object.assign(a, { x: 0, z: -3, hp: 1 });
  Object.assign(b, { x: 0, z: 3, hp: 1 });
  applyInput(m, a, { seq: 1, fire: true, yaw: Math.PI });
  applyInput(m, b, { seq: 1, fire: true, yaw: 0 });
  advance(m);
  assert.ok(Math.abs(b.dead - a.dead - 0.4) < 1e-9);
  assert.ok(b.dead > 2.9 && b.dead <= 3);
});

test('both shutters block movement and visibility until breached, isolated by room and round', () => {
  const m = createMatch('crossing', 'offline', 0),
    other = createMatch('crossing', 'team', 0);
  const p = player(m);
  let seq = 0;
  for (let index = 0; index < 2; index++) {
    const sign = index ? 1 : -1;
    const dest = { x: sign * 15, z: 0 },
      base = matchMap('crossing', m.zone);
    assert.ok(blocked(sign * 10, 0, base));
    assert.ok(!lineOfSight(p, dest, base));
    assert.ok(routeTo(p, dest, base).length > 1);
    Object.assign(p, { x: 0, z: 0, cooldown: 0 });
    let hits = 0,
      breach;
    for (let i = 0; i < 24 && !breach; i++) {
      applyInput(m, p, { seq: ++seq, fire: true, yaw: (-sign * Math.PI) / 2, aim: true });
      advance(m);
      hits += m.events.filter((e) => e.surface === 'shutter' && e.shutter === index).length;
      breach = m.events.find((e) => e.type === 'breach');
    }
    assert.equal(hits, 5);
    assert.equal(breach.index, index);
    assert.equal(breach.id, p.id);
    const opened = matchMap('crossing', snapshot(m).zone);
    assert.ok(!blocked(sign * 10, 0, opened));
    assert.ok(lineOfSight(p, dest, opened));
    assert.equal(routeTo(p, dest, opened).length, 1);
    assert.ok(blocked(sign * 10, 0, matchMap('crossing', other.zone)));
    assert.ok(blocked(sign * 10, 0, MAPS.crossing));
  }
  m.finished = TICK;
  advance(m);
  assert.ok(blocked(10, 0, matchMap('crossing', m.zone)));
});

test('no shortcut for a late arrival, partial seconds retained across contests', () => {
  for (const map of ['harbor', 'crossing']) {
    const m = createMatch(map, 'offline', 0, 'control');
    const x = m.zone.x || 0;
    const a = player(m, 'a', 'ARK', x, 0),
      b = player(m, 'b', 'VELA', x, 9);
    ticks(m, 19);
    a.z = 9;
    advance(m);
    assert.deepEqual(m.score, [0, 0]);
    b.z = 0;
    advance(m);
    assert.deepEqual(m.score, [0, 0]);
    a.z = 0;
    ticks(m, 20);
    assert.ok(m.zone.contested);
    assert.deepEqual(m.score, [0, 0]);
    b.disconnected = true;
    advance(m);
    assert.deepEqual(m.score, [1, 0]);
  }
});

test('every tap phase across all weapons fires twice, never repeats a stale trigger', () => {
  for (const [weapon, w] of Object.entries(WEAPONS))
    for (let phase = 1; phase <= 50; phase++) {
      const m = createMatch();
      const p = player(m, 'a', weapon);
      const second = Math.ceil((phase + w.delay * 1000) / 50),
        fired = [];
      for (let seq = 1; seq <= 30; seq++) {
        const tap = seq === 1 || seq === second;
        applyInput(m, p, { seq, fire: tap, fireTap: tap });
        advance(m);
        fired.push(...m.events.filter((e) => e.type === 'shot').map((e) => e.seq));
      }
      assert.deepEqual(fired, [1, second], weapon + ' phase ' + phase);
      const other = createMatch();
      const q = player(other, 'b', weapon);
      applyInput(other, q, { seq: 1, fire: true });
      ticks(other, 24);
      assert.equal(q.ammo, w.mag - 1);
    }
});

test('a shot scores the body part it is drawn on, standing and crouched', () => {
  for (const crouch of [false, true]) {
    const target = { x: 0, y: 0, z: -4, yaw: 0, pitch: 0, crouch };
    const at = (height, x = 0) => {
      const slope = (height - 1.63) / 8;
      return traceBody(x, 1.63, 4, 0, slope, -1, target, 40)?.part ?? null;
    };
    const drop = crouch ? 0.36 : 0;
    assert.equal(at(1.65 - drop), 'head');
    assert.equal(at(1.95 - drop), null);
    assert.equal(at(1.24 - drop, -0.1), 'chest');
    assert.equal(at(crouch ? 0.25 : 0.55, 0.12), 'leg');
    assert.equal(at(0.35, 0.45), null);
    assert.equal(at(1.65 - drop, 0.3), null);
  }
});

test('jump breaks a latched crouch and slide at every tested rendering cadence', () => {
  for (const hz of [20, 60, 120]) {
    const p = { x: 0, z: 0 };
    const map = { blocks: [] };
    for (let n = 0; n < hz / 2; n++) move(p, sanitizeInput({ sprint: true, z: 1 }), map, 1 / hz);
    move(p, sanitizeInput({ crouch: true, z: 1 }), map, 1 / hz);
    assert.ok(p.slide > 0);
    move(p, sanitizeInput({ crouch: true, jump: true, z: 1 }), map, 1 / hz);
    assert.equal(p.slide, 0);
    assert.equal(p.crouch, false);
    assert.ok(p.y > 0);
  }
});

test('both sides can reach all objectives with shutters closed or either shutter breached', () => {
  for (const shutters of [
    [145, 145],
    [0, 145],
    [145, 0],
    [0, 0],
  ]) {
    const map = matchMap('crossing', { shutters });
    for (const side of [-1, 1])
      for (const zone of CROSSING) {
        const route = routeTo({ x: -2, z: side * 34 }, zone, map);
        assert.ok(route.length);
        assert.equal(route.at(-1), zone);
      }
  }
});
