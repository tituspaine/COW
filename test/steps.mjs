// Tests describe durations in twentieths of a second, independent of the
// simulation rate. Each step runs the ticks inside it and keeps their events.
import { advance as tick, RATE } from '../src/sim.mjs';
export const TICK = 1 / 20;
export function advance(m) {
  const events = [];
  for (let i = 0; i < RATE / 20; i++) {
    tick(m);
    events.push(...m.events);
  }
  m.events = events;
}
// A countdown started inside a step has already run for part of it.
export function justStarted(value, full) {
  if (!(value <= full + 1e-9 && value > full - TICK)) throw Error(value + ' is not a fresh ' + full);
}
