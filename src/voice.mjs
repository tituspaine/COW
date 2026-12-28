import { createRadio } from './radio.mjs';

// A separate, anonymous ranking credential. Never put it in share links,
// public player snapshots, WebRTC messages or chat.
export function rankToken() {
  try {
    const key = 'cow:standings-device';
    let device = localStorage.getItem(key);
    if (!device) {
      device = crypto.randomUUID();
      localStorage.setItem(key, device);
    }
    return device;
  } catch {
    return '';
  }
}

export function unpackPlayers(packet, previous) {
  if (packet.type === 'state') {
    const { players, columns, ...match } = packet;
    return { tick: packet.tick, columns, players, match };
  }
  if (packet.base !== previous?.tick || !previous?.columns) return null;
  const players = previous.players.slice();
  const columns = previous.columns;
  for (const row of packet.rows) {
    const p = (players[row[0]] = { ...players[row[0]] });
    let i = 3;
    for (let j = 0; j < columns.length; j++)
      if (row[j < 32 ? 1 : 2] & (1 << j % 32)) p[columns[j]] = row[i++];
  }
  const { rows, base, ...changes } = packet;
  // Events belong to one packet. Everything else holds until it changes.
  const match = { ...previous.match, events: [], ...changes, type: 'state' };
  return { tick: packet.tick, columns, players, match };
}

// One transport per mounted game. Tokens never leave this closure except to
// rejoin the same room. Explicit leave always discards them.
export function createTransport({
  onWelcome,
  onState,
  onPing,
  onNetwork,
  onLeave,
  onChat = () => {},
  voiceButton,
  voiceStatus,
  relayOnly = false,
  onPairNetwork,
  pairTest,
}) {
  let options = null,
    ws = null,
    ready = false,
    token = null,
    shard = 0,
    watchdog = 0,
    retry = 0,
    failures = 0,
    lastPacket = 0,
    lastPing = 0;
  const send = (message) => {
    const limit = message.type === 'radio' ? 2500 : message.type === 'input' ? 16384 : 65536;
    if (!ready || ws?.readyState !== WebSocket.OPEN || ws.bufferedAmount > limit) return false;
    try {
      ws.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  };
  const voice = createVoice(voiceButton, voiceStatus, send, relayOnly, pairTest);
  const chatButton = document.getElementById('chatButton');
  let chat, chatId;
  if (chatButton) {
    chatButton.disabled = true;
    import('./chat.mjs')
      .then(({ createChat }) => {
        chat = createChat(chatButton, send, onChat);
        if (ready) chat.reset(chatId);
      })
      .catch(() => {
        chatButton.textContent = 'CHAT N/A';
      });
  }
  function stop() {
    clearInterval(watchdog);
    clearTimeout(retry);
    chat?.stop();
    voice.stop();
    voice.clearMutes();
    voiceButton.disabled = true;
    send({ type: 'leave' });
    const prev = ws;
    ws = null;
    options = null;
    token = null;
    shard = 0;
    ready = false;
    failures = 0;
    try {
      prev?.close(1000, 'leave');
    } catch {}
  }
  function fail(text) {
    stop();
    onLeave(text);
  }
  function retryConnection(socket) {
    if (!options || ws !== socket) return;
    ws = null;
    ready = false;
    chat?.stop(true);
    voice.stop('MIC OFF · RECONNECTING');
    voiceButton.disabled = true;
    try {
      socket.close();
    } catch {}
    if (++failures > 5) return fail('Connection lost. Rejoin your match or try offline practice.');
    onNetwork('RECONNECTING · ' + failures + '/5');
    clearTimeout(retry);
    retry = setTimeout(connect, Math.min(3000, 200 * 2 ** (failures - 1)) + Math.random() * 160);
  }
  function connect() {
    if (!options || ws) return;
    clearTimeout(retry);
    const { map, rule, name, weapon, room, builds, gear, side } = options;
    const url = new URL('/api/match', location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.search = new URLSearchParams({ map, rule, room, ...(shard && token ? { shard } : {}) });
    try {
      ws = new WebSocket(url);
    } catch {
      return fail('Cannot open a match in this browser.');
    }
    const socket = ws;
    let voiceScope, previous;
    lastPacket = performance.now();
    lastPing = 0;
    socket.onmessage = (ev) => {
      if (socket !== ws) return;
      let m;
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (m.type === 'hello') {
        voiceScope = m.voiceScope;
        shard = m.shard || 0;
        socket.send(
          JSON.stringify({
            type: 'join',
            name,
            weapon,
            builds,
            gear,
            side,
            codec: 'patch1',
            device: room === 'PUBLIC' && !pairTest ? rankToken() : undefined,
            resume: token,
            pairCheck: onPairNetwork ? true : undefined,
          }),
        );
        return;
      }
      if (m.type === 'full' && shard) {
        // The held seat expired and someone took it. Look for another match.
        token = null;
        return;
      }
      if (m.type === 'full') return fail('This match is full. Try another match code.');
      if (m.type === 'welcome') {
        ready = true;
        token = m.resume;
        chatId = m.id;
        chat?.reset(chatId);
        voice.reset(m.id, m.voiceScope || voiceScope, m.squad, m.mixedSquad);
        onWelcome(m);
        return;
      }
      if (!ready) return;
      if (m.type === 'state' || m.type === 'patch') {
        previous = unpackPlayers(m, previous);
        if (!previous) {
          send({ type: 'sync' });
          return;
        }
        m = { ...previous.match, players: previous.players };
        failures = 0;
        lastPacket = performance.now();
        voice.update(m.players);
        chat?.update(m.players);
        onState(m);
      } else if (m.type === 'probe') send({ type: 'probe', n: m.n });
      else if (m.type === 'pair-network') onPairNetwork?.(m);
      else if (m.type === 'pong') onPing(Math.max(0, Math.round(performance.now() - m.at)));
      else if (['chat', 'chat-error', 'world'].includes(m.type)) chat?.message(m);
      else if (['ice', 'signal', 'voice-ended', 'radio'].includes(m.type)) voice.message(m);
    };
    socket.onclose = (e) => {
      if (socket !== ws) return;
      if (e.code === 4001) return fail('The match resumed on another connection.');
      if (e.code === 4002 && shard) return retryConnection(socket);
      if (e.code === 4002) return fail('This match is full. Try another code.');
      if (e.code === 1008 || e.code === 1009) return fail('Connection limit reached. Try again in a minute.');
      retryConnection(socket);
    };
    socket.onerror = () => {
      if (ws === socket) onNetwork('NETWORK INTERRUPTED');
    };
  }
  function check() {
    if (!options || !ws) return;
    const now = performance.now();
    if (now - lastPacket > (ready ? 5000 : 8500) || ws.bufferedAmount > 180000) return retryConnection(ws);
    if (ready && now - lastPing >= 2400) {
      lastPing = now;
      send({ type: 'ping', at: now });
    }
  }
  function start(next) {
    stop();
    options = next;
    onNetwork('CONNECTING · ' + next.room);
    watchdog = setInterval(check, 500);
    connect();
  }
  window.addEventListener('online', () => {
    if (options && !ws) connect();
    else check();
  });
  window.addEventListener('pagehide', () => voice.stop());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (voice.active()) voice.stop('MIC OFF · TAP TO REJOIN');
    } else check();
  });
  return { start, stop, send, setMuted: voice.setMuted, isMuted: voice.isMuted };
}

function createVoice(button, status, send, relayOnly, pairTest) {
  function routeMic(active) {
    if (pairTest) return;
    try {
      if (navigator.audioSession) navigator.audioSession.type = active ? 'play-and-record' : 'playback';
    } catch {}
  }

  let id,
    scope,
    squad,
    mixedSquad,
    roster = [],
    stream = null,
    radio = null,
    requesting = false,
    servers = null,
    epoch = 0,
    refresh = 0,
    deadline = 0,
    monitor = 0,
    interruption = 0,
    sequence = 0;
  const peers = new Map(),
    muted = new Set(),
    inbox = [];
  function setMuted(pid, value) {
    if (!pid || pid === id) return;
    if (value) muted.add(pid);
    else muted.delete(pid);
    const p = peers.get(pid);
    if (p) {
      p.audio.muted = !!pairTest || !!value;
      p.blocked = false;
      p.lastAudio = 0;
      if (value) radio?.drop(pid);
      else if (!p.radioActive && p.audio.srcObject) play(p);
      text();
    }
  }
  function message(text) {
    if (status.textContent !== text) status.textContent = text;
  }
  function text() {
    if (!stream) return;
    const scopeName = scope === 'squad' ? 'SQUAD ' + squad : scope === 'room' ? 'ROOM' : 'TEAM';
    const now = performance.now();
    if (stream.getAudioTracks()[0]?.muted) return message('MIC INTERRUPTED · TAP TO STOP');
    let connected = 0,
      viaMatch = 0,
      silenced = 0,
      blocked = false;
    for (const p of peers.values()) {
      if (muted.has(p.pid)) {
        silenced++;
        continue;
      }
      if (p.lastAudio && now - p.lastAudio < 3200 && !p.blocked) connected++;
      if (p.radioActive) viaMatch++;
      blocked ||= p.blocked || (p.radioActive && !radio?.running());
    }
    if (blocked) return message('TAP PLAY AREA TO HEAR VOICE');
    const detail = !servers
      ? 'CONNECTING'
      : !peers.size
        ? 'WAITING FOR PLAYERS'
        : silenced === peers.size
          ? 'MUTED'
          : connected
            ? connected + ' RECEIVING'
            : 'LINKING';
    message(scopeName + ' VOICE · ' + detail + (viaMatch ? ' · RADIO' : ''));
  }
  function drop(pid) {
    const p = peers.get(pid);
    if (!p) return;
    peers.delete(pid);
    radio?.drop(pid);
    clearTimeout(p.backup);
    clearTimeout(p.timer);
    p.pc.ontrack =
      p.pc.onicecandidate =
      p.pc.onconnectionstatechange =
      p.pc.oniceconnectionstatechange =
        null;
    p.pc.close();
    p.testAudio?.close();
    p.testAudio = null;
    p.audio.srcObject = null;
    p.audio.remove();
  }
  function stop(msg = '') {
    epoch++;
    requesting = false;
    clearTimeout(refresh);
    clearTimeout(deadline);
    clearInterval(monitor);
    clearTimeout(interruption);
    if (stream) {
      send({ type: 'voice', enabled: false });
      for (const track of stream.getTracks()) {
        track.onended = track.onmute = track.onunmute = null;
        track.stop();
      }
      routeMic(false);
    }
    stream = null;
    radio?.close();
    radio = null;
    servers = null;
    inbox.length = 0;
    for (const pid of peers.keys()) drop(pid);
    button.textContent = 'MIC OFF';
    button.classList.remove('on');
    button.setAttribute('aria-pressed', 'false');
    message(msg);
  }
  function setServers(list, ms) {
    if (!stream) return;
    clearTimeout(deadline);
    clearTimeout(refresh);
    servers = list;
    const config = { iceServers: servers, iceTransportPolicy: relayOnly ? 'relay' : 'all' };
    for (const p of peers.values()) {
      if (p.radioActive) continue;
      try {
        p.pc.setConfiguration(config);
      } catch {
        scheduleRestart(p, 200);
      }
    }
    refresh = setTimeout(requestIce, ms);
    sync();
    text();
  }
  function requestIce() {
    if (!stream) return;
    send({ type: 'ice' });
    clearTimeout(deadline);
    deadline = setTimeout(() => {
      if (!stream) return;
      if (servers) refresh = setTimeout(requestIce, 10000);
      else setServers([{ urls: 'stun:stun.cloudflare.com:3478' }], 10000);
    }, 7700);
  }
  button.onclick = async () => {
    if (stream || requesting) {
      stop();
      return;
    }
    if ((!pairTest && !navigator.mediaDevices?.getUserMedia) || !window.RTCPeerConnection) {
      message('VOICE UNAVAILABLE HERE');
      return;
    }
    requesting = true;
    const gen = ++epoch;
    // Unlock playback in the mic gesture on iOS. No sound is captured for
    // the backup until an eligible WebRTC connection actually stalls.
    if (!relayOnly) {
      try {
        radio = createRadio((data, at) => {
          if (gen !== epoch || !stream || document.hidden) return;
          const to = [];
          for (const p of peers.values()) {
            if (p.radioActive && canHear(p.pid)) to.push(p.pid);
          }
          if (to.length) send({ type: 'radio', to, data, seq: ++sequence, at });
        }, pairTest);
      } catch {}
    }
    button.textContent = 'CANCEL';
    message(pairTest ? 'STARTING TEST' : 'ALLOW MICROPHONE');
    try {
      const media = pairTest
        ? await pairTest.stream()
        : await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
            video: false,
          });
      if (gen !== epoch || document.hidden) {
        media.getTracks().forEach((t) => t.stop());
        if (gen === epoch) stop();
        return;
      }
      stream = media;
      requesting = false;
      const track = media.getAudioTracks()[0];
      if (!track || track.readyState === 'ended') return stop('MIC UNAVAILABLE');
      routeMic(true);
      track.onended = () => {
        if (gen === epoch) stop('MIC INTERRUPTED · TAP TO REJOIN');
      };
      track.onmute = () => {
        if (gen !== epoch) return;
        text();
        clearTimeout(interruption);
        interruption = setTimeout(() => {
          if (gen === epoch && track.muted) stop('MIC INTERRUPTED · TAP TO REJOIN');
        }, 4500);
      };
      track.onunmute = () => {
        if (gen !== epoch) return;
        clearTimeout(interruption);
        text();
      };
      if (!send({ type: 'voice', enabled: true, radio: !!radio })) return stop('RECONNECT TO USE MIC');
      button.textContent = 'MIC ON';
      button.classList.add('on');
      button.setAttribute('aria-pressed', 'true');
      monitor = setInterval(checkMedia, 1000);
      requestIce();
      text();
    } catch (e) {
      if (gen === epoch)
        stop(
          e.name === 'NotAllowedError'
            ? 'ALLOW MIC IN SITE SETTINGS'
            : e.name === 'NotFoundError'
              ? 'NO MICROPHONE FOUND'
              : 'MIC UNAVAILABLE · TRY AGAIN',
        );
    }
  };
  function current(p) {
    return peers.get(p.pid) === p && !!stream;
  }
  function canHear(pid) {
    const self = roster.find((p) => p.id === id),
      other = roster.find((p) => p.id === pid);
    return (
      self &&
      other &&
      other.id !== id &&
      other.voice &&
      !other.bot &&
      !other.disconnected &&
      (scope === 'squad'
        ? squad && squad === other.squad && (mixedSquad || self.team === other.team)
        : scope === 'room' || self.team === other.team)
    );
  }
  function post(p, payload) {
    return current(p) && send({ type: 'signal', to: p.pid, payload: { ...payload, sid: p.sid } });
  }
  // A negotiated connection does not establish that incoming media arrived.
  // Use progress in RTP counters and playback, or completed Web Audio buffers.
  async function checkRtc(p) {
    if (p.polling || !p.connected || !p.audio.srcObject) return;
    p.polling = true;
    try {
      const stats = await p.pc.getStats();
      if (!current(p) || p.radioActive) return;
      let packets = 0,
        energy = 0;
      stats.forEach((s) => {
        if (s.type === 'inbound-rtp' && (s.kind || s.mediaType) === 'audio') {
          packets += s.packetsReceived || 0;
          if (pairTest) energy += s.totalAudioEnergy || 0;
        }
      });
      if (packets > p.packets) {
        if (pairTest && (energy > (p.energy || 0) || p.testAudio?.active())) pairTest.received('WebRTC');
        p.energy = energy;
        p.lastWire = performance.now();
        if (!p.audio.paused && p.audio.currentTime > p.audioTime && !muted.has(p.pid)) {
          p.lastAudio = p.lastWire;
          p.blocked = false;
        } else if (p.audio.paused && !muted.has(p.pid)) p.blocked = true;
      }
      p.audioTime = p.audio.currentTime;
      p.packets = packets;
    } catch {
      // Some browser versions expose no stats for a track being replaced.
    } finally {
      p.polling = false;
    }
  }
  function checkMedia() {
    const now = performance.now();
    for (const p of peers.values()) {
      if (!p.radioActive) checkRtc(p);
      if (!p.connected || now - p.lastWire < 7000 || !canHear(p.pid)) continue;
      p.lastWire = now;
      if (p.radioActive || !radio) {
        if (id < p.pid) dial(p.pid);
        else post(p, { restart: true });
      } else if (id < p.pid) {
        p.connected = false;
        backup(p);
        scheduleRestart(p, 7200);
      } else post(p, { restart: true });
    }
    text();
  }
  function scheduleRestart(p, delay) {
    if (!current(p) || p.radioActive) return;
    clearTimeout(p.timer);
    p.timer = setTimeout(() => {
      if (!current(p) || !canHear(p.pid) || p.radioActive) return;
      if (id < p.pid) dial(p.pid);
      else {
        post(p, { restart: true });
        scheduleRestart(p, 10500);
      }
    }, delay);
  }
  // The offerer initiates fallback. Keep trying WebRTC until both endpoints
  // have started their audio worklets and confirmed the same session ID.
  async function backup(p, accepted = false) {
    if (!current(p) || !radio || !canHear(p.pid) || p.radioActive) return;
    if (!accepted && (p.connected || id > p.pid)) return;
    try {
      if (!p.radioReady) {
        await radio.start(stream);
        if (!current(p) || !canHear(p.pid) || p.radioActive) return;
        p.radioReady = true;
      }
      if (!accepted && p.connected) return;
      if ((id > p.pid || !accepted) && !post(p, { radio: true })) {
        scheduleRestart(p, 1200);
        return;
      }
      if (!accepted) return;
      clearTimeout(p.timer);
      clearTimeout(p.backup);
      p.radioActive = true;
      p.connected = true;
      p.lastAudio = 0;
      p.lastWire = performance.now();
      p.blocked = false;
      p.pc.ontrack =
        p.pc.onicecandidate =
        p.pc.onconnectionstatechange =
        p.pc.oniceconnectionstatechange =
          null;
      p.pc.close();
      p.testAudio?.close();
      p.testAudio = null;
      p.audio.srcObject = null;
      p.audio.remove();
      text();
    } catch {
      if (current(p) && !p.connected) scheduleRestart(p, 1800);
    }
  }
  function play(p) {
    if (!current(p)) return;
    p.audio
      .play()
      .then(() => {
        if (current(p) && !p.radioActive) {
          p.blocked = false;
          text();
        }
      })
      .catch(() => {
        if (current(p) && !p.radioActive) {
          p.blocked = true;
          text();
        }
      });
  }
  document.addEventListener(
    'pointerdown',
    () => {
      radio?.resume();
      for (const p of peers.values()) if (p.blocked) play(p);
    },
    { passive: true },
  );
  function make(pid, sid) {
    drop(pid);
    let pc;
    try {
      pc = new RTCPeerConnection({ iceServers: servers, iceTransportPolicy: relayOnly ? 'relay' : 'all' });
    } catch {
      message('VOICE CONNECTION UNAVAILABLE');
      return null;
    }
    const audio = document.createElement('audio');
    audio.autoplay = true;
    audio.muted = !!pairTest || muted.has(pid);
    if (pairTest) {
      try {
        audio.volume = 0;
      } catch {}
    }
    audio.playsInline = true;
    audio.hidden = true;
    document.body.append(audio);
    const p = {
      pid,
      sid,
      pc,
      audio,
      remote: [],
      local: [],
      announced: false,
      timer: 0,
      connected: false,
      packets: 0,
      audioTime: 0,
      lastAudio: 0,
      lastWire: performance.now(),
      lastSeq: -1,
      minLag: Infinity,
      blocked: false,
      chain: Promise.resolve(),
    };
    peers.set(pid, p);
    for (const track of stream.getAudioTracks()) pc.addTrack(track, stream);
    pc.onicecandidate = (e) => {
      if (!e.candidate || !current(p)) return;
      const candidate = e.candidate.toJSON();
      if (p.announced) post(p, { candidate });
      else p.local.push(candidate);
    };
    pc.ontrack = (e) => {
      if (!current(p)) return;
      audio.srcObject = e.streams[0] || new MediaStream([e.track]);
      if (pairTest?.monitor) {
        p.testAudio?.close();
        p.testAudio = pairTest.monitor(audio.srcObject);
      }
      play(p);
    };
    const changed = () => {
      if (!current(p)) return;
      const state = pc.connectionState || pc.iceConnectionState;
      const wasConnected = p.connected;
      p.connected = state === 'connected' || state === 'completed';
      if (p.connected) {
        if (!wasConnected) p.lastWire = performance.now();
        clearTimeout(p.timer);
        clearTimeout(p.backup);
      } else if (state === 'failed' || state === 'disconnected') {
        p.lastAudio = 0;
        clearTimeout(p.backup);
        p.backup = setTimeout(() => backup(p), state === 'failed' ? 0 : 1900);
        scheduleRestart(p, radio ? 7200 : 3500);
      }
      text();
    };
    pc.oniceconnectionstatechange = pc.onconnectionstatechange = changed;
    p.backup = setTimeout(() => backup(p), 3800);
    scheduleRestart(p, 13500);
    return p;
  }
  async function describe(p, offer) {
    const { pc } = p;
    const desc = offer ? await pc.createOffer() : await pc.createAnswer();
    if (!current(p)) return;
    await pc.setLocalDescription(desc);
    if (!current(p)) return;
    post(p, { description: pc.localDescription.toJSON() });
    p.announced = true;
    for (const candidate of p.local) post(p, { candidate });
    p.local.length = 0;
  }
  function dial(pid) {
    const p = make(pid, crypto.randomUUID());
    if (!p) return;
    p.chain = describe(p, true).catch(() => scheduleRestart(p, 1800));
  }
  function signal(m) {
    const { from: pid, payload: d } = m;
    let p = peers.get(pid);
    if (d.radio === true) {
      if (p && p.sid === d.sid && (id > pid || p.radioReady)) backup(p, true);
      return;
    }
    // A single, deterministic offerer per pair eliminates offer glare. A fresh
    // negotiation ID keeps delayed ICE candidates off the replacement session.
    if (d.restart) {
      if (id < pid && (!p || p.sid === d.sid)) dial(pid);
      return;
    }
    if (p?.radioActive && p.sid === d.sid) return;
    const offer = d.description?.type === 'offer';
    if (offer) {
      if (id < pid || (p && p.sid === d.sid)) return;
      p = make(pid, d.sid);
    }
    if (!p || (d.sid && p.sid !== d.sid)) return;
    p.chain = p.chain
      .then(async () => {
        if (!current(p)) return;
        const { pc } = p;
        if (d.description) {
          if (!offer && (id > pid || pc.signalingState !== 'have-local-offer')) return;
          await pc.setRemoteDescription(d.description);
          for (const c of p.remote) await pc.addIceCandidate(c).catch(() => {});
          p.remote.length = 0;
          if (offer && current(p)) await describe(p, false);
        } else if (d.candidate) {
          if (pc.remoteDescription) await pc.addIceCandidate(d.candidate).catch(() => {});
          else if (p.remote.length < 64) p.remote.push(d.candidate);
        }
      })
      .catch(() => scheduleRestart(p, 1800));
  }
  function sync() {
    if (!stream || !servers) return;
    for (const pid of peers.keys()) if (!canHear(pid)) drop(pid);
    for (let i = 0; i < inbox.length; ) {
      const msg = inbox[i];
      if (canHear(msg.from)) {
        inbox.splice(i, 1);
        signal(msg);
      } else if (performance.now() - msg.time > 2500) inbox.splice(i, 1);
      else i++;
    }
    for (const other of roster)
      if (id < other.id && canHear(other.id) && !peers.has(other.id)) dial(other.id);
    text();
  }
  return {
    setMuted,
    isMuted: (pid) => muted.has(pid),
    clearMutes: () => muted.clear(),
    reset(newId, newScope, group, mixed) {
      stop();
      id = newId;
      scope = newScope || 'team';
      squad = group;
      mixedSquad = mixed;
      roster = [];
      button.disabled = false;
      button.title =
        scope === 'squad'
          ? 'Squad ' + squad + ' voice chat'
          : scope === 'room'
            ? 'Room voice chat'
            : 'Team voice chat';
    },
    stop,
    active: () => !!stream || requesting,
    update(players) {
      roster = players;
      if (stream && servers) sync();
    },
    message(m) {
      if (!stream) return;
      if (m.type === 'radio') {
        const p = peers.get(m.from);
        if (!radio || !p?.radioActive || !canHear(m.from)) return;
        const now = performance.now();
        if (Number.isSafeInteger(m.seq) && Number.isSafeInteger(m.at)) {
          if (m.seq <= p.lastSeq) return;
          p.lastSeq = m.seq;
          // Only compare offset changes. The two clocks have different origins.
          const lag = now - m.at;
          p.minLag = Math.min(lag, p.minLag + 0.25);
          if (lag > p.minLag + 240) return;
        }
        p.lastWire = now;
        if (muted.has(m.from)) return;
        radio.receive(m.from, m.data, () => {
          if (current(p) && !muted.has(m.from)) p.lastAudio = performance.now();
        });
      } else if (m.type === 'ice') {
        if (Array.isArray(m.servers) && m.servers.length)
          setServers(m.servers, Math.max(2000, Math.min(720000, m.refreshMs || 720000)));
      } else if (m.type === 'voice-ended') {
        drop(m.from);
        roster = roster.filter((p) => p.id !== m.from);
        for (let i = inbox.length - 1; i >= 0; i--) if (inbox[i].from === m.from) inbox.splice(i, 1);
        text();
      } else if (m.type === 'signal') {
        if (servers && canHear(m.from)) signal(m);
        else if (inbox.length < 192) inbox.push({ ...m, time: performance.now() });
      }
    },
  };
}
