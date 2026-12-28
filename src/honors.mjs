// Names a kill the way a player would tell it afterwards. Pure bookkeeping:
// no score, no unlock and nothing sent to the server.
const CHAIN = 4500;
const MULTI = ['', '', 'DOUBLE KILL', 'TRIPLE KILL', 'QUAD KILL', 'SQUAD WIPE'];
const STREAK = { 5: 'ON A TEAR · 5', 8: 'UNSTOPPABLE · 8', 12: 'LEGEND · 12' };
export function createHonors() {
  let chain = 0,
    last = -Infinity,
    streak = 0,
    opened = false,
    nemesis = null;
  return {
    // Every kill in the match passes through. Returns names for mine only.
    note(e, id, now, distance = 0) {
      const first = !opened;
      opened = true;
      if (e.target === id) {
        streak = chain = 0;
        nemesis = e.id === id ? null : e.id;
        return [];
      }
      if (e.id !== id) return [];
      chain = now - last < CHAIN ? chain + 1 : 1;
      last = now;
      streak++;
      const out = [];
      if (chain > 1) out.push(MULTI[Math.min(chain, 5)]);
      if (STREAK[streak]) out.push(STREAK[streak]);
      if (first) out.push('FIRST BLOOD');
      if (nemesis && e.target === nemesis) {
        out.push('PAYBACK');
        nemesis = null;
      }
      if (e.weapon === 'MELEE') out.push('UP CLOSE');
      else if (distance >= 35) out.push('LONG SHOT · ' + Math.round(distance) + ' M');
      return out.slice(0, 2);
    },
    reset() {
      chain = streak = 0;
      last = -Infinity;
      opened = false;
      nemesis = null;
    },
  };
}
