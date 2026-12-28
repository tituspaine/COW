import { matchClock } from './clock.mjs';
import { cleanName, tidy } from './manners.mjs';
import { createVeil } from './veil.mjs';
import { createLounge, publicId } from './lounge-room.mjs';
import { DurableObject } from 'cloudflare:workers';
import {
  VERSION,
  MAPS,
  WEAPONS,
  matchMap,
  NET,
  TICK,
  ticks,
  createMatch,
  addPlayer,
  applyInput,
  advanceFrame,
  snapshot,
  syncBots,
  sanitizeInput,
} from './sim.mjs';

const json = (o, status = 200) =>
  Response.json(o, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const sameOrigin = (r) => !r.headers.get('Origin') || r.headers.get('Origin') === new URL(r.url).origin;
const fallback = [{ urls: 'stun:stun.cloudflare.com:3478' }];
const MAX_PLAYERS = 10,
  GRACE = 15000,
  ICE_TTL = 900;
const STANDINGS = 'standings:v1';
async function deviceId(token) {
  if (
    typeof token !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(token)
  )
    return '';
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('cow-rank-v1/' + token));
  return Array.from(new Uint8Array(bytes, 0, 16), (v) => v.toString(16).padStart(2, '0')).join('');
}
const validKey = (obj, k) => typeof k === 'string' && Object.hasOwn(obj, k);
export default {
  async fetch(r, env) {
    const u = new URL(r.url);
    if (u.pathname === '/api/health')
      return json({
        ok: true,
        version: VERSION,
        name: 'COW Mobile',
        transport: 'authoritative websocket',
        voice: env.TURN_TOKEN && env.TURN_KEY ? 'relay available' : 'direct WebRTC',
      });
    if (u.pathname === '/api/standings') {
      if (r.method !== 'POST') return json({ error: 'POST required' }, 405);
      if (!sameOrigin(r)) return json({ error: 'Origin refused' }, 403);
      if (
        env.JOIN_LIMIT &&
        !(
          await env.JOIN_LIMIT.limit({ key: 'standings:' + (r.headers.get('CF-Connecting-IP') || 'unknown') })
        ).success
      )
        return json({ error: 'Try again shortly' }, 429);
      // Rebuild a read-only request. Client bodies and paths never reach the
      // internal result submission endpoint.
      const id = await deviceId(r.headers.get('x-cow-device'));
      return env.MATCH.getByName(STANDINGS).fetch('https://internal/standings', { headers: { 'x-id': id } });
    }
    if (u.pathname === '/api/lounge') {
      if (r.method !== 'GET' || r.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
        return json({ error: 'WebSocket required' }, 426);
      if (!sameOrigin(r)) return json({ error: 'Origin refused' }, 403);
      if (env.JOIN_LIMIT) {
        const key = 'lounge:' + (r.headers.get('CF-Connecting-IP') || 'unknown');
        if (!(await env.JOIN_LIMIT.limit({ key })).success) return json({ error: 'Try again shortly' }, 429);
      }
      return env.MATCH.getByName('world:v1').fetch('https://internal/lounge', { headers: { Upgrade: 'websocket' } });
    }
    if (u.pathname === '/api/match') {
      if (r.method !== 'GET' || r.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
        return json({ error: 'WebSocket required' }, 426);
      if (!sameOrigin(r)) return json({ error: 'Origin refused' }, 403);
      const room = u.searchParams.get('room') || 'PUBLIC',
        map = u.searchParams.get('map') || 'harbor',
        rule = u.searchParams.get('rule') || 'engagement';
      const compatible = validPairing(map, rule);
      if (!/^[A-Z0-9]{4,10}$/.test(room) || !compatible) return json({ error: 'Invalid room' }, 400);
      if (env.JOIN_LIMIT) {
        const check = await env.JOIN_LIMIT.limit({ key: r.headers.get('CF-Connecting-IP') || 'unknown' });
        if (!check.success) return json({ error: 'Connection limit. Try again in a minute.' }, 429);
      }
      const key = room + ':' + map + ':' + rule;
      if (room !== 'PUBLIC') {
        const headers = new Headers(r.headers);
        headers.delete('x-match');
        return env.MATCH.getByName(key).fetch(new Request(r, { headers }));
      }
      return joinPublic(env, r, key, u.searchParams.get('shard'));
    }
    const res = await env.ASSETS.fetch(r);
    const headers = new Headers(res.headers);
    headers.set('x-content-type-options', 'nosniff');
    headers.set('referrer-policy', 'no-referrer');
    headers.set('permissions-policy', 'microphone=(self), camera=(), geolocation=()');
    headers.set(
      'content-security-policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' wss:; media-src 'self' blob:; worker-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
    );
    return new Response(res.body, { status: res.status, headers });
  },
};

// Only allow the audio call protocol through the match. Drop data channels, video
// and arbitrary messages. Both endpoints also have to be opted in to this scope.
function validSignal(d, allowRadio) {
  if (!d || typeof d !== 'object') return false;
  if (d.sid != null && !(typeof d.sid === 'string' && /^[\da-z-]{1,48}$/i.test(d.sid))) return false;
  const keys = Object.keys(d).filter((k) => k !== 'sid');
  if (keys.length !== 1) return false;
  if (d.radio === true) return allowRadio && typeof d.sid === 'string';
  if (d.restart === true) return true;
  const c = d.candidate;
  if (c)
    return (
      typeof c.candidate === 'string' &&
      c.candidate.length <= 1300 &&
      /^candidate:[^\r\n]+$/.test(c.candidate)
    );
  const desc = d.description;
  if (
    !desc ||
    !['offer', 'answer'].includes(desc.type) ||
    typeof desc.sdp !== 'string' ||
    desc.sdp.length > 9500
  )
    return false;
  const media = desc.sdp.match(/^m=\S+/gm);
  return media?.length === 1 && media[0] === 'm=audio';
}

const cleanText = (text) =>
  typeof text === 'string' && text.length <= 140
    ? text
        .normalize('NFC')
        .replace(/[\p{Cc}\p{Cf}\p{Cs}\s]+/gu, ' ')
        .trim()
    : '';
function blockList(values) {
  return new Set(
    Array.isArray(values)
      ? values.slice(0, 100).filter((v) => typeof v === 'string' && /^[a-f0-9-]{32,36}$/.test(v))
      : [],
  );
}
function consume(bucket, now, capacity, period) {
  bucket.credit = Math.min(capacity, bucket.credit + Math.max(0, now - bucket.at) / period);
  bucket.at = now;
  if (bucket.credit < 1) return false;
  bucket.credit--;
  return true;
}
const notice = (message) => ({ type: 'chat-error', message });

// Public players fill the oldest open match first. A full one answers 503
// before any socket opens, and the next numbered match is tried. A client that
// already holds a seat names its match so a dropped connection finds it again.
const PUBLIC_MATCHES = 40;
function validPairing(map, rule) {
  if (!validKey(MAPS, map)) return false;
  return map === 'crossing'
    ? ['crossing', 'district', 'sabotage', 'frontline'].includes(rule)
    : ['engagement', 'control', 'confirmed', 'arsenal', 'precision', 'patrol', 'sabotage', 'frontline'].includes(rule);
}
async function joinPublic(env, request, key, wanted) {
  const match = (n) => {
    const headers = new Headers(request.headers);
    headers.set('x-match', String(n));
    return env.MATCH.getByName(n === 1 ? key : key + '#' + n).fetch(new Request(request, { headers }));
  };
  if (/^[1-9]\d?$/.test(wanted || '') && +wanted <= PUBLIC_MATCHES) return match(+wanted);
  let response;
  for (let n = 1; n <= PUBLIC_MATCHES; n++) {
    response = await match(n);
    if (response.status !== 503) return response;
  }
  return response;
}

export class MatchRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.connections = new Map();
    this.seats = new Map();
    this.match = null;
    this.timer = null;
  }
  async fetch(r) {
    const url = new URL(r.url);
    // Only MatchRoom calls this internal endpoint. The public Worker never
    // routes /world here, nor does it forward client headers to this room.
    if (url.pathname === '/world') return this.worldSocket(r);
    if (url.pathname === '/lounge') return this.lounge().accept(r);
    if (url.pathname === '/standings') return this.standings(r.headers.get('x-id'));
    if (url.pathname === '/record' && r.method === 'POST') return this.record(await r.json());
    const district = url.searchParams.get('rule') === 'district';
    this.capacity = district ? 24 : MAX_PLAYERS;
    // Leave a few unauthenticated slots so a full room can still resume a seat.
    if (this.connections.size >= this.capacity + 4) return json({ error: 'Match busy' }, 503);
    const shard = Number(r.headers.get('x-match')) || 0;
    // Someone returning to a named match may hold one of its seats already.
    if (shard && !url.searchParams.get('shard') && this.occupied() >= this.capacity)
      return json({ error: 'Match full' }, 503);
    if (!this.match) {
      this.publicRoom = (url.searchParams.get('room') || 'PUBLIC') === 'PUBLIC';
      this.match = createMatch(
        url.searchParams.get('map') || 'harbor',
        'team',
        district ? 11 : 5,
        url.searchParams.get('rule') || 'engagement',
        this.publicRoom ? 'rookie' : 'regular',
      );
      this.match.voiceScope = district ? 'squad' : this.publicRoom ? 'team' : 'room';
      this.streams = [{}, {}];
      this.veiledMatch = null;
    }
    const id = crypto.randomUUID(),
      pair = new WebSocketPair(),
      [client, server] = Object.values(pair);
    server.accept();
    const now = Date.now(),
      peer = {
        id,
        server,
        joined: false,
        tokens: 125,
        stamp: now,
        radio: false,
        radioTokens: 8,
        radioStamp: now,
        radioSequence: -1,
        last: now,
        started: now,
        probeAt: 0,
        ip: r.headers.get('CF-Connecting-IP') || 'unknown',
        asn: r.cf?.asn || null,
      };
    this.connections.set(id, peer);
    server.addEventListener('message', (e) => this.message(peer, e.data));
    server.addEventListener('close', (e) => this.remove(peer, e.code === 1000 && e.reason === 'leave'));
    server.addEventListener('error', () => this.remove(peer));
    this.send(peer, {
      type: 'hello',
      id,
      version: VERSION,
      map: this.match.mapName,
      voiceScope: this.match.voiceScope,
      ...(shard ? { shard } : {}),
    });
    if (!this.timer) {
      const pulse = matchClock(Date.now(), NET * 1000, () => this.step());
      this.timer = setInterval(() => pulse(Date.now()), NET * 1000);
    }
    return new Response(null, { status: 101, webSocket: client });
  }
  lounge() {
    return (this.lobby ??= createLounge(this.ctx, {
      cleanText,
      cleanName,
      validRoom: (room, map, rule) =>
        typeof room === 'string' && /^[A-Z0-9]{4,10}$/.test(room) && room !== 'PUBLIC' && validPairing(map, rule),
      worldPeers: (packet) => {
        for (const peer of this.connections.values()) if (!(peer.server.bufferedAmount > 16384)) this.send(peer, packet);
      },
    }));
  }
  // Only lobby sockets hibernate, so only they arrive through these handlers.
  webSocketMessage(ws, data) {
    return this.lounge().message(ws, data);
  }
  webSocketClose(ws, code) {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code);
    } catch {}
    this.lounge().close(ws);
  }
  webSocketError(ws) {
    this.lounge().close(ws);
  }
  // Seats already taken, plus sockets that are about to claim one.
  occupied() {
    let count = this.seats.size;
    for (const peer of this.connections.values()) if (!peer.joined) count++;
    return count;
  }
  current(peer) {
    return this.connections.get(peer.id) === peer;
  }
  send(peer, data) {
    if (!this.current(peer)) return;
    try {
      peer.server.send(typeof data === 'string' ? data : JSON.stringify(data));
    } catch {
      this.remove(peer);
    }
  }
  worldSocket(r) {
    const id = r.headers.get('x-player');
    const name = decodeURIComponent(r.headers.get('x-name'));
    if (this.connections.size >= 96 || this.connections.has(id)) return json({ error: 'Busy' }, 409);
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    const peer = { server, id };
    this.connections.set(id, peer);
    const now = Date.now();
    this.worldQuota ??= { credit: 8, at: now };
    this.speakerQuota ??= new Map();
    for (const [key, bucket] of this.speakerQuota) {
      if (now - bucket.at > 30000 && !this.connections.has(key)) this.speakerQuota.delete(key);
    }
    const quota = this.speakerQuota.get(id) ?? { credit: 2, at: now };
    this.speakerQuota.set(id, quota);
    server.addEventListener('close', () => this.remove(peer));
    server.addEventListener('error', () => this.remove(peer));
    server.addEventListener('message', ({ data }) => {
      const text = cleanText(data);
      if (!text || !this.current(peer)) return;
      const time = Date.now();
      if (!consume(quota, time, 2, 4000) || !consume(this.worldQuota, time, 8, 350))
        return this.send(peer, notice('World chat is busy. Try again in a few seconds.'));
      const packet = JSON.stringify({ type: 'chat', channel: 'world', from: id, name, text: tidy(text) });
      this.lounge().relay(packet);
      for (const receiver of this.connections.values())
        if (!(receiver.server.bufferedAmount > 16384)) this.send(receiver, packet);
    });
    return new Response(null, { status: 101, webSocket: client });
  }
  closeWorld(peer) {
    const session = peer.world;
    peer.world = null;
    try {
      session?.socket?.close(1000, 'unsubscribe');
    } catch {}
  }
  async subscribe(peer, p, x, now) {
    const unavailable = { type: 'world', enabled: false };
    if (x.enabled !== true) {
      this.closeWorld(peer);
      return this.send(peer, unavailable);
    }
    if (peer.world) return;
    if (
      !peer.chatEnabled ||
      typeof x.credential !== 'string' ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x.credential) ||
      now - (peer.seat.worldAttempt || 0) < 2000
    )
      return this.send(peer, unavailable);
    peer.seat.worldAttempt = now;
    const session = (peer.world = {});
    const active = () => this.current(peer) && peer.world === session;
    const end = () => {
      if (!active()) return;
      this.closeWorld(peer);
      this.send(peer, unavailable);
    };
    try {
      // Only this pseudonym, the callsign, and the text reach the shared
      // channel. The browser credential never enters storage or another room.
      const id = await publicId(x.credential);
      if (!active()) return;
      const response = await this.env.MATCH.getByName('world:v1').fetch('https://internal/world', {
        headers: { Upgrade: 'websocket', 'x-player': id, 'x-name': encodeURIComponent(p.name) },
      });
      const socket = (session.socket = response.webSocket);
      if (!socket) return end();
      socket.accept();
      if (!active()) return socket.close(1000, 'cancelled');
      socket.addEventListener('close', end);
      socket.addEventListener('error', end);
      socket.addEventListener('message', ({ data }) => {
        if (!active() || !peer.chatEnabled || peer.server.bufferedAmount > 16384) return;
        const event = JSON.parse(data);
        if (!peer.chatMuted.has(event.from)) this.send(peer, data);
      });
      this.send(peer, { type: 'world', enabled: true, id });
    } catch {
      end();
    }
  }
  chat(peer, p, x, now) {
    const quota = (peer.seat.chatQuota ??= { credit: 4, at: now });
    if (!consume(quota, now, 4, 1500)) {
      if (now - (quota.warned || 0) >= 1500) {
        quota.warned = now;
        this.send(peer, notice('Slow down. Try again in two seconds.'));
      }
      return;
    }
    if (!peer.chatEnabled || p.bot || p.disconnected) return;
    const { channel, to } = x;
    const text = cleanText(x.text);
    if (
      !text ||
      !['team', 'all', 'direct', 'world'].includes(channel) ||
      (channel === 'direct' ? typeof to !== 'string' : to !== undefined)
    )
      return this.send(peer, notice('Choose a channel and enter up to 140 characters.'));
    if (channel === 'world') {
      const socket = peer.world?.socket;
      if (socket?.readyState === 1) {
        try {
          socket.send(text);
          return;
        } catch {}
      }
      return this.send(peer, notice('Join World to send a public message.'));
    }
    const packet = { type: 'chat', channel, from: peer.id, name: p.name, text: channel === 'direct' ? text : tidy(text) };
    let count = 0;
    for (const other of this.connections.values()) {
      if (
        other === peer ||
        !other.chatEnabled ||
        !other.joined ||
        other.chatMuted.has(peer.id) ||
        peer.chatMuted.has(other.id) ||
        other.server.bufferedAmount > 16384
      )
        continue;
      const target = this.match.players.get(other.id);
      if (!target || target.bot || target.disconnected || (channel === 'team' && p.team !== target.team))
        continue;
      if (channel === 'direct') {
        if (to !== other.id) continue;
        packet.to = to;
        packet.recipient = target.name;
      }
      this.send(other, packet);
      count++;
    }
    this.send(
      peer,
      count ? packet : notice(channel === 'direct' ? 'Player unavailable.' : 'No listeners in this channel.'),
    );
  }
  pairNetwork() {
    if (this.publicRoom) return;
    const testers = Array.from(this.connections.values()).filter(
      (client) => client.joined && client.pairCheck,
    );
    if (testers.length !== 2 || !testers.every((client) => this.match.players.get(client.id)?.voice)) return;
    const [a, b] = testers;
    if (!this.voiceAllowed(this.match.players.get(a.id), this.match.players.get(b.id))) return;
    const result = {
      type: 'pair-network',
      differentAS: a.asn && b.asn ? a.asn !== b.asn : null,
      differentIP: a.ip !== 'unknown' && b.ip !== 'unknown' ? a.ip !== b.ip : null,
    };
    for (const target of testers) this.send(target, result);
  }
  voiceAllowed(a, b) {
    const scope = this.match.voiceScope;
    if (scope === 'squad') return !!a.squad && a.squad === b.squad && (!this.publicRoom || a.team === b.team);
    return scope === 'room' || a.team === b.team;
  }
  disableVoice(p) {
    if (!p?.voice) return;
    p.voice = false;
    // A mute/unmute can occur between two snapshots. Promptly terminate the
    // old peer so a fresh opt-in always gets a fresh negotiation.
    for (const t of this.connections.values()) {
      const other = t.joined && this.match.players.get(t.id);
      if (other?.voice && this.voiceAllowed(p, other)) this.send(t, { type: 'voice-ended', from: p.id });
    }
  }
  radio(peer, x, now) {
    // Short bursts are fine, but stale audio must never delay gameplay.
    // Neither the bytes nor recipient lists enter game state, logs or storage.
    if (!peer.joined || !peer.radio) return;
    peer.radioTokens = Math.min(8, peer.radioTokens + Math.max(0, now - peer.radioStamp) * 0.02);
    peer.radioStamp = now;
    if (peer.radioTokens < 1) return;
    peer.radioTokens--;
    const sender = this.match.players.get(peer.id);
    if (!sender?.voice || sender.bot || sender.disconnected) return;
    if (
      !Array.isArray(x.to) ||
      !x.to.length ||
      x.to.length >= MAX_PLAYERS ||
      typeof x.data !== 'string' ||
      x.data.length !== 960 ||
      !/^[A-Za-z0-9+/]+$/.test(x.data)
    )
      return;
    // Sequence + monotonic capture time allow a receiver to discard stale
    // packets even on a slow, ordered socket. Older clients omit both.
    const timed = x.seq !== undefined || x.at !== undefined;
    if (timed) {
      if (
        !Number.isSafeInteger(x.seq) ||
        x.seq <= peer.radioSequence ||
        !Number.isSafeInteger(x.at) ||
        x.at < 0
      )
        return;
      peer.radioSequence = x.seq;
    }
    let packet;
    for (const id of new Set(x.to)) {
      if (typeof id !== 'string' || id.length !== 36 || id === peer.id) continue;
      const target = this.connections.get(id);
      if (!target?.joined || !target.radio || target.server.bufferedAmount > 16384) continue;
      const other = this.match.players.get(id);
      if (!other?.voice || other.bot || other.disconnected) continue;
      if (!this.voiceAllowed(sender, other)) continue;
      packet ??= JSON.stringify({
        type: 'radio',
        from: peer.id,
        data: x.data,
        ...(timed ? { seq: x.seq, at: x.at } : {}),
      });
      this.send(target, packet);
    }
  }
  remove(peer, leave = false, code = 1000, reason = '') {
    if (!this.current(peer)) return;
    this.closeWorld(peer);
    this.connections.delete(peer.id);
    try {
      peer.server.close(code, reason);
    } catch {}
    const seat = peer.seat;
    if (seat) {
      const p = this.match.players.get(peer.id);
      if (p) {
        this.disableVoice(p);
        p.disconnected = true;
        p.intent = null;
        p.input = sanitizeInput({ yaw: p.yaw, pitch: p.pitch });
      }
      seat.expires = leave ? 0 : Date.now() + GRACE;
      if (leave) this.release(seat);
    }
    this.maybeStop();
  }
  release(seat) {
    this.seats.delete(seat.token);
    this.match.players.delete(seat.id);
    if (this.seats.size) syncBots(this.match);
  }
  maybeStop() {
    if (this.connections.size || this.seats.size) return;
    clearInterval(this.timer);
    this.timer = null;
    this.match = null;
  }
  join(peer, x, now) {
    // The random bearer token stays out of URLs, logs and broadcasts.
    let seat = this.seats.get(x.resume);
    if (seat && seat.expires <= now) {
      this.release(seat);
      seat = null;
    }
    const resumed = !!seat;
    if (seat) {
      const old = this.connections.get(seat.id);
      if (old) this.remove(old, false, 4001, 'Resumed elsewhere');
      this.connections.delete(peer.id);
      peer.id = seat.id;
      this.connections.set(peer.id, peer);
      seat.expires = Infinity;
      const p = this.match.players.get(peer.id);
      p.disconnected = false;
      p.voice = false;
      p.intent = null;
      p.rttMs = 0;
      p.input = sanitizeInput({ yaw: p.yaw, pitch: p.pitch });
    } else {
      if (this.seats.size >= this.capacity) {
        this.send(peer, { type: 'full' });
        this.remove(peer, true, 4002, 'Match full');
        return;
      }
      const name = cleanName(x.name);
      const player = addPlayer(
        this.match,
        peer.id,
        name,
        x.weapon !== 'ROOK' && validKey(WEAPONS, x.weapon) ? x.weapon : 'VELA',
        false,
        this.sideFor(x.side),
        x.builds,
        x.gear,
      );
      if (this.match.voiceScope === 'squad') {
        // Pack six seats into one stable voice group. Friends on opposite
        // teams in a small private District room still hear one another.
        const size = [0, 0, 0, 0];
        for (const member of this.match.players.values())
          if (member.squad && (!this.publicRoom || member.team === player.team)) size[member.squad - 1]++;
        player.squad = size.findIndex((count) => count < 6) + 1;
      }
      seat = { id: peer.id, token: crypto.randomUUID(), expires: Infinity, iceAt: 0 };
      if (this.publicRoom && x.device && !x.pairCheck) {
        deviceId(x.device).then((id) => (seat.device = id));
      }
      this.seats.set(seat.token, seat);
      syncBots(this.match);
    }
    peer.packed = x.codec === 'patch1';
    peer.joined = true;
    peer.seat = seat;
    peer.pairCheck = x.pairCheck === true;
    peer.chatEnabled = false;
    peer.chatMuted = new Set();
    this.send(peer, {
      type: 'welcome',
      id: peer.id,
      room: this.match.mapName,
      squad: this.match.players.get(peer.id)?.squad,
      mixedSquad: this.match.voiceScope === 'squad' && !this.publicRoom,
      resume: seat.token,
      resumed,
      voiceScope: this.match.voiceScope,
    });
  }
  // Friends from a private lobby arrive on the side they chose.
  sideFor(side) {
    if (this.publicRoom || (side !== 0 && side !== 1)) return undefined;
    let people = 0;
    for (const p of this.match.players.values()) if (!p.bot && p.team === side) people++;
    return people < this.capacity / 2 ? side : undefined;
  }
  async ice(peer, now) {
    const { seat } = peer;
    if (seat.fetching) return;
    if (seat.iceServers && now < seat.refresh) {
      this.send(peer, {
        type: 'ice',
        servers: seat.iceServers,
        refreshMs: Math.max(2000, seat.refresh - now),
      });
      return;
    }
    seat.fetching = true;
    let servers = fallback;
    try {
      if (this.env.TURN_KEY && this.env.TURN_TOKEN) {
        const limit = this.env.JOIN_LIMIT;
        if (!limit || (await limit.limit({ key: 'voice:' + peer.ip })).success) {
          const ac = new AbortController(),
            timer = setTimeout(() => ac.abort(), 6500);
          try {
            const res = await fetch(
              'https://rtc.live.cloudflare.com/v1/turn/keys/' + this.env.TURN_KEY + '/credentials/generate',
              {
                method: 'POST',
                headers: {
                  Authorization: 'Bearer ' + this.env.TURN_TOKEN,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({ ttl: ICE_TTL }),
                signal: ac.signal,
              },
            );
            if (res.ok) {
              const v = await res.json(),
                raw = Array.isArray(v.iceServers) ? v.iceServers : [v.iceServers];
              const clean = raw
                .filter((s) => s?.urls)
                .map((s) => ({
                  ...s,
                  urls: [].concat(s.urls).filter((u) => typeof u === 'string' && !/:53(?:\?|$)/.test(u)),
                }))
                .filter((s) => s.urls.length);
              if (clean.some((s) => s.urls.some((u) => /^turns?:/.test(u)))) servers = clean;
            }
          } finally {
            clearTimeout(timer);
          }
        }
      }
    } catch {
    } finally {
      seat.fetching = false;
    }
    seat.iceServers = servers;
    const refreshMs = servers !== fallback ? (ICE_TTL - 180) * 1000 : 30000;
    seat.refresh = now + refreshMs;
    const active = this.connections.get(seat.id);
    if (active?.seat === seat && this.match?.players.get(seat.id)?.voice)
      this.send(active, { type: 'ice', servers, refreshMs });
  }
  async message(peer, data) {
    if (!this.current(peer)) return;
    if (typeof data !== 'string' || data.length > 12000) {
      this.remove(peer, true, 1009, 'Message too large');
      return;
    }
    const now = Date.now();
    let x;
    try {
      x = JSON.parse(data);
    } catch {}
    if (x?.type === 'radio') {
      this.radio(peer, x, now);
      return;
    }
    peer.tokens = Math.min(125, peer.tokens + (now - peer.stamp) * 0.075);
    peer.stamp = now;
    if (--peer.tokens < 0) {
      this.remove(peer, true, 1008, 'Rate limit');
      return;
    }
    if (!x || typeof x !== 'object') return;
    if (x.type === 'join' && !peer.joined) {
      this.join(peer, x, now);
      return;
    }
    if (!peer.joined) return;
    const p = this.match.players.get(peer.id);
    if (!p) return;
    if (x.type === 'chat-settings') {
      peer.chatEnabled = x.enabled === true;
      peer.chatMuted = blockList(x.muted);
      if (!peer.chatEnabled) this.closeWorld(peer);
      return;
    }
    if (x.type === 'world') return this.subscribe(peer, p, x, now);
    if (x.type === 'chat') return this.chat(peer, p, x, now);
    if (x.type === 'sync' && peer.packed && now - (peer.lastSync || 0) > 1000) {
      peer.base = null;
      peer.lastSync = now;
      return;
    }
    if (x.type === 'input') {
      if (applyInput(this.match, p, x)) {
        peer.last = now;
        const i = p.input;
        if (
          i.fire ||
          i.jump || i.slide || i.swap || i.melee || i.throw || i.frag ||
          Math.abs(i.x) + Math.abs(i.z) > 0.1 ||
          Math.abs(i.yaw - p.yaw) > 0.015 ||
          Math.abs(i.pitch - p.pitch) > 0.015
        )
          peer.activeAt = this.match.tick;
      }
      return;
    }
    if (x.type === 'ping' && Number.isFinite(x.at)) {
      peer.last = now;
      this.send(peer, { type: 'pong', at: x.at });
      return;
    }
    if (x.type === 'probe' && peer.probe && x.n === peer.probe) {
      peer.probe = null;
      peer.last = now;
      const sample = Math.min(300, Math.max(0, now - peer.probeAt));
      p.rttMs = p.rttMs ? Math.min(sample, p.rttMs * 0.8 + sample * 0.2) : sample;
      return;
    }
    if (x.type === 'leave') {
      this.remove(peer, true);
      return;
    }
    if (x.type === 'voice') {
      if (!peer.radio) peer.radioSequence = -1;
      peer.radio = x.enabled === true && x.radio === true;
      if (x.enabled === true) {
        if (!p.voice) {
          peer.lastIce = 0;
          p.voice = true;
          if (peer.pairCheck) this.pairNetwork();
        }
      } else this.disableVoice(p);
      return;
    }
    if (x.type === 'signal' && p.voice) {
      const t = this.connections.get(x.to),
        other = this.match.players.get(x.to);
      if (
        t?.joined &&
        t !== peer &&
        other?.voice &&
        this.voiceAllowed(p, other) &&
        validSignal(x.payload, peer.radio && t.radio)
      )
        this.send(t, { type: 'signal', from: peer.id, payload: x.payload });
      return;
    }
    if (x.type === 'ice' && p.voice && (!peer.lastIce || now - peer.lastIce > 1000)) {
      peer.lastIce = now;
      await this.ice(peer, now);
    }
  }
  // Count only live, active, distinct opposing browsers. These counters come
  // exclusively from server ticks and resolved hits, never client totals.
  trackStandings() {
    const m = this.match;
    const active = new Map(),
      devices = new Map(),
      teams = [0, 0];
    for (const peer of this.connections.values()) {
      const device = peer.seat?.device;
      if (device) devices.set(device, (devices.get(device) || 0) + 1);
    }
    for (const peer of this.connections.values()) {
      const seat = peer.seat;
      if (!seat?.device || devices.get(seat.device) !== 1) continue;
      const player = m.players.get(seat.id);
      if (!player || player.bot || player.disconnected) continue;
      if (seat.stats?.round !== m.round)
        seat.stats = { round: m.round, ticks: 0, kills: 0, deaths: 0, team: player.team };
      if (!Number.isFinite(peer.activeAt) || (m.tick - peer.activeAt) * TICK > 5) continue;
      active.set(player.id, seat.stats);
      teams[player.team]++;
    }
    for (const stats of active.values()) if (teams[1 - stats.team]) stats.ticks++;
    for (const e of m.events) {
      if (e.type !== 'kill') continue;
      const killer = active.get(e.id),
        victim = active.get(e.target);
      if (!killer || !victim || killer.team === victim.team) continue;
      killer.kills++;
      victim.deaths++;
    }
    if (!m.finished) return;
    const winner = m.score[0] === m.score[1] ? -1 : m.score[0] > m.score[1] ? 0 : 1;
    const rows = [];
    for (const peer of this.connections.values()) {
      const seat = peer.seat,
        s = seat?.stats;
      if (
        !s ||
        s.round !== m.round ||
        devices.get(seat.device) !== 1 ||
        s.ticks * NET < 20 ||
        !(s.kills + s.deaths)
      )
        continue;
      rows.push({
        id: seat.device,
        kills: s.kills,
        deaths: s.deaths,
        win: +(s.team === winner),
        draw: +(winner < 0),
      });
    }
    if (rows.length) {
      const body = JSON.stringify({ receipt: m.matchId + ':' + m.round, map: m.mapName, rule: m.rule, rows });
      this.ctx.waitUntil(this.submitStandings(body));
    }
  }
  async submitStandings(body) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await new Promise((resolve) => setTimeout(resolve, attempt * 400));
      try {
        const result = await this.env.MATCH.getByName(STANDINGS).fetch('https://internal/record', {
          method: 'POST',
          body,
        });
        if (result.ok) return;
      } catch {}
    }
    console.warn('Standings submission failed after retries');
  }
  scores() {
    const sql = this.ctx.storage.sql;
    if (!this.schemaReady) {
      sql.exec('CREATE TABLE IF NOT EXISTS receipts (receipt TEXT PRIMARY KEY)');
      sql.exec(
        'CREATE TABLE IF NOT EXISTS careers (id TEXT PRIMARY KEY,kills INTEGER,deaths INTEGER,wins INTEGER,draws INTEGER,games INTEGER,best INTEGER,arena TEXT,mode TEXT,updated INTEGER)',
      );
      sql.exec('CREATE INDEX IF NOT EXISTS ranking ON careers(kills DESC,wins DESC,games ASC,id ASC)');
      this.schemaReady = true;
    }
    return sql;
  }
  record({ receipt, map, rule, rows }) {
    const sql = this.scores();
    const timestamp = Date.now();
    // One transaction covers the entire round. Retrying after a lost response
    // cannot count any of the same players a second time.
    this.ctx.storage.transactionSync(() => {
      const inserted = sql
        .exec('INSERT OR IGNORE INTO receipts(receipt) VALUES (?) RETURNING receipt', receipt)
        .toArray();
      if (!inserted.length) return;
      for (const row of rows)
        sql.exec(
          `INSERT INTO careers(id,kills,deaths,wins,draws,games,best,arena,mode,updated)
        VALUES (?,?,?,?,?,1,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
        kills=kills+excluded.kills, deaths=deaths+excluded.deaths,
        wins=wins+excluded.wins, draws=draws+excluded.draws, games=games+1,
        best=max(best,excluded.best), arena=excluded.arena,mode=excluded.mode,updated=excluded.updated`,
          row.id,
          row.kills,
          row.deaths,
          row.win,
          row.draw,
          row.kills,
          map,
          rule,
          timestamp,
        );
    });
    return json({ ok: true });
  }
  standings(id) {
    const sql = this.scores();
    const format = (row, position) => ({
      tag: row.id.slice(0, 6).toUpperCase(),
      position,
      kills: row.kills,
      deaths: row.deaths,
      games: row.games,
      wins: row.wins,
      draws: row.draws,
    });
    const board = sql
      .exec('SELECT * FROM careers ORDER BY kills DESC,wins DESC,games ASC,id ASC LIMIT 25')
      .toArray()
      .map((row, i) => ({ ...format(row, i + 1), self: row.id === id }));
    const row = id && sql.exec('SELECT * FROM careers WHERE id=?', id).toArray()[0];
    let career = null;
    if (row) {
      const position =
        board.find((p) => p.self)?.position ??
        sql
          .exec(
            `SELECT count(*)+1 AS pos FROM careers WHERE
         kills>? OR (kills=? AND (wins>? OR (wins=? AND (games<? OR (games=? AND id<?)))))`,
            row.kills,
            row.kills,
            row.wins,
            row.wins,
            row.games,
            row.games,
            id,
          )
          .one().pos;
      career = {
        ...format(row, position),
        best: row.best,
        arena: row.arena,
        mode: row.mode,
        updated: row.updated,
      };
    }
    return json({ board, career, tag: id ? id.slice(0, 6).toUpperCase() : null });
  }
  // One shared, lossless delta per team. Each stream carries only what that
  // team could see or hear. Ordered WebSockets provide the baseline. A skipped
  // frame, roster change, side change or reconnect forces a complete snapshot.
  broadcast(state) {
    if (this.veiledMatch !== this.match) {
      this.veiledMatch = this.match;
      this.veil = createVeil();
      this.streams = [{}, {}];
    }
    const watching = [[], []];
    for (const peer of this.connections.values())
      if (peer.joined) watching[this.match.players.get(peer.id)?.team ? 1 : 0].push(peer);
    const map = matchMap(this.match.mapName, this.match.zone),
      seconds = state.tick * TICK;
    for (const team of [0, 1]) {
      if (!watching[team].length) {
        this.streams[team].previous = null;
        continue;
      }
      // Sight lines are checked ten times a second, on alternating frames.
      const check = Math.round(state.tick / ticks(NET)) % 3 === team;
      this.stream(this.streams[team], team, watching[team], this.veil.view(state, team, seconds, map, check));
    }
  }
  stream(line, team, peers, state) {
    const previous = line.previous;
    const players = state.players;
    const changed =
      !previous ||
      state.round !== previous.round ||
      players.length !== previous.players.length ||
      players.some((p, i) => p.id !== previous.players[i].id);
    if (changed) line.columns = Object.keys(players[0] || {});
    const columns = line.columns;
    // Match-wide values change far less often than players. Send only new ones.
    const shared = {},
      changes = {};
    for (const key in state) {
      if (key === 'players' || key === 'type' || key === 'tick') continue;
      shared[key] = JSON.stringify(state[key]);
      if (key === 'events' ? state.events.length : shared[key] !== line.shared?.[key]) changes[key] = state[key];
    }
    line.shared = shared;
    let full, packed, legacy;
    for (const peer of peers) {
      if (peer.server.bufferedAmount > 65536) continue;
      if (!peer.packed) {
        legacy ??= JSON.stringify(state);
        this.send(peer, legacy);
        continue;
      }
      if (changed || state.tick % ticks(6) === 0 || columns.length > 64 || peer.base !== previous.tick || peer.line !== team) {
        full ??= JSON.stringify({ ...state, columns });
        this.send(peer, full);
      } else {
        if (!packed) {
          const rows = [];
          for (let i = 0; i < players.length; i++) {
            const p = players[i],
              old = previous.players[i];
            const row = [i, 0, 0];
            for (let j = 0; j < columns.length; j++) {
              const key = columns[j];
              if (p[key] === old[key]) continue;
              row[j < 32 ? 1 : 2] |= 1 << j % 32;
              row.push(p[key]);
            }
            if (row.length > 3) rows.push(row);
          }
          packed = JSON.stringify({ ...changes, type: 'patch', tick: state.tick, base: previous.tick, rows });
        }
        this.send(peer, packed);
      }
      peer.base = state.tick;
      peer.line = team;
    }
    line.previous = state;
  }
  step() {
    if (!this.match) return;
    const now = Date.now();
    for (const peer of this.connections.values()) {
      if (now - peer.last > 15000 || (!peer.joined && now - peer.started > 8000)) {
        this.remove(peer, false, 1001, 'Idle');
        continue;
      }
      if (peer.joined && now - peer.probeAt >= 2500) {
        peer.probe = crypto.randomUUID();
        peer.probeAt = now;
        this.send(peer, { type: 'probe', n: peer.probe });
      }
    }
    for (const seat of this.seats.values()) if (seat.expires <= now) this.release(seat);
    this.maybeStop();
    if (!this.match || !this.seats.size) return;
    if (this.match.tick % ticks(2) < 2) syncBots(this.match);
    const playing = !this.match.finished;
    advanceFrame(this.match);
    if (playing && this.publicRoom) this.trackStandings();
    if (!this.connections.size) return;
    const m = this.match,
      state = snapshot(m);
    state.voiceScope = m.voiceScope;
    if (m.voiceScope === 'squad') {
      state.mixedSquad = !this.publicRoom;
      for (const p of state.players) p.squad = m.players.get(p.id)?.squad || 0;
    }
    this.broadcast(state);
  }
}
