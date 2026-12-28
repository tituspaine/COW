import { createMatch, addPlayer, syncBots, advanceFrame, applyInput, snapshot, NET, RANGE } from './sim.mjs';
let match = null,
  timer = null,
  paused = false,
  last = 0,
  acc = 0;
const id = 'local';
function step() {
  const now = performance.now(),
    dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  if (paused || !match) return;
  acc += dt;
  while (acc >= NET) {
    acc -= NET;
    advanceFrame(match);
    self.postMessage(snapshot(match));
  }
}
self.onmessage = ({ data: m }) => {
  if (m.type === 'start') {
    clearInterval(timer);
    match = createMatch(
      m.map,
      m.solo === true || m.rule === 'range' ? 'solo' : 'offline',
      m.rule === 'range' ? RANGE.targets.length : m.stress && m.rule === 'district' ? 23 : 5,
      m.rule,
      m.difficulty,
    );
    addPlayer(match, id, m.name, m.weapon, false, undefined, m.builds, m.gear);
    syncBots(match);
    paused = false;
    last = performance.now();
    acc = 0;
    self.postMessage(snapshot(match));
    timer = setInterval(step, NET * 1000);
  } else if (m.type === 'input' && match) {
    applyInput(match, match.players.get(id), m);
  } else if (m.type === 'pause') {
    paused = m.value === true;
    last = performance.now();
    acc = 0;
    if (paused && match) {
      const p = match.players.get(id);
      p.intent = null;
      p.lastInput = -100;
    }
  } else if (m.type === 'stop') {
    clearInterval(timer);
    match = null;
  }
};
