import test from 'node:test';
import assert from 'node:assert/strict';
import { matchClock } from '../src/clock.mjs';
test('late callbacks preserve the game clock and cannot replay a long stall', () => {
  let count = 0;
  const pulse = matchClock(0, 50, () => count++);
  for (const at of [49, 100, 211, 255, 313, 319, 402, 500]) pulse(at);
  assert.equal(count, 10);
  pulse(2500);
  assert.equal(count, 13);
  pulse(2510);
  assert.equal(count, 13);
  pulse(2550);
  assert.equal(count, 14);
});
