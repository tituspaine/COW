import { NET, RATE, TICK, angle } from './sim.mjs';
// Other players are drawn a moment in the past, between two real snapshots.
// The same moment is sent with every input, so the server judges a shot
// against what this screen was showing.
const KEEP = 14,
  COAST = 0.08;
const span = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export function createTimeline() {
  let frames = [],
    clock = null,
    jitter = 0,
    delay = NET * 2,
    view = 0;
  function reset() {
    frames = [];
    clock = null;
    jitter = 0;
    delay = NET * 2;
    view = 0;
  }
  function push(tick, players, now) {
    const offset = tick * TICK - now / 1000;
    if (clock === null || Math.abs(offset - clock) > 0.4) {
      reset();
      clock = offset;
    } else {
      // The quickest packets describe the server clock best.
      jitter += (Math.abs(offset - clock) - jitter) * 0.08;
      clock += (offset - clock) * (offset > clock ? 0.18 : 0.02);
    }
    frames.push({ time: tick * TICK, players: new Map(players.map((p) => [p.id, p])) });
    if (frames.length > KEEP) frames.shift();
  }
  function sample(now, dt) {
    if (!frames.length) return [];
    const wanted = Math.min(0.15, Math.max(NET * 1.5, NET * 1.5 + jitter * 2.5));
    delay += (wanted - delay) * Math.min(1, dt * 1.5);
    const time = now / 1000 + clock - delay;
    view = Math.max(0, time * RATE);
    const last = frames[frames.length - 1];
    let i = frames.length - 1;
    while (i > 0 && frames[i].time > time) i--;
    const from = frames[i],
      to = frames[i + 1];
    const out = [];
    for (const latest of last.players.values()) {
      // The server withholds opponents nobody on this side can see.
      if (latest.hidden) continue;
      const a = from.players.get(latest.id),
        b = to?.players.get(latest.id);
      if (!a || a.hidden || b?.hidden) {
        out.push(b && !b.hidden ? b : latest);
        continue;
      }
      if (!b) {
        const ahead = a.hp > 0 && !a.disconnected ? Math.min(COAST, Math.max(0, time - from.time)) : 0;
        out.push({ ...a, x: a.x + (a.vx || 0) * ahead, z: a.z + (a.vz || 0) * ahead });
        continue;
      }
      if (a.life !== b.life || span(a, b) > 3) {
        out.push(b);
        continue;
      }
      const t = Math.min(1, Math.max(0, (time - from.time) / (to.time - from.time)));
      out.push({
        ...(t < 0.5 ? a : b),
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
        vx: a.vx + (b.vx - a.vx) * t,
        vz: a.vz + (b.vz - a.vz) * t,
        yaw: a.yaw + angle(b.yaw - a.yaw) * t,
        pitch: a.pitch + (b.pitch - a.pitch) * t,
      });
    }
    return out;
  }
  return { reset, push, sample, view: () => view };
}
