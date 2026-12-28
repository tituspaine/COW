import { Frustum, Matrix4 } from 'three';
// Renders the real world from fixed cameras, without a match. Used only by
// tools/shots.mjs. It is never part of the published build.
import { loadKit } from '../src/props.mjs';
import { loadOperators } from '../src/operator.mjs';
import { World } from '../src/world.mjs';
import { createMatch, addPlayer, snapshot, MAPS, matchMap } from '../src/sim.mjs';
const V = (map, x, z, yaw, pitch = 0, extra = {}) => ({ map, x, z, yaw, pitch, ...extra });
export const views = {
  street: V('crossing', 0, 34, 0, 0.02),
  planter: V('crossing', 0.8, 24.4, 0, -0.06),
  hall: V('crossing', 0, 7, 0, 0),
  market: V('crossing', -23, 40, 0.5, 0.05),
  ads: V('crossing', 0, 30, 0, 0.0, { aim: true }),
  wall: V('harbor', -1.3, 18.1, 0, 0),
  docks: V('harbor', -2, 34, 0.35, 0.05),
  snow: V('meridian', -2, 34, 0.25, 0.04),
  soldier: V('crossing', 0, 31, 0, -0.1, { squad: true, near: true, bare: true }),
  face: V('crossing', 0.12, 28.3, 0, -0.06, { squad: true, near: true, bare: true, zoom: 40 }),
  range: V('harbor', -29, 37, 0.1, -0.03, { squad: true, bare: false }),
  rook: V('crossing', 0, 34, 0, 0.02, { weapon: 'ROOK' }),
  rookads: V('crossing', 0, 34, 0, 0.02, { weapon: 'ROOK', aim: true }),
  toss: V('crossing', 0, 34, 0, 0.02, { key: 'throwing', act: [0.53, 0.5, 0.47, 0.44, 0.41] }),
  mako: V('crossing', 0, 34, 0, 0.02, { weapon: 'MAKO' }),
  wasp: V('crossing', 0, 34, 0, 0.02, { weapon: 'WASP' }),
  load: V('crossing', 0, 34, 0, 0.02, { reload: 18 }),
  feet: V('crossing', 0, 31, 0, -1.2, { stride: 3.4 }),
  bus: V('crossing', -5.5, 25, 0.35, 0.03, { bare: true }),
  shop: V('crossing', -14, 34, 1.35, 0.12, { bare: true }),
  inside: V('crossing', -22, 24, 0.6, 0, { bare: true }),
  east: V('crossing', 20, 12, -0.7, 0.06, { bare: true }),
  yard: V('harbor', 12, 22, 0.5, 0.04, { bare: true }),
  cont: V('harbor', 8, -10, 2.4, 0.04, { bare: true }),
  gate: V('harbor', -29, 37, 0, 0.02, { bare: true }),
  lodge: V('meridian', 12, 12, 0.8, 0.05, { bare: true }),
  ridge: V('meridian', -18, -14, 2.5, 0.05, { bare: true }),
  car1: V('crossing', -20.5, 28.4, -2.5, -0.12, { bare: true }),
  car2: V('crossing', 12.2, 27.6, -2.35, -0.1, { bare: true }),
  drums: V('harbor', 9.5, -6.5, -2.3, -0.12, { bare: true }),
  lift: V('harbor', 1.8, -19.2, 0.9, -0.12, { bare: true }),
  f1: V('crossing', -20, 68, Math.PI, 0.34, { bare: true }),
  f2: V('crossing', -44, 60, 2.6, 0.2, { bare: true }),
  f3: V('crossing', -24, -64, 0.4, 0.26, { bare: true }),
  f4: V('crossing', -2, 66, 2.0, 0.24, { bare: true }),
  w5: V('harbor', 30, 30, 2.6, 0.32, { bare: true }),
  b1: V('crossing', -8, 30, 0.75, 0.16, { bare: true }),
  b2: V('crossing', -27, 40, 2.3, 0.14, { bare: true }),
  b3: V('crossing', 26, 33, 0.6, 0.16, { bare: true }),
  b4: V('crossing', 4, 40, 2.6, 0.14, { bare: true }),
  w1: V('harbor', -13, 4, 0.9, 0.14, { bare: true }),
  w2: V('harbor', 12, 3, 5.6, 0.14, { bare: true }),
  w3: V('harbor', 0, 12, 0, 0.3, { bare: true }),
  m1: V('meridian', 0, 14, 0.5, 0.12, { bare: true }),
  m2: V('meridian', 14, 6, 5.4, 0.12, { bare: true }),
  low: V('crossing', 0, 31, 0, -0.72),
  down: V('crossing', 0, 31, 0, -1.05),
  squad: V('crossing', 0, 31, 0, 0, { squad: true }),
};
let world;
window.shoot = async (name, quality = 'high') => {
  const v = views[name];
  world ??= new World(document.getElementById('world'), quality);
  await Promise.all([loadOperators(), loadKit()]);
  if (world.mapName !== v.map) {
    world.build(v.map);
    world.setRule('district');
    world.buildWeapon('VELA', '0000000');
    await world.warmup(() => true);
  }
  const m = createMatch(v.map, 'offline', 0, v.map === 'crossing' ? 'district' : 'engagement');
  const a = addPlayer(m, 'me', 'Me');
  Object.assign(a, { x: v.x, z: v.z, yaw: v.yaw, pitch: v.pitch, protect: 0, aim: !!v.aim });
  if (v.squad)
    [[-1.5, 26.8, Math.PI - 0.5, 0, 0], [0, 27.3, Math.PI + 0.2, 1, 0], [1.4, 26.4, 1.4, 1, 1], [-0.5, 21, 0.4, 0, 0]].forEach(
      ([x, z, yaw, team, crouch], i) => {
        const p = addPlayer(m, 'p' + i, 'P', 'VELA', false, team);
        if (v.near) z += 2.1;
        Object.assign(p, { x, z, yaw, crouch: !!crouch, aim: i === 1 });
      },
    );
  if (world.weaponRig) world.weaponRig.visible = !v.bare;
  const s = snapshot(m),
    me = s.players.find((p) => p.id === 'me');
  world.zoneState(s.zone);
  const inp = { x: 0, z: 0, yaw: v.yaw, pitch: v.pitch, aim: !!v.aim, fire: false };
  if (v.weapon) me.weapon = v.weapon;
  if (v.stride) me.vz = -v.stride;
  for (let i = 0; i < 26; i++) world.draw(0.05, me, s.players, inp, true, false);
  if (v.act) {
    world.throwKind = 'frag';
    for (const left of v.act) {
      me[v.key] = left;
      world.draw(0.03, me, s.players, inp, true, false);
    }
  }
  else if (v.reload) for (let k = 0; k < v.reload; k++) { me.reloading = 2.1 - k * 0.05; world.draw(0.05, me, s.players, inp, true, false); }
  const r = world.renderer;
  r.info.autoReset = false;
  r.info.reset();
  world.draw(0.016, me, s.players, inp, true, false);
  const { calls, triangles } = r.info.render;
  const tally = {},
    eye = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(world.camera.projectionMatrix, world.camera.matrixWorldInverse));
  world.scene.traverse((o) => {
    if (!o.isMesh || !o.visible || (o.frustumCulled && !eye.intersectsObject(o))) return;
    const g = o.geometry,
      n = ((g.index?.count ?? g.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1),
      k = o.name.startsWith('arch') || o.name.startsWith('kit') ? o.name : o.isSkinnedMesh ? 'skin' : (o.name || o.parent?.name || o.geometry.type) + ':' + Math.round(n / 500);
    tally[k] = (tally[k] || 0) + n;
  });
  if (new URLSearchParams(location.search).has('tally')) console.error('ERROR: ' + name + ' ' + Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 16).map(([k, n]) => k + '=' + Math.round(n / 100) / 10 + 'k').join('  '));
  return { image: r.domElement.toDataURL('image/jpeg', 0.92), calls, triangles, textures: r.info.memory.textures };
};
// A strip of frames from one effect, stepped by hand.
window.burst = async (kind, times) => {
  await window.shoot('docks');
  const v = views.docks,
    m = createMatch(v.map, 'offline', 0, 'engagement');
  const a = addPlayer(m, 'me', 'Me');
  Object.assign(a, { x: v.x, z: v.z, yaw: v.yaw, pitch: v.pitch, protect: 0 });
  const s = snapshot(m),
    me = s.players[0],
    inp = { x: 0, z: 0, yaw: v.yaw, pitch: v.pitch, aim: false, fire: false };
  const x = v.x - Math.sin(v.yaw) * 9,
    z = v.z - Math.cos(v.yaw) * 9;
  world.layout = matchMap(v.map);
  world.weaponRig.visible = false;
  const e = world.effects;
  e.clear();
  if (kind === 'frag') e.explode(x, 0.1, z, world.camera.position, world.layout, false, false);
  if (kind === 'fire') e.hazards({ fires: [{ id: 1, x, y: 0.03, z, radius: 2.4 }], mines: [{ id: 1, x: x + 3, y: 0.3, z, nx: -1, nz: 0, len: 4, live: true, team: 1 }] });
  const out = [];
  let t = 0;
  for (const at of times) {
    while (t < at) {
      world.draw(1 / 60, me, s.players, inp, true, false);
      t += 1 / 60;
    }
    out.push(world.renderer.domElement.toDataURL('image/jpeg', 0.9));
  }
  return out;
};
// Raw weapon geometry for tools/soldier: baked into the third-person model.
window.exportGun = (id) => {
  world ??= new World(document.getElementById('world'), 'high');
  world.weaponScene || world.build('harbor');
  world.buildWeapon(id, '0000000');
  const { root, magazine, hand, sight } = world.gear,
    skip = new Set([hand, root.userData.right, ...world.gear.shells, world.gear.flash]),
    out = [];
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const walk = (o, part) => {
    if (skip.has(o)) return;
    if (o === magazine) part = 'mag';
    const g = o.isMesh && o.geometry;
    if (g && g.attributes.finish) {
      const m = inverse.clone().multiply(o.matrixWorld),
        p = g.attributes.position.clone().applyMatrix4(m);
      out.push({ part, p: [...p.array].map((x) => +x.toFixed(5)), c: [...g.attributes.color.array].map((x) => +x.toFixed(4)), f: [...g.attributes.finish.array].map((x) => +x.toFixed(2)), i: [...g.index.array] });
    }
    for (const c of o.children) walk(c, part);
  };
  walk(root, 'gun');
  return out;
};
// Movement strips: walk, sprint, crouch, slide, jump, reload, death.
window.reel = async (kind, times) => {
  await window.shoot('street');
  const m = createMatch('crossing', 'offline', 0, 'district'),
    a = addPlayer(m, 'me', 'Me');
  Object.assign(a, { x: 0, z: 31, protect: 0 });
  const b = addPlayer(m, 'p', 'P', 'VELA', false, 1);
  Object.assign(b, { x: kind.startsWith('death') ? 0.4 : 0, z: kind.startsWith('death') ? 28.4 : 27.7, yaw: Math.PI / 2 + (kind.startsWith('death') ? 0.5 : 0), protect: 0 });
  world.weaponRig.visible = false;
  const s = snapshot(m),
    me = s.players[0],
    p = s.players[1],
    inp = { x: 0, z: 0, yaw: 0, pitch: kind.startsWith('death') ? -0.42 : -0.18, aim: false, fire: false },
    out = [];
  let t = 0;
  const speed = { walk: 2.6, sprint: 6.2, crouch: 1.6, slide: 6, strafe: 3, back: 2.6 }[kind] || 0;
  if (kind === 'sprint') p.sprint = true;
  if (kind === 'crouch') p.crouch = true;
  for (const at of times) {
    while (t < at) {
      const dt = 1 / 30;
      if (kind === 'strafe') p.vz = speed;
      else p.vx = kind === 'back' ? speed : -speed;
      p.grounded = true;
      if (kind === 'slide') p.slide = 0.5;
      if (kind === 'jump') {
        const h = t % 1;
        p.y = Math.max(0, 4.6 * h - 6 * h * h);
        p.vy = 4.6 - 12 * h;
        p.grounded = p.y <= 0;
      }
      if (kind === 'reload') p.reloading = Math.max(0, 2.1 - t);
      if (kind.startsWith('death') && t > 0.15) p.hp = 0;
      if (kind === 'deathrun' && t < 0.15) p.vx = -5;
      if (kind === 'hurt' && t > 0.2 && t < 0.24) p.hp = 60;
      world.weaponRig.visible = false;
      world.draw(dt, me, s.players, inp, true, false);
      t += dt;
    }
    out.push(world.renderer.domElement.toDataURL('image/jpeg', 0.9));
  }
  return out;
};
window.ready = true;
