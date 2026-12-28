import test from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from '../src/device.mjs';
test('the frame report compares equal time periods and includes stalls', () => {
  const frames = [...Array(600).fill(1000 / 60), ...Array(300).fill(1000 / 30)];
  const r = summarize(frames, []);
  assert.equal(r.fps, 45);
  assert.equal(r.first, 60);
  assert.equal(r.last, 30);
  assert.equal(r.input, null);
  assert.equal(r.p95, 33);
  const stall = summarize([16, 17, 340, 16], [5, 8, 33]);
  assert.equal(stall.long, 1);
  assert.equal(stall.input, 33);
  assert.equal(stall.p95, 340);
});
