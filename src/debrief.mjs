// A local receipt per authoritative round makes reconnects, refreshes and
// concurrent tabs idempotent. No claims about an account or verified rating.
const prefix = 'cow:match:';
const $ = (id) => document.getElementById(id);
const scoreboard = (p, rule) =>
  p.kills * 100 +
  (rule === 'confirmed' ? (p.confirms || 0) * 125 + (p.denies || 0) * 50 : Math.floor(p.held || 0) * 4);
export function standings(players, rule) {
  return players
    .map((p) => ({ ...p, points: scoreboard(p, rule) }))
    .sort(
      (a, b) => b.points - a.points || a.deaths - b.deaths || b.kills - a.kills || a.id.localeCompare(b.id),
    );
}
function progress() {
  const all = { matches: 0, xp: 0, wins: 0, kills: 0, mvp: 0 };
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(prefix)) continue;
      try {
        const entry = JSON.parse(localStorage.getItem(k));
        if (!Number.isFinite(entry.xp)) continue;
        for (const f of ['xp', 'wins', 'kills', 'mvp']) all[f] += Number(entry[f]) || 0;
        ++all.matches;
      } catch {}
    }
  } catch {}
  return all;
}
export function career() {
  const a = progress(),
    lvl = 1 + Math.floor(a.xp / 500);
  $('career').textContent = 'Lv ' + lvl;
  $('careerLevel').textContent = 'Level ' + lvl;
  $('careerXP').textContent = (a.xp % 500) + ' / 500 XP';
  $('levelBar').style.width = (a.xp % 500) / 5 + '%';
  for (const f of ['matches', 'wins', 'kills', 'mvp']) $('career-' + f).textContent = String(a[f]);
  return lvl;
}
function award(s, me, win, mvp, online, participated) {
  if (!online) return 'Practice · No career XP';
  if (!participated || !s.matchId) return 'Joined after the finish · No XP';
  const key = prefix + s.matchId + ':' + s.round;
  const xp = 50 + Number(win) * 50 + Number(mvp) * 25 + Math.floor(scoreboard(me, s.rule) / 10);
  try {
    const prior = localStorage.getItem(key);
    if (prior) return 'Local career · Round already counted';
    localStorage.setItem(key, JSON.stringify({ xp, wins: +win, mvp: +mvp, kills: me.kills }));
  } catch {
    return 'Local storage unavailable · XP not saved';
  }
  return '+' + xp + ' XP · Local level ' + career();
}
function cell(el, name, text) {
  const n = document.createElement(name);
  n.textContent = text;
  el.append(n);
}
export function debrief(s, me, online, participated) {
  const ranked = standings(s.players, s.rule),
    win = s.score[me.team] > s.score[1 - me.team];
  const list = $('leaders');
  list.replaceChildren();
  for (const [i, p] of ranked.slice(0, 3).entries()) {
    const row = document.createElement('div');
    row.dataset.team = String(p.team);
    cell(row, 'small', i ? '0' + (i + 1) : 'MVP');
    cell(row, 'b', p.name + (p.id === me.id ? ' · YOU' : p.bot ? ' · AI' : ''));
    cell(row, 'span', p.kills + ' K  /  ' + p.deaths + ' D');
    cell(row, 'strong', p.points + ' pts');
    list.append(row);
  }
  $('outcome').textContent = s.score[0] === s.score[1] ? 'Draw' : win ? 'Victory' : 'Round lost';
  $('award').textContent = award(s, me, win, ranked[0]?.id === me.id, online, participated);
  $('rank').textContent =
    'Rank ' +
    (ranked.findIndex((p) => p.id === me.id) + 1) +
    ' / ' +
    ranked.length +
    ' · ' +
    scoreboard(me, s.rule) +
    ' pts';
  $('formula').textContent =
    '100 per kill' +
    (s.rule === 'confirmed'
      ? ' · 125 per tag · 50 per denial'
      : ['control', 'crossing', 'patrol', 'district'].includes(s.rule)
        ? ' · 4 per second held'
        : '') +
    ' · Fewer deaths break ties';
}
