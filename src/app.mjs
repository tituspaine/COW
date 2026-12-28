import { walkout } from './arrival.mjs';
import { installTest } from './device.mjs';
import { createRankings } from './rankings.mjs';
import { stats } from './armory.mjs';
import { BUILDINGS, CITY } from './interiors.mjs';
import { career, debrief } from './debrief.mjs';
import { sights } from './sights.mjs';
import { World } from './world.mjs';
import { preload } from './terrain.mjs';
import { createTransport } from './voice.mjs';
import { createSound } from './sound.mjs';
import { MAPS, WEAPONS, VERSION, NET, move, angle, clamp, lineOfSight, matchMap } from './sim.mjs';
import { kickRecoil, restRecoil, settleRecoil } from './recoil.mjs';
import { LETHAL, TACTICAL, readGear } from './gear.mjs';
import { createButtons } from './buttons.mjs';
import { createHonors } from './honors.mjs';
import { loadKit } from './props.mjs';
import { loadOperators } from './operator.mjs';
import { createLoadout } from './loadout.mjs';
import { createLounge } from './lounge.mjs';
import { createTimeline } from './timeline.mjs';
import { askForTilt, createPad, createTilt } from './extras.mjs';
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
  adsSensitivity: get('adsSensitivity', 0.6),
  autoADS: get('autoADS', true),
  reduced: get('reduced', false),
  sfx: get('sfx', true),
  music: get('music', 0.45),
  invert: get('invert', false),
  assist: get('assist', true),
  tilt: get('tilt', false),
  tiltSpeed: get('tiltSpeed', 1),
  stats: get('stats', false),
};
// Start early: the menu is up long before the first match.
loadOperators();
loadKit();
const gearCode = createLoadout(get, set),
  buttons = createButtons(get, set);
const audio = createSound(),
  equip = sights(get, set);
createRankings($('rankingsButton'));
career();
$('career').onclick = () => {
  career();
  show('careerPanel');
};
$('closeCareer').onclick = () => show('careerPanel', false);
const modes = {
  district: ['District', '6 sectors · 8 minutes · Up to 12 per side'],
  crossing: ['Moving front', 'Hold each zone · 100s per stage · Final stage scores double'],
  control: ['Sector control', 'Hold the center · First to 60'],
  engagement: ['Team engagement', 'First to 30 eliminations'],
  arsenal: ['Arsenal', 'A new weapon after every kill · First team to 30'],
  sabotage: ['Search & Destroy', 'One life · Plant or defuse at A or B · First to 3 rounds'],
  frontline: ['Frontline', 'Fixed bases · 4s protection until firing · First to 40'],
  precision: ['Sniper only', 'Tern M7 only · First team to 25'],
  patrol: ['Hardpoint', 'Hold a moving sector · Shifts every 40s · First to 75'],
  confirmed: ['Tag confirmed', 'Collect enemy tags · Deny your own · First to 20'],
  range: ['Firing range', 'Seven targets, 7 to 33 metres · Gear restocks every 4 seconds'],
};
const anyMap = (r) => r === 'sabotage' || r === 'frontline';
const cityCampaign = (r) => r === 'district' || r === 'crossing';
const hasZone = () => cityCampaign(rule) || rule === 'control' || rule === 'patrol';
const drags = new Map();
const utilityKeys = { KeyQ: 'swap', KeyV: 'melee', KeyF: 'throw', KeyG: 'frag' };
const gearAllowed = () => rule !== 'precision' && rule !== 'arsenal';
let pendingTool = '',
  toolSeq = 0,
  toolDeadline = 0,
  primed = null;
const usingTool = () =>
  !!(
    me?.swapping > 0 ||
    me?.throwing > 0 ||
    me?.melee > 0 ||
    ((pendingTool || toolSeq > (me?.seq ?? 0)) && performance.now() < toolDeadline)
  );
let chatOpen = false,
  manualAim = false,
  mouseDown = false,
  fireMode = '',
  edgeAim = false,
  watch = null,
  watched = null,
  participated = '',
  completed = '';
const watchInput = { x: 0, z: 0, yaw: 0, pitch: 0, fire: false, aim: false };
const timeline = createTimeline();
// The local copy of the weapon climb. It moves the camera at once. The server
// computes the same path for the shot itself.
const punch = { pitch: 0, yaw: 0, view: { pitch: 0, yaw: 0 } };
restRecoil(punch);
let shown = [],
  blindUntil = 0,
  rangeShots = 0,
  rangeHits = 0;
const frameHistory = new Float32Array(600);
let frameN = 0;
let world,
  mode = 'online',
  mapName = 'crossing',
  rule = 'district',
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
    slide: false,
    reload: false,
  },
  keys = new Set(),
  touch = { x: 0, z: 0 };
let shotTime = 0,
  localShots = [],
  fireTap = false,
  jumpTap = false,
  jumpUntil = 0,
  hitTime = 0,
  assistScale = 1,
  gameActive = false;
$('cancelDeploy').onclick = () => leave();
const transport = createTransport({
  onWelcome(m) {
    id = m.id;
    timeline.reset();
    lastTick = -1;
    predicted = me = null;
    pending = [];
    localShots = [];
    resetInput();
  },
  onChat(open) {
    chatOpen = open;
    if (open) {
      resetInput();
      document.exitPointerLock?.();
    }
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
$('adsSensitivity').value = prefs.adsSensitivity;
$('autoADS').checked = prefs.autoADS;
$('tiltSpeed').value = prefs.tiltSpeed;
for (const k of ['tiltRow', 'tiltSpeedRow'])
  show(k, matchMedia('(pointer: coarse)').matches && 'DeviceMotionEvent' in window);
// Phones only grant motion access from a tap, once per visit.
$('tilt').onchange = async () => {
  if ($('tilt').checked && !(await askForTilt())) $('tilt').checked = false;
};
for (let k of ['reduced', 'sfx', 'assist', 'stats', 'tilt']) $(k).checked = prefs[k];
$('gyro').checked = prefs.invert;
setText('build', 'COW MOBILE   /   ' + VERSION);
let urlParams = new URLSearchParams(location.search);
if (/^[A-Z0-9]{4,10}$/.test(urlParams.get('room') || '')) $('room').value = urlParams.get('room');
if (Object.hasOwn(modes, urlParams.get('rule'))) $('rules').value = urlParams.get('rule');
if (Object.hasOwn(MAPS, urlParams.get('map'))) $('arena').value = urlParams.get('map');
else if (!cityCampaign($('rules').value) && !anyMap($('rules').value)) $('arena').value = 'harbor';
function syncMode(from) {
  if ($('rules').value === 'range') {
    $('arena').value = 'harbor';
    mode = 'offline';
    return;
  }
  if (anyMap($('rules').value)) return;
  if (from === 'rules') {
    if (cityCampaign($('rules').value)) $('arena').value = 'crossing';
    else if ($('arena').value === 'crossing') $('arena').value = 'harbor';
  } else {
    if ($('arena').value === 'crossing') {
      if (!cityCampaign($('rules').value) && !anyMap($('rules').value)) $('rules').value = 'district';
    } else if (cityCampaign($('rules').value)) $('rules').value = 'engagement';
  }
}
syncMode('arena');
const savedWeapon = get('weapon', 'VELA');
if (Array.from($('kit').options).some((option) => option.value === savedWeapon)) $('kit').value = savedWeapon;
$('difficulty').value = get('practiceSkill', 'rookie');
// Strangers only meet if they wait in the same place. Public play offers one
// match type at a time. Code rooms and practice keep every map and mode.
const FEATURED = { map: 'crossing', rule: 'district' };
function menuChange() {
  if (mode === 'online' && $('rules').value === 'range') $('rules').value = 'engagement';
  $('rules').querySelector('[value=range]').hidden = mode === 'online';
  const quick = mode === 'online' && roomCode() === 'PUBLIC';
  if (quick) {
    $('arena').value = FEATURED.map;
    $('rules').value = FEATURED.rule;
  }
  for (const k of ['arena', 'rules']) $(k).closest('.row').classList.toggle('hidden', quick);
  $('playLabel').textContent = quick ? 'Quick play' : mode === 'online' ? 'Join room' : $('rules').value === 'range' ? 'Open range' : 'Start practice';
  mapName = $('arena').value;
  rule = $('rules').value;
  const fixed = rule === 'arsenal' ? 'VELA' : rule === 'precision' ? 'TERN' : null;
  $('kit').disabled = !!fixed;
  if (fixed) {
    $('kit').dataset.previous ??= $('kit').value;
    $('kit').value = fixed;
  } else if ($('kit').dataset.previous) {
    $('kit').value = $('kit').dataset.previous;
    delete $('kit').dataset.previous;
  }
  weapon = $('kit').value;
  for (let b of document.querySelectorAll('[data-mode]')) {
    b.classList.toggle('selected', b.dataset.mode === mode);
    b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  }
  show('onlineFields', mode === 'online');
  show('practiceFields', mode !== 'online');
  const pub = roomCode() === 'PUBLIC';
  setText('newRoom', pub ? 'Private' : 'Public');
  setText('rulesDetail', quick ? MAPS[mapName].name + ' · ' + modes[rule][1] : modes[rule][1]);
  setText(
    'squad',
    mode === 'offline'
      ? rule === 'range'
        ? 'Learn each recoil path'
        : (rule === 'district' ? '6 v 6' : '3 v 3') + '   /   Offline practice'
      : rule === 'district'
        ? (pub ? 'Public' : 'Code room') + ' · Squad voice · ' + (pub ? 'Rookie AI' : 'Regular AI')
        : pub
          ? 'Public · Team voice · Rookie AI'
          : 'Code room · Room voice · Regular AI',
  );
  setText('menuStatus', '');
  drawParty();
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
    if (party && (k === 'arena' || k === 'rules')) lounge.tellParty('set', { map: mapName, rule });
  };
$('room').onfocus = () => $('room').select();
$('room').oninput = menuChange;
$('newRoom').onclick = () => {
  if (party) return lounge.leaveParty();
  if (roomCode() !== 'PUBLIC') $('room').value = 'PUBLIC';
  else {
    let chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let a = new Uint8Array(6);
    crypto.getRandomValues(a);
    $('room').value = [...a].map((n) => chars[n % chars.length]).join('');
    // The new code is a lobby straight away, so friends have somewhere to land.
    menuChange();
    return lounge.openParty({ room: roomCode(), map: mapName, rule });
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
function privateRoom() {
  if (roomCode() === 'PUBLIC') $('newRoom').click();
  if (mode !== 'online') {
    mode = 'online';
    menuChange();
  }
  return { room: roomCode(), map: mapName, rule };
}
const lounge = createLounge({
  name: () => $('name').value.trim() || 'Operator',
  room: privateRoom,
  playing: () => running,
  // An invite leads to the lobby. The host starts the match for everyone.
  join(v) {
    if (running) leave();
    setText('menuStatus', 'Joining lobby ' + v.room + '…');
    lounge.joinParty(v);
  },
  onParty,
  onStart(v) {
    if (running) return;
    showParty(v);
    side = v.side;
    audio.init(prefs.sfx);
    start();
  },
});
let party = null,
  self = null,
  side;
function showParty(v) {
  mode = 'online';
  $('room').value = v.room;
  $('arena').value = v.map;
  $('rules').value = v.rule;
}
function onParty(next, id, message = '') {
  const before = party;
  party = next;
  self = id;
  if (running) return;
  if (next) showParty(next);
  else if (before) $('room').value = 'PUBLIC';
  menuChange();
  if (message) setText('menuStatus', message);
}
function drawParty() {
  const on = mode === 'online' && !!party,
    mine = on && party.members.find((p) => p.id === self),
    host = on && party.host === self;
  show('party', on);
  $('menu').classList.toggle('inParty', on);
  $('room').readOnly = on;
  for (const k of ['arena', 'rules']) $(k).disabled = on && (!host || party.live);
  $('play').disabled = on && !mine;
  if (!on) return;
  setText('newRoom', 'Leave');
  setText('partyTitle', 'Private lobby · ' + party.members.length + (party.rule === 'district' ? ' / 24' : ' / 10'));
  const waiting = party.members.filter((p) => p.id !== party.host && !p.ready && p.status !== 'match').length;
  setText(
    'partyNote',
    !mine
      ? 'Reconnecting…'
      : party.live
        ? 'Match in progress.'
        : host
          ? party.members.length < 2
            ? 'Invite friends, or start with bots.'
            : waiting
              ? 'Waiting on ' + waiting + '. You can start anytime.'
              : 'Everyone is ready.'
          : mine.ready
            ? 'Waiting for the host to start.'
            : 'Tap Ready. The host starts the match.',
  );
  $('playLabel').textContent = party.live ? 'Join match' : host ? 'Start match' : mine?.ready ? 'Not ready' : 'Ready';
  $('partyList').replaceChildren(
    ...party.members.map((p) => {
      const row = document.createElement('div'),
        who = document.createElement('strong'),
        state = document.createElement('small'),
        team = document.createElement(p.id === self ? 'button' : 'span');
      row.className = 'mate';
      who.textContent = p.name + (p.id === self ? ' (you)' : '');
      state.textContent = p.status === 'match' ? 'In match' : p.id === party.host ? 'Host' : p.ready ? 'Ready' : 'Not ready';
      state.classList.toggle('go', p.ready || p.id === party.host);
      team.className = 'side s' + p.side;
      team.textContent = p.side ? 'Ember' : 'Cobalt';
      if (p.id === self) {
        team.type = 'button';
        team.setAttribute('aria-label', 'Switch to ' + (p.side ? 'Cobalt' : 'Ember'));
        team.onclick = () => lounge.tellParty('side', { side: 1 - p.side });
      }
      row.append(who, state, team);
      if (host && p.id !== self && !party.live) {
        const out = document.createElement('button');
        out.type = 'button';
        out.className = 'out';
        out.textContent = '×';
        out.setAttribute('aria-label', 'Remove ' + p.name);
        out.onclick = () => lounge.tellParty('kick', { id: p.id });
        row.append(out);
      }
      return row;
    }),
  );
}
$('partyInvite').onclick = () => lounge.friends();
$('name').addEventListener('change', () => lounge.status(running ? 'match' : 'lobby'));
$('age').onchange = () => ($('accept').disabled = !$('age').checked);
$('safe').onclick = () => {
  prefs.reduced = true;
  set('reduced', true);
  $('reduced').checked = true;
  $('safe').textContent = 'Reduced effects enabled';
};
let beforeTest = null;
const deviceTest = installTest({
  version: VERSION,
  quality: () => prefs.quality,
  start() {
    if (running) return;
    beforeTest = { mode, map: mapName, rule };
    $('arena').value = 'crossing';
    $('rules').value = 'district';
    mode = 'offline';
    menuChange();
    audio.init(prefs.sfx);
    start();
  },
  finish() {
    leave();
  },
});
function checkInvite() {
  if (urlParams.get('check') === 'iphone') deviceTest.ask();
}
$('accept').onclick = () => {
  if (!$('age').checked) return;
  set('ageConfirmed', true);
  audio.menu(prefs.sfx);
  show('warning', false);
  show('menu');
  menuChange();
  checkInvite();
  if (roomCode() !== 'PUBLIC') lounge.openParty({ room: roomCode(), map: mapName, rule });
  lounge.begin();
};
// Safari only hides its toolbars for a home-screen launch.
show(
  'install',
  /iPhone|iPad/.test(navigator.userAgent) &&
    !navigator.standalone &&
    !matchMedia('(display-mode: standalone)').matches,
);
$('music').value = String(prefs.music);
audio.music(prefs.music);
$('music').oninput = () => audio.music(+$('music').value);
$('testSound').onclick = async () => {
  $('testSound').disabled = true;
  setText('soundResult', 'Playing…');
  let playing = false;
  try {
    playing = await audio.test();
  } catch {}
  setText(
    'soundResult',
    playing
      ? 'Tone sent. If silent, check media volume and audio output.'
      : 'Audio unavailable. Tap again to retry.',
  );
  $('testSound').disabled = false;
};
if (get('ageConfirmed', false)) {
  audio.menu(prefs.sfx);
  show('warning', false);
  show('menu');
  menuChange();
  checkInvite();
  if (roomCode() !== 'PUBLIC') lounge.openParty({ room: roomCode(), map: mapName, rule });
  lounge.begin();
}
function settings() {
  show('checkVoice', !running);
  show('phoneCheck', !running);
  resetInput();
  show('settingsPanel');
  document.exitPointerLock?.();
}
$('editButtons').onclick = () => {
  $('closeSettings').click();
  const inMatch = running;
  if (!inMatch) show('hud');
  show('pausePanel', false);
  buttons.edit(() => {
    if (!inMatch) show('hud', false);
    else if (paused) show('pausePanel');
  });
};
$('settings').onclick = settings;
$('matchSettings').onclick = settings;
$('closeSettings').onclick = () => {
  prefs = {
    quality: $('quality').value,
    sensitivity: +$('sensitivity').value,
    adsSensitivity: +$('adsSensitivity').value,
    autoADS: $('autoADS').checked,
    reduced: $('reduced').checked,
    sfx: $('sfx').checked,
    music: +$('music').value,
    invert: $('gyro').checked,
    assist: $('assist').checked,
    tilt: $('tilt').checked,
    tiltSpeed: +$('tiltSpeed').value,
    stats: $('stats').checked,
  };
  for (let k in prefs) set(k, prefs[k]);
  show('hip', prefs.autoADS);
  world?.setQuality(prefs.quality);
  show('perf', prefs.stats);
  show('settingsPanel', false);
  if (!running) audio.menu(prefs.sfx);
  else if (!paused) audio.init(prefs.sfx);
};
let triedLobby = '';
$('play').onclick = () => {
  if (!$('warning').classList.contains('hidden') || running) return;
  if (prefs.tilt) askForTilt();
  audio.init(prefs.sfx);
  if (mode === 'online' && party) {
    const host = party.host === self;
    if (host || party.live) lounge.tellParty('start');
    else lounge.tellParty('ready', { ready: !party.members.find((p) => p.id === self)?.ready });
    return;
  }
  // A typed code opens its lobby. If the lobby cannot be reached, a second
  // press still goes straight to the match.
  if (mode === 'online' && /^[A-Z0-9]{4,10}$/.test(roomCode()) && roomCode() !== 'PUBLIC' && triedLobby !== roomCode()) {
    triedLobby = roomCode();
    setText('menuStatus', 'Opening lobby ' + triedLobby + '…');
    lounge.openParty({ room: triedLobby, map: mapName, rule });
    return;
  }
  side = undefined;
  start();
};
const tilt = createTilt((yaw, pitch) => {
  if (!active() || !me || me.hp <= 0 || (world?.aimBlend || 0) < 0.5) return;
  inp.yaw = angle(inp.yaw + yaw * prefs.tiltSpeed);
  inp.pitch = clamp(inp.pitch + pitch * prefs.tiltSpeed, -1.12, 1.12);
});
const readPad = createPad();
let padMove = [0, 0],
  padFire = false;
function controller(dt) {
  const pad = readPad();
  if (!pad) return;
  if (pad.lost || !active()) {
    if (pad.pause && running) togglePause();
    if (padFire || padMove[0] || padMove[1]) {
      padFire = false;
      padMove = [0, 0];
      mouseDown = manualAim = false;
      triggerState();
    }
    return;
  }
  if (pad.pause) return togglePause();
  padMove = pad.move;
  look(pad.look[0] * 1150 * dt, pad.look[1] * 760 * dt);
  if (pad.aim !== manualAim || pad.fire !== padFire) {
    manualAim = pad.aim;
    mouseDown = padFire = pad.fire;
    if (pad.firePressed) startFire();
    else triggerState();
  }
  if (pad.jump) queueJump();
  if (pad.crouch) toggleCrouch();
  if (pad.reload) inp.reload = true;
  if (pad.tool) queueTool(pad.tool);
}
function resetInput() {
  keys.clear();
  drags.clear();
  clearThrow();
  resetTools();
  mouseDown = manualAim = edgeAim = false;
  fireMode = '';
  for (const el of [$('hip'), $('fire')]) el.classList.remove('held');
  touch.x = touch.z = 0;
  fireTap = jumpTap = false;
  jumpUntil = 0;
  joy = null;
  joyEl.style.transform = '';
  Object.assign(inp, {
    x: 0,
    z: 0,
    fire: false,
    aim: false,
    crouch: false,
    jump: false,
    slide: false,
    reload: false,
    sprint: false,
  });
  $('nub').style.transform = '';
  $('joystick').classList.remove('fast');
  $('aim').classList.remove('on');
  $('aim').setAttribute('aria-pressed', 'false');
  setCrouch(false);
}
function start() {
  const stamp = ++session;
  seq = 0;
  timeline.reset();
  shown = [];
  pending = [];
  lastTick = -1;
  netAt = performance.now();
  roundState = null;
  completed = participated = '';
  watch = watched = null;
  chatOpen = false;
  show('results', false);
  show('watch', false);
  $('hud').classList.remove('debrief', 'watching', 'legPause');
  $('belt').classList.toggle('fixed', !gearAllowed());
  show('hip', prefs.autoADS);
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
  if (!$('kit').disabled) set('weapon', weapon);
  if (mode === 'offline') set('practiceSkill', $('difficulty').value);
  running = true;
  paused = false;
  lounge.status('match');
  rangeShots = rangeHits = 0;
  honors.reset();
  show('rangeStats', rule === 'range');
  $('hud').classList.toggle('atRange', rule === 'range');
  $('hud').classList.toggle('soft', prefs.reduced);
  gameActive = false;
  show('menu', false);
  show('hud');
  show('shade', false);
  show('deployScreen');
  frameN = 0;
  setText('approach', MAPS[mapName].name);
  setText('target', hasZone() ? 'Hold the marked zone' : modes[rule][0]);
  setText('progress', 'Preparing map');
  show('pausePanel', false);
  show('perf', prefs.stats);
  show('voice', mode === 'online');
  show('chatButton', mode === 'online');
  show('location', !deviceTest.active());
  setText('location', MAPS[mapName].name.toUpperCase());
  setText('net', mode === 'online' ? 'CONNECTING' : 'PRACTICE');
  $('voice').disabled = true;
  setText('notice', 'DEPLOYING');
  lastHp = 100;
  feed = [];
  renderFeed();
  setText('confirm', '');
  setText('matchMode', modes[rule][0].toUpperCase());
  $('timer').classList.remove('armed');
  $('hud').classList.remove('legPause');
  $('objective').style.setProperty('--action', '0%');
  setText('side0', 'COBALT');
  setText('side1', 'EMBER');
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
      await Promise.race([loadKit(), new Promise((done) => setTimeout(done, 9000))]);
      if (session !== stamp) return;
      world.build(mapName);
      world.setRule(rule);
      equip(world, weapon);
      await world.warmup(() => session === stamp);
      if (session !== stamp) return;
      if (!prefs.reduced && !deviceTest.active() && !matchMedia('(prefers-reduced-motion: reduce)').matches)
        await walkout(world, () => session === stamp, audio, mapName, weapon);
      if (session !== stamp) return;
      setText('progress', mode === 'offline'  ? 'Starting practice' : 'Connecting to ' + room);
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
          stress: deviceTest.active(),
          name,
          map: mapName,
          weapon,
          rule,
          builds: equip.builds(),
          gear: gearCode(),
          difficulty: $('difficulty').value,
        });
      } catch {
        leave('Practice unavailable in this browser.');
      }
      return;
    }
    transport.start({ room, map: mapName, rule, name, weapon, builds: equip.builds(), gear: gearCode(), side: room === 'PUBLIC' ? undefined : side });
  });
}
function leave(message = '') {
  if (beforeTest) {
    mode = beforeTest.mode;
    $('rules').value = beforeTest.rule;
    $('arena').value = beforeTest.map;
    beforeTest = null;
    deviceTest.reset();
    menuChange();
  }
  session++;
  lounge.status('lobby');
  clearInterval(inputTimer);
  running = false;
  gameActive = false;
  paused = false;
  transport.stop();
  audio.menu(prefs.sfx);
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
  $('deployScreen').classList.remove('arrival','ember');
    show('deployScreen', false);
  if (party) showParty(party);
  triedLobby = '';
  menuChange();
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
  const enteringPause = s.zone?.pause > 0 && !roundState?.zone?.pause;
  const prev = me,
    now = performance.now();
  lastTick = s.tick;
  timeline.push(s.tick, s.players, now);
  netAt = now;
  roundState = s;
  players = s.players;
  layout = matchMap(mapName, s.zone);
  world.layout = layout;
  world.zoneState(s.zone);
  world.ordnance(s);
  world.drops(s.drops || []);
  if (cityCampaign(rule) || rule === 'patrol') {
    const z = s.zone;
    if (cityCampaign(rule))
      setText('matchMode', 'STAGE ' + (z.phase + 1) + (rule === 'district' ? ' / 6' : ' / 3'));
    const state = z.contested ? 'Contested' : z.owner === 0 ? 'Cobalt' : z.owner === 1 ? 'Ember' : 'Secure';
    setText(
      'zoneStatus',
      state +
        ' · ' +
        z.name +
        ' · ' +
        Math.ceil(z.remaining) +
        's' +
        (cityCampaign(rule) ? ' · ×' + z.weight : ''),
    );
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
  if (rule === 'sabotage') {
    const z = s.zone,
      armed = z.planted >= 0,
      attack = z.attack === me.team;
    setText('side0', 'COBALT · ' + z.alive[0]);
    setText('side1', 'EMBER · ' + z.alive[1]);
    setText(
      'matchMode',
      'R' + z.leg + ' · ' + (z.pause ? 'NEXT' : armed ? 'ARMED' : attack ? 'ATTACK' : 'DEFEND'),
    );
    $('timer').classList.toggle('armed', armed && !z.pause && !s.finished);
    $('hud').classList.toggle('legPause', z.pause > 0);
    $('objective').style.setProperty('--action', Math.round(z.progress * 100) + '%');
    $('objective').dataset.owner = z.contested ? 'both' : String(armed ? z.attack : -1);
    if (enteringPause) {
      resetInput();
      pending = [];
      localShots = [];
      hitTime = 0;
    }
  }
  const receipt = (s.matchId || session) + ':' + s.round;
  if (s.finished > 0) {
    if (completed !== receipt) {
      completed = receipt;
      resetInput();
      debrief(s, me, mode === 'online', participated === receipt);
      show('results');
      $('hud').classList.add('debrief');
    }
    setText('nextRound', 'Next round · ' + Math.ceil(s.finished) + 's');
  } else {
    if (completed) {
      completed = '';
      show('results', false);
      $('hud').classList.remove('debrief');
      resetInput();
    }
    participated = receipt;
  }
  const swapped = prev && me.weapon !== prev.weapon;
  if (swapped) {
    // Arsenal applies a 320ms draw delay before accepting another shot.
    shotTime = now + (rule === 'arsenal' ? 320 : (me.swapping || 0) * 1000);
    if (rule === 'arsenal' && !s.finished) {
      hitTime = now + 1200;
      setText('confirm', WEAPONS[me.weapon].name + ' EQUIPPED');
    }
  }
  const ally =
    me.hp <= 0 && !s.finished
      ? players.filter((p) => p.team === me.team && p.hp > 0 && !p.disconnected)
      : null;
  watch = ally?.find((p) => p.id === watch?.id) || ally?.find((p) => !p.bot) || ally?.[0] || null;
  if (watch?.id !== watched?.id) {
    watched = watch ? { ...watch } : null;
    show('watch', !!watch);
    $('hud').classList.toggle('watching', !!watch);
    world.kick = world.flash = world.aimBlend = world.death = 0;
    injuryUntil = hitUntil = hitTime = 0;

  }
  if (watch) setText('watchName', watch.name + (watch.bot ? ' · AI' : '') + (ally.length > 1 ? '   ›' : ''));
  if (prev?.hp <= 0 && me.hp > 0 && !prefs.reduced && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    $('world').animate?.([{filter:'brightness(.57) saturate(.45)'},{filter:'none'}],{duration:240,easing:'ease-out'});
  if (watch)
    setText(
      'watchTime',
      rule === 'sabotage'
        ? 'Spectating · One life per round'
        : 'Spectating · Redeploy in ' + Math.ceil(me.dead) + 's',
    );
  const viewer = watch || me;
  if (world.gear.id !== viewer.weapon || world.gear.build !== viewer.build) {
    if (viewer.weapon === 'ROOK') {
      world.buildWeapon('ROOK', viewer.build);
      world.setReticle('dot', '#ffa55c');
    } else equip(world, viewer.weapon, viewer.build);
  }
  if (!prev) {
    $('deployScreen').classList.remove('arrival','ember');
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
    restRecoil(punch);
    shotTime = now;
    clearThrow();
    resetTools();
    setCrouch(false);
    inp.slide = false;
  }
  pending = pending.filter((x) => x.seq > me.seq).slice(-12);
  let next = { ...me };
  for (let x of pending) move(next, x, layout, NET);
  if (!predicted || Math.hypot(predicted.x - next.x, predicted.z - next.z) > 1.5 || me.hp <= 0)
    predicted = next;
  else {
    let x = predicted.x,
      z = predicted.z,
      y = predicted.y;
    predicted = next;
    predicted.x = x + (next.x - x) * 0.26;
    predicted.z = z + (next.z - z) * 0.26;
    predicted.y = next.grounded || Math.abs(next.y - y) > 1 ? next.y : y + (next.y - y) * 0.36;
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
    if (e.type === 'plant' || e.type === 'defuse' || e.type === 'detonate' || e.type === 'aid')
      audio.structure(e, viewer);
    if (
      e.type === 'melee' ||
      e.type === 'throw' ||
      e.type === 'blast' ||
      e.type === 'smoke' ||
      ['ignite', 'douse', 'disarm', 'flash', 'mine', 'stim'].includes(e.type) ||
      e.type === 'swap'
    ) {
      audio.action(e, viewer);
      if (e.type === 'blast' && e.id === id && e.hits.length) {
        hitUntil = now + 200;
        audio.hit(false);
        $('hitmark').style.color = '#fff';
        for (const h of e.hits) pop(h.hit, h.damage, false);
      }
      if (e.type === 'stim' && e.id === id) {
        hitTime = now + 1000;
        setText('confirm', 'STIM   +' + e.hp + ' HP');
      }
      if (e.type !== 'melee' && e.type !== 'smoke' && e.type !== 'swap') world.applyEvent(e, viewer.id, prefs.reduced);
      if (e.type === 'melee' && e.id === id && e.hit) {
        hitUntil = now + 145;
        audio.hit(false);
        $('hitmark').style.color = '#fff';
      }
    } else if (e.type === 'burn') {
      if (e.id === id && e.hit !== id) {
        hitUntil = now + 110;
        $('hitmark').style.color = '#ffb248';
        pop(e.hit, e.damage, false);
      }
    } else if (e.type === 'pellet') {
      world.applyEvent(e, viewer.id, prefs.reduced);
      if (e.id === id && e.hit) {
        hitUntil = now + 145;
        pop(e.hit, e.damage, e.headshot);
      }
    } else if (e.type === 'shot') {
      if (e.id === id) rangeShots++;
      let mine = e.id === id,
        predictedShot = mine && localShots.length && now - localShots[0] < 1200;
      if (predictedShot) localShots.shift();
      world.applyEvent(e, viewer.id, prefs.reduced, !predictedShot);
      if (!predictedShot) audio.shot(e, viewer, e.id === viewer.id);
      audio.contact(e, viewer);
      if (mine && e.surface === 'shutter' && e.shutterHp > 0) {
        hitTime = now + 675;
        setText('confirm', 'SHUTTER   /   ' + e.shutterHp + ' HP');
      }
      if (mine && e.hit) {
        rangeHits++;
        pop(e.hit, e.damage, e.headshot);
        hitUntil = now + 145;
        audio.hit(false);
        $('hitmark').style.color = e.headshot ? '#ffb248' : '#ffffff';
      }
      if (e.hit === id) {
        const theta = Math.atan2(e.x - me.x, me.z - e.z) + inp.yaw;
        $('bearing').style.transform = 'rotate(' + theta + 'rad)';
      }
    } else if (e.type === 'aid' && e.id === id) {
      hitTime = now + 1300;
      setText('confirm', 'FIRST AID   +' + e.hp + ' HP');
    } else if (e.type === 'plant') {
      hitTime = now + 1400;
      setText('confirm', 'CHARGE ARMED AT ' + e.name);
    } else if (e.type === 'outage') {
      audio.structure(e, viewer);
      if (e.id === id || Math.hypot(e.x - viewer.x, e.z - viewer.z) < 7) {
        hitTime = now + 1040;
        setText('confirm', 'POWER CUT');
      }
    } else if (e.type === 'pickup' && e.id === id) {
      hitTime = now + 970;
      setText('confirm', e.denied ? 'TAG DENIED' : 'TAG CONFIRMED');
    } else if (e.type === 'break' || e.type === 'fall') {
      world.applyEvent(e, id, prefs.reduced);
      audio.structure(e, viewer);
      if (e.id === id) {
        hitTime = now + 870;
        setText(
          'confirm',
          e.type === 'fall'
            ? 'FALL  −' + e.damage + ' HP'
            : e.kind === 'glass'
              ? 'GLASS SHATTERED'
              : 'DOOR BREACHED',
        );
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
      feed.push({ text: e.by + '  ' + '[' + (WEAPONS[e.weapon] ? e.weapon[0] + e.weapon.slice(1).toLowerCase() : TOOLS[e.weapon] || 'down') + ']' + (e.headshot ? ' ◎' : '') + '  ' + e.name, until: now + 3700 });
      if (feed.length > 4) feed.shift();
      const fallen = players.find((p) => p.id === e.target),
        medals = honors.note(e, id, now, fallen ? Math.hypot(fallen.x - me.x, fallen.z - me.z) : 0);
      if (medals.length && !watch) {
        setText('medal', medals.join('   '));
        $('medal').classList.remove('pop');
        void $('medal').offsetWidth;
        $('medal').classList.add('pop');
        medalUntil = now + 2100;
        audio.medal(medals.length);
      }
      if (e.id === id) {
        hitTime = now + 1450;
        audio.hit(true);
        setText(
          'confirm',
          (e.headshot ? 'HEADSHOT' : 'ELIMINATED') +
            '   /   ' +
            e.name +
            (rule === 'arsenal' ? ' · ' + WEAPONS[me.weapon].name : ''),
        );
        $('hitmark').style.color = '#ff8257';
      }
    }
  }
  // Match the final shot from the previous weapon before discarding any predictions.
  if (swapped) localShots = [];
  setText('s0', s.score[0]);
  setText('s1', s.score[1]);
  let time = Math.ceil(s.zone?.pause || s.time);
  setText('timer', String(Math.floor(time / 60)).padStart(2, '0') + ':' + String(time % 60).padStart(2, '0'));
  setText('hp', Math.ceil(me.hp));
  $('hpbar').style.width = me.hp + '%';
  setText('ammo', me.ammo);
  setText('mag', ' / ' + stats(WEAPONS[me.weapon], me.build).mag);
  setText('weaponName', WEAPONS[me.weapon].name);
  const spare = me.secondary ? me.primary || weapon : 'ROOK';
  const spareText = gearAllowed() ? spare + ' ' + (me.stowedAmmo ?? '') : '';
  updateBelt(spareText);
  setCrouch(inp.crouch);
  setText(
    'reloadStatus',
    me.swapping > 0
      ? 'SWITCHING'
      : me.melee > 0
        ? 'MELEE'
        : me.throwing > 0
          ? 'THROWING'
          : me.reloading > 0
            ? 'RELOAD  ' + me.reloading.toFixed(1) + 's'
            : me.ammo < (me.secondary ? 3 : 6)
              ? 'LOW AMMO'
              : me.protect > 0
                ? 'PROTECTED'
                : me.slide > 0
                  ? 'SLIDE'
                  : spareText || (me.sprint ? 'SPRINT' : ''),
  );
  let live = players.filter((p) => !p.bot && !p.disconnected).length,
    bots = players.filter((p) => p.bot).length;
  setText(
    'net',
    mode === 'online'
      ? live + ' LIVE · ' + bots + ' AI · ' + (ping ? ping + 'ms' : '…')
      : 'PRACTICE · ' + bots + ' AI',
  );
  let notice = '';
  if (!s.finished && s.zone?.pause) {
    const reasons = {
      detonated: 'Charge detonated',
      defused: 'Charge defused',
      eliminated: 'Team eliminated',
      timeout: 'Time expired',
    };
    notice =
      (s.zone.winner === me.team ? 'ROUND WON' : 'ROUND LOST') +
      '\n' +
      reasons[s.zone.reason] +
      ' · Switch sides in ' +
      Math.ceil(s.zone.pause) +
      's';
  } else if (!s.finished && !watch && me.hp <= 0)
    notice = rule === 'sabotage' ? 'WAITING FOR NEXT ROUND' : 'REDEPLOY IN ' + Math.ceil(me.dead);
  setText('notice', notice);
  if (!$('scorePanel').classList.contains('hidden')) renderScore();
}
const TOOLS = { FRAG: 'frag', MELEE: 'blade', TRIPWIRE: 'tripwire', INCENDIARY: 'fire' };
// Damage numbers belong to the range. In a match they would give away hits
// through cover.
let pellets = null;
function pop(target, damage, head) {
  if (rule !== 'range' || !damage) return;
  // All pellets of one shell read as one number.
  if (pellets?.target === target && performance.now() - pellets.at < 60) {
    pellets.sum += damage;
    pellets.el.textContent = pellets.sum;
    return;
  }
  const p = players.find((q) => q.id === target),
    at = p && world.project(p.x, 1.95 + (p.y || 0), p.z);
  if (!at) return;
  const b = document.createElement('b');
  b.textContent = damage;
  if (head) b.className = 'head';
  b.style.left = (0.5 + at.x * 0.5) * innerWidth + (Math.random() - 0.5) * 34 + 'px';
  b.style.top = (0.5 - at.y * 0.5) * innerHeight + 'px';
  $('pops').append(b);
  pellets = { target, at: performance.now(), sum: damage, el: b };
  setTimeout(() => b.remove(), 800);
}
const honors = createHonors();
let mapAt = 0,
  medalUntil = 0,
  pulseAt = 0;
function miniMap(now) {
  if (now - mapAt < 180 || !me) return;
  mapAt = now;
  const canvas = $('minimap'),
    c = canvas.getContext('2d');
  let w = canvas.width,
    h = canvas.height,
    s = w / (mapName === 'crossing' ? CITY.maxZ - CITY.minZ + 4 : 84);
  const cx = mapName === 'crossing' ? (CITY.maxX + CITY.minX) * 0.5 : 0;
  const xy = (x, z) => [w * 0.5 + (x - cx) * s, h * 0.5 + z * s];
  c.clearRect(0, 0, w, h);
  c.fillStyle = '#102223bc';
  c.fillRect(0, 0, w, h);
  c.strokeStyle = '#91a49b70';
  c.strokeRect(1, 1, w - 2, h - 2);
  if (mapName === 'crossing') {
    c.fillStyle = '#50645f';
    const [cx, cz] = xy(CITY.minX, CITY.minZ);
    c.fillRect(cx, cz, (CITY.maxX - CITY.minX) * s, (CITY.maxZ - CITY.minZ) * s);
    for (const b of BUILDINGS) {
      const [u, v] = xy(b.x - b.w / 2, b.z - b.d / 2);
      c.fillStyle = b.basement ? '#e6cc96' : '#a6b4a9';
      c.fillRect(u, v, b.w * s, b.d * s);
      c.fillStyle = '#374c48';
      c.fillRect(u + (b.w * 0.5 - 0.9) * s, v, 1.8 * s, b.d * s);
    }
  }
  c.fillStyle = '#75857f8f';
  for (const [x, z, a, b, , kind] of layout.blocks) {
    if (kind === 'warehouse' && mapName === 'crossing') continue;
    let [u, v] = xy(x - a / 2, z - b / 2);
    c.fillRect(u, v, a * s, b * s);
  }
  if (hasZone()) {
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
  }
  if (mapName === 'crossing') {
    const z = roundState.zone;
    for (let i = 0; i < 2; i++)
      if (z.shutters[i] > 0) {
        const [x, y] = xy(i ? 10 : -10, 0);
        c.fillStyle = '#ffa44b';
        c.fillRect(x - 2.5, y - 6, 5, 12);
      }
  }
  if (rule === 'confirmed')
    for (const tag of roundState.drops || []) {
      const [x, z] = xy(tag.x, tag.z);
      c.fillStyle = tag.team === me.team ? '#83cbff' : '#ffb64c';
      c.fillRect(x - 4, z - 4, 8, 8);
    }
  for (let p of players) {
    if (p.team !== me.team || p.hp <= 0 || p.id === (watch?.id || id)) continue;
    let [x, z] = xy(p.x, p.z);
    c.fillStyle = '#8abcf1';
    c.beginPath();
    c.arc(x, z, 4.8, 0, Math.PI * 2);
    c.fill();
  }
  if (rule === 'sabotage') {
    const z = roundState.zone;
    c.save();
    c.font = 'bold 23px Barlow, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    z.sites.forEach((site, i) => {
      if (z.planted >= 0 && z.planted !== i) return;
      const [x, y] = xy(site.x, site.z);
      c.fillStyle = z.planted === i ? '#ff8358' : '#ffda80';
      c.beginPath();
      c.arc(x, y, Math.max(5, site.radius * s), 0, 2 * Math.PI);
      c.fill();
      c.strokeStyle = '#0a1825';
      c.lineWidth = 4;
      c.strokeText(site.name, x, y - 14);
      c.fillText(site.name, x, y - 14);
    });
    c.restore();
  }
  const origin = watched || predicted || me;
  let [x, z] = xy(origin.x, origin.z);
  c.save();
  c.translate(x, z);
  c.rotate(-(watched?.yaw ?? inp.yaw));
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
    showHeld = hasZone() || rule === 'confirmed' || rule === 'sabotage';
  const header = ['OPERATOR', 'K', 'D'];
  if (showHeld) header.push(rule === 'confirmed' ? 'TAG / D' : rule === 'sabotage' ? 'SITE' : 'HELD');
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
      if (
        voice &&
        !p.bot &&
        p.id !== id &&
        (roomCode() !== 'PUBLIC' || p.team === me?.team) &&
        (roundState.voiceScope !== 'squad' || p.squad === me?.squad)
      ) {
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
      p.name +
        (p.id === id
          ? ' (YOU)'
          : p.bot
            ? ' · AI ' + (p.skill ?? '') + ' ' + (p.archetype ?? '')
            : p.disconnected
              ? ' · Away'
              : ''),
      p.kills,
      p.deaths,
    ];
    if (showHeld)
      cells.push(rule === 'confirmed' ? p.confirms + '/' + p.denies : Math.floor(p.held || 0) + 's');
    row.dataset.team = String(p.team);
    for (let i = 0; i < cells.length; i++)
      if (row.children[i].textContent !== String(cells[i])) row.children[i].textContent = cells[i];
  }
  for (const row of rows.values()) row.remove();
}
const closed = (k) => $(k).classList.contains('hidden');
const active = () =>
  running &&
  gameActive &&
  !chatOpen &&
  !roundState?.finished &&
  !roundState?.zone?.pause &&
  !paused &&
  closed('scorePanel') &&
  closed('settingsPanel');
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
  deviceTest.pause();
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
$('watch').onclick = () => {
  if (!watch || !me || me.hp > 0) return;
  const alive = players.filter(p => p.team === me.team && p.hp > 0 && !p.disconnected);
  if (alive.length > 1) watch = alive[(alive.findIndex(p => p.id === watch.id) + 1) % alive.length];
};
$('watch').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') $('watch').click(); };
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
  // Preserve the same screen-space response to a thumb drag as optics change.
  const stock = WEAPONS[me?.weapon]?.fov || 23;
  const zoom = me ? stats(WEAPONS[me.weapon], me.build).zoom : 1;
  const ratio =
    zoom === 1
      ? 1
      : Math.tan(((70 - stock * zoom) * Math.PI) / 360) / Math.tan(((70 - stock) * Math.PI) / 360);
  let scale =
    (touching ? clamp(2.14 / Math.min(innerHeight, innerWidth), 0.0033, 0.0068) : 0.0025) *
    (prefs.sensitivity +
      ((stock > 30 ? 24 / stock : 1) * prefs.adsSensitivity * ratio - prefs.sensitivity) *
        (world?.aimBlend || 0)) *
    (touching && prefs.assist ? assistScale : 1);
  // A fast flick turns substantially farther; tiny tracking corrections retain 1:1 sensitivity.
  const boost = touching ? clamp((Math.abs(dx) / clamp(elapsedMs, 5, 40) - 0.24) / 1.05, 0, 1) : 0;
  inp.yaw = angle(inp.yaw - dx * scale * (1 + boost * (1.32 - 0.99 * (world?.aimBlend || 0))));
  inp.pitch = clamp(inp.pitch - dy * scale * (prefs.invert ? -1 : 1), -1.12, 1.12);
}
document.addEventListener('keydown', (e) => {
  if (!running || chatOpen) return;
  if (
    ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'KeyC', 'KeyR', 'Escape', 'Tab'].includes(
      e.code,
    ) ||
    Object.hasOwn(utilityKeys, e.code)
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
  if (Object.hasOwn(utilityKeys, e.code)) {
    if (!e.repeat) queueTool(utilityKeys[e.code]);
    return;
  }
  keys.add(e.code);
  if (e.code === 'KeyR') inp.reload = true;
  if (e.code === 'Space' && !e.repeat) queueJump();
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
    if (!running && $('warning').classList.contains('hidden')) audio.menu(prefs.sfx);
    else if (running && !paused) audio.init(prefs.sfx);
  }
});
function triggerState() {
  fireMode = '';
  for (const pointer of drags.values())
    if (pointer.action === 'fire' || pointer.action === 'hip') fireMode = pointer.action;
  inp.fire = mouseDown || !!fireMode;
  inp.aim = fireMode === 'hip' ? false : manualAim || (fireMode === 'fire' && prefs.autoADS);
  $('aim').classList.toggle('on', inp.aim);
  $('aim').setAttribute('aria-pressed', String(manualAim));
  $('hip').classList.toggle('held', fireMode === 'hip');
  $('fire').classList.toggle('held', fireMode === 'fire');
}
function startFire() {
  triggerState();
  edgeAim = inp.aim;
  fireTap = true;
  feedback(performance.now());
}
function queueJump() {
  if (!me || me.hp <= 0) return;
  jumpTap = true;
  jumpUntil = performance.now() + 165;
  inp.slide = false;
  setCrouch(false);
}
function feedback(now) {
  if (
    !me ||
    !active() ||
    me.hp <= 0 ||
    me.reloading ||
    usingTool() ||
    primed ||
    me.ammo <= localShots.length ||
    roundState?.finished ||
    now < shotTime
  )
    return;
  shotTime = now + stats(WEAPONS[me.weapon], me.build).delay * 1000;
  localShots.push(now);
  const kit = stats(WEAPONS[me.weapon], me.build);
  kickRecoil(punch, me.weapon, kit.recoil * (predicted?.crouch ? 0.85 : 1));
  world.pop(me.weapon, prefs.reduced);
  audio.shot({ id, weapon: me.weapon, x: me.x, z: me.z }, me, true);
}
$('world').addEventListener('mousedown', (e) => {
  if (!active() || e.pointerType === 'touch') return;
  if (document.pointerLockElement !== $('world')) {
    const p = $('world').requestPointerLock?.();
    p?.catch?.(() => {});
    return;
  }
  if (e.button === 0) {
    mouseDown = true;
    startFire();
  }
  if (e.button === 2) {
    manualAim = true;
    triggerState();
  }
});
document.addEventListener('pointerlockchange', () => {
  show('desktopHint', !document.pointerLockElement);
  if (!document.pointerLockElement) resetInput();
});
document.addEventListener('mouseup', (e) => {
  if (!document.pointerLockElement) return;
  if (e.button === 0) mouseDown = false;
  if (e.button === 2) manualAim = false;
  triggerState();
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
  deviceTest.touch();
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
// Pointer capture keeps thumb tracking across buttons. An independent owner for
// each contact prevents releasing a look or jump contact from lifting the trigger.
function dragTarget(action) {
  const el = $(action);
  el.onpointerdown = (e) => {
    e.preventDefault();
    if (!active() || !me || me.hp <= 0 || drags.has(e.pointerId)) return;
    deviceTest.touch();
    drags.set(e.pointerId, { action, t: e.timeStamp, x: e.clientX, y: e.clientY });
    el.setPointerCapture(e.pointerId);
    if (action === 'fire' || action === 'hip') startFire();
    if (action === 'aim') {
      manualAim = !manualAim;
      triggerState();
    }
    if (action === 'jump') queueJump();
    if (action === 'crouch') toggleCrouch();
    if (action === 'reload') inp.reload = true;
    if (action === 'swap' || action === 'melee') queueTool(action);
    const item = readGear(me.gear)[action === 'frag' ? 'lethal' : 'tactical'];
    if ((action === 'throw' || action === 'frag') && (item === 'mine' || item === 'stim')) queueTool(action);
    else if ((action === 'throw' || action === 'frag') && canUse(action)) {
      primed = { action, id: e.pointerId, cancel: false, box: $('aim').getBoundingClientRect() };
      $('hud').classList.add('primed');
      el.classList.add('held');
      setText('throwHint', heldItem(action) + ' · Release to throw · × cancels');
      show('throwHint');
    }
  };
  el.onpointermove = (e) => {
    const p = drags.get(e.pointerId);
    if (!p || p.action !== action) return;
    deviceTest.touch();
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    const cancel = primed?.id === e.pointerId && cancelTarget(e);
    if ((dx || dy) && !cancel) look(dx, dy, true, e.timeStamp - p.t);
    p.x = e.clientX;
    p.y = e.clientY;
    p.t = e.timeStamp;
  };
  el.onpointerup =
    el.onpointercancel =
    el.onlostpointercapture =
      (e) => {
        if (drags.get(e.pointerId)?.action !== action) return;
        if (primed?.id === e.pointerId) {
          const toss = e.type === 'pointerup' && !cancelTarget(e);
          clearThrow();
          if (toss) queueTool(action);
        }
        drags.delete(e.pointerId);
        triggerState();
      };
}
function canUse(action) {
  return (
    active() &&
    me?.hp > 0 &&
    gearAllowed() &&
    !usingTool() &&
    !primed &&
    (action !== 'frag' || me.frags > 0) &&
    (action !== 'throw' || me.grenades > 0)
  );
}
function queueTool(action) {
  if (!canUse(action)) return;
  pendingTool = action;
  // An old tap must never throw a grenade after a stalled connection recovers.
  toolDeadline = performance.now() + 420;
  inp.reload = fireTap = false;
  $(action).classList.add('held');
}
function cancelTarget(e) {
  const { box } = primed,
    over =
      e.clientX >= box.left - 5 &&
      e.clientX <= box.right + 5 &&
      e.clientY >= box.top - 5 &&
      e.clientY <= box.bottom + 5;
  if (over !== primed.cancel) {
    primed.cancel = over;
    $('hud').classList.toggle('cancelThrow', over);
    setText(
      'throwHint',
      over
        ? 'Release to cancel'
        : heldItem(primed.action) + ' · Release to throw · × cancels',
    );
  }
  return over;
}
function heldItem(action) {
  const g = readGear(me?.gear);
  return ((action === 'frag' ? LETHAL[g.lethal] : TACTICAL[g.tactical])?.[0] || 'Frag').toUpperCase();
}
function clearThrow() {
  if (!primed) return;
  $(primed.action).classList.remove('held');
  primed = null;
  $('hud').classList.remove('primed', 'cancelThrow');
  show('throwHint', false);
}
function resetTools() {
  pendingTool = '';
  toolSeq = toolDeadline = 0;
  for (const el of $('belt').children) el.classList.remove('held');
}
function updateBelt(spare) {
  if (!gearAllowed()) return;
  const kit = readGear(me.gear);
  setText('tacticalName', TACTICAL[kit.tactical]?.[0] || 'Smoke');
  setText('lethalName', LETHAL[kit.lethal]?.[0] || 'Frag');
  setText('smokeStock', me.grenades ?? 0);
  setText('fragStock', me.frags ?? 0);
  const lock = usingTool();
  for (const el of $('belt').children) {
    const qty = el.id === 'frag' ? me.frags : el.id === 'throw' ? me.grenades : 1;
    const label =
      el.id === 'swap'
        ? 'Switch to ' + spare
        : el.id === 'melee'
          ? 'Melee strike'
          : 'Use ' + (el.id === 'frag' ? LETHAL[kit.lethal] : TACTICAL[kit.tactical])?.[0].toLowerCase() + ', ' + (qty ?? 0) + ' remaining';
    if (el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label);
    el.classList.toggle('empty', !qty);
    const disabled = String(!qty || lock);
    if (el.getAttribute('aria-disabled') !== disabled) el.setAttribute('aria-disabled', disabled);
    if (!lock && primed?.action !== el.id) el.classList.remove('held');
  }
}
function setCrouch(on) {
  inp.crouch = on;
  const sliding = me?.slide > 0 || inp.slide;
  $('crouch').classList.toggle('on', on || sliding);
  if ($('crouch').getAttribute('aria-pressed') !== String(on))
    $('crouch').setAttribute('aria-pressed', String(on));
  setText('stance', on ? 'Stand' : sliding ? 'Slide' : 'Low');
}
function toggleCrouch() {
  if (!me || me.hp <= 0) return;
  const p = predicted || me;
  if (
    !inp.crouch &&
    p.grounded &&
    !p.crouch &&
    !p.slideLock &&
    Math.hypot(p.vx, p.vz) >= 3.5 &&
    (p.sprint || inp.z > 0.34)
  ) {
    inp.slide = true;
    setCrouch(false);
  } else setCrouch(!inp.crouch);
}
for (const name of ['look', 'fire', 'hip', 'aim', 'jump', 'crouch', 'reload', ...Object.values(utilityKeys)])
  dragTarget(name);
for (const action of Object.values(utilityKeys))
  $(action).onclick = (e) => {
    // Support assistive technology activation without replaying a pointer tap.
    if (e.detail === 0) queueTool(action);
  };
function sample() {
  let x = touch.x + padMove[0] + (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0),
    z = touch.z + padMove[1] + (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0),
    l = Math.max(1, Math.hypot(x, z));
  inp.x = x / l;
  inp.z = z / l;
  if (jumpTap && performance.now() > jumpUntil && me?.grounded === false) jumpTap = false;
  inp.jump = (jumpTap && me?.grounded !== false) || keys.has('Space');
  if (inp.jump && inp.crouch) {
    setCrouch(false);
  }
  inp.sprint =
    (keys.has('ShiftLeft') || Math.hypot(touch.x + padMove[0], touch.z + padMove[1]) > 0.92) &&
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
  }, NET * 1000);
}
function sendInput() {
  let ok = active() && me.hp > 0;
  const action = ok && performance.now() < toolDeadline ? pendingTool : '';
  const trigger = ok && !action && !primed;
  let i = {
    ...inp,
    x: ok ? inp.x : 0,
    z: ok ? inp.z : 0,
    aim: ok && (fireTap && !inp.fire ? edgeAim : inp.aim),
    fire: trigger && (inp.fire || fireTap),
    fireTap: trigger && fireTap,
    slide: ok && inp.slide,
    ...(action ? { [action]: true } : {}),
    jump: ok && inp.jump,
    reload: ok && inp.reload,
    seq: ++seq,
    view: Math.round(timeline.view() * 100) / 100,
  };
  if (mode === 'offline' && offlineWorker) {
    offlineWorker.postMessage({ type: 'input', ...i });
    pending.push(i);
  } else if (transport.send({ type: 'input', ...i })) pending.push(i);
  else return;
  if (pending.length > 15) pending.shift();
  if (action) toolSeq = i.seq;
  pendingTool = '';
  inp.slide = inp.reload = false;
  if (i.jump || !ok) jumpTap = false;
  fireTap = false;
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
    for (let p of shown) {
      if (p.id === view.id || p.hp <= 0) continue;
      let ally = p.team === me.team,
        d = Math.hypot(p.x - view.x, p.z - view.z);
      const a = world.actors.get(p.id);
      if (!a || !a.visible || d > 52) continue;
      const { x, z } = a.position,
        y = 1.91 + a.position.y - 0.38 * a.userData.duck;
      let pt = world.project(x, y - 0.64, z);
      if (!pt || !lineOfSight(view, p, layout, roundState.smokes)) continue;
      let centered = Math.hypot(pt.x * world.camera.aspect, pt.y) < 0.15 + Math.min(0.4, 0.65 / d);
      if (!ally && centered) assistScale = 0.68;
      if (ally || centered || d < 13) label(x, y, z, ally ? '◆ ' + p.name : '◆', ally ? 'ally' : 'foe');
    }
    if (rule === 'sabotage' && !roundState.finished && !roundState.zone.pause) {
      const z = roundState.zone,
        armed = z.planted >= 0,
        attack = z.attack === me.team;
      let goal = z.site >= 0 ? z.sites[z.site] : null;
      let best = Infinity;
      for (const [i, site] of z.sites.entries()) {
        if (armed && i !== z.planted) continue;
        const d = Math.hypot(site.x - view.x, site.z - view.z);
        if (z.site < 0 && d < best) {
          goal = site;
          best = d;
        }
        if (d > site.radius)
          label(
            site.x,
            2.9,
            site.z,
            site.name + ' · ' + Math.ceil(d) + ' m',
            armed ? 'sector armedSite' : 'sector site',
          );
      }
      const dx = goal.x - view.x,
        dz = goal.z - view.z,
        d = Math.hypot(dx, dz);
      const inside = d <= goal.radius && Math.abs(view.y) <= 1.2;
      setText('range', goal.name + (inside ? ' · ON SITE' : ' · ' + Math.ceil(d) + ' m'));
      show('direction', !inside);
      $('direction').style.transform = 'rotate(' + (Math.atan2(dx, -dz) + (watched?.yaw ?? inp.yaw)) + 'rad)';
      let prompt = armed
        ? attack
          ? 'Guard the charge'
          : 'Defuse · Stand in ring 4s'
        : attack
          ? 'Plant · Stand in ring 3s'
          : 'Defend A and B';
      if (z.actor) {
        const own = z.actor === view.id;
        const friendly = attack !== armed;
        prompt =
          (own ? '' : friendly ? 'Ally ' : 'Enemy ') +
          (armed ? 'defusing' : 'planting') +
          ' · ' +
          Math.floor(z.progress * 100) +
          '%';
      } else if (z.contested) prompt = 'Contested · Clear the ring';
      else if (inside && attack !== armed) prompt = 'Stay inside · Hold fire';
      setText('zoneStatus', prompt);
    } else if (hasZone() && !roundState.finished) {
      const zone = roundState.zone,
        dx = (zone.x || 0) - view.x,
        dz = (zone.z || 0) - view.z,
        d = Math.hypot(dx, dz),
        inside = d < (zone.radius || 5.5);
      setText('range', inside ? 'IN ZONE' : Math.ceil(d) + ' m');
      show('direction', !inside);
      $('direction').style.transform = 'rotate(' + (Math.atan2(dx, -dz) + (watched?.yaw ?? inp.yaw)) + 'rad)';
    }
  }
  show(
    'objective',
    view.hp > 0 && (hasZone() || rule === 'sabotage') && !roundState.zone.pause && !roundState.finished,
  );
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
  tilt(running && prefs.tilt);
  controller(dt);
  sample();
  while (localShots.length && now - localShots[0] > Math.min(1100, 220 + ping * 1.3)) localShots.shift();
  world.packetAge = Math.max(0, now - netAt) * 0.001;
  const interrupted = mode === 'online' && world.packetAge > 0.28;
  if (interrupted && world.packetAge < 4.9)
    setText('net', 'SIGNAL DELAY  ·  ' + Math.round(world.packetAge * 1000) + 'ms');
  if (!interrupted && inp.fire) feedback(now);
  if (!interrupted && predicted && me.hp > 0 && active() && !roundState.finished)
    move(predicted, inp, layout, dt);
  const view = predicted || me;
  if (watch) {
    const alpha = 1 - Math.exp(-22 * dt);
    for (const k of ['x', 'y', 'z', 'pitch']) watched[k] += (watch[k] - watched[k]) * alpha;
    watched.yaw = angle(watched.yaw + angle(watch.yaw - watched.yaw) * alpha);
    const { x, y, z, pitch, yaw } = watched;
    Object.assign(watched, watch, { x, y, z, pitch, yaw });
    Object.assign(watchInput, { pitch, yaw, aim: watch.aim, fire: watch.firing > 0 });
  }
  settleRecoil(punch, dt, stats(WEAPONS[me.weapon], me.build).delay);
  const follow = 1 - Math.exp(-48 * dt);
  punch.view.pitch += (punch.punchPitch - punch.view.pitch) * follow;
  punch.view.yaw += (punch.punchYaw - punch.view.yaw) * follow;
  shown = timeline.sample(now, dt);
  const lens = watched || view,
    command = watch
      ? watchInput
      : { ...inp, pitch: inp.pitch + punch.view.pitch, yaw: angle(inp.yaw + punch.view.yaw) };
  world.draw(dt, lens, shown, command, true, prefs.reduced);
  audio.update(dt, lens, command, mapName, !paused, world.motion?.cycle);
  audio.battle(lens, shown, mapName === 'crossing' ? roundState.zone : null, world.actors);
  if (tutorialEnds && (now > tutorialEnds || inp.fire || inp.aim || view.hp < 100)) {
    tutorialEnds = 0;
    show('firstMove', false);
    set('touchGuide3', true);
  }
  show('cross', me.hp > 0 && !me.reloading && (primed || world.aimBlend < 0.48));
  $('cross').style.transform =
    'translate(-50%,-50%) scale(' +
    (1 + Math.min(0.6, world.kick * 6) + Math.min(1, Math.hypot(view.vx, view.vz) / 6) * 0.26) +
    ')';
  if (me.blind > 0) blindUntil = Math.max(blindUntil, netAt + me.blind * 1000);
  else if (blindUntil - now > 200) blindUntil = now;
  const glare = clamp((blindUntil - now) / 1150, 0, 1);
  $('blind').style.opacity = me.hp > 0 && !watch ? String(glare ** 0.7 * (prefs.reduced ? 0.93 : 1)) : '0';
  if (rule === 'range')
    setText('rangeStats', rangeShots ? rangeHits + ' / ' + rangeShots + ' HIT   ·   ' + Math.round((100 * rangeHits) / rangeShots) + '%' : 'SHOOT TO START COUNTING');
  $('hitmark').style.opacity = now < hitUntil ? '1' : '0';
  show('confirm', now < hitTime);
  $('bearing').style.opacity = now < injuryUntil ? '1' : '0';
  $('medal').style.opacity = now < medalUntil ? '1' : '0';
  // Badly hurt: the edges close in with each heartbeat.
  const weak = me.hp > 0 && me.hp < 35 && !watch;
  if (weak && now > pulseAt) {
    pulseAt = now + 640 + me.hp * 9;
    audio.heartbeat(1 - me.hp / 45);
  }
  $('injury').style.opacity = prefs.reduced
    ? '0'
    : now < injuryUntil
      ? String(((injuryUntil - now) / 490) * 0.75)
      : weak
        ? String(0.2 + 0.24 * Math.max(0, 1 - (now - pulseAt + 640 + me.hp * 9) / 420))
        : '0';
  renderFeed();
  miniMap(now);
  markers(lens);
  if (deviceTest.active()) deviceTest.sample(now, roundState.finished > 0);
}
requestAnimationFrame(frame);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
