import { createTransport } from './voice.mjs';
const $ = (id) => document.getElementById(id);
const param = new URLSearchParams(location.search).get('pair');
const room = /^Q[0-9A-Z]{9}$/.test(param || '')
  ? param
  : 'Q' +
    Array.from(
      crypto.getRandomValues(new Uint8Array(9)),
      (n) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n % 32],
    ).join('');
const link = new URL('/voice-pair?pair=' + room, location.href);
$('code').textContent = room;
$('invite').onclick = async () => {
  try {
    if (navigator.share) await navigator.share({ url: link.href, title: 'COW Mobile audio test' });
    else {
      await navigator.clipboard.writeText(link.href);
      $('invite').textContent = 'Link copied';
    }
  } catch (e) {
    if (e.name !== 'AbortError') $('code').textContent = link.href;
  }
};
let active = null;
function end(label) {
  const current = active;
  if (!current) return;
  active = null;
  clearInterval(current.stopwatch);
  current.transport.stop();
  current.ctx.close().catch(() => {});
  $('start').textContent = 'Start test';
  $('status').textContent = label;
}
$('start').onclick = async () => {
  if (active) {
    end('Test stopped');
    return;
  }
  const ctx = new AudioContext(),
    gain = ctx.createGain(),
    wave = ctx.createOscillator(),
    out = ctx.createMediaStreamDestination();
  wave.frequency.value = 531;
  gain.gain.value = 0.038;
  wave.connect(gain).connect(out);
  wave.start();
  ctx.resume().catch(() => {});
  const button = document.createElement('button'),
    status = document.createElement('div');
  const start = performance.now(),
    test = { ctx },
    counts = { WebRTC: 0, Radio: 0 };
  let joined = false,
    others = 0,
    lastSeen = 0;
  $('rx').className = '';
  $('rx').textContent = 'Waiting for audio';
  $('status').textContent = 'Connecting to match';
  $('paths').textContent = 'Waiting for a pair';
  $('start').textContent = 'Stop test';
  active = test;
  const transport = (test.transport = createTransport({
    onWelcome() {
      if (active !== test) return;
      joined = true;
      button.click();
    },
    onState(s) {
      others = s.players.filter((p) => !p.bot && !p.disconnected).length - 1;
      if (others > 1) end('More than two participants. Open a fresh test link.');
    },
    onPing() {},
    onNetwork() {},
    onLeave: (why) => end(why),
    onPairNetwork(m) {
      if (active !== test) return;
      $('paths').textContent =
        m.differentAS === true
          ? 'Different network providers detected'
          : m.differentIP === true
            ? 'Different public addresses · Provider difference unconfirmed'
            : m.differentIP === false
              ? 'Same public address · No cross-network result'
              : 'Network difference unknown';
    },
    voiceButton: button,
    voiceStatus: status,
    pairTest: {
      stream: async () => out.stream,
      // Muted media elements can report zero inbound RTP energy even with a
      // live signal. Sample the received track before the silent output gain.
      monitor(stream) {
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser(),
          silent = ctx.createGain();
        silent.gain.value = 0;
        const samples = new Float32Array(analyser.fftSize);
        source.connect(analyser).connect(silent).connect(ctx.destination);
        return {
          active() {
            analyser.getFloatTimeDomainData(samples);
            return ctx.state === 'running' && samples.some((sample) => Math.abs(sample) > 0.002);
          },
          close() {
            source.disconnect();
            analyser.disconnect();
            silent.disconnect();
          },
        };
      },
      received(path) {
        if (active !== test) return;
        lastSeen = performance.now();
        counts[path]++;
        const min = path === 'Radio' ? 4 : 2;
        if (counts[path] < min) return;
        $('rx').className = 'ok';
        $('rx').textContent = 'Audio received · ' + path + ' · ' + counts[path] + ' checks with signal';
      },
    },
  }));
  transport.start({ room, map: 'crossing', rule: 'district', name: 'Pair test', weapon: 'VELA' });
  test.stopwatch = setInterval(() => {
    const now = performance.now();
    if (now - start > 180000) {
      end('Test finished');
      return;
    }
    if (joined)
      $('status').textContent =
        others > 0 ? 'Two players connected · ' + status.textContent : 'Waiting for your friend';
    if (lastSeen && now - lastSeen > 4500) {
      $('rx').className = '';
      $('rx').textContent = 'Signal interrupted · Check both devices';
    }
  }, 500);
};
window.addEventListener('pagehide', () => end('Test ended'));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) end('Test paused · Start again');
});
