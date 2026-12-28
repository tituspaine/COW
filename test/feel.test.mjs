import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addPlayer, advanceFrame, applyInput, createMatch, NET, RATE, TICK, WEAPONS } from '../src/sim.mjs';
import { kickRecoil, restRecoil, settleRecoil } from '../src/recoil.mjs';
import { createTimeline } from '../src/timeline.mjs';
import { stick, tiltAxes } from '../src/extras.mjs';

test('aimed fire repeats one path that a steady hand can cancel', () => {
  const spray = (steady) => {
    const m = createMatch('harbor', 'offline', 0);
    const p = addPlayer(m, 'a', 'A');
    Object.assign(p, { x: 0, z: 35, protect: 0 });
    const shots = [];
    for (let i = 1; shots.length < 20 && i < 200; i++) {
      const pull = steady ? -(p.punchPitch || 0) : 0,
        turn = steady ? -(p.punchYaw || 0) : 0;
      applyInput(m, p, { seq: i, fire: true, aim: true, pitch: pull, yaw: turn });
      advanceFrame(m);
      shots.push(...m.events.filter((e) => e.type === 'shot').map((e) => [e.yaw, e.pitch]));
    }
    return shots;
  };
  const a = spray(false),
    b = spray(false),
    held = spray(true);
  // Two sprays agree to within the small aimed scatter.
  a.forEach((s, i) => assert.ok(Math.hypot(s[0] - b[i][0], s[1] - b[i][1]) < 0.002));
  assert.ok(Math.max(...a.map((s) => s[1])) > 0.04, 'the weapon climbs when nothing is done');
  assert.ok(Math.max(...held.map((s) => Math.abs(s[1]))) < 0.012);
  assert.ok(Math.max(...held.map((s) => Math.abs(s[0]))) < 0.008);
});
test('camera and server follow the same recoil at different frame rates', () => {
  const run = (hz) => {
    const p = {};
    restRecoil(p);
    let next = 0;
    for (let i = 0; i < hz; i++) {
      if (i / hz >= next - 1e-9 && next < 0.6) {
        kickRecoil(p, 'VELA');
        next += 0.1;
      }
      settleRecoil(p, 1 / hz, WEAPONS.VELA.delay);
    }
    return p.punchPitch;
  };
  assert.ok(Math.abs(run(60) - run(120)) < 2e-4);
});
test('timeline draws between snapshots, survives uneven delivery and never runs past its limit', () => {
  const line = createTimeline();
  const at = (tick) => ({ id: 'b', x: tick * TICK * 5, y: 0, z: 0, vx: 5, vz: 0, yaw: 0, pitch: 0, hp: 100, life: 1 });
  let now = 1000,
    previous = null,
    worst = 0;
  const step = 1000 / 60;
  const queue = [];
  for (let tick = 0; tick < RATE * 4; tick += NET * RATE)
    queue.push({ tick, at: 1000 + tick * TICK * 1000 + ((tick * 7) % 5) * 4 });
  for (let i = 0; i < 220; i++) {
    now += step;
    while (queue.length && queue[0].at <= now) {
      const { tick } = queue.shift();
      line.push(tick, [at(tick)], now);
    }
    const [p] = line.sample(now, step / 1000);
    if (p && i > 60 && previous !== null) worst = Math.max(worst, Math.abs(p.x - previous - (5 * step) / 1000));
    previous = p?.x ?? null;
    if (i > 60) assert.ok(Math.abs(p.x - line.view() * TICK * 5) < 1e-6, 'drawn position matches the claimed moment');
  }
  assert.ok(worst < 0.02, 'steady motion, worst step error ' + worst);
  const frozen = line.sample(now + 2000, step / 1000)[0].x;
  assert.ok(frozen - previous < 1);
});
test('a claimed view of the past is bounded by the measured connection', () => {
  const m = createMatch('harbor', 'team', 0);
  const a = addPlayer(m, 'a', 'A', 'VELA', false, 0),
    b = addPlayer(m, 'b', 'B', 'VELA', false, 1);
  const shoot = (view, rtt) => {
    Object.assign(a, { x: 0, z: 4, protect: 0, cooldown: 0, ammo: 30, rttMs: rtt });
    Object.assign(b, { x: 0, z: -4, yaw: 0, hp: 100, protect: 0 });
    restRecoil(a);
    for (let i = 0; i < 12; i++) advanceFrame(m);
    b.x = 6;
    for (let i = 0; i < 5; i++) advanceFrame(m);
    applyInput(m, a, { seq: a.seq + 1, fire: true, aim: true, pitch: -0.05, view: view(m.tick) });
    advanceFrame(m);
    const hit = m.events.find((e) => e.type === 'shot').hit;
    applyInput(m, a, { seq: a.seq + 1 });
    return hit;
  };
  assert.equal(shoot((t) => t - 11, 80), 'b');
  assert.equal(shoot((t) => t - 11, 5), null, 'a fast connection cannot claim an old view');
  assert.equal(shoot((t) => t - 40, 80), 'b');
  assert.equal(shoot((t) => t + 500, 80), null);
});
test('tilt turns the view the same way in both landscape grips', () => {
  // Held in landscape, turning the phone left spins it about its long-edge normal.
  assert.ok(tiltAxes({ alpha: 0, beta: 10, gamma: 0 }, 90).yaw > 0);
  assert.ok(tiltAxes({ alpha: 0, beta: -10, gamma: 0 }, 270).yaw > 0);
  assert.ok(tiltAxes({ alpha: 0, beta: 0, gamma: -10 }, 90).pitch > 0);
  assert.deepEqual(stick(0.05, 0.05), [0, 0]);
  assert.ok(Math.abs(stick(1, 0)[0] - 1) < 1e-9);
});
