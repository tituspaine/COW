// Renders the real world from fixed cameras, without a match. Used only by
// tools/shots.mjs. It is never part of the published build.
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
  squad: V('crossing', 0, 31, 0, 0, { squad: true }),
};
let world;
window.shoot = async (name, quality = 'high') => {
  const v = views[name];
  world ??= new World(document.getElementById('world'), quality);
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
  world.motion && (world.motion.draw = 0);
  for (let i = 0; i < 26; i++) world.draw(0.05, me, s.players, inp, true, false);
  const r = world.renderer;
  r.info.autoReset = false;
  r.info.reset();
  world.draw(0.016, me, s.players, inp, true, false);
  const { calls, triangles } = r.info.render;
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
window.ready = true;
