import test from 'node:test';
import assert from 'node:assert/strict';
import data from '../src/capture-data.mjs';
import { cadence, samplePose } from '../src/motion.mjs';
test('each CMU track supplies two independent legs and a finite, reachable pelvis', () => {
  assert.equal(Object.keys(data).length, 6);
  for (const clip of Object.values(data)) {
    assert.equal(clip.length, 32 * 15);
    assert.ok(clip.every(Number.isFinite));
    for (let k = 0; k < clip.length; k += 15) {
      assert.ok(Math.abs(clip[k + 1]) < 120);
      assert.ok(clip[k + 8] < 600 && clip[k + 12] < 600);
    }
  }
});
test('turns, crouch blends, landings and repeated loop seams preserve pose continuity', () => {
  const out = new Float32Array(15),
    last = new Float32Array(15);
  for (let i = 0; i < 5000; i++) {
    samplePose(
      out,
      i / 360,
      3 + 3 * Math.sin(i / 270),
      Math.cos(i / 170),
      0.5 + 0.5 * Math.sin(i / 180),
      0.5 + 0.5 * Math.cos(i / 236),
      4 * Math.cos(i / 109),
    );
    for (let j = 0; j < 15; j++) {
      assert.ok(Number.isFinite(out[j]));
      if (i) assert.ok(Math.abs(last[j] - out[j]) < 0.09);
    }
    last.set(out);
  }
  assert.equal(cadence(0), 0);
  assert.ok(cadence(1.45) < cadence(4.55) && cadence(4.55) < cadence(6.65));
});
test('sprint has a high heel recovery, reverse gait plants behind the pelvis', () => {
  const buf = new Float32Array(15);
  const pose = (phase, speed, dir) => samplePose(buf, phase, speed, dir, 0);
  assert.ok(pose(0.01, 6.65, 1)[9] > 0.1);
  assert.ok(pose(0.01, 3, -1)[9] < -0.1);
  let lift = 0;
  for (let i = 0; i < 32; i++) lift = Math.max(lift, pose(i / 32, 6.65, 1)[8]);
  assert.ok(lift > 0.26);
});
