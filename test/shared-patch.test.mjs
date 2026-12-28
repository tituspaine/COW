import test from 'node:test';
import assert from 'node:assert/strict';
import { sharedChanges } from '../src/shared-patch.mjs';

test('event changes are detected when consecutive batches have equal lengths', () => {
  const first = { tick: 1, players: [], events: [{ type: 'hit', id: 'a' }], score: 2 };
  const initial = sharedChanges(first);
  const second = { tick: 2, players: [], events: [{ type: 'hit', id: 'b' }], score: 2 };
  const next = sharedChanges(second, initial.shared);
  assert.deepEqual(next.changes.events, second.events);
  assert.equal(Object.hasOwn(next.changes, 'score'), false);
});

test('unchanged shared values are omitted and changed values are included', () => {
  const previous = sharedChanges({ tick: 1, players: [], phase: 'warmup', score: 0 });
  const next = sharedChanges({ tick: 2, players: [], phase: 'live', score: 0 }, previous.shared);
  assert.deepEqual(next.changes, { phase: 'live' });
});
