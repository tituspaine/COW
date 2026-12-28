// SFX use a separate bus from WebRTC. Decoded samples are trimmed and cached once.
import { MAPS, WEAPONS, clamp, sightDistance } from './sim.mjs';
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
    ambience,
    air,
    enabled = false,
    playing = false,
    level = 'harbor',
    preparing = false;
  let steps = 0,
    side = 1,
    reload = -1,
    wasAir = false,
    sliding = false,
    health = 100,
    windAt = 0,
    elapsed = 0;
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
  async function load() {
    if (preparing || sounds.blast) return;
    preparing = true;
    try {
      const response = await fetch('/foley.mp3');
      if (!response.ok) return;
      const raw = await response.arrayBuffer();
      const decoded = await new Promise((resolve, reject) => ctx.decodeAudioData(raw, resolve, reject));
      for (const [name, [a, b]] of Object.entries(slices)) sounds[name] = trim(decoded, a, b);
    } catch {
      /* The noise and impact layers also work on their own, including offline. */
    } finally {
      preparing = false;
    }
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
  function setup() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    ctx = new Audio({ latencyHint: 'interactive' });
    master = gain(0);
    dry = gain(0.84);
    echo = gain(0.52);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -13;
    limiter.knee.value = 8;
    limiter.ratio.value = 9;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.16;
    dry.connect(limiter);
    limiter.connect(master);
    master.connect(ctx.destination);
    // A pair of outdoor wall reflections, with a softer late tail. No feedback loop.
    for (const [seconds, cutoff, pan, level] of [
      [0.071, 3300, -0.52, 0.28],
      [0.149, 1950, 0.67, 0.22],
      [0.264, 1070, -0.15, 0.13],
    ]) {
      const delay = ctx.createDelay(0.4);
      delay.delayTime.value = seconds;
      echo.connect(delay);
      delay.connect(filter('lowpass', cutoff)).connect(stereo(pan)).connect(gain(level)).connect(dry);
    }
    sounds.noise = noise();
  }
  function init(on = true) {
    enabled = !!on;
    if (!enabled) {
      stop();
      return;
    }
    try {
      if (!ctx) setup();
      if (!ctx) return;
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
      load();
    } catch {
      enabled = false;
    }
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
      voices.size >= (priority ? 34 : 25) ||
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
    if (wet) panNode.connect(echo);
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
    if (!playing || !enabled || ctx.state !== 'running' || voices.size >= 34) return;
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
      distance = local ? 0 : Math.hypot(dx, dz);
    if (!Number.isFinite(distance) || distance > 75) return;
    const yaw = me.yaw || 0,
      pan = local ? 0.06 : (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / Math.max(1, distance);
    const eye = (me.y || 0) + (me.crouch ? 1.25 : 1.63);
    const occluded =
      distance > 1 &&
      sightDistance(
        me.x,
        eye,
        me.z,
        dx / distance,
        ((e.y ?? 1.57) - eye) / distance,
        dz / distance,
        MAPS[level],
        distance,
      ) <
        distance - 0.05;
    const amp = local ? 0.59 : (0.41 * (occluded ? 0.45 : 1)) / (1 + distance * 0.075);
    const marksman = e.weapon === 'TERN',
      compact = e.weapon === 'ARK',
      rate = (marksman ? 0.82 : compact ? 1.18 : 1) * random(0.966, 1.034);
    const delay = distance / 343,
      cutoff = occluded ? 930 : Math.max(2100, (marksman ? 10100 : 14600) / (1 + distance * 0.062));
    play('blast', amp * (compact ? 0.79 : 1), rate, pan, cutoff, delay, true, 0.17, local);
    if (local) {
      impact(marksman ? 0.21 : compact ? 0.082 : 0.139, marksman ? 132 : 175, marksman ? 0.218 : 0.123);
      play('click', 0.064, random(1.12, 1.24), 0.43, 7300, 0.042, false, 0.06, true);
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
  function hit(kill = false) {
    if (!playing || !enabled || !ctx) return;
    play('clip', kill ? 0.183 : 0.13, kill ? 0.78 : 1.13, -0.03, 6400, 0, false, 0.066, true);
    impact(kill ? 0.128 : 0.075, kill ? 222 : 330, kill ? 0.154 : 0.055);
    if (kill) play('latch', 0.122, 0.77, 0.13, 4200, 0.079, false, 0.08, true);
  }
  function step(scale) {
    const snow = level === 'meridian',
      pan = side * 0.18;
    side = -side;
    impact(0.082 * scale, random(114, 142), 0.12);
    play('noise', 0.174 * scale, 1, pan, snow ? 1250 : 730, 0, false, 0.13);
    play('noise', 0.06 * scale, 1, pan, snow ? 3650 : 2350, 0.039, false, snow ? 0.24 : 0.14);
    play('latch', 0.047 * scale, random(0.68, 0.87), pan, 2400, 0.011);
  }
  function update(dt, me, inp, mapName, running) {
    if (!ctx || !enabled || !running || !me) {
      if (playing) stop();
      return;
    }
    if (!playing || level !== mapName) {
      level = MAPS[mapName] ? mapName : 'harbor';
      playing = true;
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setTargetAtTime(0.67, ctx.currentTime, 0.022);
      ambient();
      windAt = elapsed = 0;
      health = me.hp;
    }
    elapsed += dt;
    if (elapsed > windAt) {
      windAt = elapsed + random(1.6, 3.82);
      air.gain.setTargetAtTime(random(0.027, 0.067), ctx.currentTime, 0.68);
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
    const airborne = me.y > 0.024,
      slide = me.slide > 0;
    if (!airborne && wasAir) {
      step(1.44);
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
      steps += dt * clamp(speed / 1.46, 1.4, 3.52);
      if (steps >= 1) {
        steps %= 1;
        step(me.crouch ? 0.33 : inp.sprint ? 1.13 : 0.81);
      }
    } else steps = 0.61;
    if (me.reloading > 0) {
      const progress = 1 - me.reloading / (WEAPONS[me.weapon]?.reload || 2);
      if (reload > progress + 0.15) reload = -1;
      if (reload < 0.07 && progress >= 0.07) play('latch', 0.21, 1, -0.18, 6100);
      if (reload < 0.24 && progress >= 0.24) play('clip', 0.145, 0.79, -0.33, 6300);
      if (reload < 0.61 && progress >= 0.61) play('seat', 0.226, 0.94, -0.22, 8100);
      if (reload < 0.765 && progress >= 0.765) play('rack', 0.19, 1.02, 0.12, 8500);
      reload = progress;
    } else reload = -1;
  }
  function stop() {
    if (!ctx) return;
    playing = false;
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
  return { init, update, shot, hit, stop };
}
