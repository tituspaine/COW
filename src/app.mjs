import { World } from './world.mjs';
import { preload } from './terrain.mjs';
import { createTransport } from './voice.mjs';
import { createSound } from './sound.mjs';
import { MAPS, WEAPONS, VERSION, TICK, move, angle, clamp, lineOfSight, matchMap } from './sim.mjs';
const $ = (id) => document.getElementById(id),
  setText = (id, value) => {
    const el = $(id);
    const v = String(value);
    if (el.textContent !== v) el.textContent = v;
  },
  show = (id, on = true) => $(id).classList.toggle('hidden', !on);
const get = (k, d) => {
    try {
      return JSON.parse(localStorage.getItem('cow:' + k)) ?? d;
    } catch {
      return d;
    }
  },
  set = (k, v) => {
    try {
      localStorage.setItem('cow:' + k, JSON.stringify(v));
    } catch {}
  };
let prefs = {
  quality: get('quality', 'auto'),
  sensitivity: get('sensitivity', 1),
  reduced: get('reduced', false),
  sfx: get('sfx', true),
  invert: get('invert', false),
  assist: get('assist', true),
  stats: get('stats', false),
};
const audio = createSound();
const frameHistory = new Float32Array(600);
let frameN = 0;
let world,
  mode = 'online',
  mapName = 'crossing',
  rule = 'crossing',
  layout = MAPS.crossing,
  tutorialEnds = 0,
  weapon = 'VELA',
  running = false,
  paused = false,
  session = 0,
  offlineWorker = null,
  me = null,
  players = [],
  id = null,
  seq = 0,
  pending = [],
  lastTick = -1,
  netAt = 0,
  ping = 0,
  roundState = null,
  feed = [],
  lastHp = 100,
  hitUntil = 0,
  injuryUntil = 0,
  predicted = null;
let inp = {
    x: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    aim: false,
    fire: false,
    sprint: false,
    crouch: false,
    jump: false,
    reload: false,
  },
  keys = new Set(),
  touch = { x: 0, z: 0 };
let shotTime = 0,
  localShots = [],
  fireTap = false,
  jumpTap = false,
  hitTime = 0,
  assistScale = 1,
  gameActive = false;
$('cancelDeploy').onclick = () => leave();
const transport = createTransport({
  onWelcome(m) {
    id = m.id;
    lastTick = -1;
    predicted = me = null;
    pending = [];
    localShots = [];
    resetInput();
  },
  onState: receive,
  onPing: (ms) => (ping = ms),
  onNetwork: (t) => setText('net', t),
  onLeave: (message) => leave(message),
  voiceButton: $('voice'),
  voiceStatus: $('voiceStatus'),
});
$('name').value = get('name', 'Operator-' + Math.floor(100 + Math.random() * 899));
$('quality').value = prefs.quality;
$('sensitivity').value = prefs.sensitivity;
for (let k of ['reduced', 'sfx', 'assist', 'stats']) $(k).checked = prefs[k];
$('gyro').checked = prefs.invert;
setText('build', 'COW MOBILE   /   ' + VERSION);
let urlParams = new URLSearchParams(location.search);
if (/^[A-Z0-9]{4,10}$/.test(urlParams.get('room') || '')) $('room').value = urlParams.get('room');
if (['control', 'engagement', 'crossing'].includes(urlParams.get('rule')))
  $('rules').value = urlParams.get('rule');
if (Object.hasOwn(MAPS, urlParams.get('map'))) $('arena').value = urlParams.get('map');
else if ($('rules').value !== 'crossing') $('arena').value = 'harbor';
function syncMode(from) {
  if (from === 'rules') {
    if ($('rules').value === 'crossing') $('arena').value = 'crossing';
    else if ($('arena').value === 'crossing') $('arena').value = 'harbor';
  } else {
    if ($('arena').value === 'crossing') $('rules').value = 'crossing';
    else if ($('rules').value === 'crossing') $('rules').value = 'engagement';
  }
}
syncMode('arena');
if (Object.hasOwn(WEAPONS, get('weapon', 'VELA'))) $('kit').value = get('weapon', 'VELA');
$('difficulty').value = get('difficulty', 'regular');
function menuChange() {
  mapName = $('arena').value;
  rule = $('rules').value;
  weapon = $('kit').value;
  for (let b of document.querySelectorAll('[data-mode]')) {
    b.classList.toggle('selected', b.dataset.mode === mode);
    b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  }
  show('onlineFields', mode === 'online');
  show('practiceFields', mode !== 'online');
  const pub = roomCode() === 'PUBLIC';
  setText('newRoom', pub ? 'New' : 'Public');
  setText(
    'rulesDetail',
    rule === 'crossing'
      ? 'Hold each zone · 100s per stage · Final stage scores double'
      : rule === 'control'
        ? 'Hold the center · First to 60'
        : 'First to 30 eliminations',
  );
  setText(
    'squad',
    mode === 'offline'
      ? '3 v 3   /   Offline practice'
      : pub
        ? 'Public · Team voice · Bots fill in'
        : 'Code room · Room voice · Bots fill in',
  );
  setText('menuStatus', '');
  preload(mapName);
}
function roomCode() {
  return $('room').value.trim().toUpperCase() || 'PUBLIC';
}
for (let b of document.querySelectorAll('[data-mode]'))
  b.onclick = () => {
    mode = b.dataset.mode;
    menuChange();
  };
for (let k of ['arena', 'rules', 'kit', 'difficulty'])
  $(k).onchange = () => {
    syncMode(k);
    menuChange();
  };
$('room').onfocus = () => $('room').select();
$('room').oninput = menuChange;
$('newRoom').onclick = () => {
  if (roomCode() !== 'PUBLIC') $('room').value = 'PUBLIC';
  else {
    let chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let a = new Uint8Array(6);
    crypto.getRandomValues(a);
    $('room').value = [...a].map((n) => chars[n % chars.length]).join('');
  }
  menuChange();
};
$('shareRoom').onclick = async () => {
  let room = roomCode();
  if (!/^[A-Z0-9]{4,10}$/.test(room)) {
    setText('menuStatus', 'Use 4–10 letters or numbers.');
    return;
  }
  const url = new URL(location.pathname, location.origin);
  url.search = new URLSearchParams({ room, map: mapName, rule });
  try {
    if (navigator.share)
      await navigator.share({
        title: 'COW Mobile',
        text: 'Join my match in ' + MAPS[mapName].name,
        url: url.href,
      });
    else {
      await navigator.clipboard.writeText(url.href);
      setText('menuStatus', 'Match link copied.');
    }
  } catch (e) {
    if (e.name !== 'AbortError')
      setText('menuStatus', 'Share the room code ' + room + ' and select the same map and mode.');
  }
};
$('age').onchange = () => ($('accept').disabled = !$('age').checked);
$('safe').onclick = () => {
  prefs.reduced = true;
  set('reduced', true);
  $('reduced').checked = true;
  $('safe').textContent = 'Reduced effects enabled';
};
$('accept').onclick = () => {
  if (!$('age').checked) return;
  set('ageConfirmed', true);
  show('warning', false);
  show('menu');
  menuChange();
};
if (get('ageConfirmed', false)) {
  show('warning', false);
  show('menu');
  menuChange();
}
function settings() {
  show('checkVoice', !running);
  resetInput();
  show('settingsPanel');
  document.exitPointerLock?.();
}
$('settings').onclick = settings;
$('matchSettings').onclick = settings;
$('closeSettings').onclick = () => {
  prefs = {
    quality: $('quality').value,
    sensitivity: +$('sensitivity').value,
    reduced: $('reduced').checked,
    sfx: $('sfx').checked,
    invert: $('gyro').checked,
    assist: $('assist').checked,
    stats: $('stats').checked,
  };
  for (let k in prefs) set(k, prefs[k]);
  world?.setQuality(prefs.quality);
  show('perf', prefs.stats);
  show('settingsPanel', false);
  audio.init(prefs.sfx);
};
$('play').onclick = () => {
  if (!$('warning').classList.contains('hidden') || running) return;
  audio.init(prefs.sfx);
  start();
};
function resetInput() {
  keys.clear();
  touch.x = touch.z = 0;
  fireTap = jumpTap = false;
  joy = null;
  joyEl.style.transform = '';
  Object.assign(inp, {
    x: 0,
    z: 0,
    fire: false,
    aim: false,
    crouch: false,
    jump: false,
    reload: false,
    sprint: false,
  });
  $('nub').style.transform = '';
  $('joystick').classList.remove('fast');
  $('aim').classList.remove('on');
  $('crouch').classList.remove('on');
}
function start() {
  const stamp = ++session;
  seq = 0;
  pending = [];
  lastTick = -1;
  netAt = performance.now();
  roundState = null;
  layout = matchMap(mapName);
  show('firstMove', false);
  show('objective', false);
  tutorialEnds = 0;
  players = [];
  me = predicted = null;
  resetInput();
  inp.yaw = inp.pitch = 0;
  const room = roomCode();
  if (mode === 'online' && !/^[A-Z0-9]{4,10}$/.test(room)) {
    setText('menuStatus', 'Use a code of 4–10 letters or numbers.');
    return;
  }
  let name = $('name').value.trim().slice(0, 18) || 'Operator';
  set('name', name);
  set('weapon', weapon);
  set('difficulty', $('difficulty').value);
  running = true;
  paused = false;
  gameActive = false;
  show('menu', false);
  show('hud');
  show('shade', false);
  show('deployScreen');
  frameN = 0;
  setText('approach', MAPS[mapName].name);
  setText(
    'target',
    rule === 'crossing'
      ? 'Hold the marked zone'
      : rule === 'control'
        ? 'Secure the sector'
        : 'Team engagement',
  );
  setText('progress', 'Preparing map');
  show('pausePanel', false);
  show('perf', prefs.stats);
  show('voice', mode === 'online');
  setText('location', MAPS[mapName].name.toUpperCase());
  setText('net', mode === 'online' ? 'CONNECTING' : 'PRACTICE');
  $('voice').disabled = true;
  setText('notice', 'DEPLOYING');
  lastHp = 100;
  feed = [];
  renderFeed();
  setText('confirm', '');
  setText(
    'matchMode',
    rule === 'crossing' ? 'MOVING FRONT' : rule === 'control' ? 'SECTOR CONTROL' : 'TEAM ENGAGEMENT',
  );
  setText('zoneStatus', '');
  $('tags').replaceChildren();
  show('desktopHint', true);
  show('cross', false);
  ping = 0;
  localShots = [];
  shotTime = 0;
  injuryUntil = hitUntil = hitTime = 0;
  startSending();
  requestAnimationFrame(async () => {
    if (session !== stamp) return;
    try {
      world ??= new World($('world'), prefs.quality);
      world.build(mapName);
      world.setRule(rule);
      world.buildWeapon(weapon);
      await world.warmup(() => session === stamp);
      if (session !== stamp) return;
      setText('progress', mode === 'offline' ? 'Starting practice' : 'Connecting to ' + room);
    } catch (e) {
      if (session !== stamp) return;
      console.error(e);
      leave('Unable to start 3D rendering. Check WebGL 2 support or reload.');
      return;
    }
    last = fpsAt = performance.now();
    frames = 0;
    gameActive = true;
    if (mode === 'offline') {
      id = 'local';
      try {
        offlineWorker = new Worker('/offline.js', { type: 'module' });
        offlineWorker.onmessage = (e) => {
          if (session === stamp) receive(e.data);
        };
        offlineWorker.onerror = () => {
          if (session === stamp) leave('Practice could not start. Reload and try again.');
        };
        offlineWorker.postMessage({
          type: 'start',
          name,
          map: mapName,
          weapon,
          rule,
          difficulty: $('difficulty').value,
        });
      } catch {
        leave('Practice unavailable in this browser.');
      }
      return;
    }
    transport.start({ room, map: mapName, rule, name, weapon });
  });
}
function leave(message = '') {
  session++;
  clearInterval(inputTimer);
  running = false;
  gameActive = false;
  paused = false;
  transport.stop();
  audio.stop();
  offlineWorker?.terminate();
  offlineWorker = null;
  players = [];
  me = predicted = null;
  resetInput();
  document.exitPointerLock?.();
  show('hud', false);
  show('shade');
  show('menu');
  show('pausePanel', false);
  show('scorePanel', false);
  show('settingsPanel', false);
  show('deployScreen', false);
  setText('menuStatus', message);
  setText('notice', '');
  world?.clearActors();
}
$('world').addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  leave('Graphics interrupted. Wait for recovery and deploy again.');
  $('play').disabled = true;
});
$('world').addEventListener('webglcontextrestored', () => {
  $('play').disabled = false;
  setText('menuStatus', 'Graphics restored.');
});
function receive(s) {
  if (!s || s.tick < lastTick || !running) return;
  const prev = me,
    now = performance.now();
  lastTick = s.tick;
  netAt = now;
  roundState = s;
  players = s.players;
  layout = matchMap(mapName, s.zone);
  world.zoneState(s.zone);
  if (rule === 'crossing') {
    const z = s.zone;
    setText('matchMode', 'STAGE ' + (z.phase + 1) + ' / 3');
    const state = z.contested ? 'Contested' : z.owner === 0 ? 'Cobalt' : z.owner === 1 ? 'Ember' : 'Secure';
    setText('zoneStatus', state + ' · ' + z.name + ' · ' + Math.ceil(z.remaining) + 's · ×' + z.weight);
    $('objective').dataset.owner = z.contested ? 'both' : String(z.owner);
  } else $('objective').dataset.owner = '-1';
  if (s.rule === 'control')
    setText(
      'zoneStatus',
      s.zone?.contested
        ? 'SECTOR CONTESTED'
        : s.zone?.owner === 0
          ? 'COBALT HOLDS SECTOR'
          : s.zone?.owner === 1
            ? 'EMBER HOLDS SECTOR'
            : 'SECURE THE CENTRAL SECTOR',
    );
  me = players.find((p) => p.id === id);
  if (!me) return;
  if (!prev) {
    show('deployScreen', false);
    if (matchMedia('(pointer: coarse)').matches && !get('touchGuide3', false)) {
      show('firstMove');
      tutorialEnds = now + 6700;
    }
    frames = 0;
    last = fpsAt = now;
  }
  if (
    !prev ||
    prev.life !== me.life ||
    (prev.hp <= 0 && me.hp > 0) ||
    Math.hypot(prev.x - me.x, prev.z - me.z) > 15
  ) {
    inp.yaw = me.yaw;
    inp.pitch = me.pitch || 0;
    predicted = { ...me };
    pending = [];
    localShots = [];
    setText('notice', '');
    setText('team', me.team ? 'EMBER' : 'COBALT');
    document.querySelectorAll('.score').forEach((e, i) => e.classList.toggle('mine', i === me.team));
    $('team').style.color = me.team ? '#ff986a' : '#8acaff';
    lastHp = 100;
    shotTime = now + 105;
  }
  pending = pending.filter((x) => x.seq > me.seq).slice(-8);
  let next = { ...me };
  for (let x of pending) move(next, x, layout, TICK);
  if (!predicted || Math.hypot(predicted.x - next.x, predicted.z - next.z) > 1.5 || me.hp <= 0)
    predicted = next;
  else {
    let x = predicted.x,
      z = predicted.z,
      y = predicted.y;
    predicted = next;
    predicted.x = x + (next.x - x) * 0.36;
    predicted.z = z + (next.z - z) * 0.36;
    predicted.y = next.y === 0 && next.vy === 0 ? 0 : y + (next.y - y) * 0.48;
  }
  if (lastHp > me.hp) {
    injuryUntil = now + 490;
    if (me.hp <= 0) {
      resetInput();
      localShots = [];
    }
  }
  lastHp = me.hp;
  for (const e of s.events || []) {
    if (e.type === 'shot') {
      let mine = e.id === id,
        predictedShot = mine && localShots.length && now - localShots[0] < 1200;
      if (predictedShot) localShots.shift();
      world.applyEvent(e, id, prefs.reduced, !predictedShot);
      if (!predictedShot) audio.shot(e, me, mine);
      audio.contact(e, me);
      if (mine && e.surface === 'shutter' && e.shutterHp > 0) {
        hitTime = now + 675;
        setText('confirm', 'SHUTTER   /   ' + e.shutterHp + ' HP');
      }
      if (mine && e.hit) {
        hitUntil = now + 145;
        audio.hit(false);
        $('hitmark').style.color = e.headshot ? '#ffb248' : '#ffffff';
      }
      if (e.hit === id) {
        const theta = Math.atan2(e.x - me.x, me.z - e.z) + inp.yaw;
        $('bearing').style.transform = 'rotate(' + theta + 'rad)';
      }
    } else if (e.type === 'breach' || e.type === 'phase') {
      hitTime = now + 1950;
      setText(
        'confirm',
        e.type === 'breach'
          ? (e.index ? 'EAST' : 'WEST') + ' SHUTTER OPEN'
          : 'MOVE TO ' + e.name.toUpperCase(),
      );
    } else if (e.type === 'kill') {
      feed.push({ text: e.by + '  ›  ' + e.name, until: now + 3700 });
      if (feed.length > 4) feed.shift();
      if (e.id === id) {
        hitTime = now + 1450;
        audio.hit(true);
        setText('confirm', (e.headshot ? 'HEADSHOT' : 'ELIMINATED') + '   /   ' + e.name);
        $('hitmark').style.color = '#ff8257';
      }
    }
  }
  setText('s0', s.score[0]);
  setText('s1', s.score[1]);
  let time = Math.ceil(s.time);
  setText('timer', String(Math.floor(time / 60)).padStart(2, '0') + ':' + String(time % 60).padStart(2, '0'));
  setText('hp', Math.ceil(me.hp));
  $('hpbar').style.width = me.hp + '%';
  setText('ammo', me.ammo);
  setText('mag', ' / ' + WEAPONS[me.weapon].mag);
  setText('weaponName', WEAPONS[me.weapon].name);
  setText(
    'reloadStatus',
    me.reloading > 0
      ? 'RELOAD  ' + me.reloading.toFixed(1) + 's'
      : me.ammo < 6
        ? 'LOW AMMO'
        : me.protect > 0
          ? 'PROTECTED'
          : me.slide > 0
            ? 'SLIDE'
            : me.sprint
              ? 'SPRINT'
              : '',
  );
  let live = players.filter((p) => !p.bot && !p.disconnected).length,
    bots = players.filter((p) => p.bot).length;
  setText(
    'net',
    mode === 'online'
      ? live + ' LIVE · ' + bots + ' AI · ' + (ping ? ping + 'ms' : '…')
      : 'PRACTICE · ' + bots + ' AI',
  );
  setText(
    'notice',
    s.finished > 0
      ? (s.score[0] === s.score[1]
          ? 'DRAW'
          : s.score[me.team] > s.score[1 - me.team]
            ? 'VICTORY'
            : 'ROUND LOST') +
          '\nNEXT ROUND ' +
          Math.ceil(s.finished)
      : me.hp <= 0
        ? 'REDEPLOY IN ' + Math.ceil(me.dead)
        : '',
  );
  if (!$('scorePanel').classList.contains('hidden')) renderScore();
}
let mapAt = 0;
function miniMap(now) {
  if (now - mapAt < 180 || !me) return;
  mapAt = now;
  const canvas = $('minimap'),
    c = canvas.getContext('2d');
  let w = canvas.width,
    h = canvas.height,
    s = w / 84;
  const xy = (x, z) => [(x + 42) * s, (z + 42) * s];
  c.clearRect(0, 0, w, h);
  c.fillStyle = '#102223bc';
  c.fillRect(0, 0, w, h);
  c.strokeStyle = '#91a49b70';
  c.strokeRect(1, 1, w - 2, h - 2);
  c.fillStyle = '#75857f8f';
  for (const [x, z, a, b] of layout.blocks) {
    let [u, v] = xy(x - a / 2, z - b / 2);
    c.fillRect(u, v, a * s, b * s);
  }
  if (rule === 'control' || rule === 'crossing') {
    const z = roundState.zone;
    const [u, v] = xy(z.x || 0, z.z || 0);
    c.beginPath();
    c.arc(u, v, (z.radius || 5.5) * s, 0, Math.PI * 2);
    c.strokeStyle = z.owner === 0 ? '#86d9ff' : z.owner === 1 ? '#ff8d68' : '#ffd67a';
    c.lineWidth = 3.2;
    c.stroke();
    c.fillStyle = c.strokeStyle + '55';
    c.fill();
    c.lineWidth = 1;
    if (rule === 'crossing')
      for (let i = 0; i < 2; i++)
        if (z.shutters[i] > 0) {
          const [x, y] = xy(i ? 10 : -10, 0);
          c.fillStyle = '#ffa44b';
          c.fillRect(x - 2.5, y - 6, 5, 12);
        }
  }
  for (let p of players) {
    if (p.team !== me.team || p.hp <= 0 || p.id === id) continue;
    let [x, z] = xy(p.x, p.z);
    c.fillStyle = '#8abcf1';
    c.beginPath();
    c.arc(x, z, 4.8, 0, Math.PI * 2);
    c.fill();
  }
  let [x, z] = xy(predicted?.x ?? me.x, predicted?.z ?? me.z);
  c.save();
  c.translate(x, z);
  c.rotate(-inp.yaw);
  c.fillStyle = '#ffba4e';
  c.beginPath();
  c.moveTo(0, -10);
  c.lineTo(7, 7);
  c.lineTo(0, 2);
  c.lineTo(-7, 7);
  c.closePath();
  c.fill();
  c.restore();
}
let lastFeed = '';
function renderFeed() {
  let t = performance.now();
  feed = feed.filter((e) => e.until > t);
  if (!feed.length && !lastFeed) return;
  let key = feed.map((x) => x.text + '@' + x.until).join('|');
  if (key === lastFeed) return;
  lastFeed = key;
  $('feed').replaceChildren(
    ...feed.map((f) => {
      let d = document.createElement('div');
      d.textContent = f.text;
      return d;
    }),
  );
}
function renderScore() {
  const list = $('scoreList'),
    voice = mode === 'online',
    showHeld = rule !== 'engagement';
  const header = ['OPERATOR', 'K', 'D'];
  if (showHeld) header.push('HELD');
  if (voice) header.push('VOICE');
  list.style.setProperty(
    '--cols',
    'minmax(0,1fr) 22px 22px' + (showHeld ? ' 41px' : '') + (voice ? ' 68px' : ''),
  );
  if (!list.firstChild) {
    const row = document.createElement('div');
    row.className = 'scoreRow';
    for (const title of header) {
      const cell = document.createElement('span');
      cell.textContent = title;
      row.append(cell);
    }
    list.append(row);
  }
  // Keep nodes stable while a finger is down, including when kills change order.
  const rows = new Map([...list.children].slice(1).map((row) => [row.dataset.id, row]));
  for (const p of players) {
    let row = rows.get(p.id);
    if (!row) {
      row = document.createElement('div');
      row.className = 'scoreRow';
      row.dataset.id = p.id;
      for (let i = 0; i < header.length; i++) row.append(document.createElement('span'));
      if (voice && !p.bot && p.id !== id && (roomCode() !== 'PUBLIC' || p.team === me?.team)) {
        const button = document.createElement('button');
        button.type = 'button';
        const update = () => {
          const value = transport.isMuted(p.id);
          button.setAttribute('aria-pressed', String(value));
          button.textContent = value ? 'Unmute' : 'Mute';
          button.setAttribute('aria-label', button.textContent + ' ' + p.name);
        };
        button.onclick = () => {
          transport.setMuted(p.id, !transport.isMuted(p.id));
          update();
        };
        update();
        row.lastChild.replaceWith(button);
      }
      list.append(row);
    }
    rows.delete(p.id);
    const cells = [
      p.name + (p.id === id ? ' (YOU)' : p.bot ? ' · AI' : p.disconnected ? ' · Away' : ''),
      p.kills,
      p.deaths,
    ];
    if (showHeld) cells.push(Math.floor(p.held || 0) + 's');
    row.dataset.team = String(p.team);
    for (let i = 0; i < cells.length; i++)
      if (row.children[i].textContent !== String(cells[i])) row.children[i].textContent = cells[i];
  }
  for (const row of rows.values()) row.remove();
}
const closed = (k) => $(k).classList.contains('hidden');
const active = () => running && gameActive && !paused && closed('scorePanel') && closed('settingsPanel');
function togglePause() {
  if (!running) return;
  if (!me) {
    leave();
    return;
  }
  if (!closed('settingsPanel')) {
    $('closeSettings').click();
    return;
  }
  if (!closed('scorePanel')) {
    show('scorePanel', false);
    return;
  }
  paused = !paused;
  offlineWorker?.postMessage({ type: 'pause', value: paused });
  resetInput();
  setText('pauseHeading', mode === 'online' ? 'Match menu' : 'Paused');
  setText(
    'pauseNote',
    mode === 'online'
      ? 'Room ' + roomCode() + ' · The match continues while this menu is open.'
      : 'Practice will resume where you left off.',
  );
  if (paused) {
    const list = Array.from(frameHistory.subarray(0, Math.min(frameN, 600))).sort((a, b) => a - b);
    const metrics =
      list.length >= 20
        ? Math.round((1000 * list.length) / list.reduce((a, b) => a + b)) +
          ' avg FPS · ' +
          Math.round(list[Math.floor(list.length * 0.95)]) +
          ' ms 95th percentile frame · ' +
          $('world').width +
          '×' +
          $('world').height
        : 'Collecting frame times';
    setText('metrics', metrics + (ping ? ' · ' + ping + ' ms ping' : ''));
  }
  show('pausePanel', paused);
  if (paused) {
    document.exitPointerLock?.();
    audio.stop();
  } else {
    audio.init(prefs.sfx);
    fpsAt = last = performance.now();
    frames = 0;
  }
}
$('pause').onclick = togglePause;
$('resume').onclick = togglePause;
$('leave').onclick = () => leave();
$('scoreButton').onclick = () => {
  resetInput();
  $('scoreList').replaceChildren();
  renderScore();
  show('scorePanel');
  document.exitPointerLock?.();
};
$('closeScore').onclick = () => show('scorePanel', false);
function look(dx, dy, touching = false, elapsedMs = 16) {
  if (!active() || me?.hp <= 0) return;
  let scale =
    (touching ? clamp(2.14 / Math.min(innerHeight, innerWidth), 0.0033, 0.0068) : 0.0025) *
    prefs.sensitivity *
    (inp.aim ? (weapon === 'TERN' ? 0.36 : 0.59) : 1) *
    (touching && prefs.assist ? assistScale : 1);
  // A fast flick turns substantially farther; tiny tracking corrections retain 1:1 sensitivity.
  const boost = touching ? clamp((Math.abs(dx) / clamp(elapsedMs, 5, 40) - 0.24) / 1.05, 0, 1) : 0;
  inp.yaw = angle(inp.yaw - dx * scale * (1 + boost * (inp.aim ? 0.33 : 1.32)));
  inp.pitch = clamp(inp.pitch - dy * scale * (prefs.invert ? -1 : 1), -1.12, 1.12);
}
document.addEventListener('keydown', (e) => {
  if (!running) return;
  if (
    ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'KeyC', 'KeyR', 'Escape', 'Tab'].includes(e.code)
  )
    e.preventDefault();
  if (e.code === 'Escape' && !e.repeat) {
    togglePause();
    return;
  }
  if (e.code === 'Tab' && !e.repeat && !paused) {
    if (closed('scorePanel')) $('scoreButton').click();
    else $('closeScore').click();
    return;
  }
  if (!active()) return;
  keys.add(e.code);
  if (e.code === 'KeyR') inp.reload = true;
  if (e.code === 'Space' && !e.repeat) jumpTap = true;
  if (e.code === 'KeyC' && !e.repeat) toggleCrouch();
});
document.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', resetInput);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    resetInput();
    audio.stop();
    if (running && me && mode === 'offline' && !paused) {
      show('scorePanel', false);
      togglePause();
    }
  } else {
    last = fpsAt = performance.now();
    frames = 0;
  }
});
function startFire() {
  inp.fire = true;
  fireTap = true;
  feedback(performance.now());
}
function feedback(now) {
  if (
    !me ||
    !active() ||
    me.hp <= 0 ||
    me.reloading ||
    me.ammo <= localShots.length ||
    roundState?.finished ||
    now < shotTime
  )
    return;
  shotTime = now + WEAPONS[me.weapon].delay * 1000;
  localShots.push(now);
  world.pop(me.weapon, prefs.reduced);
  audio.shot({ id, weapon: me.weapon, x: me.x, z: me.z }, me, true);
}
$('world').addEventListener('pointerdown', (e) => {
  if (!active() || e.pointerType === 'touch') return;
  if (document.pointerLockElement !== $('world')) {
    const p = $('world').requestPointerLock?.();
    p?.catch?.(() => {});
    return;
  }
  if (e.button === 0) startFire();
  if (e.button === 2) inp.aim = true;
});
document.addEventListener('pointerlockchange', () => {
  show('desktopHint', !document.pointerLockElement);
  if (!document.pointerLockElement) resetInput();
});
document.addEventListener('pointerup', (e) => {
  if (e.pointerType === 'mouse') {
    if (e.button === 0) inp.fire = false;
    if (e.button === 2) inp.aim = false;
  }
});
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === $('world')) look(e.movementX, e.movementY);
});
document.addEventListener('contextmenu', (e) => {
  if (running) e.preventDefault();
});
let joy = null,
  ox = 0,
  oy = 0;
const pad = $('pad'),
  joyEl = $('joystick');
function joystick(e) {
  let dx = e.clientX - ox,
    dy = e.clientY - oy,
    l = Math.hypot(dx, dy),
    dir = Math.max(1, l),
    power = clamp((l - 4) / 40, 0, 1);
  touch.x = (dx / dir) * power;
  touch.z = (-dy / dir) * power;
  $('nub').style.transform = 'translate(' + touch.x * 32 + 'px,' + -touch.z * 32 + 'px)';
  joyEl.classList.toggle('fast', power > 0.92 && touch.z > 0.35);
}
pad.onpointerdown = (e) => {
  if (joy !== null || !active()) return;
  e.preventDefault();
  joy = e.pointerId;
  pad.setPointerCapture(joy);
  let r = joyEl.getBoundingClientRect();
  ox = r.x + r.width / 2;
  oy = r.y + r.height / 2;
  if (Math.hypot(e.clientX - ox, e.clientY - oy) > r.width * 0.69) {
    joyEl.style.transform = 'translate(' + (e.clientX - ox) + 'px,' + (e.clientY - oy) + 'px)';
    ox = e.clientX;
    oy = e.clientY;
  }
  joystick(e);
};
pad.onpointermove = (e) => {
  if (e.pointerId === joy) joystick(e);
};
pad.onpointerup =
  pad.onpointercancel =
  pad.onlostpointercapture =
    (e) => {
      if (e.pointerId === joy) {
        joy = null;
        touch.x = touch.z = 0;
        $('nub').style.transform = joyEl.style.transform = '';
        joyEl.classList.remove('fast');
      }
    };
function dragTarget(el, fire = false) {
  let pointer = null,
    lastMotion = 0,
    x = 0,
    y = 0;
  el.onpointerdown = (e) => {
    e.preventDefault();
    if (pointer !== null || !active()) return;
    pointer = e.pointerId;
    lastMotion = e.timeStamp;
    x = e.clientX;
    y = e.clientY;
    el.setPointerCapture(pointer);
    if (fire) startFire();
  };
  el.onpointermove = (e) => {
    if (e.pointerId !== pointer) return;
    look(e.clientX - x, e.clientY - y, true, e.timeStamp - lastMotion);
    lastMotion = e.timeStamp;
    x = e.clientX;
    y = e.clientY;
  };
  el.onpointerup =
    el.onpointercancel =
    el.onlostpointercapture =
      (e) => {
        if (e.pointerId === pointer) {
          pointer = null;
          if (fire) inp.fire = false;
        }
      };
}
function toggleCrouch() {
  inp.crouch = !inp.crouch;
  $('crouch').classList.toggle('on', inp.crouch);
}
dragTarget($('look'));
dragTarget($('fire'), true);
$('aim').onpointerdown = () => {
  inp.aim = !inp.aim;
  $('aim').classList.toggle('on', inp.aim);
};
$('crouch').onpointerdown = toggleCrouch;
$('reload').onpointerdown = () => (inp.reload = true);
$('jump').onpointerdown = () => (jumpTap = true);
function sample() {
  let x = touch.x + (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0),
    z = touch.z + (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0),
    l = Math.max(1, Math.hypot(x, z));
  inp.x = x / l;
  inp.z = z / l;
  inp.jump = jumpTap || keys.has('Space');
  if (inp.jump && inp.crouch) {
    inp.crouch = false;
    $('crouch').classList.remove('on');
  }
  inp.sprint =
    (keys.has('ShiftLeft') || Math.hypot(touch.x, touch.z) > 0.92) &&
    inp.z > 0.35 &&
    !inp.aim &&
    !inp.fire &&
    !inp.crouch;
}
let inputTimer = 0,
  last = performance.now(),
  frames = 0,
  fpsAt = last;
function startSending() {
  clearInterval(inputTimer);
  inputTimer = setInterval(() => {
    if (!gameActive || !me || document.hidden || (paused && mode === 'offline')) return;
    sample();
    sendInput();
  }, TICK * 1000);
}
function sendInput() {
  let ok = active() && me.hp > 0;
  let i = {
    ...inp,
    x: ok ? inp.x : 0,
    z: ok ? inp.z : 0,
    fire: ok && (inp.fire || fireTap),
    fireTap: ok && fireTap,
    jump: ok && inp.jump,
    reload: ok && inp.reload,
    seq: ++seq,
  };
  if (mode === 'offline' && offlineWorker) {
    offlineWorker.postMessage({ type: 'input', ...i });
    pending.push(i);
  } else if (transport.send({ type: 'input', ...i })) pending.push(i);
  if (pending.length > 15) pending.shift();
  inp.reload = false;
  jumpTap = fireTap = false;
}
function markers(view) {
  let n = 0;
  assistScale = 1;
  const root = $('tags');
  function label(x, y, z, name, cls) {
    let pos = world.project(x, y, z);
    if (!pos) return;
    if (
      world.aimBlend > 0.4 &&
      Math.hypot(pos.x * innerWidth * 0.5, pos.y * innerHeight * 0.5) <
        Math.max(74, innerHeight * 0.18) + name.length * 2.7
    )
      return;
    let el = root.children[n++];
    if (!el) {
      el = document.createElement('div');
      root.append(el);
    }
    if (el.textContent !== name) el.textContent = name;
    if (el.className !== cls) el.className = cls;
    el.style.transform =
      'translate(' +
      Math.round((0.5 + 0.5 * pos.x) * innerWidth) +
      'px,' +
      Math.round((0.5 - 0.5 * pos.y) * innerHeight) +
      'px) translate(-50%,-100%)';
  }
  if (view.hp > 0) {
    for (let p of players) {
      if (p.id === id || p.hp <= 0) continue;
      let ally = p.team === me.team,
        d = Math.hypot(p.x - view.x, p.z - view.z);
      const a = world.actors.get(p.id);
      if (!a || !a.visible || d > 52 || !lineOfSight(view, p, layout)) continue;
      const { x, z } = a.position,
        y = 1.91 + a.position.y - 0.38 * a.userData.duck;
      let pt = world.project(x, y - 0.64, z);
      if (!pt) continue;
      let centered = Math.hypot(pt.x * world.camera.aspect, pt.y) < 0.15 + Math.min(0.4, 0.65 / d);
      if (!ally && centered) assistScale = 0.68;
      if (ally || centered || d < 13) label(x, y, z, ally ? '◆ ' + p.name : '◆', ally ? 'ally' : 'foe');
    }
    if (rule !== 'engagement' && !roundState.finished) {
      const zone = roundState.zone,
        dx = (zone.x || 0) - view.x,
        dz = (zone.z || 0) - view.z,
        d = Math.hypot(dx, dz),
        inside = d < (zone.radius || 5.5);
      setText('range', inside ? 'IN ZONE' : Math.ceil(d) + ' m');
      show('direction', !inside);
      $('direction').style.transform = 'rotate(' + (Math.atan2(dx, -dz) + inp.yaw) + 'rad)';
    }
  }
  show('objective', view.hp > 0 && rule !== 'engagement' && !roundState.finished);
  while (root.children.length > n) root.lastChild.remove();
}
function frame(now) {
  requestAnimationFrame(frame);
  const elapsed = now - last;
  let dt = Math.max(0.001, Math.min(0.1, elapsed / 1000));
  last = now;
  if (!running || !gameActive || !me || document.hidden) return;
  if (paused && mode === 'offline') return;
  if (elapsed > 0 && elapsed < 5000 && world.frame > 5 && !paused) frameHistory[frameN++ % 600] = elapsed;
  frames++;
  if (now - fpsAt >= 1200) {
    let fps = Math.max(1, Math.round((frames * 1000) / (now - fpsAt)));
    setText('perf', fps + ' FPS');
    if (world.frame > 2) world.adapt(fps);
    frames = 0;
    fpsAt = now;
  }
  sample();
  while (localShots.length && now - localShots[0] > Math.min(1100, 220 + ping * 1.3)) localShots.shift();
  if (inp.fire) feedback(now);
  if (predicted && me.hp > 0 && active() && !roundState.finished) move(predicted, inp, layout, dt);
  const view = predicted || me;
  world.draw(dt, view, players, inp, true, prefs.reduced);
  audio.update(dt, view, inp, mapName, !paused);
  audio.battle(view, players, rule === 'crossing' ? roundState.zone : null);
  if (tutorialEnds && (now > tutorialEnds || inp.fire || inp.aim || view.hp < 100)) {
    tutorialEnds = 0;
    show('firstMove', false);
    set('touchGuide3', true);
  }
  show('cross', me.hp > 0 && !me.reloading && world.aimBlend < 0.48);
  $('cross').style.transform =
    'translate(-50%,-50%) scale(' +
    (1 + Math.min(0.6, world.kick * 6) + Math.min(1, Math.hypot(view.vx, view.vz) / 6) * 0.26) +
    ')';
  $('hitmark').style.opacity = now < hitUntil ? '1' : '0';
  show('confirm', now < hitTime);
  $('bearing').style.opacity = now < injuryUntil ? '1' : '0';
  $('injury').style.opacity = prefs.reduced
    ? '0'
    : now < injuryUntil
      ? String(((injuryUntil - now) / 490) * 0.75)
      : me.hp < 35
        ? '.20'
        : '0';
  renderFeed();
  miniMap(now);
  markers(view);
}
requestAnimationFrame(frame);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
