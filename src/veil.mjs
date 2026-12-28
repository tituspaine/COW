// Decides which opponents a team may know about. A living opponent is sent
// only while someone on the team could plausibly see or hear them. Everyone
// else keeps their score line but loses position, aim, health and ammunition,
// so a modified client has nothing to draw through a wall.
import { lineOfSight } from './sim.mjs';
const NEAR = 21,
  LINGER = 0.55;
const PUBLIC = ['id', 'name', 'kills', 'deaths', 'confirms', 'denies', 'held', 'team', 'bot', 'skill', 'archetype', 'life', 'squad', 'disconnected', 'level'];
export function createVeil() {
  const seen = [new Map(), new Map()];
  function exposed(p, watchers, map) {
    // Lead both sides a little, so nobody pops in at a corner.
    const aim = { ...p, x: p.x + (p.vx || 0) * 0.2, z: p.z + (p.vz || 0) * 0.2 };
    for (const w of watchers) {
      const dx = p.x - w.x,
        dz = p.z - w.z,
        d = Math.hypot(dx, dz);
      if (d < NEAR) return true;
      const side = 1.15 / d,
        lead = { ...w, x: w.x + (w.vx || 0) * 0.2, z: w.z + (w.vz || 0) * 0.2 };
      if (lineOfSight(w, p, map) || lineOfSight(lead, aim, map)) return true;
      if (lineOfSight({ ...w, x: w.x - dz * side, z: w.z + dx * side }, aim, map)) return true;
      if (lineOfSight({ ...w, x: w.x + dz * side, z: w.z - dx * side }, aim, map)) return true;
    }
    return false;
  }
  return {
    // viewers: ids of connected people on this team. Their team's living
    // members all count, because a fallen player watches a squadmate.
    view(state, team, now, map, check = true) {
      const watchers = state.players.filter((p) => p.team === team && p.hp > 0 && !p.disconnected);
      const players = state.players.map((p) => {
        if (p.team === team || p.hp <= 0 || state.finished) {
          seen[team].set(p.id, { until: now + LINGER, last: p });
          return { ...p, hidden: false };
        }
        const memory = seen[team].get(p.id) || { until: 0, last: null };
        seen[team].set(p.id, memory);
        if (p.firing > 0) memory.until = now + LINGER;
        else if (memory.until < now + LINGER - 0.1 && check && exposed(p, watchers, map)) memory.until = now + LINGER;
        if (memory.until > now) {
          memory.last = p;
          return { ...p, hidden: false };
        }
        const base = memory.last || { ...p, x: 0, y: -40, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, hp: 100, ammo: 0 };
        const masked = { ...base, hidden: true };
        for (const key of PUBLIC) if (key in p) masked[key] = p[key];
        if (masked.hp <= 0) masked.hp = 100;
        return masked;
      });
      if (seen[team].size > state.players.length + 8) {
        const ids = new Set(state.players.map((p) => p.id));
        for (const id of seen[team].keys()) if (!ids.has(id)) seen[team].delete(id);
      }
      return { ...state, players };
    },
  };
}
