// The lobby network. Sockets hibernate, so an idle lobby costs nothing. All
// state lives in each socket's attachment. No message is stored anywhere.
import { tidy } from './manners.mjs';
const LIMIT = 600;
const hex = /^[0-9a-f]{32}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export async function publicId(credential) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('cow-world-v1/' + credential));
  return Array.from(new Uint8Array(hash, 0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}
export function createLounge(ctx, { cleanText, cleanName, validRoom, worldPeers }) {
  try {
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  } catch {}
  const sockets = () => ctx.getWebSockets('lounge');
  const read = (ws) => ws.deserializeAttachment() || {};
  const send = (ws, data) => {
    try {
      ws.send(typeof data === 'string' ? data : JSON.stringify(data));
    } catch {}
  };
  const online = () => sockets().filter((ws) => read(ws).uid);
  const find = (uid) => online().filter((ws) => read(ws).uid === uid);
  const card = (v) => ({ id: v.uid, name: v.name, status: v.status });
  function announce(uid, gone) {
    // A person with a second open tab has not left.
    const left = find(uid).filter((ws) => ws !== gone);
    const state = left.length ? card(read(left[0])) : { id: uid, status: 'offline' };
    for (const ws of online()) if (read(ws).watch?.includes(uid)) send(ws, { type: 'presence', ...state });
  }
  const count = () => new Set(online().map((ws) => read(ws).uid)).size;
  // A private lobby is the set of sockets that carry the same room code. The
  // earliest member hosts. Everything lives in attachments, like the rest.
  const crew = (room, gone) =>
    online()
      .filter((ws) => ws !== gone && read(ws).party?.room === room)
      .sort((a, b) => read(a).party.at - read(b).party.at);
  const roomFor = (rule) => (rule === 'district' ? 24 : 10);
  function tell(room, gone) {
    const list = crew(room, gone);
    if (!list.length) return;
    const all = list.map(read),
      { map, rule } = all[0].party;
    const packet = JSON.stringify({
      type: 'party',
      room,
      map,
      rule,
      host: all[0].uid,
      live: all.some((v) => v.status === 'match'),
      members: all.map((v) => ({ id: v.uid, name: v.name, side: v.party.side, ready: v.party.ready, status: v.status })),
    });
    for (const ws of list) send(ws, packet);
  }
  function quit(ws, v) {
    const room = v.party?.room;
    if (!room) return;
    delete v.party;
    ws.serializeAttachment(v);
    tell(room);
  }
  function enter(ws, v, x, create) {
    if (typeof x.room !== 'string') return;
    let list = crew(x.room);
    if (!list.length && (!create || !validRoom(x.room, x.map, x.rule)))
      return send(ws, { type: 'party-closed', text: 'That lobby has closed. Ask for a new invite.' });
    if (v.party && v.party.room !== x.room) quit(ws, v);
    if (v.party) return tell(x.room);
    // A phone that reconnects takes over its own old place, host included.
    let place;
    for (const old of list) {
      const o = read(old);
      if (o.uid !== v.uid) continue;
      place ??= o.party;
      delete o.party;
      old.serializeAttachment(o);
      list = list.filter((s) => s !== old);
      send(old, { type: 'party-closed', text: 'You opened this lobby somewhere else.' });
    }
    const set = place || (list.length ? read(list[0]).party : x),
      half = roomFor(set.rule) / 2,
      sides = [0, 0];
    for (const s of list) sides[read(s).party.side]++;
    if (list.length >= 2 * half) return send(ws, { type: 'party-closed', text: 'That lobby is full.' });
    // Friends start on the same side. Anyone can switch.
    v.party = place || { room: x.room, map: set.map, rule: set.rule, at: Date.now(), side: +(sides[0] >= half), ready: false };
    ws.serializeAttachment(v);
    tell(x.room);
  }
  function party(ws, v, x) {
    if (x.type === 'party-open' || x.type === 'party-join') return enter(ws, v, x, x.type === 'party-open');
    if (x.type === 'party-leave') return quit(ws, v);
    if (!v.party) return;
    const { room } = v.party,
      list = crew(room),
      host = list[0] === ws,
      live = list.some((s) => read(s).status === 'match');
    if (x.type === 'party-ready') v.party.ready = x.ready === true;
    else if (x.type === 'party-side') {
      if (x.side !== 0 && x.side !== 1) return;
      if (list.filter((s) => s !== ws && read(s).party.side === x.side).length >= roomFor(v.party.rule) / 2) return;
      v.party.side = x.side;
    } else if (x.type === 'party-set') {
      if (!host || live || !validRoom(room, x.map, x.rule) || list.length > roomFor(x.rule)) return tell(room);
      for (const s of list) {
        const o = s === ws ? v : read(s);
        Object.assign(o.party, { map: x.map, rule: x.rule, ready: false });
        s.serializeAttachment(o);
      }
      return tell(room);
    } else if (x.type === 'party-kick') {
      const target = host && list.find((s) => s !== ws && read(s).uid === x.id);
      if (!target) return;
      quit(target, read(target));
      return send(target, { type: 'party-closed', text: 'The host removed you from the lobby.' });
    } else if (x.type === 'party-start') {
      if (!host && !live) return;
      // Once a match runs, the button only brings its own player in.
      for (const s of live ? [ws] : list) {
        const o = s === ws ? v : read(s);
        o.party.ready = false;
        s.serializeAttachment(o);
        send(s, { type: 'party-start', room, map: o.party.map, rule: o.party.rule, side: o.party.side });
      }
      return;
    } else return;
    ws.serializeAttachment(v);
    tell(room);
  }
  function accept(request) {
    if (sockets().length >= LIMIT) return new Response('Lobby full', { status: 503 });
    const [client, server] = Object.values(new WebSocketPair());
    ctx.acceptWebSocket(server, ['lounge']);
    server.serializeAttachment({ credit: 6, at: Date.now() });
    return new Response(null, { status: 101, webSocket: client });
  }
  function spend(ws, v, cost = 1) {
    const now = Date.now();
    v.credit = Math.min(6, (v.credit ?? 6) + Math.max(0, now - v.at) / 1500);
    v.at = now;
    const ok = v.credit >= cost;
    if (ok) v.credit -= cost;
    ws.serializeAttachment(v);
    return ok;
  }
  async function message(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 6000) return ws.close(1009, 'Too large');
    let x;
    try {
      x = JSON.parse(raw);
    } catch {
      return;
    }
    if (!x || typeof x !== 'object') return;
    const v = read(ws);
    if (x.type === 'hi') {
      if (v.uid || typeof x.credential !== 'string' || !uuid.test(x.credential)) return;
      const uid = await publicId(x.credential);
      Object.assign(v, { uid, name: cleanName(x.name), status: 'lobby', watch: [] });
      ws.serializeAttachment(v);
      send(ws, { type: 'hi', id: uid, name: v.name, online: count() });
      return announce(uid);
    }
    if (!v.uid) return;
    if (x.type === 'watch') {
      v.watch = Array.isArray(x.ids) ? x.ids.filter((id) => typeof id === 'string' && hex.test(id)).slice(0, 50) : [];
      ws.serializeAttachment(v);
      const seen = new Map(online().map((s) => [read(s).uid, card(read(s))]));
      return send(ws, {
        type: 'friends',
        online: seen.size,
        list: v.watch.map((id) => seen.get(id) || { id, status: 'offline' }),
      });
    }
    if (x.type === 'status') {
      if (!['lobby', 'match', 'away'].includes(x.status)) return;
      const name = x.name === undefined ? v.name : cleanName(x.name);
      if (name === v.name && x.status === v.status) return;
      Object.assign(v, { status: x.status, name });
      if (v.party) {
        ws.serializeAttachment(v);
        tell(v.party.room);
      }
      if (!spend(ws, v, 0.5)) return;
      return announce(v.uid);
    }
    if (typeof x.type === 'string' && x.type.startsWith('party-')) {
      // Leaving and starting always work. The rest share the flood limit.
      if (!spend(ws, v, 0.3) && !['party-leave', 'party-start'].includes(x.type))
        return send(ws, { type: 'notice', text: 'Slow down. Try again in a few seconds.' });
      return party(ws, v, x);
    }
    if (!spend(ws, v)) return send(ws, { type: 'notice', text: 'Slow down. Try again in a few seconds.' });
    if (x.type === 'say') {
      const text = cleanText(x.text);
      if (!text) return;
      const packet = JSON.stringify({ type: 'chat', channel: 'world', from: v.uid, name: v.name, text: tidy(text) });
      for (const other of online()) send(other, packet);
      worldPeers(packet);
      return;
    }
    let to = typeof x.to === 'string' ? x.to.toLowerCase() : '';
    if (/^[0-9a-f]{8}$/.test(to)) to = online().map((s) => read(s).uid).find((uid) => uid.startsWith(to)) || '';
    if (to === v.uid) return send(ws, { type: 'notice', text: 'That is your own code.' });
    const targets = hex.test(to) ? find(to) : [];
    if (['dm', 'invite', 'request', 'accept'].includes(x.type) && !targets.length)
      return send(ws, { type: 'notice', to, text: 'They are offline. Try again when they are in COW.' });
    const name = targets.length ? read(targets[0]).name : '';
    if (x.type === 'dm') {
      const text = cleanText(x.text);
      if (!text) return;
      const packet = { type: 'dm', from: v.uid, name: v.name, to, toName: name, text: tidy(text) };
      for (const s of [...targets, ...find(v.uid)]) send(s, packet);
    } else if (x.type === 'invite') {
      if (!validRoom(x.room, x.map, x.rule)) return;
      for (const s of targets)
        send(s, { type: 'invite', from: v.uid, name: v.name, room: x.room, map: x.map, rule: x.rule });
      send(ws, { type: 'notice', text: 'Invite sent to ' + name + '.' });
    } else if (x.type === 'request' || x.type === 'accept') {
      for (const s of targets) send(s, { type: x.type, from: v.uid, name: v.name });
      send(ws, x.type === 'request' ? { type: 'notice', text: 'Request sent to ' + name + '.' } : { type: 'added', id: to, name });
    }
  }
  function close(ws) {
    const { uid, party: held } = read(ws);
    if (uid) announce(uid, ws);
    if (held) tell(held.room, ws);
  }
  return { accept, message, close, relay: (packet) => online().forEach((ws) => send(ws, packet)) };
}
