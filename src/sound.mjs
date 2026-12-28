import { cadence } from './motion.mjs';
// SFX use a separate bus from WebRTC. Decoded samples are trimmed and cached once.
import { nearBuilding } from './interiors.mjs';
import { stats } from './armory.mjs';
import { MAPS, WEAPONS, clamp, sightDistance, matchMap } from './sim.mjs';
const random = (a, b) => a + (b - a) * Math.random();
const slices = {
  blast: [0.348, 0.886],
  latch: [5.147, 5.284],
  rack: [5.378, 5.774],
  clip: [8.266, 8.352],
  seat: [8.405, 8.623],
  click: [9.216, 9.492],
};

export function createSound() {
  let ctx,
    master,
    dry,
    echo,
    early,
    theme,
    ocean,
    lobby = false,
    musicVolume = 0.45,
    inside = false,
    ambience,
    air,
    enabled = false,
    playing = false,
    level = 'harbor',
    lastWake = -1000;
  let heel = null;
  let steps = 0,
    side = 1,
    reload = -1,
    wasAir = false,
    sliding = false,
    health = 100,
    windAt = 0,
    elapsed = 0;
  const gait = new Map();
  let lastStep = 0,
    gust = 0,
    thunder = 3.6,
    horn = 1.4,
    phase = null,
    snapped = 0,
    left = 301,
    layout = MAPS.harbor;
  const voices = new Set(),
    sounds = Object.create(null);
  function trim(buffer, start, end) {
    const sr = buffer.sampleRate,
      a = Math.floor(start * sr),
      b = Math.min(buffer.length, Math.floor(end * sr));
    if (b - a < 64) return;
    const out = ctx.createBuffer(1, b - a, sr),
      wave = out.getChannelData(0);
    wave.set(buffer.getChannelData(0).subarray(a, b));
    let peak = 0.005;
    for (let i = 0; i < wave.length; i++) peak = Math.max(peak, Math.abs(wave[i]));
    for (let i = 0; i < wave.length; i++)
      wave[i] *= (0.94 / peak) * Math.min(1, i / (sr * 0.001), (wave.length - 1 - i) / (sr * 0.016));
    return out;
  }
  const reports = {
    vela: [0.197, 0.61],
    ark: [3.597, 4.02],
    tern: [6.947, 7.59],
    distant: [10.197, 10.75],
  };
  // Short CC0 field recordings, grouped in a single file to warm the cache once.
  const strides = Object.fromEntries(
    [
      'pave0',
      'pave1',
      'pave2',
      'pave3',
      'snow0',
      'snow1',
      'snow2',
      'snow3',
      'wood0',
      'wood1',
      'wood2',
      'wood3',
      'wood4',
      'wood5',
      'gravel',
      'mud',
      'grit0',
      'grit1',
      'fabric0',
      'fabric1',
      'strap',
      'buckle',
      'clang',
      'chink',
      'smash',
      'shard',
      'splinter',
      'plank',
    ].map((name, i) => [name, [i * 0.4, i * 0.4 + 0.385]]),
  );
  // Crossfade the tail into the first half second once at decode time.
  // Web Audio loops at sample precision without a timer or another source.
  function loopBuffer(buffer) {
    const n = Math.floor(buffer.sampleRate * 0.5);
    if (buffer.length < 3 * n) return buffer;
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const x = buffer.getChannelData(c);
      for (let i = 0; i < n; i++) {
        const t = i / n,
          k = x.length - n + i;
        x[k] = x[k] * Math.cos((t * Math.PI) / 2) + x[i] * Math.sin((t * Math.PI) / 2);
      }
    }
    return buffer;
  }
  const pending = new Map(),
    failed = new Map();
  function load(name, cuts) {
    if (
      sounds[cuts ? Object.keys(cuts)[0] : name] ||
      pending.has(name) ||
      performance.now() < (failed.get(name) || 0)
    )
      return;
    const request = fetch('/' + name + '.mp3')
      .then(async (response) => {
        if (!response.ok) throw Error('Audio unavailable');
        const raw = await response.arrayBuffer();
        const buffer = await new Promise((resolve, reject) => ctx.decodeAudioData(raw, resolve, reject));
        failed.delete(name);
        if (cuts) for (const [key, [a, b]] of Object.entries(cuts)) sounds[key] = trim(buffer, a, b);
        else sounds[name] = loopBuffer(buffer);
      })
      .catch(() => failed.set(name, performance.now() + 12000))
      .finally(() => {
        pending.delete(name);
        layers();
      });
    pending.set(name, request);
  }
  function layer(node, name, amount, bus) {
    if (!ctx) return;
    if (!amount || !sounds[name]) {
      if (node) {
        node.volume.gain.setTargetAtTime(0, ctx.currentTime, 0.056);
        try {
          node.source.stop(ctx.currentTime + 0.28);
        } catch {}
      }
      return;
    }
    if (!node) {
      const source = ctx.createBufferSource(),
        volume = gain(0);
      source.buffer = sounds[name];
      source.loop = true;
      source.loopStart = 0.5;
      source.loopEnd = source.buffer.duration;
      source.connect(volume).connect(bus);
      source.onended = () => {
        source.disconnect();
        volume.disconnect();
      };
      source.start();
      node = { source, volume };
    }
    if (amount !== node.amount) {
      node.volume.gain.setTargetAtTime(amount, ctx.currentTime, 0.14);
      node.amount = amount;
    }
    return node;
  }
  function layers() {
    if (!ctx) return;
    theme = layer(theme, 'crosswind', lobby && !document.hidden ? musicVolume * 0.47 : 0, ctx.destination);
    ocean = layer(
      ocean,
      'tide',
      playing && enabled && level !== 'meridian' && !document.hidden ? (inside ? 0.11 : 0.4) : 0,
      dry,
    );
  }
  function noise() {
    const sr = ctx.sampleRate,
      out = ctx.createBuffer(1, sr * 2, sr),
      wave = out.getChannelData(0);
    for (let i = 0; i < wave.length; i++) wave[i] = random(-1, 1);
    return out;
  }
  function filter(type, cut, q = 0.6) {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = cut;
    node.Q.value = q;
    return node;
  }
  function gain(v) {
    const node = ctx.createGain();
    node.gain.value = v;
    return node;
  }
  function stereo(x) {
    if (!ctx.createStereoPanner) return gain(1);
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(x, -1, 1);
    return p;
  }
  // Four first returns around the listener, sampled at small intervals using
  // the same ground, fixtures and destructible panels as the simulation.
  const returns = [];
  let probeAt = 0;
  function reflect(view) {
    if (elapsed < probeAt) return;
    probeAt = elapsed + 0.105;
    const y = (view.y || 0) + (view.crouch ? 1.24 : 1.59),
      cy = Math.cos(view.yaw || 0),
      sy = Math.sin(view.yaw || 0),
      now = ctx.currentTime;
    for (const tap of returns) {
      const { dx, dz, delay, gain, low, pan } = tap,
        cap = 24;
      const contact = {};
      const d = sightDistance(view.x, y, view.z, dx, 0, dz, layout, cap, contact);
      if (d >= cap || d < 0.1) {
        gain.gain.setTargetAtTime(0, now, 0.024);
        continue;
      }
      const surface = contact.piece?.kind;
      const soft = surface === 'door' || surface === 'sofa' || surface === 'bed' || surface === 'bookcase';
      const bright = surface === 'glass',
        reflected = soft ? 0.55 : bright ? 0.91 : 1;
      const weight = ((inside ? 0.32 : level === 'meridian' ? 0.19 : 0.26) * reflected) / (1 + 0.24 * d);
      // Buffer changes jump only behind a short fade. This avoids bending
      // the pitch of a report as a player crosses a doorway.
      const arrival = Math.max(0.003, (2 * d) / 343),
        change = Math.abs(arrival - tap.last) > 0.003;
      if (change) {
        gain.gain.setTargetAtTime(0, now, 0.002);
        delay.delayTime.setValueAtTime(arrival, now + 0.012);
        tap.last = arrival;
      }
      gain.gain.setTargetAtTime(weight, now + (change ? 0.014 : 0), 0.019);
      low.frequency.setTargetAtTime((soft ? 1850 : bright ? 8900 : 5200) / (1 + d * 0.052), now, 0.029);
      pan.pan?.setTargetAtTime((dx * cy - dz * sy) * 0.82, now, 0.025);
    }
  }
  function setup() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    playing = false;
    theme = ocean = air = ambience = null;
    voices.clear();
    ctx = new Audio({ latencyHint: 'interactive' });
    const audio = ctx;
    ctx.onstatechange = () => {
      if (audio.state === 'interrupted') {
        setTimeout(() => {
          if (audio === ctx && !document.hidden && audio.state === 'interrupted') wake();
        }, 240);
      }
    };
    master = gain(0);
    dry = gain(0.84);
    echo = gain(0.52);
    early = gain(0.59);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -13;
    limiter.knee.value = 8;
    limiter.ratio.value = 9;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.16;
    dry.connect(limiter);
    veil = filter('lowpass', 20000, 0.1);
    limiter.connect(veil).connect(master);
    master.connect(ctx.destination);
    // Reflections are shared sends rather than per-source convolutions.
    // The dry voice and chat routes remain independent of this graph.
    returns.length = 0;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const delay = ctx.createDelay(0.15),
        low = filter('lowpass', 4500),
        pan = stereo(0),
        volume = gain(0);
      echo.connect(delay);
      early.connect(delay);
      delay.connect(low).connect(pan).connect(volume).connect(dry);
      returns.push({ dx, dz, delay, low, pan, gain: volume, last: -1 });
    }
    // Soft late energy beyond the four direct returns, no feedback.
    for (const [source, seconds, cutoff, pan, volume] of [
      [echo, 0.149, 1950, 0.56, 0.125],
      [echo, 0.264, 1070, -0.45, 0.088],
      [early, 0.058, 2450, -0.12, 0.129],
    ]) {
      const tap = ctx.createDelay(0.32);
      tap.delayTime.value = seconds;
      source
        .connect(tap)
        .connect(filter('lowpass', cutoff))
        .connect(stereo(pan))
        .connect(gain(volume))
        .connect(dry);
    }
    sounds.noise = noise();
  }
  function wake(force = false) {
    if (document.hidden || (!force && !enabled && !(lobby && musicVolume))) return;
    if (!ctx && navigator.userActivation?.hasBeenActive === false && force !== true) return;
    try {
      if (
        navigator.audioSession &&
        navigator.audioSession.type !== 'play-and-record' &&
        navigator.audioSession.type !== 'playback'
      )
        navigator.audioSession.type = 'playback';
    } catch {}
    try {
      if (!ctx || ctx.state === 'closed') setup();
      if (!ctx) return;
      if (ctx.state !== 'running') {
        lastWake = performance.now();
        ctx.resume().catch(() => {});
        // Prime the hardware route in the same user gesture as resume.
        if (navigator.userActivation?.isActive) {
          const primer = ctx.createBufferSource();
          primer.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
          primer.connect(ctx.destination);
          primer.onended = () => primer.disconnect();
          primer.start();
        }
      }
      if (enabled) {
        load('strides', strides);
        load('reports', reports);
        load('foley', slices);
        load('tide');
      }
      if (lobby && musicVolume) load('crosswind');
      layers();
    } catch {}
  }
  for (const name of ['touchend', 'pointerup', 'keydown', 'click'])
    document.addEventListener(
      name,
      (event) => {
        if (event.isTrusted && (!ctx || ctx.state !== 'running' || failed.size)) wake();
      },
      { capture: true, passive: true },
    );
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) layers();
    else wake();
  });
  window.addEventListener('pageshow', () => wake());
  function init(on = true) {
    lobby = false;
    enabled = !!on;
    if (!enabled) stop();
    else wake();
  }
  function menu(on = true) {
    stop();
    lobby = true;
    enabled = !!on;
    wake();
  }
  function music(amount) {
    if (!Number.isFinite(amount)) return;
    musicVolume = clamp(amount, 0, 1);
    if (lobby) {
      wake();
      layers();
    }
  }
  let speakerCheck;
  function test() {
    if (!speakerCheck)
      speakerCheck = checkOutput()
        .catch(() => false)
        .finally(() => {
          speakerCheck = null;
        });
    return speakerCheck;
  }
  async function checkOutput() {
    wake(true);
    if (!ctx || !ctx.createAnalyser) return false;
    // A dedicated analyser excludes music or voice from this speaker check.
    const tone = ctx.createOscillator(),
      envelope = gain(0),
      meter = ctx.createAnalyser();
    tone.connect(envelope).connect(meter).connect(ctx.destination);
    const start = ctx.currentTime;
    tone.frequency.setValueAtTime(480, start);
    tone.frequency.exponentialRampToValueAtTime(840, start + 0.35);
    envelope.gain.linearRampToValueAtTime(0.115, start + 0.022);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);
    tone.start(start);
    tone.stop(start + 0.46);
    const samples = new Float32Array(meter.fftSize);
    let heard = false;
    for (let i = 0; i < 15; i++) {
      await new Promise((done) => setTimeout(done, 35));
      meter.getFloatTimeDomainData(samples);
      if (ctx.state === 'running' && samples.some((v) => Math.abs(v) > 0.003)) heard = true;
      if (ctx.currentTime > start + 0.46) break;
    }
    tone.disconnect();
    envelope.disconnect();
    meter.disconnect();
    return heard;
  }
  function ambient() {
    if (ambience) {
      try {
        ambience.stop();
      } catch {}
      ambience = null;
    }
    const snowy = level === 'meridian',
      node = ctx.createBufferSource(),
      breeze = filter('lowpass', snowy ? 420 : 205);
    node.buffer = sounds.noise;
    node.loop = true;
    node.playbackRate.value = snowy ? 0.82 : 1;
    air = gain(0.035);
    node.connect(breeze).connect(air).connect(dry);
    if (!snowy)
      node
        .connect(filter('bandpass', 4400, 0.74))
        .connect(gain(0.0045))
        .connect(dry);
    node.start();
    ambience = node;
  }
  // The active voice cap leaves space for the player's immediate feedback.
  function play(
    name,
    amount,
    rate = 1,
    pan = 0,
    cutoff = 14500,
    delay = 0,
    wet = false,
    tail = 0,
    priority = false,
  ) {
    if (
      !playing ||
      !enabled ||
      !ctx ||
      ctx.state !== 'running' ||
      voices.size >= (priority ? 30 : 22) ||
      amount < 0.002
    )
      return;
    const sample = sounds[name] || sounds.noise,
      buffered = sample !== sounds.noise;
    const source = ctx.createBufferSource(),
      at = ctx.currentTime + delay,
      level = gain(amount);
    source.buffer = sample;
    source.playbackRate.value = rate;
    if (!buffered) {
      tail = tail || 0.095;
      level.gain.setValueAtTime(0.0001, at);
      level.gain.linearRampToValueAtTime(amount, at + 0.003);
      level.gain.exponentialRampToValueAtTime(0.0001, at + tail);
    }
    const panNode = stereo(pan),
      low = filter('lowpass', cutoff);
    source.connect(low).connect(level).connect(panNode).connect(dry);
    if (wet) panNode.connect(inside ? early : echo);
    voices.add(source);
    source.onended = () => {
      voices.delete(source);
      source.disconnect();
      low.disconnect();
      level.disconnect();
      panNode.disconnect();
    };
    if (buffered) source.start(at);
    else source.start(at, random(0, 0.88), Math.min(1, (tail + 0.01) * rate));
  }
  function impact(power, frequency, seconds = 0.115, delay = 0) {
    if (!playing || !enabled || ctx.state !== 'running' || voices.size >= 30) return;
    const at = ctx.currentTime + delay,
      osc = ctx.createOscillator(),
      amp = gain(0.0001);
    osc.frequency.setValueAtTime(frequency, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(39, frequency * 0.35), at + seconds);
    amp.gain.setValueAtTime(0.0001, at);
    amp.gain.linearRampToValueAtTime(power, at + 0.003);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    osc.connect(amp).connect(dry);
    voices.add(osc);
    osc.onended = () => {
      voices.delete(osc);
      osc.disconnect();
      amp.disconnect();
    };
    osc.start(at);
    osc.stop(at + seconds + 0.01);
  }
  function shot(e, me, local) {
    if (!enabled || !playing || !me || !ctx) return;
    const dx = e.x - me.x,
      dz = e.z - me.z,
      flat = Math.hypot(dx, dz),
      height = (e.y ?? 1.57) - ((me.y || 0) + (me.crouch ? 1.25 : 1.63)),
      distance = local ? 0 : Math.hypot(flat, height);
    if (!Number.isFinite(distance) || distance > 75) return;
    const yaw = me.yaw || 0,
      pan = local ? 0.06 : (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / Math.max(1, distance);
    const eye = (me.y || 0) + (me.crouch ? 1.25 : 1.63);
    const blocker = {};
    const occluded =
      distance > 1 &&
      (flat < 0.02 ||
        sightDistance(me.x, eye, me.z, dx / flat, height / flat, dz / flat, layout, flat, blocker) <
          flat - 0.05);
    const material = blocker.piece?.kind,
      glass = material === 'glass',
      timber = material === 'door';
    const rear = !local && dx * Math.sin(yaw) + dz * Math.cos(yaw) > 0;
    const transmit = !occluded ? 1 : glass ? 0.76 : timber ? 0.52 : 0.34;
    const amp = local ? 0.59 : (0.41 * transmit) / (1 + distance * 0.075);
    const heavy = e.weapon === 'MAKO' || e.weapon === 'HERON',
      marksman = heavy || e.weapon === 'TERN',
      compact = e.weapon === 'ARK' || e.weapon === 'WASP',
      pistol = e.weapon === 'ROOK',
      rate = ({ MAKO: 0.6, HERON: 0.68, WASP: 1.38 }[e.weapon] ?? (marksman ? 0.82 : pistol ? 1.34 : compact ? 1.18 : 1)) * random(0.966, 1.034);
    const delay = distance / 343,
      cutoff =
        (rear ? 0.715 : 1) *
        (occluded
          ? glass
            ? 3850
            : timber
              ? 1550
              : 840
          : Math.max(2100, (marksman ? 10100 : 14600) / (1 + distance * 0.062)));
    const report = distance > 31 ? 'distant' : marksman ? 'tern' : (compact || pistol) ? 'ark' : 'vela';
    play(
      sounds[report] ? report : 'blast',
      amp * (pistol ? 0.68 : compact ? 0.79 : 1),
      rate,
      pan,
      cutoff,
      delay,
      true,
      0.17,
      local,
    );
    // A gunshot is a crack, a body and a tail. The tail is what the place adds.
    const open = !inside && !occluded;
    play('noise', amp * (heavy ? 0.85 : 0.5), heavy ? 0.6 : 0.8, pan, open ? 900 : 1700, delay + 0.03, true, open ? 0.75 : 0.3, local);
    if (distance > 22 && !occluded) play('noise', amp * 0.75, 0.5, pan * 0.6, 320, delay + 0.09, true, 1.1);
    if (heavy && local) {
      play('rack', 0.2, e.weapon === 'MAKO' ? 0.86 : 1.02, 0.24, 6200, e.weapon === 'MAKO' ? 0.15 : 0.34, false, 0, true);
      play('latch', 0.17, 0.92, 0.2, 5200, e.weapon === 'MAKO' ? 0.3 : 0.74, false, 0, true);
    }
    if (local) {
      impact(marksman ? 0.21 : compact ? 0.082 : 0.139, marksman ? 132 : 175, marksman ? 0.218 : 0.123);
      if (marksman) {
        play('noise', 0.225, 0.8, -0.23, 650, 0.023, true, 0.36);
        play('seat', 0.093, 0.69, 0.37, 4890, 0.126, true);
      } else if (pistol) {
        play('rack', 0.103, 1.37, 0.19, 8700, 0.016, false, 0, true);
        play('click', 0.061, 1.3, -0.08, 6500, 0.066, false, 0, true);
      } else if (compact) {
        play('clip', 0.121, 1.42, 0.28, 7480, 0.013, false, 0.066, true);
      } else play('click', 0.093, random(1.12, 1.24), 0.43, 7300, 0.042, false, 0.06, true);
    } else if (!occluded && distance > 4 && Number.isFinite(e.yaw)) {
      const path = dx * Math.sin(e.yaw) + dz * Math.cos(e.yaw);
      if (
        path > 0 &&
        path <= (e.distance || 0) + 0.5 &&
        Math.abs(dx * Math.cos(e.yaw) - dz * Math.sin(e.yaw)) < 1.28
      )
        play('noise', 0.125, 1.1, -pan * 0.7, 8300, path / 780, false, 0.054);
    }
  }
  // A close blast or flash dulls the world for a moment.
  let veil = null;
  function muffle(seconds) {
    if (!master || !veil) return;
    const now = ctx.currentTime;
    veil.frequency.cancelScheduledValues(now);
    veil.frequency.setValueAtTime(520, now);
    veil.frequency.setValueAtTime(520, now + seconds * 0.35);
    veil.frequency.exponentialRampToValueAtTime(20000, now + seconds);
  }
  // Action foley follows the source, including a projectile away from its owner.
  function action(e, me) {
    if (!enabled || !playing || !me || ctx?.state !== 'running') return;
    const far = ['blast', 'smoke', 'flash', 'ignite', 'douse', 'disarm'].includes(e.type);
    const own = !far && e.id === me.id;
    const x = e.x - me.x, z = e.z - me.z, d = own ? 0 : Math.hypot(x,z);
    if (!Number.isFinite(d) || d > (far ? 110 : 17)) return;
    const yaw = me.yaw || 0, h = (me.y || 0) + (me.crouch ? 1.23 : 1.6);
    const blocked = d > 1 && sightDistance(me.x,h,me.z,x/d,((e.y || 0)+0.6-h)/d,z/d,layout,d) < d - 0.08;
    const pan = own ? 0.06 : (x*Math.cos(yaw) - z*Math.sin(yaw)) / Math.max(1,d);
    const v = (blocked ? .38 : 1) / (1 + d * (far ? .072 : .24)), delay = d / 343;
    const cue = (name,gain,rate,hz,at=0,tail=0) =>
      play(name,gain*v,rate,pan,blocked ? Math.min(970,hz) : hz,delay+at,true,tail,own || far);
    if(e.type==='swap'){
      cue('noise',.113,.86,1800,0,.21);cue('latch',.127,1.12,6500,.09);cue('seat',.08,1.14,3600,.18);
    }else if(e.type==='throw'){
      cue('click',.124,1.14,4900);cue('noise',.118,.94,1700,.045,.25);
    }else if(e.type==='melee'){
      cue('noise',.19,1.11,1850,0,.22);
      if(e.hit){cue('seat',.22,.59,1050,.07);resonance(162,56,.16*v,pan,.12,delay+.077);}
    }else if(e.type==='smoke'){
      cue('clang',.125,.83,3200);
      for(let i=0;i<4;i++)cue('noise',.144-i*.023,.87,4800,.02+i*.21,.87);
    }else if(e.type==='mine'){
      cue('clip',.2,1.2,5200);cue('latch',.17,1.4,6200,.13);resonance(1900,1900,.03*v,pan,.09,delay+.9);
    }else if(e.type==='stim'){
      cue('latch',.13,1.6,6000);cue('noise',.16,1.3,5200,.06,.3);
    }else if(e.type==='disarm'){
      cue('chink',.24,1.1,8000);resonance(900,120,.09*v,pan,.3,delay);
    }else if(e.type==='flash'){
      cue('blast',.55,1.25,12000);cue('noise',.4,1.2,9000,.01,.2);
      if(me.blind>.4 || d<7){resonance(3150,3050,.09,0,2.6,delay,.02);muffle(Math.min(2.6,.8+(me.blind||0)));}
    }else if(e.type==='ignite'){
      cue('smash',.32,.86,9000);cue('noise',.42,.6,900,.03,1.1);
      for(let i=0;i<6;i++)cue('noise',.16-i*.012,.7,620,.5+i*.85,1.1);
    }else if(e.type==='douse'){
      cue('noise',.3,1.2,6200,0,1.3);
    }else if(e.type==='blast'){
      if(d<9)muffle(1.6-d*.13);
      cue('noise',.55,.42,240,.01,1.5);cue('noise',.2,.9,2600,.3,.9);
      for(let i=0;i<5;i++)cue('chink',.05,.7+i*.13,5200,.35+i*.13);
      cue('blast',.65,.59,8200);cue('distant',.33,.69,1600,.067);cue('noise',.34,.69,810,.074,.88);
      resonance(134,40,.21*v,pan,.46,delay);
    }
  }
  function hit(kill = false) {
    if (!playing || !enabled || !ctx) return;
    play('clip', kill ? 0.183 : 0.13, kill ? 0.78 : 1.13, -0.03, 6400, 0, false, 0.066, true);
    impact(kill ? 0.128 : 0.075, kill ? 222 : 330, kill ? 0.154 : 0.055);
    if (kill) play('latch', 0.122, 0.77, 0.13, 4200, 0.079, false, 0.08, true);
  }
  function heartbeat(amount) {
    if (!playing || !enabled || !ctx) return;
    impact(0.16 * amount, 62, 0.11);
    impact(0.1 * amount, 52, 0.13, 0.165);
  }
  function medal(count = 1) {
    if (!playing || !enabled || !ctx) return;
    resonance(659, 659, 0.035, 0, 0.5, 0.09, 0.01);
    resonance(988, 988, 0.03, 0, 0.7, 0.19, 0.01);
    if (count > 1) resonance(1319, 1319, 0.024, 0, 0.8, 0.29, 0.01);
  }
  // A compact bank of inharmonic environmental resonances. All sources use
  // the same limiter and lifecycle as the game sounds, never the voice bus.
  function resonance(hz, end, amount, pan, length, delay = 0, attack = 0.004, shape = 'sine') {
    if (voices.size >= 22 || amount < 0.002) return;
    const at = ctx.currentTime + delay,
      osc = ctx.createOscillator(),
      amp = gain(0.0001),
      direction = stereo(pan);
    osc.type = shape;
    osc.frequency.setValueAtTime(hz, at);
    osc.frequency.exponentialRampToValueAtTime(end, at + length);
    amp.gain.setValueAtTime(0.0001, at);
    amp.gain.linearRampToValueAtTime(amount, at + attack);
    if (attack > 0.05) amp.gain.linearRampToValueAtTime(amount * 0.79, at + length * 0.61);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(amp).connect(direction).connect(dry);
    direction.connect(inside ? early : echo);
    voices.add(osc);
    osc.onended = () => {
      voices.delete(osc);
      osc.disconnect();
      amp.disconnect();
      direction.disconnect();
    };
    osc.start(at);
    osc.stop(at + length + 0.01);
  }
  function contact(e, me) {
    if (
      !playing ||
      !enabled ||
      ctx?.state !== 'running' ||
      !me ||
      e.surface === 'air' ||
      e.hit ||
      !Number.isFinite(e.distance) ||
      !Number.isFinite(e.yaw)
    )
      return;
    const x = e.x - Math.sin(e.yaw) * e.distance,
      z = e.z - Math.cos(e.yaw) * e.distance;
    const dx = x - me.x,
      dz = z - me.z,
      d = Math.hypot(dx, dz);
    if (d > 24) return;
    const pan = (dx * Math.cos(me.yaw) - dz * Math.sin(me.yaw)) / Math.max(0.2, d);
    const gain = 0.18 / (1 + d * 0.26),
      delay = 0.013 + e.distance / 770 + d / 343;
    let material = e.surface;
    if (material === 'wall') {
      for (const [bx, bz, w, h, , kind] of layout.blocks) {
        if (Math.abs(x - bx) <= w / 2 + 0.06 && Math.abs(z - bz) <= h / 2 + 0.06) {
          material = kind;
          break;
        }
      }
    }
    if (['container', 'metal', 'cabinet', 'shutter', 'fence', 'bridge', 'truck', 'car'].includes(material)) {
      resonance(random(1170, 1740), 660, gain * 0.49, pan, 0.183, delay);
      play(sounds.chink ? 'chink' : 'rack', gain * 1.05, 1.17, pan, 8350, delay, true);
    } else if (material === 'crate' || material === 'wood') {
      play(sounds.plank ? 'plank' : 'latch', gain * 1.28, 0.99, pan, 3260, delay, true);
      play('noise', gain * 0.91, 1, pan, 2700, delay + 0.016, false, 0.115);
    } else if (material === 'water' || (material === 'ground' && level === 'meridian')) {
      play('noise', gain * 1.26, 0.88, pan, 4220, delay, false, 0.265);
      play('noise', gain * 0.59, 1.23, pan, 2300, delay + 0.07, false, 0.21);
    } else {
      play('noise', gain, 1, pan, 4100, delay, true, 0.079);
      play('clip', gain * 0.65, 0.72, pan, 3050, delay + 0.033);
    }
  }
  function structure(e, me) {
    if (!playing || !enabled || !me || ctx?.state !== 'running') return;
    const dx = e.x - me.x,
      dz = e.z - me.z;
    const d = Math.max(0.5, Math.hypot(dx, dz, (e.y || 0) - (me.y || 0)));
    const p = (dx * Math.cos(me.yaw) - dz * Math.sin(me.yaw)) / d;
    const gain = 0.34 / (1 + d * 0.12),
      delay = d / 343;
    if (e.type === 'aid') {
      if (d > 14) return;
      play('latch', gain * 0.57, 1.36, p, 3600, delay);
      resonance(710, 915, gain * 0.32, p, 0.16, delay + 0.055);
      resonance(1150, 1390, gain * 0.22, p, 0.19, delay + 0.158);
      return;
    }
    if (e.type === 'plant' || e.type === 'defuse') {
      const armed = e.type === 'plant';
      play(armed ? 'rack' : 'clip', gain * 0.78, armed ? 0.91 : 1.24, p, 5200, delay, true);
      for (let j = 0; j < (armed ? 3 : 2); j++) {
        const hz = armed ? 1080 : 960 - j * 345;
        resonance(
          hz,
          hz * (armed ? 1.06 : 0.82),
          Math.max(0.029, gain * 0.28),
          p,
          0.142,
          delay + 0.09 + j * 0.128,
        );
      }
      return;
    }
    if (e.type === 'detonate') {
      const magnitude = 0.41 + gain * 1.15;
      play(sounds.tern ? 'tern' : 'blast', magnitude, 0.61, p, 5200, delay, true, 0.29, true);
      impact(magnitude * 0.64, 122, 0.69, delay);
      play('noise', magnitude, 0.55, p, 540, delay + 0.042, true, 1.42, true);
      play('noise', magnitude * 0.37, 0.73, -p * 0.65, 1410, delay + 0.18, true, 1.05, true);
      for (let i = 0; i < 4; i++)
        play('clip', gain * 0.5, random(0.55, 1.15), random(-0.8, 0.8), 2940, delay + 0.26 + i * 0.107);
      return;
    }
    if (e.type === 'outage') {
      play('noise', gain * 0.91, 1.04, p, 6100, delay, true, 0.143);
      play('latch', gain * 1.13, 0.66, p, 1300, delay + 0.078, true);
      resonance(334, 53, gain * 0.56, p, 0.44, delay + 0.064);
      return;
    }
    if (e.type === 'fall') {
      play('noise', gain, 0.83, p, 390, delay, true, 0.22);
      impact(gain * 0.35, 84, 0.136, delay);
      return;
    }
    if (e.kind === 'glass') {
      play(sounds.smash ? 'smash' : 'noise', gain, random(0.9, 1.09), p, 11600, delay, true, 0.11);
      if (sounds.shard) play('shard', gain * 0.69, random(0.85, 1.18), p * 0.82, 11000, delay + 0.124, true);
      for (let j = 0; j < 4; j++) {
        let hz = random(1970, 7270);
        resonance(
          hz,
          hz * 0.91,
          gain * random(0.08, 0.24),
          clamp(p + random(-0.13, 0.13), -1, 1),
          random(0.065, 0.267),
          delay + 0.006 + j * j * 0.009,
        );
      }
    } else {
      play(sounds.splinter ? 'splinter' : 'rack', gain, 0.82, p, 3700, delay, true);
      play('noise', gain, 0.8, p, 760, delay + 0.01, true, 0.23);
      play('seat', gain * 0.96, 0.67, p, 1400, delay + 0.198);
    }
  }
  function crossingSound(c, view) {
    const stage = c.phase ?? 0,
      remaining = c.time ?? (c.radius === 6 ? (5 - stage) * 80 : (2 - stage) * 100) + (c.remaining ?? 100);
    const broken = Number(c.shutters?.[0] === 0) + 2 * Number(c.shutters?.[1] === 0) + (c.wireBroken ? 4 : 0);
    if (remaining > left + 20) {
      phase = null;
      snapped = 0;
      horn = elapsed + 1.8;
      thunder = elapsed + 3.5;
    }
    if (phase === null) snapped = broken;
    if (phase !== stage) {
      if (phase !== null) {
        for (let i = 0; i < 3; i++) resonance(508, 412, 0.037, 0.51, 0.48, 0.61 * i, 0.075, 'triangle');
      }
      phase = stage;
    }
    if (broken & ~snapped) {
      const dx = (broken & ~snapped & 1 ? -10 : 10) - view.x,
        dz = -view.z,
        d = Math.max(1, Math.hypot(dx, dz));
      const pan = (dx * Math.cos(view.yaw) - dz * Math.sin(view.yaw)) / d,
        v = 1 / (1 + 0.038 * d);
      play('rack', 0.32 * v, 0.67, pan, 6400, d / 343, true);
      resonance(1552, 186, 0.115 * v, pan, 0.84, d / 343);
      play('noise', 0.16 * v, 0.91, pan, 5100, 0.015 + d / 343, true, 0.44);
      play('seat', 0.19 * v, 0.48, pan, 3700, 0.198 + d / 343, true);
    }
    snapped = broken;
    left = remaining;
    if (elapsed > gust) {
      gust = elapsed + random(0.18, 0.71);
      play('noise', random(0.011, 0.036), 0.91, random(-1, 1), random(1500, 6000), 0, false, 0.52);
      if (Math.random() < 0.34) resonance(random(752, 1500), 430, 0.006, random(-1, 1), 0.045);
    }
    if (elapsed > thunder) {
      thunder = elapsed + random(11, 24);
      const pan = random(-0.78, 0.78);
      play('noise', 0.17, 0.7, pan, 1800, 0.17, true, 0.32);
      for (let i = 0; i < 5; i++)
        play('noise', 0.34 - i * 0.043, 0.72, pan - i * 0.05, 228 - i * 31, 0.185 + i * 0.316, true, 1.28);
      resonance(119, 36, 0.074, pan, 1.94, 0.24, 0.126);
    }
    if (elapsed > horn) {
      horn = elapsed + random(34, 52);
      const pan = -0.49 * Math.cos(elapsed * 0.05);
      resonance(101, 98, 0.039, pan, 2.65, 0.63, 0.21, 'triangle');
      resonance(201, 196, 0.018, pan, 2.43, 0.69, 0.26);
      resonance(307, 299, 0.009, pan, 2.25, 0.68, 0.31);
    }
  }
  function battle(view, players, crossing, actors) {
    if (!playing || !enabled || ctx?.state !== 'running' || !view) return;
    layout = matchMap(level, crossing);
    reflect(view);
    if (crossing) crossingSound(crossing, view);
    if (elapsed < lastStep) return;
    lastStep = elapsed + 0.035;
    const cy = Math.cos(view.yaw),
      sy = Math.sin(view.yaw);
    for (const p of players) {
      if (p.id === view.id || p.hp <= 0 || p.disconnected) continue;
      const dx = p.x - view.x,
        dz = p.z - view.z,
        d = Math.hypot(dx, dz);
      if (d > 20 || d < 0.02) continue;
      let foot = gait.get(p.id);
      if (!foot) {
        foot = { next: elapsed + random(0.05, 0.19), air: false };
        gait.set(p.id, foot);
      }
      foot.seen = elapsed;
      const speed = Math.hypot(p.vx || 0, p.vz || 0),
        airborne = p.grounded === undefined ? p.y > 0.034 : !p.grounded,
        landing = foot.air && !airborne;
      foot.air = airborne;
      const actor = actors?.get(p.id);
      const contact = actor?.visible ? Math.floor(actor.userData.walk / Math.PI) : null;
      const due = contact === null || foot.contact == null ? foot.next <= elapsed : foot.contact !== contact;
      foot.contact = contact;
      if (!landing && (airborne || p.slide > 0 || speed < 0.42 || !due)) continue;
      foot.next = elapsed + 1 / cadence(speed);
      const pan = (dx * cy - dz * sy) / d,
        eye = (view.y || 0) + (view.crouch ? 1.25 : 1.63);
      const hidden =
        sightDistance(view.x, eye, view.z, dx / d, ((p.y || 0) + 0.22 - eye) / d, dz / d, layout, d) <
        d - 0.1;
      const v =
        ((landing ? 1.4 : p.crouch ? 0.23 : p.sprint ? 1.15 : 0.83) * (hidden ? 0.35 : 1) * (1 - d / 21)) /
        (1 + d * 0.13);
      if (v < 0.042) continue;
      const mat = surface(p);
      if (sounds.pave0) {
        const slot = (foot.nextSlot = (foot.nextSlot ?? Math.floor(random(0, 4))) + 1);
        play(
          boot(mat, slot),
          0.22 * v,
          landing ? 0.78 : random(0.87, 1.045),
          pan,
          hidden ? 580 : Math.max(2100, 9200 / (1 + d * 0.18)),
          d / 343,
          inside,
        );
        continue;
      }
      play(
        mat === 'steel' ? 'clip' : 'latch',
        0.14 * v,
        random(0.62, 0.83),
        pan,
        hidden ? 480 : mat === 'wood' ? 1310 : 2280,
        d / 343,
      );
      play(
        'noise',
        0.23 * v,
        0.93,
        pan,
        hidden ? 350 : mat === 'snow' ? 2200 : mat === 'wood' ? 630 : 1150,
        0.014 + d / 343,
        false,
        mat === 'snow' ? 0.235 : 0.152,
      );
    }
    for (const [id, foot] of gait) if (elapsed - foot.seen > 2) gait.delete(id);
  }
  function roomAt(p) {
    if (level !== 'crossing') return;
    const b = nearBuilding(p.x, p.z);
    if (b && (p.y || 0) < b.h - 0.05 && Math.abs(p.x - b.x) < b.w * 0.5 && Math.abs(p.z - b.z) < b.d * 0.5)
      return b;
  }
  function surface(p) {
    if (level === 'meridian') return 'snow';
    const room = roomAt(p);
    if (!room) {
      if (level === 'harbor') return 'wet';
      if ((p.y || 0) > 1 || (Math.abs(p.x) < 10.4 && Math.abs(p.z) < 9.5)) return 'pavement';
      return p.x < -52 ? 'gravel' : 'wet';
    }
    if (Math.abs(p.x - room.stairX) < 1 && Math.abs(p.z - room.z) < 2.5) return 'steel';
    if ((p.y || 0) < -0.05) return 'pavement';
    return 'wood';
  }
  // Match the speed curve used by the first-person rig. Each foot cycles
  // its own recording, with a small pitch change per event.

  let strideIndex = 0;
  function boot(material, i) {
    if (material === 'wood' || material === 'steel') return 'wood' + (i % 6);
    if (material === 'snow') return 'snow' + (i % 4);
    return 'pave' + (i % 4);
  }
  function step(scale, me) {
    const material = surface(me),
      pan = side * 0.18;
    side = -side;
    if (sounds.pave0) {
      const n = strideIndex++,
        landing = scale >= 1.4;
      const speed = landing ? 0.81 : random(0.916, 1.066);
      play(
        boot(material, n),
        scale * (material === 'wood' ? 0.18 : 0.214),
        speed,
        pan,
        9860,
        0,
        inside,
        0.15,
        true,
      );
      impact(scale * 0.047, landing ? 98 : 128, 0.102);
      if (material === 'wet') play('mud', 0.075 * scale, random(0.85, 1.14), pan, 7900, 0.018);
      if (material === 'gravel')
        play(n % 3 === 1 ? 'gravel' : 'grit' + (n % 2), 0.142 * scale, speed, pan, 7400, 0.022);
      if (material === 'steel') play('clang', 0.057 * scale, speed * 0.74, pan, 4620, 0.012, true);
      if (landing || scale > 1 || n % 2 === 1)
        play(
          landing ? 'buckle' : n % 5 === 1 ? 'strap' : 'fabric' + ((n >> 1) % 2),
          0.045 * scale,
          speed,
          -pan * 0.68,
          5700,
          0.033,
        );
      return;
    }
    const [thud, rustle, ring, tail] = {
      gravel: [105, 990, 3620, 0.2],
      wood: [104, 525, 1610, 0.11],
      wet: [120, 858, 3750, 0.19],
      pavement: [145, 875, 2750, 0.135],
      snow: [107, 1250, 3650, 0.24],
      steel: [161, 1100, 4310, 0.125],
    }[material];
    impact(0.082 * scale, thud * random(0.93, 1.08), 0.12);
    play('noise', 0.174 * scale, 1, pan, rustle, 0, false, 0.13);
    play('noise', 0.066 * scale, 1, pan, ring, 0.039, false, tail);
    play('latch', 0.047 * scale, random(0.68, 0.87), pan, 2400, 0.011, inside);
    if (material === 'steel') resonance(591, 436, 0.024 * scale, pan, 0.23, 0.017);
    else if (material === 'wood') resonance(231, 196, 0.023 * scale, pan, 0.165, 0.008);
    else if (material === 'wet') play('noise', 0.037 * scale, 1.2, pan, 5900, 0.063, false, 0.227);
  }
  function update(dt, me, inp, mapName, running, phase) {
    if (!ctx || !enabled || !running || !me) {
      if (playing) stop();
      return;
    }
    if (ctx.state !== 'running' && performance.now() - lastWake > 1500) wake();
    if (!playing || level !== mapName) {
      level = MAPS[mapName] ? mapName : 'harbor';
      layout = MAPS[level];
      lobby = false;
      playing = true;
      layers();
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setTargetAtTime(0.67, ctx.currentTime, 0.022);
      ambient();
      probeAt = windAt = elapsed = 0;
      health = me.hp;
    }
    const indoors = !!roomAt(me);
    if (indoors !== inside) {
      inside = indoors;
      layers();
      windAt = elapsed;
    }
    elapsed += dt;
    if (elapsed > windAt) {
      windAt = elapsed + random(1.6, 3.82);
      air.gain.setTargetAtTime(random(0.027, 0.067) * (inside ? 0.25 : 1), ctx.currentTime, 0.68);
    }
    if (me.hp < health) {
      impact(0.18, 122, 0.22);
      play('noise', 0.12, 0.77, random(-0.5, 0.5), 1600, 0, false, 0.18);
    }
    health = me.hp;
    if (me.hp <= 0) {
      reload = -1;
      wasAir = sliding = false;
      steps = 0;
      return;
    }
    const airborne = me.grounded === undefined ? me.y > 0.024 : !me.grounded,
      slide = me.slide > 0;
    if (!airborne && wasAir) {
      step(1.44, me);
      steps = 0;
    }
    if (slide && !sliding) {
      play('noise', 0.175, 0.95, -0.13, 1380, 0, false, 0.62);
      impact(0.088, 93, 0.25);
    }
    wasAir = airborne;
    sliding = slide;
    const speed = Math.hypot(me.vx ?? inp.x, me.vz ?? inp.z);
    if (!slide && !airborne && speed > 0.23) {
      steps += dt * cadence(speed);
      const foot = Number.isFinite(phase) ? Math.floor(phase / Math.PI) : null;
      const contact = foot === null ? steps >= 1 : heel !== null && heel !== foot;
      heel = foot;
      if (contact) {
        steps %= 1;
        step(me.crouch ? 0.33 : inp.sprint ? 1.13 : 0.81, me);
      }
    } else {
      steps = 0.61;
      heel = null;
    }
    if (me.reloading > 0) {
      const progress = 1 - me.reloading / (stats(WEAPONS[me.weapon], me.build).reload || 2);
      if (reload > progress + 0.15) reload = -1;
      if (reload < 0.07 && progress >= 0.07) play('latch', 0.21, 1, -0.18, 6100);
      if (reload < 0.24 && progress >= 0.24) play('clip', 0.145, 0.79, -0.33, 6300);
      if (reload < 0.61 && progress >= 0.61) play('seat', 0.226, 0.94, -0.22, 8100);
      if (reload < 0.765 && progress >= 0.765) play('rack', 0.19, 1.02, 0.12, 8500);
      reload = progress;
    } else reload = -1;
  }
  function stop() {
    if (!document.hidden) lobby = false;
    if (!ctx) return;
    playing = false;
    layers();
    gait.clear();
    heel = null;
    probeAt = 0;
    lastStep = gust = 0;
    thunder = 3.6;
    horn = 1.4;
    phase = null;
    snapped = 0;
    left = 301;
    reload = -1;
    steps = 0;
    wasAir = sliding = false;
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setTargetAtTime(0, now, 0.008);
    if (ambience) {
      try {
        ambience.stop(now + 0.05);
      } catch {}
      ambience = null;
    }
    for (const voice of voices) {
      try {
        voice.stop(now + 0.045);
      } catch {}
    }
    voices.clear();
  }
  return { init, menu, music, test, wake, update, shot, action, hit, medal, heartbeat, stop, battle, contact, structure };
}
