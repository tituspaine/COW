// This page has no capture API. It uses a disposable, unlisted match to obtain
// one short-lived ICE configuration, and two relay-only browser connections.
const run = document.querySelector('#run'),
  status = document.querySelector('#status');
const note = (text) => (status.textContent = text);
let cancel;
addEventListener('pagehide', () => cancel?.());
run.onclick = async () => {
  if (run.disabled) return;
  run.disabled = true;
  const ac = new AbortController(),
    peers = [],
    tracks = [];
  const backup = document.querySelector('#backup');
  backup.textContent = 'Radio backup · Waiting for room';
  let ws,
    partner,
    myId,
    theirId,
    sent = false,
    received = 0,
    ctx,
    timeout,
    relayed = 0,
    phase = 'session',
    done = false;
  cancel = () => ac.abort();
  const send = (m) => {
    if (ws?.readyState === 1) ws.send(JSON.stringify(m));
  };
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const expired = new Promise((_, reject) =>
    ac.signal.addEventListener('abort', () => reject(Error('timeout')), { once: true }),
  );
  const room = crypto.randomUUID().replaceAll('-', '').toUpperCase().slice(0, 10);
  // Compare a known 60 ms sample on each leg of the match route. No local
  // playback, recording, third-party test service or other room is involved.
  const frame = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(720))));
  const doneLeg = (bit) => {
    received |= bit;
    if (received === 3) backup.textContent = 'Radio backup passed · Packets arrived both ways';
  };
  function testRadio(url) {
    backup.textContent = 'Radio backup · Checking both directions…';
    partner = new WebSocket(url);
    const write = (packet) => {
      if (partner.readyState === 1) partner.send(JSON.stringify(packet));
    };
    partner.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (m.type === 'hello') write({ type: 'join', name: 'Radio test', weapon: 'VELA' });
      if (m.type === 'welcome') {
        theirId = m.id;
        write({ type: 'voice', enabled: true, radio: true });
      }
      if (m.type === 'probe') write({ type: 'probe', n: m.n });
      if (
        !sent &&
        m.type === 'state' &&
        [myId, theirId].every((id) => m.players.some((p) => p.id === id && p.voice))
      ) {
        sent = true;
        send({ type: 'radio', to: [theirId], data: frame });
        write({ type: 'radio', to: [myId], data: frame });
      }
      if (m.type === 'radio' && m.from === myId && m.data === frame) doneLeg(1);
    };
  }
  async function exercise() {
    if (!window.RTCPeerConnection) throw Error('unsupported');
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    await ctx.resume();
    note('Opening a test room…');
    const config = await new Promise((resolve, reject) => {
      const url = new URL('/api/match', location.href);
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      url.searchParams.set('room', room);
      ws = new WebSocket(url);
      ws.onerror = ws.onclose = () => reject(Error('room'));
      ws.onmessage = (event) => {
        const m = JSON.parse(event.data);
        if (m.type === 'hello') send({ type: 'join', name: 'Voice check', weapon: 'VELA' });
        if (m.type === 'welcome') {
          myId = m.id;
          phase = 'credentials';
          note('Checking relay access…');
          send({ type: 'voice', enabled: true, radio: true });
          send({ type: 'ice' });
          testRadio(url);
        }
        if (m.type === 'radio' && m.from === theirId && m.data === frame) doneLeg(2);
        if (m.type === 'probe') send({ type: 'probe', n: m.n });
        if (m.type === 'ice')
          resolve(m.servers.filter((s) => [].concat(s.urls).some((u) => /^turns?:/.test(u))));
      };
    });
    if (done) return;
    if (!config.length) throw Error('credentials');
    phase = 'relay';
    note('Opening two audio paths through the relay…');
    const queues = [[], []];
    for (let j = 0; j < 2; j++) {
      const pc = new RTCPeerConnection({ iceTransportPolicy: 'relay', iceServers: config });
      peers.push(pc);
      pc.onicecandidate = ({ candidate }) => {
        if (done || !candidate) return;
        if (candidate.type === 'relay' || candidate.candidate.includes(' typ relay')) relayed++;
        if (!peers[1 - j].remoteDescription) queues[1 - j].push(candidate);
        else peers[1 - j].addIceCandidate(candidate).catch(() => {});
      };
      const dest = ctx.createMediaStreamDestination(),
        src = ctx.createBufferSource(),
        buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const wave = buf.getChannelData(0);
      for (let k = 0; k < wave.length; k++) wave[k] = (Math.random() - 0.5) * 0.18;
      src.buffer = buf;
      src.loop = true;
      src.connect(dest);
      src.start();
      tracks.push(...dest.stream.getTracks());
      pc.addTrack(dest.stream.getAudioTracks()[0], dest.stream);
    }
    const [a, b] = peers;
    async function attach(from, to, i, desc) {
      await from.setLocalDescription(desc);
      await to.setRemoteDescription(from.localDescription);
      for (let c of queues[i]) await to.addIceCandidate(c).catch(() => {});
    }
    await attach(a, b, 1, await a.createOffer());
    await attach(b, a, 0, await b.createAnswer());
    while (!done) {
      await wait(350);
      if (done) return;
      if (peers.some((x) => x.iceConnectionState === 'failed')) throw Error('failed');
      if (!peers.every((x) => ['connected', 'completed'].includes(x.iceConnectionState))) continue;
      phase = 'packets';
      note('Verifying audio packets in both directions…');
      const counts = await Promise.all(
        peers.map(async (pc) => {
          const stats = await pc.getStats();
          const entry = Array.from(stats.values()).find(
            (e) => e.type === 'inbound-rtp' && (e.kind === 'audio' || e.mediaType === 'audio'),
          );
          // No speaker sink is attached. Some browsers only report decoded energy on playback.
          if (!entry || !(entry.bytesReceived > 0)) return 0;
          return entry.packetsReceived || 0;
        }),
      );
      if (counts.every((c) => c >= 12)) {
        note('Passed. Both relay paths received audio packets (' + counts.join(' and ') + ').');
        return;
      }
    }
  }
  try {
    timeout = setTimeout(cancel, 25000);
    await Promise.race([exercise(), expired]);
  } catch (e) {
    note(
      e.message === 'unsupported'
        ? 'This browser does not support voice.'
        : phase === 'session'
          ? 'Could not open a test room. Check your connection.'
          : phase === 'credentials'
            ? 'No relay credentials received. Try again later.'
            : phase === 'packets'
              ? 'The relay connected, but packet delivery could not be verified.'
              : relayed
                ? 'The relay responded, but the audio link failed.'
                : 'Cloudflare TURN was unreachable here. Direct calls and radio use separate paths.',
    );
  } finally {
    for (let i = 0; partner && received !== 3 && i < 30 && !ac.signal.aborted; i++) await wait(100);
    if (received !== 3) backup.textContent = 'Radio backup · Packet delivery unverified';
    if (partner?.readyState === 1) partner.send(JSON.stringify({ type: 'leave' }));
    partner?.close(1000, 'leave');
    done = true;
    clearTimeout(timeout);
    cancel = null;
    for (let t of tracks) t.stop();
    for (let p of peers) p.close();

    ctx?.close().catch(() => {});
    send({ type: 'voice', enabled: false });
    send({ type: 'leave' });
    ws?.close(1000, 'leave');
    run.disabled = false;
  }
};
