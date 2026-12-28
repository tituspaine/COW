import test from 'node:test';
import assert from 'node:assert/strict';
import { advance, TICK } from './steps.mjs';
import { addPlayer, applyInput, createMatch, lineOfSight, matchMap, move, sanitizeInput, sightDistance, snapshot, WEAPONS } from '../src/sim.mjs';
import { BASEMENTS, BUILDINGS, LEVEL } from '../src/interiors.mjs';

function play(m, p, controls = {}) {
  applyInput(m, p, { ...controls, seq: p.seq + 1 });
  advance(m);
  return m.events;
}
function run(m, n) {
  while (n-- > 0) advance(m);
}
test('all 22 buildings have continuous two-way flights including both basement access routes', () => {
  assert.equal(BUILDINGS.length, 22);
  assert.equal(BASEMENTS.length, 2);
  const map = matchMap('crossing');
  for (const b of BUILDINGS) {
    for (const base of b.basement ? [-LEVEL, 0, LEVEL] : [0, LEVEL]) {
      for (const dir of [1, -1]) {
        for (const rate of [20, 60, 120]) {
          const p = { x: b.stairX, z: b.z + dir * 3.4, y: dir === 1 ? base : base + LEVEL, grounded: true };
          const input = sanitizeInput({ z: dir });
          for (let t = 0; t < 1.55 * rate; t++) {
            const before = p.y;
            move(p, input, map, 1 / rate);
            assert.ok(Math.abs(before - p.y) < 0.201);
            assert.equal(p.grounded, true);
          }
          assert.ok(Math.abs(p.y - (base + (dir > 0 ? LEVEL : 0))) < 1e-6);
          assert.ok((p.z - b.z) * dir < -3);
        }
      }
    }
  }
});
test('slab undersides, basement walls and room partitions occlude shots', () => {
  const map = matchMap('crossing');
  const b = BUILDINGS.find((b) => b.basement);
  const a = { x: b.x, z: b.z + 1, y: 0 };
  assert.equal(lineOfSight(a, { ...a, z: b.z - 1 }, map), true);
  assert.equal(lineOfSight(a, { ...a, z: b.z - 1, y: LEVEL }, map), false);
  assert.equal(lineOfSight({ ...a, x: b.x + 2 }, { x: b.x + 2, z: b.z - 1, y: 0 }, map), false);
  assert.equal(lineOfSight({ ...a, y: -LEVEL }, { x: b.x, z: b.z - 1, y: -LEVEL }, map), true);
  assert.equal(lineOfSight({ ...a, y: -LEVEL }, { x: b.x, z: b.z - 1, y: 0 }, map), false);
  const hit = {};
  assert.ok(sightDistance(a.x, 1.63, a.z, 0, 1, 1, map, 10, hit) < 1.5);
  assert.equal(hit.piece.kind, 'floor');
});
test('two rifle hits breach each locked door only for that match and round', () => {
  for (const b of BUILDINGS) {
    const m = createMatch('crossing'),
      p = addPlayer(m, 'p', 'Player');
    const s = Math.sign(b.z),
      yaw = s > 0 ? 0 : Math.PI;
    Object.assign(p, { x: b.x, z: b.z + s * (b.d / 2 + 1), cooldown: 0 });
    const door = b.pieces.find((q) => q.kind === 'door'),
      inside = { x: b.x, z: b.z };
    for (let j = 0; j < 10; j++) play(m, p, { z: 1, yaw });
    assert.ok(Math.abs(p.z - b.z) > b.d / 2);
    assert.equal(lineOfSight(p, inside, matchMap('crossing', m.zone)), false);
    const before = snapshot(m);
    const events = [];
    for (let n = 0; n < 4; n++) events.push(...play(m, p, { yaw, fire: true, aim: true, fireTap: n === 0 }));
    assert.equal(events.filter((e) => e.type === 'shot').length, 2);
    assert.equal(events.filter((e) => e.type === 'break').length, 1);
    assert.deepEqual(m.zone.broken, [door.breakId]);
    assert.deepEqual(before.zone.broken, []);
    assert.equal(lineOfSight(p, inside, matchMap('crossing', m.zone)), true);
    assert.equal(lineOfSight(p, inside, matchMap('crossing')), false);
    for (let n = 0; n < 12; n++) play(m, p, { yaw, z: 1 });
    assert.ok(Math.abs(p.z - b.z) < b.d / 2 - 1);
    m.finished = TICK;
    advance(m);
    assert.equal(snapshot(m).matchId, before.matchId);
    assert.equal(snapshot(m).players[0].grounded, true);
    assert.equal(m.round, 2);
    assert.deepEqual(m.zone.broken, []);
  }
});
test('intact glass allows sight but absorbs one shot before exposing the target', () => {
  const m = createMatch('crossing', 'offline'),
    a = addPlayer(m, 'a', 'A'),
    target = addPlayer(m, 'b', 'B');
  const b = BUILDINGS[0];
  Object.assign(a, { x: b.x + b.w / 2 + 1, z: b.z - 2.35, cooldown: 0 });
  Object.assign(target, { x: b.x, z: a.z, protect: 0 });
  assert.ok(lineOfSight(a, target, matchMap('crossing')));
  const damage = play(m, a, { yaw: Math.PI / 2, pitch: -0.05, fire: true, aim: true });
  assert.ok(damage.some((e) => e.type === 'break' && e.kind === 'glass'));
  assert.equal(target.hp, 100);
  for (let n = 0; n < 3; n++) play(m, a, { yaw: Math.PI / 2, pitch: -0.05, fire: true, aim: true });
  assert.equal(target.hp, 100 - WEAPONS.VELA.damage);
});
test('jumping from the street shatters the window and carries the player inside', () => {
  const m = createMatch('crossing'),
    p = addPlayer(m, 'a', 'A'),
    b = BUILDINGS[0];
  Object.assign(p, { x: b.x + b.w / 2 + 1, z: b.z - 2.35 });
  const events = [];
  for (let n = 0; n < 16; n++) events.push(...play(m, p, { x: -1, jump: n === 0 }));
  assert.ok(p.x - b.x < b.w / 2 - 1);
  assert.ok(p.grounded);
  assert.equal(events.filter((e) => e.type === 'break' && e.kind === 'glass').length, 1);
  assert.equal(snapshot(m).zone.broken.length, 1);
});
test('roof railings resist walking, allow jumping and cause fall damage once on landing', () => {
  const m = createMatch('crossing'),
    p = addPlayer(m, 'a', 'A'),
    b = BUILDINGS[0];
  const s = Math.sign(b.z);
  Object.assign(p, { x: b.x, z: b.z - s * (b.d / 2 - 1.2), y: 2 * LEVEL });
  for (let n = 0; n < 12; n++) play(m, p, { z: s });
  assert.equal(p.y, 2 * LEVEL);
  const events = [];
  for (let n = 0; n < 41; n++) events.push(...play(m, p, { z: s, jump: n === 0 }));
  assert.ok(Math.abs(p.z - b.z) > b.d / 2);
  assert.equal(p.y, 0);
  assert.equal(events.filter((e) => e.type === 'fall').length, 1);
  assert.ok(p.hp > 0 && p.hp < 100);
  assert.equal(p.hp, 100 - events.find((e) => e.type === 'fall').damage);
});
function duel(rule) {
  const m = createMatch('harbor', 'offline', 0, rule);
  const a = addPlayer(m, 'a', 'A', 'ARK'),
    b = addPlayer(m, 'b', 'B', 'ARK');
  Object.assign(a, { x: 0, z: 4, protect: 0, cooldown: 0 });
  Object.assign(b, { x: 0, z: -4, hp: 1, protect: 0 });
  return { m, a, b };
}
test('arsenal cycles the weapon and magazine on every elimination, resets next round', () => {
  const { m, a, b } = duel('arsenal');
  assert.equal(a.weapon, 'VELA');
  for (const weapon of ['ARK', 'TERN', 'WASP', 'MAKO', 'HERON', 'VELA', 'ARK']) {
    a.cooldown = 0;
    b.hp = 1;
    b.dead = 0;
    const events = play(m, a, { fire: true, aim: true, pitch: -0.05 });
    assert.equal(a.weapon, weapon);
    assert.equal(a.ammo, WEAPONS[weapon].mag);
    assert.ok(events.some((e) => e.type === 'progression' && e.weapon === weapon));
  }
  assert.deepEqual(m.score, [7, 0]);
  m.finished = TICK;
  advance(m);
  assert.equal(a.weapon, 'VELA');
});
test('confirmed requires a surviving collector, supports denials and expires uncollected tags', () => {
  for (const choice of ['collect', 'deny', 'expire']) {
    const { m, a, b } = duel('confirmed');
    play(m, a, { fire: true, aim: true });
    assert.deepEqual(m.score, [0, 0]);
    const tags = snapshot(m).drops;
    assert.equal(tags.length, 1);
    assert.equal(tags[0].team, b.team);
    if (choice === 'expire') {
      run(m, 501);
      assert.deepEqual(m.score, [0, 0]);
    } else {
      const collector = choice === 'deny' ? addPlayer(m, 'c', 'C', 'VELA', false, 1) : a;
      Object.assign(collector, { x: b.x, z: b.z });
      run(m, 5);
      assert.equal(collector.confirms, +(choice === 'collect'));
      assert.equal(collector.denies, +(choice === 'deny'));
      assert.equal(m.score[0], collector.confirms);
    }
    assert.equal(m.drops.length, 0);
  }
});
test('patrol scores one point per uncontested second, moves every 40 seconds and ends at 75', () => {
  const m = createMatch('meridian', 'offline', 0, 'patrol'),
    a = addPlayer(m, 'a', 'A');
  Object.assign(a, { x: 0, z: 0 });
  run(m, 800);
  assert.equal(m.zone.x, -20);
  assert.equal(m.score[0], 40);
  assert.equal(m.events[0].type, 'phase');
  a.x = -20;
  run(m, 700);
  assert.equal(m.score[0], 75);
  assert.ok(m.finished);
  const empty = createMatch('harbor', 'offline', 0, 'patrol');
  run(empty, 1600);
  assert.equal(empty.zone.x, 20);
  run(empty, 800);
  assert.equal(empty.zone.x, 0);
});
test('precision locks both squads to the TERN and ends at 25 with a single torso shot', () => {
  const { m, a, b } = duel('precision');
  b.hp = 100;
  m.score[0] = 24;
  assert.equal(a.weapon, 'TERN');
  assert.equal(b.weapon, 'TERN');
  play(m, a, { fire: true, aim: true });
  assert.equal(b.hp, 0);
  assert.equal(m.score[0], 25);
  assert.ok(m.finished);
});
test('one flanker investigates audible fire on every storey and returns to street level', () => {
  for (const b of BUILDINGS) {
    for (const floor of b.basement ? [-1, 0, 1, 2] : [0, 1, 2]) {
      const m = createMatch('crossing');
      const target = addPlayer(m, 'a', 'A'),
        bot = addPlayer(m, 'b', 'B', 'VELA', true, 1);
      Object.assign(target, { x: b.x + 2, z: b.z + 2, y: floor * LEVEL, lastShot: 0, protect: 0 });
      Object.assign(bot, { x: b.x, z: b.z - Math.sign(b.z) * (b.d / 2 + 3), protect: 0 });
      let reached = false,
        fired = false;
      for (let t = 0; t < 520; t++) {
        target.hp = 100;
        advance(m);
        if (Math.abs(bot.y - floor * LEVEL) < 0.01 && Math.abs(bot.z - b.z) < 3) reached = true;
        if (m.events.some((e) => e.type === 'shot' && e.id === bot.id)) fired = true;
        if (!bot.mind.raid) break;
      }
      assert.ok(reached && fired, 'failed to engage on floor ' + floor + ' of ' + b.id);
      assert.ok(!bot.mind.raid);
      assert.equal(bot.y, 0);
      assert.ok(Math.abs(bot.z - b.z) > b.d / 2);
    }
  }
});
test('pursuit aborts on disconnect and does not pull a second bot off the objective', () => {
  const m = createMatch('crossing'),
    b = BUILDINGS[0];
  const q = addPlayer(m, 'a', 'A'),
    bot = addPlayer(m, 'b', 'B', 'VELA', true, 1);
  const teammate = addPlayer(m, 'c', 'C', 'ARK', true, 1);
  Object.assign(q, { x: b.x, z: b.z + 2, y: 2 * LEVEL, lastShot: 0, protect: 0 });
  Object.assign(bot, { x: b.x, z: b.z + 8, protect: 0 });
  bot.mind.lane = 2;
  Object.assign(teammate, { x: b.x + 6, z: b.z + 9 });
  teammate.mind.lane = 0;
  let entered = false;
  for (let t = 0; t < 310; t++) {
    advance(m);
    assert.ok(!teammate.mind.raid);
    if (bot.y > 1) {
      entered = true;
      q.disconnected = true;
    }
    if (!bot.mind.raid) break;
  }
  assert.ok(entered);
  assert.ok(!bot.mind.raid);
  assert.equal(bot.y, 0);
  assert.ok(Math.abs(bot.z - b.z) > b.d / 2);
});
test('a quick first tap immediately after spawn fires once and removes protection', () => {
  const m = createMatch('crossing'),
    p = addPlayer(m, 'p', 'Player');
  applyInput(m, p, { seq: 1, fire: true, fireTap: true });
  applyInput(m, p, { seq: 2, fire: false });
  advance(m);
  assert.equal(p.protect, 0);
  assert.equal(m.events.filter((e) => e.type === 'shot').length, 1);
  run(m, 10);
  assert.equal(p.ammo, WEAPONS.VELA.mag - 1);
});
