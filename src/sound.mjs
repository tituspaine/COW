// SFX use a separate bus from WebRTC. Decoded samples are trimmed and cached once.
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
        layout,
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
      if (marksman) {
        play('noise', 0.225, 0.8, -0.23, 650, 0.023, true, 0.36);
        play('seat', 0.093, 0.69, 0.37, 4890, 0.126, true);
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
  function hit(kill = false) {
    if (!playing || !enabled || !ctx) return;
    play('clip', kill ? 0.183 : 0.13, kill ? 0.78 : 1.13, -0.03, 6400, 0, false, 0.066, true);
    impact(kill ? 0.128 : 0.075, kill ? 222 : 330, kill ? 0.154 : 0.055);
    if (kill) play('latch', 0.122, 0.77, 0.13, 4200, 0.079, false, 0.08, true);
  }
  // A compact bank of inharmonic environmental resonances. All sources use
  // the same limiter and lifecycle as the game sounds, never the voice bus.
  function resonance(hz, end, amount, pan, length, delay = 0, attack = 0.004, shape = 'sine') {
    if (voices.size >= 24 || amount < 0.002) return;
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
    direction.connect(echo);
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
      play('rack', gain, 1.53, pan, 8350, delay, true);
    } else if (material === 'crate' || material === 'wood') {
      play('latch', gain * 1.28, 0.83, pan, 3260, delay, true);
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
      play('noise', gain, 0.86, p, 11600, delay, true, 0.11);
      for (let j = 0; j < 7; j++) {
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
      play('rack', gain, 0.64, p, 2700, delay, true);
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
  function battle(view, players, crossing) {
    if (!playing || !enabled || ctx?.state !== 'running' || !view) return;
    layout = matchMap(level, crossing);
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
      if (!landing && (airborne || p.slide > 0 || speed < 0.42 || foot.next > elapsed)) continue;
      foot.next = elapsed + 1 / clamp(speed / 1.46, 1.35, 3.6);
      const pan = (dx * cy - dz * sy) / d,
        eye = (view.y || 0) + (view.crouch ? 1.25 : 1.63);
      const hidden =
        sightDistance(view.x, eye, view.z, dx / d, ((p.y || 0) + 0.22 - eye) / d, dz / d, layout, d) <
        d - 0.1;
      const v =
        ((landing ? 1.4 : p.crouch ? 0.23 : p.sprint ? 1.15 : 0.83) * (hidden ? 0.35 : 1) * (1 - d / 21)) /
        (1 + d * 0.13);
      if (v < 0.042) continue;
      const snow = level === 'meridian';
      play('latch', 0.14 * v, random(0.62, 0.83), pan, hidden ? 480 : 2280, d / 343);
      play(
        'noise',
        0.23 * v,
        0.93,
        pan,
        hidden ? 350 : snow ? 2200 : 1150,
        0.014 + d / 343,
        false,
        snow ? 0.235 : 0.152,
      );
    }
    for (const [id, foot] of gait) if (elapsed - foot.seen > 2) gait.delete(id);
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
      layout = MAPS[level];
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
    const airborne = me.grounded === undefined ? me.y > 0.024 : !me.grounded,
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
    if (!ctx) return;
    playing = false;
    gait.clear();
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
  return { init, update, shot, hit, stop, battle, contact, structure };
}
