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
      if (!spend(ws, v, 0.5)) return;
      return announce(v.uid);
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
    const { uid } = read(ws);
    if (uid) announce(uid, ws);
  }
  return { accept, message, close, relay: (packet) => online().forEach((ws) => send(ws, packet)) };
}
