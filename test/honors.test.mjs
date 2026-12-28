import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHonors } from '../src/honors.mjs';
const kill = (id, target, weapon = 'VELA') => ({ id, target, weapon });
test('kills are named by chain, streak, distance, blade and payback', () => {
  const h = createHonors();
  assert.deepEqual(h.note(kill('x', 'y'), 'me', 0), []);
  assert.deepEqual(h.note(kill('me', 'a'), 'me', 1000), []);
  assert.deepEqual(h.note(kill('me', 'b'), 'me', 3000), ['DOUBLE KILL']);
  assert.deepEqual(h.note(kill('me', 'c'), 'me', 5000, 41.6), ['TRIPLE KILL', 'LONG SHOT · 42 M']);
  assert.deepEqual(h.note(kill('me', 'd', 'MELEE'), 'me', 20000), ['UP CLOSE']);
  assert.deepEqual(h.note(kill('me', 'e'), 'me', 40000), ['ON A TEAR · 5']);
  h.note(kill('z', 'me'), 'me', 50000);
  assert.deepEqual(h.note(kill('me', 'z'), 'me', 60000), ['PAYBACK']);
  h.reset();
  assert.deepEqual(h.note(kill('me', 'q'), 'me', 0), ['FIRST BLOOD']);
});
