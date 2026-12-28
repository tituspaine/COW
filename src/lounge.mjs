// Lobby social: world chat, friends, private messages and match invites.
// Friends and blocks are kept on this device. The server stores no messages.
const $ = (id) => document.getElementById(id);
const node = (tag, text, cls) => {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
};
const button = (text, action, cls) => {
  const b = node('button', text, cls);
  b.type = 'button';
  b.onclick = action;
  return b;
};
const load = (k, d) => {
  try {
    return JSON.parse(localStorage.getItem('cow:social:' + k)) ?? d;
  } catch {
    return d;
  }
};
const save = (k, v) => {
  try {
    localStorage.setItem('cow:social:' + k, JSON.stringify(v));
  } catch {}
};
const code = (id) => id.slice(0, 8).toUpperCase();
export function createLounge({ name, room, join, playing, onParty, onStart }) {
  let ws = null,
    me = null,
    online = 0,
    tab = 'world',
    open = null,
    tries = 0,
    timer = 0,
    ping = 0,
    status = 'lobby',
    crew = null,
    want = null;
  // Same credential as in-match World chat, so one person has one identity.
  let key;
  try {
    key = localStorage.getItem('cow:chat:key');
    if (!key) localStorage.setItem('cow:chat:key', (key = crypto.randomUUID()));
  } catch {
    key = crypto.randomUUID();
  }
  const friends = new Map(load('friends', []).filter((f) => /^[0-9a-f]{32}$/.test(f?.id)).map((f) => [f.id, { ...f, status: 'offline' }]));
  const blocked = new Set(load('blocked', []));
  const requests = new Map(),
    threads = new Map(),
    unread = new Set();
  let world = [],
    worldUnread = false,
    notice = '';
  const keep = () => save('friends', [...friends.values()].map(({ id, name: n }) => ({ id, name: n })));
  const send = (x) => {
    if (ws?.readyState !== 1 || !me) return false;
    ws.send(JSON.stringify(x));
    return true;
  };
  const watch = () => send({ type: 'watch', ids: [...friends.keys()] });
  function connect() {
    if (ws || !navigator.onLine) return;
    clearTimeout(timer);
    const url = new URL('/api/lounge', location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const s = (ws = new WebSocket(url));
    s.onopen = () => s.send(JSON.stringify({ type: 'hi', name: name(), credential: key }));
    s.onmessage = ({ data }) => {
      if (s !== ws || data === 'pong') return;
      let m;
      try {
        m = JSON.parse(data);
      } catch {
        return;
      }
      receive(m);
    };
    s.onclose = () => {
      if (s !== ws) return;
      ws = me = null;
      if (crew) onParty(crew, null);
      for (const f of friends.values()) f.status = 'offline';
      render();
      timer = setTimeout(connect, Math.min(60000, 1500 * 2 ** tries++) + Math.random() * 800);
    };
  }
  function receive(m) {
    if (m.from && blocked.has(m.from)) return;
    if (m.type === 'hi') {
      me = { id: m.id, name: m.name };
      online = m.online;
      tries = 0;
      watch();
      if (status !== 'lobby') send({ type: 'status', status });
      // A dropped connection returns to the same lobby.
      if (want) send(want);
    } else if (m.type === 'friends') {
      online = m.online;
      for (const f of m.list) if (friends.has(f.id)) Object.assign(friends.get(f.id), f);
      keep();
    } else if (m.type === 'presence') {
      if (friends.has(m.id)) Object.assign(friends.get(m.id), m);
    } else if (m.type === 'chat') {
      world.push(m);
      if (world.length > 80) world.shift();
      if (m.from !== me?.id && !(panelOpen() && tab === 'world')) worldUnread = true;
    } else if (m.type === 'dm') {
      const other = m.from === me?.id ? m.to : m.from,
        title = m.from === me?.id ? m.toName : m.name;
      const t = threads.get(other) || { name: title, log: [] };
      t.name = title;
      t.log.push(m);
      if (t.log.length > 60) t.log.shift();
      threads.delete(other);
      threads.set(other, t);
      if (m.from !== me?.id && !(panelOpen() && tab === 'people' && open === other)) {
        unread.add(other);
        toast(title + ': ' + m.text, [['Reply', () => talk(other)]]);
      }
    } else if (m.type === 'request') {
      if (friends.has(m.from)) return send({ type: 'accept', to: m.from });
      requests.set(m.from, m.name);
      toast(m.name + ' wants to be friends', [['Accept', () => accept(m.from)]]);
    } else if (m.type === 'accept' || m.type === 'added') {
      const id = m.from || m.id;
      friends.set(id, { id, name: m.name, status: 'lobby' });
      requests.delete(id);
      keep();
      watch();
      if (m.type === 'accept') toast(m.name + ' is now a friend', []);
    } else if (m.type === 'invite') {
      toast(m.name + ' invites you to a private lobby', [['Join lobby', () => join(m)]], 45000);
    } else if (m.type === 'party') {
      crew = m;
      want = { type: 'party-open', room: m.room, map: m.map, rule: m.rule };
      onParty(crew, me.id);
    } else if (m.type === 'party-closed') {
      crew = want = null;
      onParty(null, null, m.text);
    } else if (m.type === 'party-start') {
      onStart(m);
    } else if (m.type === 'notice') {
      notice = m.text;
      setTimeout(() => {
        if (notice === m.text) {
          notice = '';
          render();
        }
      }, 5000);
    }
    render();
  }
  function accept(id) {
    if (send({ type: 'accept', to: id })) requests.delete(id);
    render();
  }
  function invite(id) {
    const r = room();
    openParty(r);
    if (send({ type: 'invite', to: id, ...r })) notice = 'Lobby ' + r.room + ' is open. They appear in it as soon as they accept.';
    render();
  }
  function enterParty(type, r) {
    if (crew?.room === r.room) return;
    want = { type, room: r.room, map: r.map, rule: r.rule };
    if (!send(want)) connect();
  }
  const openParty = (r) => enterParty('party-open', r);
  function block(id, who) {
    blocked.add(id);
    save('blocked', [...blocked].slice(-200));
    friends.delete(id);
    requests.delete(id);
    threads.delete(id);
    unread.delete(id);
    world = world.filter((m) => m.from !== id);
    if (open === id) open = null;
    keep();
    watch();
    notice = who + ' is blocked.';
    render();
  }
  function talk(id) {
    open = id;
    tab = 'people';
    show(true);
  }
  // A short card that never covers the center of the screen.
  function toast(text, actions, ms = 7000) {
    if (!actions.length) ms = 3500;
    const t = node('div', null, 'toast');
    t.setAttribute('role', 'status');
    t.append(node('span', text));
    for (const [label, act] of actions)
      t.append(
        button(label, () => {
          t.remove();
          act();
        }),
      );
    t.append(button('×', () => t.remove(), 'dismiss'));
    $('toasts').append(t);
    while ($('toasts').children.length > 3) $('toasts').firstChild.remove();
    setTimeout(() => t.remove(), ms);
  }
  const panel = $('loungePanel'),
    log = $('loungeLog'),
    input = $('loungeText');
  const panelOpen = () => !panel.classList.contains('hidden');
  function show(on) {
    panel.classList.toggle('hidden', !on);
    if (on && !playing()) connect();
    render();
  }
  function person(id, who, extra = []) {
    const row = node('div', null, 'person');
    row.append(node('strong', who), ...extra);
    return row;
  }
  function render() {
    const badge = worldUnread || unread.size || requests.size;
    $('social').classList.toggle('has-chat', !!badge);
    if (!panelOpen()) return;
    for (const b of $('loungeTabs').children) b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
    $('loungeState').textContent = me ? online + (online === 1 ? ' player' : ' players') + ' in the lobby' : 'Connecting…';
    $('loungeNote').textContent = notice;
    const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
    log.replaceChildren();
    const talking = tab === 'people' && open;
    $('loungeForm').hidden = !(tab === 'world' || talking || tab === 'add');
    if (tab === 'world') {
      worldUnread = false;
      input.placeholder = 'Message everyone';
      if (!world.length) log.append(node('p', 'World chat reaches everyone in COW. Keep personal details private.'));
      for (const m of world) {
        const line = node('div', null, 'say'),
          mine = m.from === me?.id;
        line.append(node('strong', mine ? 'You' : m.name), node('span', m.text));
        if (!mine) {
          if (!friends.has(m.from)) line.append(button('Add', () => send({ type: 'request', to: m.from })));
          line.append(button('Block', () => block(m.from, m.name)));
        }
        log.append(line);
      }
    } else if (talking) {
      unread.delete(open);
      const t = threads.get(open) || { name: friends.get(open)?.name || 'Player', log: [] };
      input.placeholder = 'Message ' + t.name;
      log.append(
        person(open, t.name, [
          button('‹ Back', () => {
            open = null;
            render();
          }),
          button('Invite', () => invite(open)),
          button('Block', () => block(open, t.name)),
        ]),
      );
      for (const m of t.log) {
        const line = node('div', null, 'say' + (m.from === me?.id ? ' mine' : ''));
        line.append(node('span', m.text));
        log.append(line);
      }
      if (!t.log.length) log.append(node('p', 'Only you and ' + t.name + ' can read this. It clears when you close COW.'));
    } else if (tab === 'people') {
      for (const [id, who] of requests)
        log.append(person(id, who, [node('small', 'wants to be friends'), button('Accept', () => accept(id)), button('Block', () => block(id, who))]));
      const list = [...friends.values()].sort((a, b) => (a.status === 'offline') - (b.status === 'offline') || a.name.localeCompare(b.name));
      for (const f of list) {
        const here = f.status !== 'offline';
        const row = person(f.id, f.name, [
          node('small', f.status === 'match' ? 'in a match' : here ? 'online' : 'offline'),
          ...(here
            ? [button(unread.has(f.id) ? 'Message ●' : 'Message', () => talk(f.id)), button('Invite', () => invite(f.id), 'hot')]
            : [
                button('Remove', () => {
                  friends.delete(f.id);
                  keep();
                  watch();
                  render();
                }),
              ]),
        ]);
        row.classList.toggle('off', !here);
        log.append(row);
      }
      for (const [id, t] of threads)
        if (!friends.has(id)) log.append(person(id, t.name, [button(unread.has(id) ? 'Message ●' : 'Message', () => talk(id))]));
      if (!log.childElementCount) log.append(node('p', 'No friends yet. Share your code, or tap Add beside a name in World.'));
    } else {
      input.placeholder = 'Friend code';
      const mine = node('div', null, 'mycode');
      mine.append(node('small', 'Your friend code'), node('b', me ? code(me.id) : '········'));
      if (me)
        mine.append(
          button('Share', async () => {
            const text = 'Add me in COW: ' + code(me.id) + ' ' + location.origin;
            try {
              if (navigator.share) await navigator.share({ text });
              else {
                await navigator.clipboard.writeText(text);
                notice = 'Code copied.';
                render();
              }
            } catch {}
          }),
        );
      log.append(mine, node('p', 'Type a friend’s 8-character code below. They need to be in COW to get the request.'));
    }
    $('loungeSend').textContent = tab === 'add' ? 'Add' : 'Send';
    if (stick || talking) log.scrollTop = log.scrollHeight;
  }
  for (const b of $('loungeTabs').children)
    b.onclick = () => {
      tab = b.dataset.tab;
      open = null;
      input.value = '';
      render();
    };
  $('loungeForm').onsubmit = (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    let ok;
    if (tab === 'add') {
      if (!/^[0-9a-f]{8}$/i.test(text)) {
        notice = 'A friend code has 8 characters, 0–9 and A–F.';
        return render();
      }
      ok = send({ type: 'request', to: text.toLowerCase() });
    } else ok = tab === 'world' ? send({ type: 'say', text }) : send({ type: 'dm', to: open, text });
    if (ok) input.value = '';
    else notice = 'Not connected yet.';
    render();
  };
  $('social').onclick = () => show(true);
  $('closeLounge').onclick = () => show(false);
  ping = setInterval(() => {
    if (ws?.readyState === 1 && !document.hidden) ws.send('ping');
  }, 30000);
  addEventListener('online', connect);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && me === null && timer) connect();
  });
  return {
    // Adults only: connect once the age gate has been passed.
    begin: connect,
    openParty,
    joinParty: (r) => enterParty('party-join', r),
    party: () => crew,
    tellParty: (type, extra) => send({ type: 'party-' + type, ...extra }),
    leaveParty() {
      send({ type: 'party-leave' });
      crew = want = null;
      onParty(null, null);
    },
    friends: () => ((tab = 'people'), (open = null), show(true)),
    status(next) {
      status = next;
      send({ type: 'status', status: next, name: name() });
      if (next === 'match') show(false);
    },
  };
}
