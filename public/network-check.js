const status = document.getElementById('status'),
  lines = [];
const say = (t) => {
  lines.push(t);
  status.textContent = lines.join('\n');
};
const base = location.origin.replace(/^http/, 'ws');
function lounge(name) {
  return new Promise((ok, no) => {
    const ws = new WebSocket(base + '/api/lounge'),
      log = [];
    const timer = setTimeout(() => no(Error('no answer in 8 s')), 8000);
    ws.onopen = () => ws.send(JSON.stringify({ type: 'hi', name, credential: crypto.randomUUID() }));
    ws.onerror = () => no(Error('connection refused'));
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      log.push(m);
      if (m.type === 'hi') {
        clearTimeout(timer);
        ok({ id: m.id, ws, log, send: (x) => ws.send(JSON.stringify(x)) });
      }
    };
  });
}
const until = async (test, what) => {
  const end = performance.now() + 6000;
  while (!test()) {
    if (performance.now() > end) throw Error(what + ' did not arrive');
    await new Promise((r) => setTimeout(r, 25));
  }
};
async function lobby() {
  const t = performance.now(),
    a = await lounge('Check A'),
    b = await lounge('Check B');
  say('Lobby: connected in ' + Math.round(performance.now() - t) + ' ms');
  a.send({ type: 'dm', to: b.id, text: 'check' });
  await until(() => b.log.some((m) => m.type === 'dm'), 'Private message');
  a.send({ type: 'invite', to: b.id, room: 'CHECK1', map: 'crossing', rule: 'district' });
  await until(() => b.log.some((m) => m.type === 'invite'), 'Invite');
  say('Private message and invite: delivered');
  a.ws.close();
  b.ws.close();
}
function match() {
  return new Promise((ok, no) => {
    const room = Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[n % 24]).join('');
    const ws = new WebSocket(base + '/api/match?map=crossing&rule=district&room=' + room);
    let bytes = 0,
      packets = 0,
      from = 0;
    setTimeout(() => {
      ws.close();
      if (packets < 10) return no(Error(packets + ' updates in 7 s'));
      const s = (performance.now() - from) / 1000;
      say('Match: ' + (packets / s).toFixed(0) + ' updates a second, ' + (bytes / 1024 / s).toFixed(1) + ' KB a second');
      ok();
    }, 7000);
    ws.onerror = () => no(Error('connection refused'));
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === 'hello')
        ws.send(JSON.stringify({ type: 'join', name: 'Check', weapon: 'VELA', gear: 'frag.smoke.hands', codec: 'patch1' }));
      else if (from) {
        bytes += e.data.length;
        packets++;
      } else if (m.type !== 'chat') from = performance.now();
    };
  });
}
try {
  const h = await (await fetch('/api/health')).json();
  say('Server: ' + h.version);
} catch {
  say('Server: no answer');
}
for (const [name, run] of [['Lobby', lobby], ['Match', match]])
  try {
    await run();
  } catch (e) {
    say(name + ': FAILED, ' + e.message);
  }
const good = !lines.some((l) => /FAILED|no answer/.test(l));
say(good ? 'Everything works.' : 'Something is blocked. A VPN or a strict network is the usual cause.');
status.dataset.done = String(good);
