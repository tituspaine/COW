import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVeil } from '../src/veil.mjs';
import { createMatch, addPlayer, snapshot, matchMap, lineOfSight, syncBots, advanceFrame, TICK } from '../src/sim.mjs';
import { createTimeline } from '../src/timeline.mjs';
const map = matchMap('harbor');
function pair(ax, az, bx, bz) {
  const m = createMatch('harbor', 'offline', 0, 'engagement');
  const a = addPlayer(m, 'a', 'A', 'VELA', false, 0),
    b = addPlayer(m, 'b', 'B', 'ARK', false, 1);
  Object.assign(a, { x: ax, y: 0, z: az, protect: 0 });
  Object.assign(b, { x: bx, y: 0, z: bz, protect: 0 });
  return { m, a, b };
}
// Two far points with buildings between them.
function blocked() {
  for (let x = -30; x <= 30; x += 3)
    for (let u = -30; u <= 30; u += 3) {
      const { m, a, b } = pair(x, 38, u, -38),
        v = createVeil().view(snapshot(m), 0, 1, map);
      if (v.players[1].hidden) return { m, a, b };
    }
  throw Error('no blocked pair');
}
test('an opponent behind buildings is sent without position, aim, health or ammunition', () => {
  const { m, b } = blocked();
  Object.assign(b, { yaw: 1.234, hp: 41, ammo: 7, kills: 3 });
  const veil = createVeil(),
    p = veil.view(snapshot(m), 0, 1, map).players[1];
  assert.equal(p.hidden, true);
  assert.equal(p.kills, 3);
  for (const [key, secret] of [['x', b.x], ['z', b.z], ['yaw', 1.234], ['hp', 41], ['ammo', 7]]) assert.notEqual(p[key], secret, key);
  const own = veil.view(snapshot(m), 1, 1, map).players[1];
  assert.equal(own.x, b.x);
  assert.equal(own.hidden, false);
});
test('sight, closeness, gunfire and death each reveal an opponent, and memory freezes the last place', () => {
  const { m, a, b } = blocked(),
    veil = createVeil(),
    see = (t) => veil.view(snapshot(m), 0, t, map).players[1];
  assert.equal(see(1).hidden, true);
  b.firing = 0.1;
  assert.equal(see(2).x, b.x);
  b.firing = 0;
  const left = b.x;
  b.x += 1;
  assert.equal(see(2.2).hidden, false, 'lingers briefly');
  const gone = see(3.5);
  assert.equal(gone.hidden, true);
  assert.notEqual(gone.x, b.x + 5);
  b.x = left + 4;
  assert.notEqual(see(3.6).x, b.x, 'movement out of sight is not sent');
  b.hp = 0;
  assert.equal(see(4).hidden, false);
  b.hp = 100;
  Object.assign(b, { x: a.x + 3, z: a.z - 3 });
  assert.equal(see(9).hidden, false);
});
test('nobody a player can actually see is ever withheld during a full match', () => {
  const m = createMatch('harbor', 'offline', 11, 'engagement');
  addPlayer(m, 'me', 'Me', 'VELA', false, 0);
  syncBots(m);
  const veil = createVeil();
  let checked = 0,
    hidden = 0,
    missed = 0;
  for (let i = 0; i < 1500; i++) {
    advanceFrame(m);
    const s = snapshot(m),
      v = veil.view(s, 0, s.tick * TICK, map, i % 3 === 0);
    s.players.forEach((p, k) => {
      if (p.team === 0 || p.hp <= 0) return;
      checked++;
      if (v.players[k].hidden) hidden++;
      if (v.players[k].hidden && s.players.some((w) => w.team === 0 && w.hp > 0 && lineOfSight(w, p, map))) missed++;
    });
  }
  console.log('hidden', ((100 * hidden) / checked).toFixed(1) + '%', 'late', ((100 * missed) / checked).toFixed(2) + '%');
  assert.ok(missed / checked < 0.004);
  assert.ok(hidden / checked > 0.05);
});
test('hidden opponents are not drawn and return without sliding', () => {
  const t = createTimeline(),
    base = { id: 'b', hp: 100, life: 1, y: 0, vx: 0, vz: 0, yaw: 0, pitch: 0 };
  let now = 0;
  const push = (tick, x, hidden) => t.push(tick, [{ ...base, x, z: 0, hidden }], (now = (tick / 60) * 1000));
  for (let i = 0; i < 6; i++) push(i * 2, 1, true);
  assert.equal(t.sample(now, 0.03).length, 0);
  push(12, 2, false);
  assert.equal(t.sample(now, 0.03)[0].x, 2);
});
