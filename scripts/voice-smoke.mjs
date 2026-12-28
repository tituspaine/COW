// Optional end-to-end transport test. Requires Playwright and Chromium. This
// harness serves local source only to two isolated test browsers and uses
// Chromium's fake microphone. It never accesses the system microphone.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const target = new URL(process.argv.slice(2).find((arg) => !arg.startsWith('--')) || 'http://127.0.0.1:8787');
// --local-relay uses an isolated UDP loopback relay for environments without
// external WebRTC access. It explicitly does NOT verify the production TURN path.
// --node-ws routes signaling through Node's WebSocket (for HTTPS proxy setups).
const localRelay = process.argv.includes('--local-relay');
const relayOnly = localRelay || process.argv.includes('--relay');
const nodeWs = process.argv.includes('--node-ws');
// --radio blocks all ICE candidates to exercise the match WebSocket fallback.
const radio = process.argv.includes('--radio');
const crossing = process.argv.includes('--district')
  ? 'district'
  : process.argv.includes('--crossing')
    ? 'crossing'
    : null;
assert.ok(!radio || !relayOnly, 'Use --radio separately from --relay or --local-relay');
let relay, key;
if (localRelay) {
  const Turn = createRequire(import.meta.url)('node-turn');
  key = crypto.randomUUID();
  relay = new Turn({
    listeningIps: ['127.0.0.1'],
    relayIps: ['127.0.0.1'],
    authMech: 'long-term',
    credentials: { test: key },
  });
  relay.start();
  console.log('Media test uses local loopback TURN only.');
}
const room = 'QA' + Math.random().toString(36).slice(2, 9).toUpperCase();
const code = await readFile(new URL('../src/voice.mjs', import.meta.url), 'utf8');
// Node WebSocket mode tests local client code against a remote match endpoint.
// Chromium may load worklets outside Playwright's page route interception.
const fixture =
  nodeWs && !relayOnly
    ? await readFile(new URL('../public/radio-capture.js', import.meta.url), 'utf8')
    : null;
const browsers = [];
async function createClient(name) {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: [
      '--allow-loopback-in-peer-connection',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--disable-background-timer-throttling',
      '--no-sandbox',
    ],
  });
  browsers.push(browser);
  const page = await browser.newPage();
  await page.route(target.origin + '/__voice.js', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: code }),
  );
  for (const [path, file] of [
    ['/radio.mjs', '../src/radio.mjs'],
    ['/radio-capture.js', '../public/radio-capture.js'],
  ]) {
    await page.route(target.origin + path, (route) =>
      route.fulfill({ contentType: 'application/javascript', path: new URL(file, import.meta.url).pathname }),
    );
  }
  if (nodeWs) {
    await page.route(target.origin + '/api/health', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<body>Voice test</body>' }),
    );
    await page.routeWebSocket('**/api/match?*', (socket) => {
      const upstream = new WebSocket(socket.url());
      upstream.onmessage = (e) => socket.send(e.data);
      upstream.onclose = () => socket.close();
      upstream.onerror = () => socket.close();
      socket.onMessage((data) => {
        if (upstream.readyState === WebSocket.OPEN) upstream.send(data);
      });
      socket.onClose(() => upstream.close());
    });
  }
  await page.goto(target.origin + '/api/health');
  await page.setContent('<button id="mic">OFF</button><div id="label"></div>');
  await page.evaluate(
    async ({ room, name, relayOnly, key, radio, crossing, fixture }) => {
      const { createTransport } = await import('/__voice.js');
      window.media = [];
      window.iceCodes = [];
      window.candidateTypes = [];
      window.rounds = [];
      window.sockets = [];
      if (fixture) {
        const add = Worklet.prototype.addModule;
        Worklet.prototype.addModule = async function (url, options) {
          if (url !== '/radio-capture.js') return add.call(this, url, options);
          const local = URL.createObjectURL(new Blob([fixture], { type: 'application/javascript' }));
          try {
            return await add.call(this, local, options);
          } finally {
            URL.revokeObjectURL(local);
          }
        };
      }
      if (radio) {
        const start = AudioBufferSourceNode.prototype.start;
        // Count only fresh, non-silent 60 ms decoded voice buffers in a running
        // context. Replacing the stats object isolates each rejoin from old frames.
        AudioBufferSourceNode.prototype.start = function (...args) {
          const result = start.apply(this, args);
          const b = this.buffer,
            stats = window.radioStats;
          if (!stats || b?.sampleRate !== 12000 || b.length !== 720 || this.context.state !== 'running')
            return result;
          const when = args[0] || this.context.currentTime;
          if (!Number.isFinite(when) || when > this.context.currentTime + 1) return result;
          const samples = b.getChannelData(0);
          let energy = 0;
          for (const value of samples) energy += value * value;
          if (energy > 1e-5) {
            stats.firstMs ??= Math.round(performance.now() - stats.since);
            stats.scheduled++;
            this.addEventListener(
              'ended',
              () => {
                stats.finished++;
              },
              { once: true },
            );
          }
          return result;
        };
      }
      window.RTCPeerConnection = class extends RTCPeerConnection {
        constructor(options) {
          super(
            radio
              ? { ...options, iceTransportPolicy: 'relay', iceServers: [] }
              : key
                ? {
                    ...options,
                    iceServers: [{ urls: 'turn:127.0.0.1:3478', username: 'test', credential: key }],
                  }
                : options,
          );
          this.addEventListener('icecandidateerror', (event) => window.iceCodes.push(event.errorCode));
          this.addEventListener('icecandidate', (event) => {
            if (event.candidate) window.candidateTypes.push(event.candidate.type);
          });
          window.media.push(this);
        }
        setConfiguration(options) {
          return super.setConfiguration(
            radio ? { ...options, iceTransportPolicy: 'relay', iceServers: [] } : options,
          );
        }
      };
      window.WebSocket = class extends WebSocket {
        constructor(...args) {
          super(...args);
          window.sockets.push(this);
        }
      };
      window.testClient = createTransport({
        voiceButton: document.querySelector('#mic'),
        voiceStatus: document.querySelector('#label'),
        relayOnly,
        onWelcome: ({ id, resumed }) => window.rounds.push({ id, resumed }),
        onLeave: (reason) => (window.error = reason),
        onState: (state) => (window.state = state),
        onPing: (ms) => (window.ping = ms),
        onNetwork: (text) => (window.net = text),
      });
      window.testClient.start({
        room,
        map: crossing ? 'crossing' : 'harbor',
        rule: crossing || 'engagement',
        name,
        weapon: 'VELA',
      });
    },
    { room, name, relayOnly, key, radio, crossing, fixture },
  );
  return page;
}
async function beginCheck() {
  if (!radio) return;
  await Promise.all(
    clients.map((page) =>
      page.evaluate(() => {
        window.radioStats = { since: performance.now(), firstMs: null, scheduled: 0, finished: 0 };
      }),
    ),
  );
}
async function receiveAudio(page) {
  await page.waitForFunction(() => document.querySelector('#label').textContent.includes('RECEIVING'), null, {
    timeout: 18000,
  });
  if (radio) {
    await page.waitForFunction(() => window.radioStats.finished >= 4, null, { timeout: 14000 });
    const info = await page.evaluate(() => ({
      path: 'match WebSocket',
      firstMs: window.radioStats.firstMs,
      nonSilentBuffers: window.radioStats.finished,
      rtcConnected: window.media.some((peer) => peer.connectionState === 'connected'),
    }));
    assert.equal(info.rtcConnected, false, 'Unexpected RTC audio during radio fallback test');
    return info;
  }
  let info;
  for (let i = 0; i < 100; i++) {
    info = await page.evaluate(async () => {
      const peer = window.media.at(-1);
      if (peer?.connectionState !== 'connected') return false;
      const stats = await peer.getStats();
      const audio = Array.from(stats.values()).find((s) => s.type === 'inbound-rtp' && s.kind === 'audio');
      const link = Array.from(stats.values()).find(
        (s) => s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded',
      );
      const el = document.querySelector('audio');
      if (audio?.packetsReceived > 10 && audio?.totalAudioEnergy > 0 && link && el && !el.paused) {
        return {
          packets: audio.packetsReceived,
          energy: audio.totalAudioEnergy > 0,
          path: stats.get(link.localCandidateId)?.candidateType,
        };
      }
      return false;
    });
    if (info) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.ok(info, 'No audible packets received');
  if (relayOnly) assert.equal(info.path, 'relay');
  return info;
}
let clients = [];
try {
  clients = await Promise.all(['QA One', 'QA Two'].map(createClient));
  await Promise.all(
    clients.map((page) =>
      page.waitForFunction(() => window.state?.players.filter((p) => !p.bot).length === 2, null, {
        timeout: 20000,
      }),
    ),
  );
  await beginCheck();
  await Promise.all(clients.map((page) => page.locator('#mic').click()));
  console.log('Two-way microphone audio', await Promise.all(clients.map(receiveAudio)));
  const [a, b] = clients;
  const bid = await b.evaluate(() => window.rounds.at(-1).id);
  await a.evaluate((pid) => window.testClient.setMuted(pid, true), bid);
  const muted = await a.evaluate(
    (pid) =>
      window.testClient.isMuted(pid) &&
      document.querySelector('#label').textContent.includes('MUTED') &&
      [...document.querySelectorAll('audio')].every((el) => el.muted),
    bid,
  );
  assert.ok(muted, 'Peer mute not applied');
  await beginCheck();
  await new Promise((resolve) => setTimeout(resolve, 600));
  if (radio) assert.equal(await a.evaluate(() => window.radioStats.scheduled), 0);
  await a.evaluate((pid) => window.testClient.setMuted(pid, false), bid);
  await receiveAudio(a);
  console.log('Per-player mute and resumed reception verified');
  await a.locator('#mic').click();
  if (radio) {
    await b.waitForFunction(() => window.state.players.filter((p) => !p.bot && p.voice).length === 1);
  } else {
    await b.waitForFunction(() => window.media.at(-1)?.connectionState === 'closed');
  }
  assert.equal(await a.evaluate(() => document.querySelectorAll('audio').length), 0);
  await beginCheck();
  await a.locator('#mic').click();
  console.log('Mute, release and rejoin', await Promise.all(clients.map(receiveAudio)));
  await a.evaluate(() => window.sockets.at(-1).close(4000, 'test network loss'));
  await a.waitForFunction(() => window.rounds.length > 1 && window.rounds.at(-1).resumed);
  const res = await a.evaluate(() => ({
    same: window.rounds[0].id === window.rounds.at(-1).id,
    off: document.querySelector('#mic').textContent === 'MIC OFF',
  }));
  assert.deepEqual(res, { same: true, off: true });
  console.log('Reconnected to same player with microphone off');
  await beginCheck();
  await a.locator('#mic').click();
  console.log('Audio after match reconnect', await Promise.all(clients.map(receiveAudio)));
} catch (err) {
  for (const page of clients)
    console.error(
      'Test status',
      await page
        .evaluate(() => ({
          status: document.getElementById('label').textContent,
          network: window.net,
          radio: window.radioStats,
          error: window.error,
          iceCodes: window.iceCodes,
          candidateTypes: window.candidateTypes,
          connections: window.media.map((p) => [p.connectionState, p.iceConnectionState, p.signalingState]),
        }))
        .catch(() => null),
    );
  throw err;
} finally {
  await Promise.allSettled(clients.map((page) => page.evaluate(() => window.testClient.stop())));
  await Promise.allSettled(browsers.map((b) => b.close()));
  if (relay) relay.stop();
}
// node-turn retains its allocation timers after stop(). This script is standalone.
if (relay) process.exit(0);
