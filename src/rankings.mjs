import { rankToken } from './voice.mjs';
function node(tag, text, style) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (style) el.className = style;
  return el;
}
export function createRankings(trigger) {
  const panel = node('dialog');
  panel.id = 'rankings';
  panel.setAttribute('aria-label', 'Online standings');
  const header = node('header'),
    title = node('div'),
    body = node('section');
  const retry = node('button', 'Refresh'),
    close = node('button', 'Close');
  title.append(node('small', 'PUBLIC MATCHES'), node('strong', 'STANDINGS'));
  header.append(title, retry, close);
  const mine = node('div', null, 'rank-career'),
    rules = node('details');
  rules.append(
    node('summary', 'How standings work'),
    node(
      'p',
      'Finish a public round with at least 20 seconds of active play against a human opponent. You must eliminate another active player or be eliminated by one. Private codes, offline play and AI eliminations never count.',
    ),
    node(
      'p',
      'Ranked by total player eliminations. Ties favor more wins, then fewer rounds. Your public tag belongs to this browser. Clearing site data starts a new record. Your callsign stays off the standings.',
    ),
  );
  const list = node('div', null, 'rank-list');
  body.append(mine, rules, list);
  panel.append(header, body);
  document.body.append(panel);
  let controller;
  function draw({ board, career, tag }) {
    mine.replaceChildren();
    const summary = node('div');
    summary.append(
      node('small', tag ? 'YOUR TAG · #' + tag : 'DEVICE STORAGE OFF'),
      node('strong', career ? 'Rank ' + career.position : tag ? 'Unranked' : 'Guest'),
    );
    mine.append(summary);
    if (career) {
      const stats = node('div', null, 'rank-stats');
      for (const [label, n] of [
        ['Player KOs', career.kills],
        ['Wins', career.wins],
        ['Rounds', career.games],
        ['Best KOs', career.best],
      ]) {
        const metric = node('span');
        metric.append(node('small', label), node('b', n));
        stats.append(metric);
      }
      mine.append(stats);
    } else
      mine.append(
        node(
          'span',
          tag
            ? 'Finish a qualifying public round to enter the standings.'
            : 'Allow site storage to keep an online record.',
        ),
      );
    list.replaceChildren();
    if (!board.length) {
      list.append(node('p', 'No qualifying rounds yet. Join a public match to play for the first spot.'));
      return;
    }
    const table = node('table'),
      line = node('tr');
    table.append(node('caption', 'Top 25 · All public modes'));
    for (const label of ['Rank', 'Operator', 'KOs', 'Wins', 'Rounds']) line.append(node('th', label));
    table.createTHead().append(line);
    const rows = table.createTBody();
    for (const row of board) {
      const r = node('tr');
      if (row.self) r.className = 'rank-self';
      for (const value of [
        row.position,
        (row.self ? 'You · ' : '') + '#' + row.tag,
        row.kills,
        row.wins,
        row.games,
      ])
        r.append(node('td', value));
      rows.append(r);
    }
    list.append(table);
  }
  async function refresh() {
    controller?.abort();
    const action = (controller = new AbortController());
    const alarm = setTimeout(() => action.abort(), 7000);
    retry.disabled = true;
    mine.textContent = 'Loading online standings…';
    list.replaceChildren();
    try {
      const response = await fetch('/api/standings', {
        method: 'POST',
        headers: { 'x-cow-device': rankToken() },
        cache: 'no-store',
        signal: action.signal,
      });
      if (!response.ok) throw Error();
      const result = await response.json();
      if (controller === action) draw(result);
    } catch {
      if (controller === action)
        mine.textContent = 'Standings unavailable. Check your connection and tap Refresh.';
    } finally {
      clearTimeout(alarm);
      if (controller === action) retry.disabled = false;
    }
  }
  trigger.onclick = () => {
    if (panel.open) return;
    panel.showModal();
    body.scrollTop = 0;
    refresh();
  };
  close.onclick = () => panel.close();
  panel.onclose = () => {
    controller?.abort();
    controller = null;
  };
  retry.onclick = refresh;
  return { refresh };
}
