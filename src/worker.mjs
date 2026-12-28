import { DurableObject } from 'cloudflare:workers';
import {
  VERSION,
  MAPS,
  WEAPONS,
  TICK,
  createMatch,
  addPlayer,
  applyInput,
  advance,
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
    if (u.pathname === '/api/match') {
      if (r.method !== 'GET' || r.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
        return json({ error: 'WebSocket required' }, 426);
      if (!sameOrigin(r)) return json({ error: 'Origin refused' }, 403);
      const room = u.searchParams.get('room') || 'PUBLIC',
        map = u.searchParams.get('map') || 'harbor',
        rule = u.searchParams.get('rule') || 'engagement';
      const compatible = map === 'crossing' ? rule === 'crossing' : ['engagement', 'control', 'confirmed', 'arsenal','precision','patrol'].includes(rule);
      if (!/^[A-Z0-9]{4,10}$/.test(room) || !validKey(MAPS, map) || !compatible)
        return json({ error: 'Invalid room' }, 400);
      if (env.JOIN_LIMIT) {
        const check = await env.JOIN_LIMIT.limit({ key: r.headers.get('CF-Connecting-IP') || 'unknown' });
        if (!check.success) return json({ error: 'Connection limit. Try again in a minute.' }, 429);
      }
      return env.MATCH.getByName(room + ':' + map + ':' + rule).fetch(r);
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
    ? text.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Cs}\s]+/gu, ' ').trim()
    : '';
function blockList(values) {
  return new Set(Array.isArray(values) ? values.slice(0, 100).filter((v) =>
    typeof v === 'string' && /^[a-f0-9-]{32,36}$/.test(v)) : []);
}
function consume(bucket, now, capacity, period) {
  bucket.credit = Math.min(capacity, bucket.credit + Math.max(0, now - bucket.at) / period);
  bucket.at = now;
  if (bucket.credit < 1) return false;
  bucket.credit--;
  return true;
}
const notice = (message) => ({type:'chat-error',message});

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
    // Leave a few unauthenticated slots so a full room can still resume a seat.
    if (this.connections.size >= MAX_PLAYERS + 4) return json({ error: 'Match busy' }, 503);
    if (!this.match) {
      this.match = createMatch(
        url.searchParams.get('map') || 'harbor',
        'team',
        5,
        url.searchParams.get('rule') || 'engagement',
      );
      this.match.voiceScope = (url.searchParams.get('room') || 'PUBLIC') === 'PUBLIC' ? 'team' : 'room';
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
    });
    if (!this.timer) this.timer = setInterval(() => this.step(), TICK * 1000);
    return new Response(null, { status: 101, webSocket: client });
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
    this.connections.set(id,peer);
    const now = Date.now();
    this.worldQuota ??= { credit: 8, at: now };
    this.speakerQuota ??= new Map();
    for (const [key,bucket] of this.speakerQuota) {
      if (now - bucket.at > 30000 && !this.connections.has(key)) this.speakerQuota.delete(key);
    }
    const quota = this.speakerQuota.get(id) ?? { credit: 2, at: now };
    this.speakerQuota.set(id, quota);
    server.addEventListener('close', () => this.remove(peer));
    server.addEventListener('error', () => this.remove(peer));
    server.addEventListener('message', ({data}) => {
      const text = cleanText(data);
      if (!text || !this.current(peer)) return;
      const time = Date.now();
      if (!consume(quota,time,2,4000) || !consume(this.worldQuota,time,8,350))
        return this.send(peer,notice('World chat is busy. Try again in a few seconds.'));
      const packet = JSON.stringify({type:'chat',channel:'world',from:id,name,text});
      for (const receiver of this.connections.values())
        if (!(receiver.server.bufferedAmount > 16384)) this.send(receiver, packet);
    });
    return new Response(null, {status:101, webSocket:client});
  }
  closeWorld(peer) {
    const session = peer.world;
    peer.world = null;
    try {session?.socket?.close(1000,'unsubscribe');} catch {}
  }
  async subscribe(peer,p,x,now) {
    const unavailable = {type:'world',enabled:false};
    if (x.enabled !== true) {
      this.closeWorld(peer);
      return this.send(peer, unavailable);
    }
    if (peer.world) return;
    if (!peer.chatEnabled || typeof x.credential !== 'string' ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x.credential) ||
      now - (peer.seat.worldAttempt || 0) < 2000) return this.send(peer,unavailable);
    peer.seat.worldAttempt = now;
    const session = peer.world = {};
    const active = () => this.current(peer) && peer.world === session;
    const end = () => {
      if (!active()) return;
      this.closeWorld(peer);
      this.send(peer, unavailable);
    };
    try {
      // Only this pseudonym, the callsign, and the text reach the shared
      // channel. The browser credential never enters storage or another room.
      const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode('cow-world-v1/'+x.credential));
      const id = Array.from(new Uint8Array(hash,0,16), b => b.toString(16).padStart(2,'0')).join('');
      if (!active()) return;
      const response = await this.env.MATCH.getByName('world:v1').fetch('https://internal/world',{
        headers:{Upgrade:'websocket','x-player':id,'x-name':encodeURIComponent(p.name)}
      });
      const socket = session.socket = response.webSocket;
      if (!socket) return end();
      socket.accept();
      if (!active()) return socket.close(1000,'cancelled');
      socket.addEventListener('close', end);
      socket.addEventListener('error', end);
      socket.addEventListener('message', ({data}) => {
        if (!active() || !peer.chatEnabled || peer.server.bufferedAmount > 16384) return;
        const event = JSON.parse(data);
        if (!peer.chatMuted.has(event.from)) this.send(peer,data);
      });
      this.send(peer, {type:'world',enabled:true,id});
    } catch {end();}
  }
  chat(peer, p, x, now) {
    const quota = peer.seat.chatQuota ??= {credit:4,at:now};
    if (!consume(quota,now,4,1500)) {
      if (now - (quota.warned || 0) >= 1500) {
        quota.warned = now;
        this.send(peer,notice('Slow down. Try again in two seconds.'));
      }
      return;
    }
    if (!peer.chatEnabled || p.bot || p.disconnected) return;
    const {channel,to} = x;
    const text = cleanText(x.text);
    if (!text || !['team','all','direct','world'].includes(channel) ||
        (channel === 'direct' ? typeof to !== 'string' : to !== undefined))
      return this.send(peer,notice('Choose a channel and enter up to 140 characters.'));
    if (channel === 'world') {
      const socket = peer.world?.socket;
      if (socket?.readyState === 1) {
        try {socket.send(text); return;} catch {}
      }
      return this.send(peer,notice('Join World to send a public message.'));
    }
    const packet = {type:'chat',channel,from:peer.id,name:p.name,text};
    let count = 0;
    for (const other of this.connections.values()) {
      if (other === peer || !other.chatEnabled || !other.joined || other.chatMuted.has(peer.id) ||
          peer.chatMuted.has(other.id) || other.server.bufferedAmount > 16384) continue;
      const target = this.match.players.get(other.id);
      if (!target || target.bot || target.disconnected || (channel === 'team' && p.team !== target.team)) continue;
      if (channel === 'direct') {
        if (to !== other.id) continue;
        packet.to = to;
        packet.recipient = target.name;
      }
      this.send(other,packet);
      count++;
    }
    this.send(peer,count ? packet : notice(channel === 'direct' ? 'Player unavailable.' : 'No listeners in this channel.'));
  }
  pairNetwork() {
    if (this.match.voiceScope!=='room') return;
    const testers = Array.from(this.connections.values()).filter(client=>client.joined && client.pairCheck);
    if (testers.length!==2 || !testers.every(client=>this.match.players.get(client.id)?.voice)) return;
    const [a,b] = testers;
    const result = {
      type:'pair-network',
      differentAS:a.asn && b.asn ? a.asn!==b.asn:null,
      differentIP:a.ip!=='unknown' && b.ip!=='unknown' ? a.ip!==b.ip:null,
    };
    for (const target of testers) this.send(target,result);
  }
  disableVoice(p) {
    if (!p?.voice) return;
    p.voice = false;
    // A mute/unmute can occur between two snapshots. Promptly terminate the
    // old peer so a fresh opt-in always gets a fresh negotiation.
    for (const t of this.connections.values()) {
      const other = t.joined && this.match.players.get(t.id);
      if (other?.voice && (this.match.voiceScope === 'room' || p.team === other.team))
        this.send(t, { type: 'voice-ended', from: p.id });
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
      if (this.match.voiceScope !== 'room' && sender.team !== other.team) continue;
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
      if (this.seats.size >= MAX_PLAYERS) {
        this.send(peer, { type: 'full' });
        this.remove(peer, true, 4002, 'Match full');
        return;
      }
      const name =
        (typeof x.name === 'string' ? x.name : '')
          .replace(/[^\p{L}\p{N} _.-]/gu, '')
          .trim()
          .slice(0, 18) || 'Operator';
      addPlayer(this.match, peer.id, name, validKey(WEAPONS, x.weapon) ? x.weapon : 'VELA');
      seat = { id: peer.id, token: crypto.randomUUID(), expires: Infinity, iceAt: 0 };
      this.seats.set(seat.token, seat);
      syncBots(this.match);
    }
    peer.joined = true;
    peer.seat = seat;
    peer.pairCheck = x.pairCheck === true;
    peer.chatEnabled = false;
    peer.chatMuted = new Set();
    this.send(peer, {
      type: 'welcome',
      id: peer.id,
      room: this.match.mapName,
      resume: seat.token,
      resumed,
      voiceScope: this.match.voiceScope,
    });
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
    peer.tokens = Math.min(125, peer.tokens + (now - peer.stamp) * 0.05);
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
    if (x.type === 'world') return this.subscribe(peer,p,x,now);
    if (x.type === 'chat') return this.chat(peer,p,x,now);
    if (x.type === 'input') {
      if (applyInput(this.match, p, x)) peer.last = now;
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
        if(!p.voice) {
          peer.lastIce = 0;
          p.voice = true;
          if(peer.pairCheck) this.pairNetwork();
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
        (this.match.voiceScope === 'room' || other.team === p.team) &&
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
    if (this.match.tick % 40 === 0) syncBots(this.match);
    advance(this.match);
    if (!this.connections.size) return;
    const data = JSON.stringify(snapshot(this.match));
    for (const p of this.connections.values()) if (p.joined) this.send(p, data);
  }
}
