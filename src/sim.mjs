import { solids } from './parked.mjs';
import { cleanBuilds, stats } from './armory.mjs';
import { cleanGear, readGear } from './gear.mjs';
import { kickRecoil, restRecoil, settleRecoil } from './recoil.mjs';
import { traceBody } from './hitbox.mjs';
import {
  AID,
  CITY,
  BUILDINGS,
  LEVEL,
  BREAKABLES,
  basementAt,
  nearBuilding,
  moveIndoors,
  interiorRay,
} from './interiors.mjs';
export const VERSION = '0.11.1';
// The world advances 60 times a second. Inputs and snapshots travel at 30.
export const RATE = 60,
  TICK = 1 / RATE,
  NET = 1 / 30,
  LIMIT = 41,
  RADIUS = 0.39,
  ROUND = 240;
export const ticks = (seconds) => Math.round(seconds * RATE);
// Longest view of the past a shot may be judged against.
export const MAX_REWIND = 0.2;
export const WEAPONS = {
  VELA: {
    name: 'VELA / R4',
    damage: 29,
    delay: 0.125,
    mag: 30,
    reload: 2.05,
    range: 78,
    spread: 0.022,
    falloff: 28,
    fov: 23,
  },
  ARK: {
    name: 'ARK / C9',
    damage: 23,
    delay: 0.09,
    mag: 36,
    reload: 1.65,
    range: 55,
    spread: 0.029,
    falloff: 16,
    fov: 16,
  },
  TERN: {
    name: 'TERN / M7',
    damage: 54,
    delay: 0.31,
    mag: 12,
    reload: 2.35,
    range: 95,
    spread: 0.014,
    falloff: 44,
    fov: 39,
    head: 1.95,
  },
  WASP: {
    name: 'WASP / P9',
    damage: 19,
    delay: 0.067,
    mag: 32,
    reload: 1.55,
    range: 44,
    spread: 0.033,
    falloff: 11,
    fov: 14,
  },
  MAKO: {
    name: 'MAKO / S12',
    damage: 14,
    delay: 0.43,
    mag: 8,
    reload: 2.25,
    range: 24,
    spread: 0.03,
    falloff: 7,
    fov: 11,
    head: 1.25,
    pellets: 8,
    cone: 0.062,
  },
  HERON: {
    name: 'HERON / X1',
    damage: 103,
    delay: 1.15,
    mag: 5,
    reload: 2.9,
    range: 145,
    spread: 0.075,
    falloff: 95,
    fov: 47,
    head: 1.95,
  },
};
// Existing loadout menus enumerate the primary weapons. Only a swap
// can equip the fixed service pistol, even if a client spoofs its join kit.
Object.defineProperty(WEAPONS, 'ROOK', {
  value: Object.freeze({
    name: 'ROOK / P12',
    damage: 26,
    delay: 0.205,
    mag: 12,
    reload: 1.34,
    range: 47,
    spread: 0.026,
    falloff: 14,
    fov: 11,
  }),
});
export const primaries = Object.keys(WEAPONS);
const equipmentAllowed = (m) => m.rule !== 'arsenal' && m.rule !== 'precision';
const SIDEARM_BUILD = '0000000';
const ACTIONS = ['slide', 'swap', 'melee', 'throw', 'frag'];
// All visual and simulation geometry uses the same [x,z,width,depth,height,kind] footprints.
// Opposite approaches are rotated 180 degrees. A covered exit and a longer outer
// lane on each side make it possible to leave spawn even under pressure.
export const CROSSING = [
  { x: -29, z: 0, radius: 5, name: 'Backup power', weight: 1 },
  { x: 0, z: 0, radius: 5, name: 'Ticket hall', weight: 1.5 },
  { x: 31, z: 0, radius: 5, name: 'Ferry boarding', weight: 2 },
];
export const DISTRICT = [
  { x: 0, z: 0, radius: 6, name: 'Ticket hall', weight: 1 },
  { x: -23, z: -52, radius: 6, name: 'North market', weight: 1.25 },
  { x: -62, z: 0, radius: 6, name: 'Freight exchange', weight: 1.5 },
  { x: -23, z: 52, radius: 6, name: 'South square', weight: 1.75 },
  { x: 19, z: 39, radius: 6, name: 'Customs yard', weight: 2 },
  { x: 31, z: 0, radius: 6, name: 'Ferry boarding', weight: 2.5 },
];
const stages = (rule) => (rule === 'district' ? DISTRICT : CROSSING);
const stageTime = (rule) => (rule === 'district' ? 80 : 100);
export const SABOTAGE_SITES = [
  { name: 'A', x: -19, z: 0, radius: 3.5 },
  { name: 'B', x: 19, z: 0, radius: 3.5 },
];
const SEARCH_TIME = 90,
  FUSE = 35,
  PLANT_TIME = 3,
  DEFUSE_TIME = 4;
const cityCampaign = (rule) => rule === 'crossing' || rule === 'district';
const roundTime = (name, rule) =>
  rule === 'range'
    ? 3600
    : rule === 'sabotage'
    ? SEARCH_TIME
    : rule === 'frontline'
      ? 300
      : name === 'crossing'
        ? stages(rule).length * stageTime(rule)
        : ROUND;
const STANDARD_BOUNDS = Object.freeze({ minX: -LIMIT, maxX: LIMIT, minZ: -LIMIT, maxZ: LIMIT });
const SHUTTER_HP = 145;
export const MAPS = {
  crossing: {
    name: 'Last Crossing',
    bounds: CITY,
    description: 'Storm-struck ferry terminal',
    theme: 'rain',
    blocks: [
      // Hall. The two side shutters can be breached for the rest of a round.
      [-10, 0, 0.45, 5, 3.5, 'shutter', 0],
      [10, 0, 0.45, 5, 3.5, 'shutter', 1],
      ...[-1, 1].flatMap((side) => [
        [-10, side * 5.75, 0.55, 6.5, 4.4, 'wall'],
        [10, side * 5.75, 0.55, 6.5, 4.4, 'wall'],
        [-6.5, side * 9, 7, 0.55, 4.4, 'wall'],
        [6.5, side * 9, 7, 0.55, 4.4, 'wall'],
        [-5, side * 4.5, 4, 1.2, 1.14, 'barrier'],
        [5, side * 4.5, 4, 1.2, 1.14, 'barrier'],
        // Back-of-house buildings, ferry service equipment and loading lanes.
        [36, side * 17, 3.6, 8, 2.9, 'container'],
        [-26, side * 9, 5, 2.2, 1.15, 'barrier'],
        [28, side * 9, 5, 2.2, 1.15, 'barrier'],
        [-21, side * 4, 3.2, 3.2, 2.2, 'crate'],
        [22, side * 4, 3.2, 3.2, 2.2, 'crate'],
        [-6, side * 17, 3, 8, 2.9, 'container'],
        [6, side * 17, 3, 8, 2.9, 'container'],
        [-28, side * 25, 7, 3, 2.9, 'container'],
        [27, side * 25, 7, 3, 2.9, 'container'],
        [-10, side * 27, 7, 1.4, 2.2, 'wall'],
        [10, side * 27, 7, 1.4, 2.2, 'wall'],
        [0, side * 23, 3, 2, 1.15, 'barrier'],
        // Freight tracks, cross streets and service roads. Approaches
        // to each stair, shop entrance and loading door stay unobstructed.
        [-78, side * 28, 3, 6, 2.9, 'container'],
        [-67, side * 28, 5, 1.25, 1.2, 'barrier'],
        [-60, side * 7, 4, 1.3, 1.1, 'barrier'],
        [-47, side * 4, 2.8, 3, 2.1, 'crate'],
        [-47, side * 26, 3, 7, 2.9, 'container'],
        [-39, side * 39, 6, 1.5, 2.4, 'wall'],
        [-43, side * 56, 3, 7, 2.9, 'container'],
        [-66, side * 57, 6, 3, 2.9, 'container'],
        [-53, side * 63, 3, 3, 2, 'crate'],
        [-24, side * 44, 4, 1.3, 1.1, 'barrier'],
        [-22, side * 60, 4, 1.3, 1.1, 'barrier'],
        [-4, side * 42, 7, 3, 2.9, 'container'],
        [-1, side * 61, 1.4, 6, 2.2, 'wall'],
        [9, side * 39, 3, 3, 2, 'crate'],
        [26, side * 39, 1.2, 5, 1.2, 'barrier'],
        [19, side * 55, 3, 6, 2.9, 'container'],
        [30, side * 65, 7, 1.4, 2.2, 'wall'],
      ]),
      ...BUILDINGS.map((b) => [b.x, b.z, b.w, b.d, b.h, 'warehouse']),
    ],
  },
  harbor: {
    name: 'Harbor Nine',
    description: 'Rain-washed freight terminal',
    theme: 'rain',
    blocks: [
      [-17, -17, 12, 9, 4.6, 'warehouse'],
      [17, 17, 12, 9, 4.6, 'warehouse'],
      [-21, 15, 9, 17, 5, 'warehouse'],
      [21, -15, 9, 17, 5, 'warehouse'],
      [-8, -6, 3.5, 15, 3.1, 'container'],
      [8, 6, 3.5, 15, 3.1, 'container'],
      [4, -16, 13, 3.5, 3.2, 'container'],
      [-4, 16, 13, 3.5, 3.2, 'container'],
      [-27, -2, 7, 3.3, 2.8, 'container'],
      [27, 2, 7, 3.3, 2.8, 'container'],
      [-13, 3, 3, 3, 1.2, 'crate'],
      [13, -3, 3, 3, 1.2, 'crate'],
      [-4, 3, 3, 3, 1.1, 'barrier'],
      [4, -3, 3, 3, 1.1, 'barrier'],
      [-6, -27, 11, 1.1, 2.3, 'wall'],
      [6, 27, 11, 1.1, 2.3, 'wall'],
      [-30, -25, 5, 10, 3.5, 'container'],
      [30, 25, 5, 10, 3.5, 'container'],
      [-34, 11, 3, 4, 1.6, 'crate'],
      [34, -11, 3, 4, 1.6, 'crate'],
      [-15, 28, 6, 1.5, 1.15, 'barrier'],
      [15, -28, 6, 1.5, 1.15, 'barrier'],
      [-32, -10, 4, 2, 1.1, 'barrier'],
      [32, 10, 4, 2, 1.1, 'barrier'],
      [-3, -10, 2.4, 2.4, 1.3, 'crate'],
      [3, 10, 2.4, 2.4, 1.3, 'crate'],
    ],
  },
  meridian: {
    name: 'White Meridian',
    description: 'Mountain communications depot',
    theme: 'snow',
    blocks: [
      [-17, -17, 15, 10, 5.6, 'warehouse'],
      [17, 17, 15, 10, 5.6, 'warehouse'],
      [-25, 9, 9, 15, 4.8, 'warehouse'],
      [25, -9, 9, 15, 4.8, 'warehouse'],
      [-13, 2, 3, 14, 3.2, 'wall'],
      [13, -2, 3, 14, 3.2, 'wall'],
      [-4, -19, 3.5, 11, 2.8, 'container'],
      [4, 19, 3.5, 11, 2.8, 'container'],
      [-32, -8, 10, 4, 2.8, 'container'],
      [32, 8, 10, 4, 2.8, 'container'],
      [-19, 24, 10, 4, 3, 'container'],
      [19, -24, 10, 4, 3, 'container'],
      [-3.7, -3.8, 5, 1.4, 1.12, 'barrier'],
      [3.7, 3.8, 5, 1.4, 1.12, 'barrier'],
      [-7.5, 6, 3, 3, 2.4, 'crate'],
      [7.5, -6, 3, 3, 2.4, 'crate'],
      [-2, 10, 7, 1.2, 1.25, 'barrier'],
      [2, -10, 7, 1.2, 1.25, 'barrier'],
      [-9.5, 24, 1.4, 9, 2.8, 'wall'],
      [9.5, -24, 1.4, 9, 2.8, 'wall'],
      [-32, 23, 4, 3, 1.25, 'crate'],
      [32, -23, 4, 3, 1.25, 'crate'],
      [-17, -3, 2.6, 3, 1.2, 'crate'],
      [17, 3, 2.6, 3, 1.2, 'crate'],
      [-4, -29, 15, 1.1, 2, 'wall'],
      [4, 29, 15, 1.1, 2, 'wall'],
      [-32, -21, 2, 9, 2.8, 'wall'],
      [32, 21, 2, 9, 2.8, 'wall'],
    ],
  },
};
for (const name of Object.keys(MAPS)) MAPS[name].blocks.push(...solids(name));
// Collision, projectile tests, navigation and local prediction share one immutable
// geometry per shutter mask. Match state contains hit points, never shared edits.
const crossingMaps = Array.from({ length: 4 }, (_, mask) =>
  mask === 0
    ? MAPS.crossing
    : {
        ...MAPS.crossing,
        blocks: MAPS.crossing.blocks.filter((b) => b[5] !== 'shutter' || !(mask & (1 << b[6]))),
      },
);
// Keep static visibility graphs separate from each match's breakable surfaces.
const streets = crossingMaps.map((map) => ({
  bounds: CITY,
  blocks: map.blocks.filter((b) => b[5] !== 'warehouse'),
}));
export function matchMap(name, zone) {
  if (name !== 'crossing') return MAPS[name];
  const hp = zone?.shutters;
  const index = Number(hp?.[0] === 0) + 2 * Number(hp?.[1] === 0);
  return { ...crossingMaps[index], street: streets[index], broken: zone?.broken || [] };
}
const PATROL = [
  { name: 'Center', x: 0 },
  { name: 'West', x: -20 },
  { name: 'East', x: 20 },
];
function firstZone(crossing, rule, leg = 1) {
  if (!crossing && rule === 'patrol')
    return { ...PATROL[0], z: 0, radius: 5.5, phase: 0, remaining: 40, owner: -1, contested: false };
  const neutral = { owner: -1, contested: false };
  const zone = crossing
    ? {
        ...neutral,
        ...stages(rule)[0],
        phase: 0,
        remaining: stageTime(rule),
        held: [0, 0],
        shutters: [SHUTTER_HP, SHUTTER_HP],
        wins: [],
        broken: [],
        powerOff: 0,
        aidMask: 0,
      }
    : neutral;
  if (rule === 'sabotage')
    Object.assign(zone, {
      sites: SABOTAGE_SITES.map((s) => ({ ...s })),
      leg,
      attack: (leg - 1) % 2,
      planted: -1,
      site: -1,
      actor: null,
      progress: 0,
      alive: [0, 0],
      pause: 0,
      winner: -1,
      reason: '',
    });
  return zone;
}
export const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
export const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const finite = (x, d = 0) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const eye = (p) => 1.63 + (p.y || 0) - (p.crouch ? 0.38 : 0);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const bearing = (a, b) => Math.atan2(a.x - b.x, a.z - b.z);
const validKey = (obj, key) => typeof key === 'string' && Object.hasOwn(obj, key);
export function sanitizeInput(v = {}) {
  if (!v || typeof v !== 'object') v = {};
  const x = clamp(finite(v.x), -1, 1),
    z = clamp(finite(v.z), -1, 1),
    l = Math.max(1, Math.hypot(x, z));
  return {
    x: x / l,
    z: z / l,
    yaw: angle(finite(v.yaw)),
    pitch: clamp(finite(v.pitch), -1.15, 1.15),
    fire: v.fire === true,
    fireTap: v.fireTap === true,
    aim: v.aim === true,
    sprint: v.sprint === true,
    crouch: v.crouch === true,
    jump: v.jump === true,
    slide: v.slide === true,
    swap: v.swap === true,
    melee: v.melee === true,
    throw: v.throw === true,
    frag: v.frag === true,
    reload: v.reload === true,
    seq: Math.floor(clamp(finite(v.seq), 0, 1e9)),
    ...(v.view > 0 ? { view: clamp(finite(v.view), 0, 1e9) } : {}),
  };
}
// Immutable 8 m bins include the one metre clearance used by spawn and
// navigation tests. Movement looks up a few nearby shapes, even in a full city.
const obstacleBins = new WeakMap();
const sector = (n) => Math.floor(n / 8);
const emptyBin = [];
for (const map of [...crossingMaps, ...streets]) {
  const cells = new Map();
  for (const block of map.blocks) {
    const [x, z, w, d] = block;
    for (let i = sector(x - w * 0.5 - 1); i <= sector(x + w * 0.5 + 1); i++) {
      for (let j = sector(z - d * 0.5 - 1); j <= sector(z + d * 0.5 + 1); j++) {
        const k = i * 64 + j;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(block);
      }
    }
  }
  obstacleBins.set(map.blocks, cells);
}
function obstacles(map, x, z) {
  const bins = obstacleBins.get(map.blocks);
  return bins ? bins.get(sector(x) * 64 + sector(z)) || emptyBin : map.blocks;
}
export function blocked(x, z, map, r = RADIUS) {
  const edges = map.bounds || STANDARD_BOUNDS;
  if (x < edges.minX + r || x > edges.maxX - r || z < edges.minZ + r || z > edges.maxZ - r) return true;
  for (const b of r <= 1 ? obstacles(map, x, z) : map.blocks)
    if (Math.abs(x - b[0]) < b[2] * 0.5 + r - 1e-7 && Math.abs(z - b[1]) < b[3] * 0.5 + r - 1e-7) return true;
  return false;
}
// Clip motion to the actual contact plane on a blocked axis. Dropping a whole
// input step would leave the server farther from the wall than a 120 Hz client.
function clipAxis(x, z, delta, map, axis) {
  const origin = axis ? z : x,
    other = axis ? x : z,
    sign = Math.sign(delta);
  const edges = map.bounds || STANDARD_BOUNDS;
  let end = clamp(
    origin + delta,
    (axis ? edges.minZ : edges.minX) + RADIUS,
    (axis ? edges.maxZ : edges.maxX) - RADIUS,
  );
  for (const b of map.blocks) {
    if (Math.abs(other - b[1 - axis]) >= b[3 - axis] * 0.5 + RADIUS - 1e-7) continue;
    const plane = b[axis] - sign * (b[2 + axis] * 0.5 + RADIUS);
    if (sign * (plane - origin) >= -1e-7 && sign * (end - plane) > 0) end = plane;
  }
  return end;
}
// Only a sliding player or a bouncing canister needs ground response.
// Walking, ADS and thumb sensitivity do not change at a material boundary.
const PAVING = { drag: 1.26, skim: 0.54, bounce: 0.31 };
const RAIN = { drag: 0.97, skim: 0.61, bounce: 0.34 };
const SNOW = { drag: 1.76, skim: 0.24, bounce: 0.13 };
const GRAVEL = { drag: 1.94, skim: 0.35, bounce: 0.21 };
function footing(map, p) {
  if (map.theme === 'snow') return SNOW;
  if (map.theme !== 'rain') return PAVING;
  if (!map.street) return RAIN;
  if (Math.abs(p.x) < 10.4 && Math.abs(p.z) < 9.5) return PAVING;
  const b = nearBuilding(p.x, p.z);
  if (b && Math.abs(p.x - b.x) < b.w / 2 && Math.abs(p.z - b.z) < b.d / 2 && p.y < b.h) return PAVING;
  return p.x < -52 && p.y < 0.1 ? GRAVEL : RAIN;
}
// Exact integral of the velocity response with constant controls over a frame.
// The 20 Hz authority and a 60/120 Hz local preview cover the same distance.
export function move(p, input, map, dt) {
  dt = clamp(finite(dt), 0, 0.15);
  let vx = p.vx || 0,
    vz = p.vz || 0;
  p.y = p.y || 0;
  p.vy = p.vy || 0;
  const localMap = map === MAPS.crossing ? matchMap('crossing') : map;
  p.grounded = (p.grounded ?? (!p.y && !p.vy)) && !p.vy;
  p.landSpeed = 0;
  p.slideLock = Math.max(0, (p.slideLock || 0) - dt);
  p.slide = Math.max(0, (p.slide || 0) - dt);
  if (p.slide < 1e-7) p.slide = 0;
  // Slide is a momentary input. Keep the legacy sprint + low gesture
  // available to old clients that only send a latched crouch flag.
  if (!p.crouch && !p.slideLock && p.grounded) {
    const pace = Math.hypot(vx, vz);
    if (input.slide && pace >= 3.5 && (p.sprint || input.z > 0.34)) {
      p.slide = 0.82;
      p.slideLock = 1.45;
    } else if (input.crouch && p.sprint && pace > 5) {
      p.slide = 0.55;
      p.slideLock = 1.35;
    }
  }
  if (input.jump && !p.jumpHeld && p.grounded) {
    p.vy = 4.25;
    p.grounded = false;
    p.slide = 0;
  }
  p.jumpHeld = input.jump;
  p.crouch = (input.crouch && p.grounded) || p.slide > 0;
  p.aim = input.aim;
  p.sprint = !!(
    input.sprint &&
    input.z > 0.34 &&
    !input.aim &&
    !p.crouch &&
    !input.fire &&
    !input.reload &&
    !p.reloading
  );
  const speed =
    (p.crouch ? 2.45 : p.aim ? 2.95 : p.sprint ? 6.65 : 4.55) *
    (p.build ? stats(WEAPONS[p.weapon], p.build).mobility : 1);
  const sin = Math.sin(input.yaw),
    cos = Math.cos(input.yaw);
  // Partial steering adds a small drift toward the thumb. Looking around
  // cannot snap the avatar around a corner or reset its original momentum.
  const drive = p.slide ? 1.58 : speed;
  const ex = (input.x * cos - input.z * sin) * drive,
    ez = (-input.x * sin - input.z * cos) * drive;
  const k = p.slide ? footing(localMap, p).drag : !p.grounded ? 5 : ex || ez ? 19 : 28;
  const factor = (1 - Math.exp(-k * dt)) / k;
  const dx = ex * dt + (vx - ex) * factor,
    dz = ez * dt + (vz - ez) * factor;
  vx += (ex - vx) * k * factor;
  vz += (ez - vz) * k * factor;
  const building = localMap.street && (!p.bot || p.mind?.raid) && nearBuilding(p.x, p.z);
  if (building) {
    const [stopX, stopZ] = moveIndoors(p, dx, dz, dt, building, localMap, (x, z) =>
      blocked(x, z, localMap.street),
    );
    if (stopX) vx = 0;
    if (stopZ) vz = 0;
  } else {
    if (!blocked(p.x + dx, p.z, map)) p.x += dx;
    else {
      p.x = clipAxis(p.x, p.z, dx, map, 0);
      vx = 0;
    }
    if (!blocked(p.x, p.z + dz, map)) p.z += dz;
    else {
      p.z = clipAxis(p.x, p.z, dz, map, 1);
      vz = 0;
    }
  }
  if (p.slide && Math.hypot(vx, vz) < 0.65) {
    p.slide = 0;
    p.crouch = !!input.crouch && p.grounded;
  }
  p.vx = Math.abs(vx) > 0.001 ? vx : 0;
  p.vz = Math.abs(vz) > 0.001 ? vz : 0;
  p.yaw = input.yaw;
  p.pitch = input.pitch;
  if (!building && (p.y > 0 || p.vy > 0)) {
    p.grounded = false;
    p.y += p.vy * dt - 5.85 * dt * dt;
    p.vy -= 11.7 * dt;
    if (p.y <= 0) {
      p.landSpeed = -p.vy;
      p.grounded = true;
      p.y = 0;
      p.vy = 0;
    }
  }
}
// Slab intersection. A finite height is important: a window over a waist-high
// barrier must be visible to a standing operator, but a shot into its face stops.
function rayBox(x, z, dx, dz, b, r = 0, y = 0, slope = 0) {
  const ox = b[0] - x,
    oz = b[1] - z,
    w = b[2] * 0.5 + r,
    d = b[3] * 0.5 + r;
  let near = 0,
    far = Infinity;
  if (Math.abs(dx) < 1e-8) {
    if (Math.abs(ox) > w) return Infinity;
  } else {
    let a = (ox - w) / dx,
      c = (ox + w) / dx;
    near = Math.max(near, Math.min(a, c));
    far = Math.max(a, c);
  }
  if (Math.abs(dz) < 1e-8) {
    if (Math.abs(oz) > d) return Infinity;
  } else {
    let a = (oz - d) / dz,
      c = (oz + d) / dz;
    near = Math.max(near, Math.min(a, c));
    far = Math.min(far, Math.max(a, c));
  }
  if (far < near) return Infinity;
  if (y + slope * near > b[4]) {
    if (slope >= 0) return Infinity;
    near = (b[4] - y) / slope;
    if (near > far) return Infinity;
  }
  return near;
}
export function wallDistance(x, z, dx, dz, map) {
  let n = 95;
  for (const b of map.blocks) n = Math.min(n, rayBox(x, z, dx, dz, b));
  return n;
}
function boundary(x, z, dx, dz, edges = STANDARD_BOUNDS) {
  return Math.min(
    dx === 0 ? Infinity : ((dx > 0 ? edges.maxX + 0.75 : edges.minX - 0.75) - x) / dx,
    dz === 0 ? Infinity : ((dz > 0 ? edges.maxZ + 0.75 : edges.minZ - 0.75) - z) / dz,
  );
}
export function sightDistance(x, y, z, dx, slope, dz, map, max = 100, contact = null, seeGlass = false) {
  const edge = boundary(x, z, dx, dz, map.bounds);
  if (map === MAPS.crossing) map = matchMap('crossing');
  let ground = slope < 0 && y >= 0 ? -y / slope : Infinity;
  if (map.street && ground < max && basementAt(x + ground * dx, z + ground * dz)) ground = Infinity;
  let n = Math.min(max, ground, y + slope * edge <= 2.5 ? edge : Infinity);
  const ex = dx * n * 0.5,
    ez = dz * n * 0.5,
    cx = x + ex,
    cz = z + ez,
    rx = Math.abs(ex),
    rz = Math.abs(ez);
  for (const b of (map.street || map).blocks) {
    if (Math.abs(cx - b[0]) > rx + b[2] * 0.5 || Math.abs(cz - b[1]) > rz + b[3] * 0.5) continue;
    const t = rayBox(x, z, dx, dz, b, 0, y, slope);
    if (t < n) {
      n = t;
      if (contact) contact.block = b;
    }
  }
  return map.street ? interiorRay(x, y, z, dx, slope, dz, map, n, contact, seeGlass) : n;
}
// Compare the shared obstruction volume against the whole 3D sight line.
// This does not change geometry queries for collision, sound or projectiles.
export function lineOfSight(a, b, map, smokes) {
  if (smokes?.length) {
    const x = b.x - a.x,
      z = b.z - a.z,
      y = eye(b) - 0.12 - eye(a),
      len2 = x * x + y * y + z * z;
    for (const c of smokes) {
      if (c.radius < 0.4 || c.ttl <= 0) continue;
      const dx = c.x - a.x,
        dy = c.y - eye(a),
        dz = c.z - a.z;
      const u = clamp((dx * x + dy * y + dz * z) / len2, 0, 1);
      if ((dx - x * u) ** 2 + (dy - y * u) ** 2 + (dz - z * u) ** 2 < c.radius * c.radius) return false;
    }
  }
  const d = dist(a, b),
    h = eye(a);
  return (
    d > 0.001 &&
    sightDistance(
      a.x,
      h,
      a.z,
      (b.x - a.x) / d,
      (eye(b) - 0.12 - h) / d,
      (b.z - a.z) / d,
      map,
      d,
      null,
      true,
    ) >=
      d - 0.001
  );
}
const SPAWNS = [
  [-24, 32],
  [-13, 34],
  [-2, 34],
  [13, 33],
  [24, 32],
  [-32, 36],
  [33, 37],
];
const DIFFICULTY = { rookie: [9, 22], regular: [39, 58], veteran: [69, 86] };
const ARCHETYPES = [
  { name: 'Assault', weapon: 'VELA', distance: 9, strafe: 0.59, burst: 1.04 },
  { name: 'Scout', weapon: 'ARK', distance: 6, strafe: 0.82, burst: 0.92 },
  { name: 'Anchor', weapon: 'TERN', distance: 21, strafe: 0.24, burst: 0.87 },
  { name: 'Support', weapon: 'VELA', distance: 15, strafe: 0.42, burst: 1.23 },
  { name: 'Raider', weapon: 'WASP', distance: 5, strafe: 0.86, burst: 1.1 },
  { name: 'Breacher', weapon: 'MAKO', distance: 4, strafe: 0.55, burst: 0.8 },
];
// Distribute ability across a bounded range with a staggered sequence. A
// roster change never rerolls the skill or temperament of an existing bot.
function botProfile(m) {
  const index = m.aiSerial++,
    role = ARCHETYPES[index % ARCHETYPES.length];
  const [low, high] = DIFFICULTY[m.difficulty];
  const skill = Math.round(low + (high - low) * ((m.aiSeed + index * 0.61803398875) % 1));
  const rank = skill / 100;
  return {
    ...role,
    skill,
    reaction: 1.01 - 0.8 * rank,
    scatter: 1.97 - 1.59 * rank,
    damage: 0.29 + 0.64 * rank,
    turn: 2.48 + rank * 1.78,
    interval: 0.214 - 0.106 * rank,
    range: 27 + 16 * rank,
  };
}
function botGrace(m, p) {
  return !p.bot && p.lastShot < p.joinedAt && m.tick < p.safeUntil;
}
export function createMatch(
  mapName = 'harbor',
  mode = 'team',
  bots = 4,
  rule = 'engagement',
  difficulty = 'regular',
) {
  const district = mapName === 'crossing' && rule === 'district';
  return {
    matchId: crypto.randomUUID(),
    mapName: validKey(MAPS, mapName) ? mapName : 'harbor',
    drops: [],
    dropSerial: 0,
    projectiles: [],
    smokes: [],
    mines: [],
    fires: [],
    itemSerial: 0,
    damageToFixtures: new Map(),
    aidTimers: new Map(),
    mode: district && mode === 'solo' ? 'offline' : mode,
    aiSeed: Math.random(),
    aiSerial: 0,
    locked: false,
    rule:
      rule === 'range'
        ? 'range'
        : rule === 'sabotage' || rule === 'frontline'
        ? rule
        : mapName === 'crossing'
          ? district
            ? 'district'
            : 'crossing'
          : ['control', 'arsenal', 'confirmed', 'patrol', 'precision'].includes(rule)
            ? rule
            : 'engagement',
    difficulty: validKey(DIFFICULTY, difficulty) ? difficulty : 'regular',
    zone: firstZone(mapName === 'crossing', rule),
    botCount: district ? clamp(Math.floor(finite(bots)), 11, 23) : clamp(Math.floor(finite(bots)), 0, 9),
    players: new Map(),
    time: roundTime(mapName, rule),
    score: [0, 0],
    events: [],
    round: 1,
    tick: 0,
    finished: 0,
    botSerial: 0,
    points: [0, 0],
  };
}
function teams(m, bots = true) {
  const counts = [0, 0];
  for (const q of m.players.values()) if (bots || !q.bot) counts[q.team]++;
  return counts;
}
function botGear(m) {
  const n = m.aiSerial % 5;
  return ['frag.smoke.hands', 'frag.flash.flak', 'fire.smoke.medic', 'mine.flash.hands', 'frag.smoke.belt'][n];
}
export function addPlayer(m, id, name, weapon = 'VELA', bot = false, preferredTeam, builds = {}, gear = '') {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(id) || m.players.has(id))
    throw new Error('Invalid player ID');
  const counts = teams(m, bot);
  const team =
    m.mode === 'solo'
      ? +bot
      : preferredTeam === 0 || preferredTeam === 1
        ? preferredTeam
        : +(counts[0] > counts[1]);
  const p = {
    id,
    name: String(name).slice(0, 18),
    team,
    weapon:
      m.rule === 'precision'
        ? 'TERN'
        : m.rule !== 'arsenal' && weapon !== 'ROOK' && validKey(WEAPONS, weapon)
          ? weapon
          : 'VELA',
    bot,
    kills: 0,
    humanKills: 0,
    builds: cleanBuilds(builds),
    gear: gear ? cleanGear(gear) : bot ? botGear(m) : 'frag.smoke.none',
    deaths: 0,
    confirms: 0,
    denies: 0,
    voice: false,
    profile: bot ? botProfile(m) : null,
    joinedAt: m.tick,
    safeUntil: m.tick + (ticks(m.difficulty === 'rookie' ? 10 : m.mode === 'team' ? 6 : 0)),
    seq: 0,
    lastInput: 0,
    ai: Math.random(),
    life: 0,
    role: bot ? counts[team] % 3 : 0,
  };
  m.players.set(id, p);
  respawn(m, p);
  // A newcomer may take over an active bot seat below. Empty or eliminated
  // seats joining after the opening window wait for the next life.
  if (m.rule === 'sabotage' && m.locked) {
    p.hp = 0;
    p.protect = 0;
    p.reserve = true;
  }
  return p;
}
// Spawn lines move with the active frontline. Market rounds reverse
// the axis, avoiding an edge spawn with no matching route for the other side.
const spawnLines = new Map();
function districtSpawns(zone, side, map) {
  const key = zone.phase * 2 + (side > 0 ? 1 : 0);
  if (spawnLines.has(key)) return spawnLines.get(key);
  const across = zone.phase === 1 || zone.phase === 3;
  const slots = [];
  for (const depth of [26, 32, 22, 37])
    for (let lateral = -18; lateral <= 18; lateral += 4) {
      const x = zone.x + (across ? depth * side : lateral),
        z = zone.z + (across ? lateral : depth * side);
      if (!blocked(x, z, map, 1)) slots.push([x, z]);
    }
  spawnLines.set(key, slots);
  return slots;
}
function respawn(m, p) {
  if (p.weapon === 'ROOK') p.weapon = p.primary;
  p.primary = p.weapon;
  p.build = p.builds[p.weapon];
  const map = matchMap(m.mapName, m.zone),
    side = p.team ? -1 : 1;
  let best = -Infinity,
    x = 0,
    z = 36 * side;
  const district = m.rule === 'district';
  const fixed = m.rule === 'frontline' || m.rule === 'sabotage';
  const line = fixed
    ? [
        [-24, 35],
        [-14, 35],
        [-5, 35],
        [5, 35],
        [14, 35],
        [24, 35],
      ]
    : SPAWNS;
  for (const s of district ? districtSpawns(m.zone, side, map) : line) {
    const pos = district
      ? { x: s[0], z: s[1] }
      : { x: m.mapName === 'crossing' ? s[0] : s[0] * side, z: s[1] * side };
    if (blocked(pos.x, pos.z, map)) continue;
    let enemy = 65,
      ally = 9,
      threat = 0;
    for (const q of m.players.values()) {
      if (p.id === q.id || !(q.hp > 0)) continue;
      const d = dist(pos, q);
      if (q.team === p.team) ally = Math.min(ally, d);
      else {
        enemy = Math.min(enemy, d);
        if (d < 39 && lineOfSight(q, pos, map)) threat += 42 - d;
      }
    }
    const score =
      Math.min(enemy, 25) +
      ally * 1.6 -
      threat -
      (district
        ? Math.abs(dist(pos, m.zone) - 29) * 0.5
        : Math.abs(pos.x - (fixed ? 0 : m.zone.x || 0)) * (cityCampaign(m.rule) ? 0.36 : 0.14)) +
      Math.random() * 2;
    if (score > best) {
      best = score;
      x = pos.x;
      z = pos.z;
    }
  }
  const yaw = district
    ? Math.atan2(x - m.zone.x, z - m.zone.z)
    : Math.atan2(cityCampaign(m.rule) ? x - m.zone.x : x * 0.55, z);
  Object.assign(p, {
    x,
    z,
    yaw,
    pitch: 0,
    y: 0,
    vy: 0,
    vx: 0,
    vz: 0,
    slide: 0,
    slideLock: 0,
    stowedAmmo: equipmentAllowed(m) ? WEAPONS.ROOK.mag : 0,
    grenades: equipmentAllowed(m) ? 1 + (readGear(p.gear).perk === 'belt') : 0,
    frags: equipmentAllowed(m) ? 1 + (readGear(p.gear).perk === 'belt') : 0,
    blind: 0,
    melee: 0,
    throwing: 0,
    throwingKind: '',
    swapping: 0,
    windup: null,
    report: null,
    jumpHeld: false,
    grounded: true,
    landSpeed: 0,
    breakThrough: null,
    hp: 100,
    ammo: stats(WEAPONS[p.weapon], p.build).mag,
    cooldown: 0,
    reloading: 0,
    recoil: 0,
    firing: 0,
    dead: 0,
    protect: m.rule === 'frontline' ? 4 : 1.5,
    reserve: false,
    crouch: false,
    aim: false,
    sprint: false,
    input: sanitizeInput({ yaw }),
    lastInput: m.tick,
    regen: 0,
    life: p.life + 1,
    history: [],
    lastShot: -1000,
    intent: null,
    bufferedShot: null,
    shotSeq: 0,
    held: p.held || 0,
  });
  if (m.rule === 'range') {
    p.slot ??= m.rangeSlots = (m.rangeSlots ?? -1) + 1;
    if (!p.bot) p.slot = -1;
    const [x, z] = p.bot ? RANGE.targets[p.slot % RANGE.targets.length] : [RANGE.x, RANGE.z];
    Object.assign(p, { x, z, yaw: p.bot ? Math.PI : 0, protect: 0 });
  }
  restRecoil(p);
  if (p.bot)
    p.mind = {
      scan: 0,
      target: null,
      react: 0,
      remember: 0,
      burst: 0,
      rest: 0,
      stuck: 0,
      route: [],
      routeAt: 0,
      waypoint: null,
      search: 0,
      lane: (p.role + p.life) % 3,
      phase: Math.random() * 6.28,
    };
}
// Keep human squads balanced independently of the substitutes. Replace a bot
// on the joining player's team instead of removing whichever bot joined last.
export function syncBots(m) {
  const human = teams(m, false),
    total = teams(m),
    people = human[0] + human[1];
  const size = m.botCount
    ? Math.min(m.rule === 'district' ? 24 : 10, Math.max(people, m.botCount + 1, 2 * Math.max(...human)))
    : people;
  const target =
    m.mode === 'solo' ? [human[0], m.botCount] : [clamp(Math.ceil(size / 2), human[0], size - human[1]), 0];
  if (m.mode !== 'solo') target[1] = size - target[0];
  for (const q of m.players.values())
    if (q.bot && total[q.team] > target[q.team]) {
      if (m.rule === 'sabotage' && q.hp > 0) {
        const replacement = [...m.players.values()].find((p) => !p.bot && p.team === q.team && p.reserve);
        if (replacement) {
          Object.assign(replacement, {
            x: q.x,
            y: q.y,
            z: q.z,
            hp: q.hp,
            yaw: q.yaw,
            pitch: q.pitch,
            grounded: q.grounded,
            vy: q.vy,
            protect: Math.min(q.protect, 1),
            reserve: false,
            input: sanitizeInput({ yaw: q.yaw, pitch: q.pitch }),
          });
          if (m.zone.actor === q.id) m.zone.actor = replacement.id;
        }
      }
      m.players.delete(q.id);
      total[q.team]--;
    }
  const names = [
    'Kestrel',
    'Morrow',
    'Vale',
    'Rook',
    'Mica',
    'Aster',
    'Lynx',
    'Voss',
    'Gale',
    'Anchor',
    'Tern',
    'Regent',
    'Ibis',
    'Slate',
    'Ridge',
    'Sable',
    'Drake',
    'Sawyer',
    'Blair',
    'Night',
    'Pike',
    'Owl',
    'Cinder',
    'Bishop',
  ];
  for (let side = 0; side <= 1; side++)
    while (total[side] < target[side]) {
      const n = m.botSerial++,
        id = 'bot-' + n;
      if (m.players.has(id)) continue;
      const name = names.find(
        (_, i) => !Array.from(m.players.values()).some((p) => p.bot && p.name === names[i]),
      );
      addPlayer(m, id, name || 'Echo', ARCHETYPES[m.aiSerial % 4].weapon, true, side);
      total[side]++;
    }
}
// Each map shares a sparse visibility graph of walkable obstacle corners.
// The moving endpoints are connected only when a direct route is blocked.
const navigation = new WeakMap();
function clearRoute(a, b, map) {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  // Reject remote buildings before the more expensive swept-ray test.
  const x = (a.x + b.x) * 0.5,
    z = (a.z + b.z) * 0.5,
    w = Math.abs(dx) * 0.5 + RADIUS,
    d = Math.abs(dz) * 0.5 + RADIUS;
  for (const block of map.blocks) {
    if (Math.abs(x - block[0]) > w + block[2] * 0.5 || Math.abs(z - block[1]) > d + block[3] * 0.5) continue;
    if (rayBox(a.x, a.z, dx, dz, block, RADIUS - 1e-6) < 1) return false;
  }
  return true;
}
function corners(map) {
  if (navigation.has(map.blocks)) return navigation.get(map.blocks);
  const nodes = [];
  for (const [x, z, w, d] of map.blocks)
    for (const i of [-1, 1])
      for (const j of [-1, 1]) {
        const pt = { x: x + (w * 0.5 + 0.91) * i, z: z + (d * 0.5 + 0.91) * j, links: [] };
        if (!blocked(pt.x, pt.z, map, 0.62)) nodes.push(pt);
      }
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i],
        b = nodes[j];
      if (
        (map.bounds === CITY && (Math.abs(a.x - b.x) > 26 || Math.abs(a.z - b.z) > 26)) ||
        !clearRoute(a, b, map)
      )
        continue;
      const d = dist(a, b);
      a.links.push([j, d]);
      b.links.push([i, d]);
    }
  navigation.set(map.blocks, nodes);
  return nodes;
}
export function routeTo(start, goal, map) {
  if (blocked(goal.x, goal.z, map)) return [];
  if (clearRoute(start, goal, map)) return [goal];
  const nodes = corners(map),
    n = nodes.length;
  const cost = new Float32Array(n).fill(Infinity),
    prev = new Int16Array(n).fill(-1);
  const priority = new Float32Array(n).fill(Infinity),
    closed = new Uint8Array(n);
  for (let i = 0; i < n; i++)
    if (
      (!map.bounds || (Math.abs(start.x - nodes[i].x) <= 26 && Math.abs(start.z - nodes[i].z) <= 26)) &&
      clearRoute(start, nodes[i], map)
    ) {
      cost[i] = dist(start, nodes[i]);
      priority[i] = cost[i] + dist(nodes[i], goal);
    }
  for (let pass = 0; pass < n; pass++) {
    let i = -1,
      best = Infinity;
    for (let j = 0; j < n; j++)
      if (priority[j] < best) {
        i = j;
        best = priority[j];
      }
    if (i === -1) break;
    const node = nodes[i];
    if (clearRoute(node, goal, map)) {
      const path = [goal];
      for (let j = i; j >= 0; j = prev[j]) path.push(nodes[j]);
      return path.reverse();
    }
    priority[i] = Infinity;
    closed[i] = 1;
    for (const [j, length] of node.links) {
      if (closed[j]) continue;
      const tentative = cost[i] + length;
      if (tentative < cost[j]) {
        cost[j] = tentative;
        prev[j] = i;
        priority[j] = tentative + dist(nodes[j], goal);
      }
    }
  }
  return [];
}
// Objective plans are stable between scans. Attackers favor a shared
// entry with a scout on the other route. Defenders split until a charge is
// armed or they can actually hear a nearby interaction.
function missionPlan(m, p, brain, map) {
  const z = m.zone,
    armed = z.planted >= 0,
    attacking = p.team === z.attack;
  let site = armed ? z.planted : attacking ? (z.leg + Number(p.profile.name === 'Scout')) % 2 : p.role % 2;
  if (!armed && z.actor && z.site >= 0 && (attacking || dist(p, z.sites[z.site]) < 16)) site = z.site;
  const key = site + Number(armed) * 2;
  if (key !== brain.plan) {
    brain.plan = key;
    brain.routeAt = 0;
    brain.waypoint = null;
    const loc = z.sites[site],
      hold = attacking === armed;
    const radius = hold ? (p.profile.name === 'Anchor' ? 5.7 : 2.76) : 1.28;
    for (let step = 0; step < 7; step++) {
      const a = brain.phase + step * 0.9;
      const goal = { x: loc.x + Math.cos(a) * radius, z: loc.z + Math.sin(a) * radius };
      if (!blocked(goal.x, goal.z, map, 0.65) && clearRoute(goal, loc, map)) {
        brain.waypoint = goal;
        break;
      }
    }
    brain.waypoint ??= loc;
  }
  return z.sites[site];
}
function patrol(m, p, brain, map) {
  const side = p.team ? -1 : 1;
  if (m.rule === 'frontline') {
    const route =
      p.profile.name === 'Scout'
        ? [
            [-28, 13],
            [-23, -5],
            [-12, -25],
            [18, -19],
          ]
        : p.profile.name === 'Anchor'
          ? [
              [17, 7],
              [5, 6],
              [-19, 5],
            ]
          : [
              [0, 8],
              [0, -12],
              [18, -23],
              [-18, -8],
            ];
    for (let n = 0; n < route.length; n++) {
      const [x, z] = route[brain.search % route.length];
      if (!blocked(x * side, z * side, map, 0.75)) return { x: x * side, z: z * side };
      brain.search++;
    }
    return { x: 0, z: 0 };
  }
  if (cityCampaign(m.rule)) {
    const a = brain.phase + brain.lane * 2.09;
    return { x: m.zone.x + Math.cos(a) * 2.4, z: m.zone.z + Math.sin(a) * 2.4 };
  }
  if (m.rule === 'patrol') {
    const a = brain.phase + brain.lane * 2.09;
    const pt = { x: m.zone.x + Math.cos(a) * 2.15, z: Math.sin(a) * 2.15 };
    return blocked(pt.x, pt.z, map, 0.65) ? { x: m.zone.x, z: 0 } : pt;
  }
  if (m.rule === 'control') {
    const a = brain.phase + brain.search * 0.79;
    return { x: Math.cos(a) * 2.05, z: Math.sin(a) * 2.05 };
  }
  const lane = brain.lane - 1;
  const path =
    m.mapName === 'harbor'
      ? [
          [lane * 13.5, 9],
          [lane * 17, -4],
          [lane * 12, -9],
          [-lane * 12, -25],
          [0, -22],
          [-lane * 12, 0],
        ]
      : [
          [lane * 16, 8],
          [lane * 10, -4],
          [lane * 8, -14],
          [lane * 7, -26],
          [0, -18],
          [-lane * 17, 0],
        ];
  for (let i = 0; i < path.length; i++) {
    const [x, z] = path[brain.search % path.length];
    if (!blocked(x, z, map, 0.75)) return { x: side * x, z: side * z };
    brain.search++;
  }
  return { x: 0, z: 0 };
}
function scan(m, p, brain, map, level) {
  let best = null,
    bestScore = Infinity,
    heard;
  for (const q of m.players.values()) {
    if (p.blind > 0.3) break;
    if (q.team === p.team || q.hp <= 0 || q.protect > 0 || q.disconnected || botGrace(m, q)) continue;
    if (Math.abs(p.x - q.x) > 44 || Math.abs(p.z - q.z) > 44) continue;
    const d = dist(p, q);
    if (d > level.range) continue;
    const audible = m.tick - q.lastShot < ticks(1) && q.report && dist(p, q.report) < 25;
    if (audible) heard = { x: q.report.x, z: q.report.z };
    if (d > 3.25 && !audible && Math.abs(angle(bearing(p, q) - p.yaw)) > 1.35) continue;
    if (!lineOfSight(p, q, map, m.smokes)) continue;
    const score = d - (q.id === brain.target ? 7 : 0);
    if (score < bestScore) {
      best = q;
      bestScore = score;
    }
  }
  if (best) {
    if (brain.target !== best.id) {
      brain.react =
        level.reaction + 0.14 * Math.random() + (!best.bot && m.difficulty === 'rookie' ? 0.19 : 0);
      brain.burst = 0;
      brain.rest = 0;
    }
    brain.target = best.id;
    brain.remember = 2.7;
    brain.lastSeen = { x: best.x, z: best.z, y: best.y, crouch: best.crouch };
  } else {
    brain.target = null;
    if (heard) {
      brain.lastSeen = heard;
      brain.remember = 1.5;
    }
  }
}
// Send one flanker to investigate a shot or a visible hostile. It follows
// physical landings in each direction, so stacked flights never shortcut
// through a ceiling. Other bots remain committed to the objective.
function investigate(m, map) {
  if (m.tick % ticks(0.5) !== 1) return;
  for (const q of m.players.values()) {
    if (q.bot || q.hp <= 0 || q.disconnected) continue;
    // Old room records can lack a sound origin. Pin it once rather than
    // allowing hearing to follow the player through a wall on every scan.
    const audible = m.tick - q.lastShot <= ticks(2.1) && (q.report ??= { x: q.x, y: q.y, z: q.z });
    const clue = audible || q;
    const b = nearBuilding(clue.x, clue.z);
    if (!b || Math.abs(clue.x - b.x) >= b.w / 2 || Math.abs(clue.z - b.z) >= b.d / 2) continue;
    const side = Math.sign(b.z),
      entry = { x: b.x, z: b.z - side * (b.d / 2 + 1.15) };
    let scout = null,
      best = Infinity;
    for (const p of m.players.values()) {
      if (!p.bot || p.team === q.team || p.hp <= 0) continue;
      if (p.mind.raid) return;
      const d = dist(p, clue);
      if ((p.raidAfter || 0) > m.tick || d > 32) continue;
      if (!audible && (Math.abs(angle(bearing(p, q) - p.yaw)) > 1.35 || !lineOfSight(p, q, map, m.smokes)))
        continue;
      const cost = dist(p, entry) + (p.mind.lane === 2 ? 0 : 8);
      if (cost < best) {
        scout = p;
        best = cost;
      }
    }
    if (!scout) continue;
    const path = routeTo(scout, entry, map);
    if (!path.length) continue;
    const floor = clamp(Math.round(clue.y / LEVEL), b.basement ? -1 : 0, 2);
    const rooms = [];
    function add(x, z) {
      const node = { x, z: b.z + z };
      if (!rooms.length || dist(rooms[rooms.length - 1], node) > 0.1) rooms.push(node);
    }
    add(b.x, -side * 3.4);
    const approach = Math.sign(floor) * 3.4;
    for (let level = 0; level < Math.abs(floor); level++) {
      add(b.x, approach);
      add(b.stairX, approach);
      add(b.stairX, -approach);
      add(b.x, -approach);
    }
    add(b.x, 0);
    add(b.x, clue.z > b.z ? 2.6 : -2.6);
    scout.mind.raid = {
      path: [...path, ...rooms],
      entry,
      target: q.id,
      visited: [],
      returning: false,
      stuck: 0,
    };
    return;
  }
}
function raidTarget(m, p, dt) {
  const r = p.mind.raid;
  if (!r) return;
  const q = m.players.get(r.target);
  const current = r.path[0];
  const d = current ? dist(p, current) : 0;
  if (current && d < 0.24) {
    const pt = r.path.shift();
    if (!r.returning && (r.visited.length || pt === r.entry)) r.visited.push(pt);
    r.best = Infinity;
    r.stuck = 0;
  } else if (d < (r.best ?? Infinity) - 0.05) {
    r.best = d;
    r.stuck = 0;
  } else r.stuck += dt;
  // A scout must stop and clear the room before retreating. This leaves
  // enough time to turn, recognize a nearby player and fire a real burst.
  if (!r.returning && !r.path.length && q?.hp && !q.disconnected) {
    r.sweep = (r.sweep ?? 1.95) - dt;
    if (r.sweep > 0) return r.visited.at(-1);
  }
  if (!r.returning && (!r.path.length || !q?.hp || q.disconnected || r.stuck > 1)) {
    r.path = r.visited.reverse();
    r.returning = true;
    r.best = Infinity;
    r.stuck = 0;
  }
  if (!r.path.length || r.stuck > 2) {
    p.mind.raid = null;
    p.mind.routeAt = 0;
    p.raidAfter = m.tick + ticks(20);
    return;
  }
  return r.path[0];
}
function advanceRaid(p, destination, input) {
  const offset = input.yaw - bearing(p, destination),
    magnitude = Math.min(1, dist(p, destination) * 2.5);
  return sanitizeInput({ ...input, x: Math.sin(offset) * magnitude, z: Math.cos(offset) * magnitude });
}
// Equipment is a choice, not a reflex: only against a target at throwing range,
// never at a rookie's first seconds, and never onto a teammate.
function botThrow(m, p, brain, d, dt) {
  if (!equipmentAllowed(m) || d < 8 || d > 17 || p.throwing || p.profile.skill < 24) return;
  if (Math.random() > dt * (0.05 + p.profile.skill * 0.0016)) return;
  const spot = brain.lastSeen;
  for (const q of m.players.values()) if (q !== p && q.team === p.team && q.hp > 0 && dist(q, spot) < 6) return;
  const { lethal, tactical } = readGear(p.gear);
  if (p.frags && lethal !== 'mine') p.intent = { frag: true };
  else if (p.grenades && tactical === 'flash') p.intent = { throw: true };
}
// Firing range: a clear lane in Harbor Nine with five static and two moving
// targets at marked distances.
export const RANGE = { x: -29, z: 37, targets: [[-31, 30], [-27.6, 25], [-30.4, 19], [-28, 12], [-29.4, 4], [-29, 22, 1], [-29, 9, 1]] };
function rangeStep(m, p, dt) {
  if (p.bot) {
    const [x, z, moving] = RANGE.targets[p.slot % RANGE.targets.length];
    const goal = x + (moving ? 1.7 * Math.sin(m.tick * TICK * 1.1 + z) : 0);
    p.vx = moving ? (goal - p.x) / dt : 0;
    if (Math.abs(p.vx) > 4) p.vx = 0;
    Object.assign(p, { x: goal, y: 0, z, vz: 0, yaw: Math.PI, pitch: 0, protect: 0, regen: 0 });
    if (p.hp <= 0 && p.dead > 1.1) p.dead = 1.1;
  } else {
    p.restock = (p.restock || 0) + dt;
    if (p.restock > 4) {
      p.restock = 0;
      const n = 1 + (readGear(p.gear).perk === 'belt');
      p.frags = p.grenades = n;
    }
    // Stay behind the line. Everything past it is the target area.
    if (p.z < 32.5) p.z = 32.5;
    if (Math.abs(p.x + 29) > 6) p.x = -29 + Math.sign(p.x + 29) * 6;
  }
}
function botInput(m, p, map, dt) {
  if (m.rule === 'range') return sanitizeInput({ yaw: Math.PI });
  const brain = p.mind,
    level = p.profile;
  brain.scan -= dt;
  brain.react -= dt;
  brain.remember -= dt;
  brain.routeAt -= dt;
  brain.rest -= dt;
  if (brain.scan <= 0) {
    brain.scan = level.interval + p.ai * 0.05;
    scan(m, p, brain, map, level);
  }
  const destination = raidTarget(m, p, dt);
  const target = m.players.get(brain.target);
  const t = m.tick * TICK + brain.phase;
  const mission = m.rule === 'sabotage' ? missionPlan(m, p, brain, map) : null;
  const push = mission
    ? dist(p, mission) > 3.5
    : (cityCampaign(m.rule) || m.rule === 'patrol') && dist(p, m.zone) > 7 && p.profile.name !== 'Anchor';
  const task =
    mission && dist(p, mission) <= mission.radius && (p.team === m.zone.attack) === m.zone.planted < 0;
  if (task && (!target || dist(p, target) > 6) && !m.zone.contested)
    return sanitizeInput({ yaw: p.yaw, pitch: p.pitch * 0.8 });
  const pressure = mission ? (m.zone.planted >= 0 ? 7 : 11) : 14;
  if (
    target &&
    target.hp > 0 &&
    !target.protect &&
    !target.disconnected &&
    !botGrace(m, target) &&
    (destination || !push || dist(p, target) < pressure) &&
    lineOfSight(p, target, map, m.smokes)
  ) {
    // Aim at the most recent visual sample rather than a fresh server pose
    // every tick. Tracking delay, actual turn speed and pauses all vary by skill.
    const sensed = brain.lastSeen || target;
    const d = dist(p, sensed),
      error = (0.23 + 0.017 * d) * level.scatter * (0.86 + p.ai * 0.29) * (target.bot ? 0.83 : 1);
    const offset = 0.84 * Math.sin(t * 3.7) + 0.55 * Math.cos(t * 5.6 + 1);
    const wanted = bearing(p, sensed),
      aim = wanted + Math.atan2(error * offset, Math.max(1, d));
    const pitch = Math.atan2(eye(sensed) - 0.42 - eye(p) + error * 0.5 * Math.sin(t * 4.6), d);
    const yaw = angle(p.yaw + clamp(angle(aim - p.yaw), -dt * level.turn, dt * level.turn));
    if (brain.react <= 0 && brain.burst <= 0 && brain.rest <= 0) {
      brain.burst = (0.18 + level.skill * 0.003 + Math.random() * 0.14) * level.burst;
      brain.rest = brain.burst + 0.87 - level.skill * 0.007 + Math.random() * 0.35;
    }
    const fire =
      brain.react <= 0 &&
      brain.burst > 0 &&
      Math.abs(angle(wanted - yaw)) < 0.13 &&
      Math.abs(pitch - p.pitch) < 0.12 &&
      d < level.range;
    if (brain.react <= 0) brain.burst -= dt;
    const strafe = Math.sin(t * 1.95) * level.strafe * (0.67 + level.skill * 0.004);
    const z = d > level.distance + 3 ? 0.77 : d < level.distance * 0.42 ? -0.48 : 0.08;
    const attack = sanitizeInput({
      yaw,
      pitch: p.pitch + clamp(pitch - p.pitch, -dt * 1.75, dt * 1.75),
      fire,
      aim: d > 7,
      x: strafe,
      z,
      crouch: p.reloading > 0 && d > 8,
      reload: !p.ammo,
    });
    botThrow(m, p, brain, d, dt);
    if (mission && push && d > 7 && brain.route.length) return advanceRaid(p, brain.route[0], attack);
    return destination ? advanceRaid(p, destination, attack) : attack;
  }
  if (destination) {
    const yaw = angle(p.yaw + clamp(angle(bearing(p, destination) - p.yaw), -dt * 4.3, dt * 4.3));
    return advanceRaid(p, destination, {
      yaw,
      pitch: p.pitch * 0.77,
      reload: p.ammo < stats(WEAPONS[p.weapon], p.build).mag * 0.25,
    });
  }
  // A sealed shutter on the direct route is a destructible obstacle. Bots
  // can also take either open entrance when approaching from north or south.
  if (
    cityCampaign(m.rule) &&
    (m.zone.shutters[0] || m.zone.shutters[1]) &&
    Math.abs(p.x) < 38 &&
    Math.abs(p.z) < 29 &&
    dist(p, m.zone) > 6
  ) {
    const yaw = bearing(p, m.zone),
      dx = -Math.sin(yaw),
      dz = -Math.cos(yaw);
    const obstruction = sightDistance(p.x, eye(p), p.z, dx, 0, dz, map, dist(p, m.zone));
    for (const door of MAPS.crossing.blocks.slice(0, 2)) {
      if (!m.zone.shutters[door[6]] || obstruction >= dist(p, m.zone) || obstruction > 27) continue;
      if (Math.abs(rayBox(p.x, p.z, dx, dz, door) - obstruction) > 1e-5) continue;
      const goal = Math.atan2(p.x - door[0], p.z - door[1]);
      const view = angle(p.yaw + clamp(angle(goal - p.yaw), -dt * 4.3, dt * 4.3));
      return sanitizeInput({
        yaw: view,
        pitch: 0,
        aim: true,
        fire: Math.abs(angle(view - goal)) < 0.035,
        reload: !p.ammo,
      });
    }
  }
  const hunt =
    !mission &&
    !push &&
    brain.remember > 0 &&
    brain.lastSeen &&
    (m.mapName !== 'crossing' || dist(brain.lastSeen, m.zone) < 12) &&
    brain.lastSeen;
  let tag = null,
    bestTag = 28;
  if (m.rule === 'confirmed')
    for (const drop of m.drops) {
      const reach = dist(drop, p) + (drop.team === p.team ? 4 : 0);
      if (reach < bestTag) {
        tag = drop;
        bestTag = reach;
      }
    }
  const goal = tag || hunt || brain.waypoint || (brain.waypoint = patrol(m, p, brain, map));
  const close = dist(p, goal) < 1;
  if (close) {
    if (hunt) brain.remember = 0;
    else if (mission || m.rule === 'control' || cityCampaign(m.rule) || m.rule === 'patrol')
      return sanitizeInput({
        yaw: angle(p.yaw + dt * 0.8),
        reload: p.ammo < stats(WEAPONS[p.weapon], p.build).mag * 0.6,
      });
    else {
      brain.search++;
      brain.waypoint = null;
    }
    brain.routeAt = 0;
  }
  if (!brain.route.length || brain.routeAt <= 0 || brain.routeGoal !== goal) {
    brain.route = routeTo(p, goal, map);
    brain.routeAt = 1.45;
    brain.routeGoal = goal;
    if (!brain.route.length) {
      brain.search++;
      brain.waypoint = null;
      brain.plan = -1;
      brain.remember = 0;
    }
  }
  while (brain.route.length > 1 && dist(p, brain.route[0]) < 0.49) brain.route.shift();
  const aim = brain.route[0] || goal,
    wanted = bearing(p, aim);
  const yaw = angle(p.yaw + clamp(angle(wanted - p.yaw), -dt * 4.3, dt * 4.3));
  // Move relative to the camera so a hard turn doesn't send the bot into a wall.
  const offset = angle(yaw - wanted);
  return sanitizeInput({
    yaw,
    pitch: p.pitch * 0.77,
    x: Math.sin(offset),
    z: Math.cos(offset),
    sprint: dist(p, aim) > 3.8 && !hunt,
    reload: p.ammo < stats(WEAPONS[p.weapon], p.build).mag * 0.38,
  });
}
// Only server-measured RTT may enlarge the interpolation allowance. Keep
// history local to one life, and never rewind a replacement or a shield.
function positionAt(q, rewind) {
  const n = q.history.length;
  if (!rewind || !n) return q;
  const f = clamp(n - rewind, 0, n),
    i = Math.floor(f),
    a = q.history[i] || q,
    b = q.history[i + 1] || q,
    t = f - i;
  if (t < 0.001) return a;
  return {
    ...(t < 0.5 ? a : b),
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    y: a.y + (b.y - a.y) * t,
    yaw: a.yaw + angle(b.yaw - a.yaw) * t,
  };
}
// How far back this shooter's screen was. The client names the moment it drew.
// The measured round trip bounds that claim, so it cannot reach further.
function rewindFor(m, p) {
  if (p.bot || m.mode !== 'team') return 0;
  const rtt = finite(p.rttMs) / 1000;
  const claimed = p.input.view > 0 ? (m.tick - p.input.view) * TICK : rtt + 0.055;
  return clamp(claimed, 0, Math.min(MAX_REWIND, rtt + 0.13)) * RATE;
}
function damageFixture(m, p, part, damage) {
  if (!part || part.breakId === undefined || m.zone.broken.includes(part.breakId)) return;
  const k = part.breakId;
  const hp = (m.damageToFixtures.get(k) ?? (part.kind === 'door' ? 45 : 1)) - damage;
  if (hp > 0) {
    m.damageToFixtures.set(k, hp);
    return;
  }
  m.damageToFixtures.delete(k);
  m.zone.broken.push(k);
  m.events.push({
    type: 'break',
    id: p.id,
    breakId: k,
    kind: part.kind,
    x: part.x,
    y: part.y + part.h / 2,
    z: part.z,
  });
}
function damageShutter(m, p, index, damage) {
  const hp = m.zone.shutters[index];
  if (!hp) return 0;
  const left = Math.max(0, hp - damage);
  m.zone.shutters[index] = left;
  if (!left) {
    const door = MAPS.crossing.blocks[index];
    m.events.push({ type: 'breach', index, x: door[0], z: door[1], id: p.id, team: p.team });
    for (const bot of m.players.values()) if (bot.bot) bot.mind.routeAt = 0;
  }
  return left;
}
function shoot(m, p, map) {
  const w = stats(WEAPONS[p.weapon], p.build);
  p.ammo--;
  p.cooldown += w.delay;
  p.firing = 0.1;
  p.lastShot = m.tick;
  p.report = { x: p.x, y: p.y, z: p.z };
  p.safeUntil = 0;
  p.protect = 0;
  const movement = Math.min(1, Math.hypot(p.vx, p.vz) / 5);
  // Aimed fire goes where the sight points. Only hip fire, running and
  // jumping scatter. The climb itself is the weapon's fixed path.
  const spread =
    w.spread *
    ((p.aim ? 0.03 : 0.65) +
      movement * (p.aim ? 0.2 : 0.5) +
      (p.aim ? 0 : p.recoil * 0.29) +
      (!p.grounded ? 0.7 : 0)) *
    (p.crouch ? 0.76 : 1);
  const yaw = angle(p.yaw + (Math.random() - 0.5) * spread + (p.punchYaw || 0));
  const pitch = p.pitch + (Math.random() - 0.5) * spread + (p.punchPitch || 0);
  if (!p.bot) kickRecoil(p, p.weapon, w.recoil * (p.crouch ? 0.85 : 1));
  p.recoil = Math.min(1.7, p.recoil + (w.delay > 0.25 ? 0.85 : 0.41) * w.recoil);
  // Every pellet is its own ray. A slight ring pattern keeps the spread even.
  for (let i = 0; i < (w.pellets || 1); i++) {
    const a = i * 2.39996 + p.ammo,
      r = w.pellets ? w.cone * Math.sqrt((i + 0.35) / w.pellets) * (p.aim ? 0.8 : 1) : 0;
    ray(m, p, map, w, angle(yaw + Math.cos(a) * r), pitch + Math.sin(a) * r, i > 0);
  }
}
function ray(m, p, map, w, yaw, pitch, pellet) {
  const y = eye(p),
    dx = -Math.sin(yaw),
    dz = -Math.cos(yaw),
    slope = Math.tan(pitch);
  const range = w.range * Math.cos(pitch);
  const trace = {};
  let nearest = sightDistance(p.x, y, p.z, dx, slope, dz, map, range, trace);
  let victim = null,
    contact = null;
  const rewind = rewindFor(m, p);
  for (const q of m.players.values()) {
    if (q.team === p.team || q.hp <= 0 || q.protect > 0 || (p.bot && botGrace(m, q))) continue;
    const h = traceBody(p.x, y, p.z, dx, slope, dz, positionAt(q, rewind), nearest);
    if (!h) continue;
    nearest = h.distance;
    victim = q;
    contact = h;
  }
  const e = {
    type: pellet ? 'pellet' : 'shot',
    id: p.id,
    x: p.x,
    y,
    z: p.z,
    yaw,
    pitch,
    distance: nearest,
    hit: victim?.id || null,
    weapon: p.weapon,
    seq: p.shotSeq,
    headshot: !!contact?.headshot,
    damage: 0,
    surface: victim ? 'player' : nearest >= range ? 'air' : y + slope * nearest < 0.01 ? 'ground' : 'wall',
  };
  m.events.push(e);
  // Mines are small and fragile. Shoot one before the beam finds you.
  for (const mine of m.mines) {
    if (mine.team === p.team) continue;
    const n = Math.hypot(1, slope),
      ox = mine.x - p.x,
      oy = mine.y - y,
      oz = mine.z - p.z,
      along = (ox * dx + oy * slope + oz * dz) / n;
    if (along < 0 || along / n > nearest + 0.15 || ox * ox + oy * oy + oz * oz - along * along > 0.0144) continue;
    removeMine(m, mine, true);
    break;
  }
  if (!victim) {
    if (trace.piece) {
      const piece = trace.piece;
      if (piece.kind === 'cabinet') {
        e.surface = 'cabinet';
        const flag = 1 << piece.building;
        if (!(m.zone.powerOff & flag)) {
          m.zone.powerOff |= flag;
          m.events.push({
            type: 'outage',
            id: p.id,
            building: piece.building,
            x: p.x + dx * nearest,
            y: y + slope * nearest,
            z: p.z + dz * nearest,
          });
        }
        return;
      }
      e.surface =
        piece.breakId !== undefined
          ? piece.kind
          : piece.kind === 'floor' || piece.kind === 'step'
            ? 'ground'
            : 'wall';
      e.breakId = piece.breakId;
      damageFixture(m, p, piece, w.damage);
      return;
    }
    if (m.mapName === 'crossing' && e.surface === 'wall') {
      for (let index = 0; index < 2; index++) {
        const door = MAPS.crossing.blocks[index];
        if (!m.zone.shutters[index] || Math.abs(rayBox(p.x, p.z, dx, dz, door, 0, y, slope) - nearest) > 1e-6)
          continue;
        e.surface = 'shutter';
        e.shutter = index;
        e.shutterHp = damageShutter(m, p, index, w.damage);
        break;
      }
    }
    return;
  }
  const falloff = 1 - clamp((nearest - w.falloff) / (w.range - w.falloff), 0, 1) * 0.38;
  const factor = !p.bot ? 1 : victim.bot ? Math.max(0.65, p.profile.damage) : p.profile.damage;
  const damage =
    m.rule === 'precision'
      ? Math.round((contact.part === 'leg' ? 70 : 100) * factor)
      : Math.round(
          w.damage *
            factor *
            falloff *
            (contact.headshot ? (w.head || 1.65) : contact.part === 'leg' ? 0.77 : 1),
        );
  applyDamage(m, p, victim, damage, e, p.weapon);
}
function applyDamage(m, p, victim, damage, e, weapon) {
  e.damage = Math.min(victim.hp, damage);
  victim.hp -= e.damage;
  victim.regen = readGear(victim.gear).perk === 'medic' ? 3 : 5;
  if (victim.hp <= 0) {
    // A six-stage District game would snowball with a permanent bonus.
    // Only the previous sector supplies reinforcements on the next front.
    const advantage =
      m.rule === 'district'
        ? Number(m.zone.wins.at(-1) === victim.team)
        : m.zone.wins?.filter((team) => team === victim.team).length || 0;
    victim.dead = m.rule === 'sabotage' ? 0 : 3 - 0.4 * advantage;
    if (m.rule === 'sabotage') m.locked = true;
    victim.bufferedShot = null;
    victim.deaths++;
    if (p === victim) {
      return;
    }
    p.kills++;
    if (!p.bot && !victim.bot) p.humanKills++;
    if (m.rule === 'frontline' || m.rule === 'engagement' || m.rule === 'arsenal' || m.rule === 'precision')
      m.score[p.team]++;
    if (m.rule === 'confirmed') {
      m.drops.push({ id: ++m.dropSerial, x: victim.x, y: 0, z: victim.z, team: victim.team, ttl: 25 });
    }
    m.events.push({
      type: 'kill',
      id: p.id,
      target: victim.id,
      by: p.name,
      name: victim.name,
      team: p.team,
      weapon,
      headshot: !!e.headshot,
    });
    if (m.rule === 'arsenal') {
      p.weapon = p.primary = primaries[p.kills % primaries.length];
      p.build = p.builds[p.weapon];
      p.ammo = stats(WEAPONS[p.weapon], p.build).mag;
      p.reloading = 0;
      p.cooldown = 0.32;
      p.recoil = 0;
      restRecoil(p);
      p.bufferedShot = null;
      m.events.push({ type: 'progression', id: p.id, weapon: p.weapon });
    }
  }
}
// Timers also drive third-person and first-person animation. An action is
// reserved at input, then resolved at its contact or release pose.
function equipment(m, p, edge, dt, contacts) {
  if (!equipmentAllowed(m)) return false;
  p.swapping = Math.max(0, p.swapping - dt);
  p.melee = Math.max(0, p.melee - dt);
  p.throwing = Math.max(0, p.throwing - dt);
  if (!p.throwing) p.throwingKind = '';
  if (p.windup && (p.windup === 'melee' ? p.melee <= 0.36 + 1e-7 : p.throwing <= 0.33 + 1e-7))
    contacts.push(p);
  if (p.swapping || p.melee || p.throwing || p.windup) return true;
  if (!edge) return false;
  if (edge.swap) {
    p.weapon = p.weapon === 'ROOK' ? p.primary : 'ROOK';
    p.build = p.weapon === 'ROOK' ? SIDEARM_BUILD : p.builds[p.weapon];
    [p.ammo, p.stowedAmmo] = [p.stowedAmmo, p.ammo];
    p.swapping = 0.32;
    p.recoil = 0;
    m.events.push({ type: 'swap', id: p.id, weapon: p.weapon, x: p.x, y: eye(p), z: p.z });
  } else if (edge.melee || (edge.throw && p.grenades) || (edge.frag && p.frags)) {
    if (edge.melee) {
      p.melee = 0.51;
      p.windup = 'melee';
    } else {
      p.throwing = 0.53;
      const kit = readGear(p.gear);
      p.windup = p.throwingKind = edge.frag && p.frags ? kit.lethal : kit.tactical;
    }
    p.protect = 0;
    p.safeUntil = 0;
  } else return false;
  p.reloading = 0;
  p.firing = 0;
  return true;
}
function strike(m, p, map) {
  let victim = null,
    best = Infinity;
  const y = eye(p) - 0.32;
  // Check each candidate at its actual height, including physical glass and
  // rails. There is no damage around corners or through a closed door.
  for (const q of m.players.values()) {
    if (q.team === p.team || q.hp <= 0 || q.protect > 0 || q.disconnected) continue;
    const d = dist(p, q),
      dy = eye(q) - 0.33 - y;
    if (Math.hypot(d, dy) > 1.95 || Math.abs(dy) > 1.15) continue;
    const turn = Math.abs(angle(bearing(p, q) - p.yaw));
    if (turn > 0.78 || Math.abs(Math.atan2(dy, d) - p.pitch) > 1.04) continue;
    const score = d + turn * 0.7;
    if (score >= best) continue;
    if (d > 0.001 && sightDistance(p.x, y, p.z, (q.x - p.x) / d, dy / d, (q.z - p.z) / d, map, d) < d - 0.001)
      continue;
    victim = q;
    best = score;
  }
  const e = { type: 'melee', id: p.id, x: p.x, y, z: p.z, hit: victim?.id || null, damage: 0 };
  m.events.push(e);
  if (victim) applyDamage(m, p, victim, 64, e, 'MELEE');
  else if (map.street) {
    const contact = {};
    sightDistance(p.x, y, p.z, -Math.sin(p.yaw), Math.tan(p.pitch), -Math.cos(p.yaw), map, 1.48, contact);
    if (contact.piece?.breakId !== undefined) damageFixture(m, p, contact.piece, 45);
  }
}
const LETHALS = new Set(['frag', 'mine', 'fire']);
const FUSE_TIME = { frag: 1.8, smoke: 1.12, flash: 1.35, fire: 4 };
function launch(m, p, kind) {
  const count = LETHALS.has(kind) ? 'frags' : 'grenades';
  if (!p[count]) return;
  if (kind === 'stim') {
    if (p.hp >= 100 && !p.blind) return;
    p[count]--;
    const hp = Math.min(45, 100 - p.hp);
    p.hp += hp;
    p.blind = 0;
    m.events.push({ type: 'stim', id: p.id, hp: Math.round(hp), x: p.x, y: eye(p) - 0.3, z: p.z });
    return;
  }
  if (kind === 'mine') return plantMine(m, p, count);
  if (m.projectiles.length >= 24) return;
  // Keep the renderer and authority under their common 24-volume budget.
  // Never remove an existing player's cover to make space for a new throw.
  if (kind === 'smoke' && m.smokes.length + m.projectiles.filter((v) => v.kind === 'smoke').length >= 24)
    return;
  p[count]--;
  const speed = 14.5;
  // A bot solves the arc to where it last saw someone.
  const far = p.bot && p.mind?.lastSeen ? dist(p, p.mind.lastSeen) : 0;
  const pitch = far
    ? 0.5 * Math.asin(clamp((far * 11.7) / (speed * speed), 0, 0.98))
    : clamp(p.pitch + 0.22, -0.96, 1.32);
  const v = speed * Math.cos(pitch);
  const g = {
    id: ++m.itemSerial,
    owner: p,
    kind,
    x: p.x,
    y: eye(p) - 0.21,
    z: p.z,
    vx: -v * Math.sin(p.yaw),
    vy: speed * Math.sin(pitch),
    vz: -v * Math.cos(p.yaw),
    ttl: FUSE_TIME[kind],
  };
  m.projectiles.push(g);
  m.events.push({ type: 'throw', id: p.id, kind, x: g.x, y: g.y, z: g.z });
}
// Sweep a short vector, using fractional travel as the ray parameter. This
// catches thin panes even when a projectile moves many pane widths per tick.
function sweepCanister(g, map, axis, ray, trace) {
  return sightDistance(
    g.x,
    g.y,
    g.z,
    axis === 'x' ? ray : 0,
    axis === 'y' ? ray : 0,
    axis === 'z' ? ray : 0,
    map,
    1,
    trace,
  );
}
function moveCanister(m, g, map, dt) {
  if (g.still) return;
  const r = 0.043;
  g.vy -= 11.7 * dt;
  for (const axis of ['x', 'z', 'y']) {
    const key = 'v' + axis;
    let step = g[key] * dt;
    if (Math.abs(step) < 1e-7) continue;
    let ray = step + Math.sign(step) * r,
      trace = {},
      t = sweepCanister(g, map, axis, ray, trace);
    const pane = trace.piece;
    // A fast, square impact breaks a pane. Glancing hits and slow rolls
    // rebound. Sweep the remaining travel again in case a cabinet is behind it.
    if (pane?.kind === 'glass' && axis === (pane.w < pane.d ? 'x' : 'z') && Math.abs(g[key]) >= 4) {
      damageFixture(m, g.owner, pane, 1);
      const travelled = Math.sign(step) * Math.max(0, Math.abs(ray) * t - r);
      g[axis] += travelled;
      g[key] *= 0.72;
      step = (step - travelled) * 0.72;
      ray = step + Math.sign(step) * r;
      trace = {};
      t = sweepCanister(g, map, axis, ray, trace);
    }
    if (t >= 1) {
      g[axis] += step;
      continue;
    }
    g[axis] += Math.sign(step) * Math.max(0, Math.abs(ray) * t - r - 0.001);
    if (g.kind === 'fire') {
      g.vx = g.vz = 0;
      if (axis === 'y' && step < 0) {
        g.still = true;
        g.ttl = 0;
      }
      return;
    }
    if (axis === 'y' && step < 0) {
      const ground = footing(map, g);
      g.vx *= ground.skim;
      g.vz *= ground.skim;
      if (Math.abs(g.vy) < 1.3 && Math.hypot(g.vx, g.vz) < 0.7) g.still = true;
      g.vy *= -ground.bounce;
    } else {
      // A bank off a steel freight container carries farther than plywood.
      const material = trace.piece?.kind || trace.block?.[5];
      g[key] *=
        material === 'container' ? -0.58 : material === 'crate' || material === 'door' ? -0.28 : -0.46;
    }
  }
}
function popCanister(m, g, map) {
  // The thrower may have left the room before the fuse expires. Keep the
  // original player for attribution. A replacement need not inherit the blast.
  const { x, y, z, owner: p } = g,
    id = p.id;
  if (g.kind === 'smoke') {
    const h = sightDistance(x, y, z, 0, 1, 0, map, 1.04);
    const cloud = {
      x: round3(x),
      y: round3(y + Math.max(0, h - 0.09)),
      z: round3(z),
      radius: 0.25,
      ttl: 10,
      id: g.id,
    };
    m.smokes.push(cloud);
    m.events.push({ type: 'smoke', id, x, y: cloud.y, z });
    return;
  }
  if (g.kind === 'flash') return flashBurst(m, g, map);
  if (g.kind === 'fire') {
    if (m.fires.length >= 12) m.fires.shift();
    m.fires.push({ id: g.id, owner: p, x: round3(x), y: round3(y), z: round3(z), radius: 2.7, ttl: 6, beat: 0 });
    m.events.push({ type: 'ignite', id, x, y, z });
    return;
  }
  burst(m, p, map, x, y, z, 'FRAG', 6.1, 122);
}
const armour = (q) => (readGear(q.gear).perk === 'flak' ? 0.65 : 1);
function burst(m, p, map, x, y, z, weapon, reach, power) {
  const blast = { type: 'blast', id: p.id, x, y, z, hits: [] };
  if (weapon !== 'FRAG') blast.kind = 'mine';
  m.events.push(blast);
  for (const q of m.players.values()) {
    if ((q.team === p.team && p !== q) || q.hp <= 0 || q.protect > 0 || q.disconnected) continue;
    const dx = q.x - x,
      dz = q.z - z,
      dy = eye(q) - 0.68 - y;
    const distance = Math.hypot(dx, dy, dz);
    if (distance >= reach || sightDistance(x, y, z, dx, dy, dz, map, 1) < 0.999) continue;
    const hit = { hit: q.id, damage: 0 };
    const falloff = 1 - clamp((distance - 1.2) / (reach - 1.2), 0, 1);
    applyDamage(m, p, q, Math.max(1, Math.round(power * falloff * armour(q))), hit, weapon);
    blast.hits.push(hit);
  }
  // A nearby burst sets off or clears any other mine.
  for (const mine of [...m.mines])
    if (Math.hypot(mine.x - x, mine.y - y, mine.z - z) < 3.2) removeMine(m, mine, true);
}
function flashBurst(m, g, map) {
  const { x, y, z, owner: p } = g;
  m.events.push({ type: 'flash', id: p.id, x, y, z });
  for (const q of m.players.values()) {
    if (q.hp <= 0 || q.disconnected || (q.team === p.team && q !== p)) continue;
    const h = eye(q),
      d = Math.hypot(q.x - x, h - y, q.z - z);
    if (d > 19 || (d > 0.3 && sightDistance(x, y + 0.05, z, q.x - x, h - y - 0.05, q.z - z, map, 1, null, true) < 0.97))
      continue;
    const turn = Math.abs(angle(Math.atan2(q.x - x, q.z - z) - q.yaw));
    const strength = (1 - (d / 19) ** 1.6) * (turn < 0.95 ? 1 : turn < 1.6 ? 0.55 : 0.22);
    q.blind = Math.max(q.blind || 0, round3(3.4 * strength));
  }
}
// Every solid in the world is axis-aligned, so the face that was touched is the
// closest one among six short probes.
function faceAt(x, y, z, map) {
  let best = 0.14,
    normal = null;
  for (const [nx, ny, nz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]]) {
    const d = sightDistance(x, y, z, -nx * 0.14, -ny * 0.14, -nz * 0.14, map, 1) * 0.14;
    if (d < best) {
      best = d;
      normal = [nx, ny, nz];
    }
  }
  return normal;
}
function plantMine(m, p, count) {
  const map = matchMap(m.mapName, m.zone),
    y = eye(p),
    c = Math.cos(p.pitch),
    dx = -Math.sin(p.yaw) * c,
    dy = Math.sin(p.pitch),
    dz = -Math.cos(p.yaw) * c;
  const d = sightDistance(p.x, y, p.z, dx, dy, dz, map, 2.3);
  let at, normal;
  if (d < 2.29) {
    const near = Math.max(0, d - 0.05);
    at = [p.x + dx * near, y + dy * near, p.z + dz * near];
    normal = faceAt(...at, map);
  }
  if (!normal || normal[1]) {
    // On open ground it stands up and watches the way the player faced.
    const step = Math.min(0.7, Math.max(0, sightDistance(p.x, (p.y || 0) + 0.2, p.z, -Math.sin(p.yaw), 0, -Math.cos(p.yaw), map, 0.9) - 0.12));
    at = [p.x - Math.sin(p.yaw) * step, (p.y || 0) + 0.17, p.z - Math.cos(p.yaw) * step];
    normal = [-Math.sin(p.yaw), 0, -Math.cos(p.yaw)];
  }
  const len = Math.min(4.6, sightDistance(at[0] + normal[0] * 0.05, at[1], at[2] + normal[2] * 0.05, normal[0], 0, normal[2], map, 4.6));
  if (len < 0.35) return;
  p[count]--;
  const own = m.mines.filter((v) => v.owner === p);
  if (own.length >= 2) removeMine(m, own[0]);
  if (m.mines.length >= 30) removeMine(m, m.mines[0]);
  const mine = {
    id: ++m.itemSerial,
    owner: p,
    team: p.team,
    x: round3(at[0]),
    y: round3(at[1]),
    z: round3(at[2]),
    nx: round3(normal[0]),
    nz: round3(normal[2]),
    len: round3(len),
    arm: 1,
  };
  m.mines.push(mine);
  m.events.push({ type: 'mine', id: p.id, x: mine.x, y: mine.y, z: mine.z });
}
function removeMine(m, mine, broken = false) {
  const i = m.mines.indexOf(mine);
  if (i < 0) return;
  m.mines.splice(i, 1);
  if (broken) m.events.push({ type: 'disarm', x: mine.x, y: mine.y, z: mine.z });
}
function updateHazards(m, map, dt) {
  for (const mine of [...m.mines]) {
    if (!m.mines.includes(mine)) continue;
    if (!m.players.has(mine.owner.id)) {
      removeMine(m, mine);
      continue;
    }
    if (mine.arm > 0) {
      mine.arm = Math.max(0, mine.arm - dt);
      continue;
    }
    for (const q of m.players.values()) {
      if (q.team === mine.team || q.hp <= 0 || q.protect > 0 || q.disconnected) continue;
      const rx = q.x - mine.x,
        rz = q.z - mine.z,
        t = clamp(rx * mine.nx + rz * mine.nz, 0, mine.len);
      if (Math.hypot(rx - mine.nx * t, rz - mine.nz * t) > 0.37) continue;
      const feet = q.y || 0;
      if (mine.y < feet - 0.02 || mine.y > feet + (q.crouch ? 1.45 : 1.84)) continue;
      removeMine(m, mine);
      burst(m, mine.owner, map, mine.x + mine.nx * 0.12, mine.y + 0.03, mine.z + mine.nz * 0.12, 'TRIPWIRE', 4.6, 140);
      break;
    }
  }
  for (let i = m.fires.length - 1; i >= 0; i--) {
    const f = m.fires[i];
    f.ttl -= dt;
    const doused = m.smokes.some((c) => c.radius > 1.2 && Math.hypot(c.x - f.x, c.y - f.y, c.z - f.z) < c.radius + 0.6);
    if (f.ttl <= 0 || doused) {
      if (doused) m.events.push({ type: 'douse', x: f.x, y: f.y, z: f.z });
      m.fires.splice(i, 1);
      continue;
    }
    f.beat -= dt;
    if (f.beat > 0) continue;
    f.beat = 0.25;
    for (const q of m.players.values()) {
      if ((q.team === f.owner.team && q !== f.owner) || q.hp <= 0 || q.protect > 0 || q.disconnected) continue;
      const d = Math.hypot(q.x - f.x, q.z - f.z);
      if (d > f.radius || Math.abs((q.y || 0) - f.y) > 0.9) continue;
      if (d > 0.4 && sightDistance(f.x, f.y + 0.4, f.z, q.x - f.x, 0, q.z - f.z, map, 1) < 0.99) continue;
      const e = { type: 'burn', id: f.owner.id, hit: q.id, damage: 0, x: f.x, z: f.z };
      applyDamage(m, f.owner, q, Math.max(1, Math.round(8 * armour(q))), e, 'INCENDIARY');
      m.events.push(e);
    }
  }
}
// Trace damage before changing any cover. A blast can open a route without
// also hitting a player (or another pane) that the intact obstacle shielded.
function blastCover(m, g, map, pending) {
  const { x, y, z, owner } = g;
  for (let i = 0; i < 2; i++) {
    const shutter = MAPS.crossing.blocks[i];
    if (!m.zone.shutters[i] || Math.abs(x - shutter[0]) > 4.5) continue;
    const dx = shutter[0] - x,
      dy = clamp(y, 0.12, shutter[4] - 0.12) - y,
      dz = clamp(z, -shutter[3] / 2 + 0.08, shutter[3] / 2 - 0.08) - z;
    const d = Math.hypot(dx, dy, dz);
    if (d >= 4.5) continue;
    const trace = {};
    sightDistance(x, y, z, dx, dy, dz, map, 1, trace);
    if (!trace.piece && trace.block === shutter)
      pending.push({ owner, index: i, damage: Math.ceil(SHUTTER_HP * clamp((4.5 - d) / 2.25, 0, 1)) });
  }
  for (const part of BREAKABLES) {
    if (Math.abs(x - part.x) > 5 || Math.abs(z - part.z) > 5) continue;
    const dx = part.x - x,
      dy = part.y + part.h / 2 - y,
      dz = part.z - z,
      reach = part.kind === 'door' ? 3.2 : 5;
    if (dx * dx + dy * dy + dz * dz > reach * reach || map.broken.includes(part.breakId)) continue;
    const trace = {};
    sightDistance(x, y, z, dx, dy, dz, map, 1, trace);
    if (trace.piece === part) pending.push({ owner, part, damage: 45 });
  }
}
function updateOrdnance(m, map, dt) {
  for (let i = m.smokes.length - 1; i >= 0; i--) {
    const c = m.smokes[i];
    c.ttl = round3(c.ttl - dt);
    if (c.ttl <= 0) {
      m.smokes.splice(i, 1);
      continue;
    }
    c.radius = round3(Math.min(3.3, 0.25 + (3.05 * (10 - c.ttl)) / 0.8, (3.3 * c.ttl) / 1.25));
  }
  let pending;
  for (let i = m.projectiles.length - 1; i >= 0; i--) {
    const g = m.projectiles[i];
    moveCanister(m, g, map, Math.min(dt, g.ttl));
    g.ttl -= dt;
    if (g.ttl > 1e-7) continue;
    m.projectiles.splice(i, 1);
    popCanister(m, g, map);
    if (map.street && g.kind === 'frag') blastCover(m, g, map, (pending ??= []));
  }
  if (!pending?.length) return map;
  for (const hit of pending) {
    if (hit.part) damageFixture(m, hit.owner, hit.part, hit.damage);
    else damageShutter(m, hit.owner, hit.index, hit.damage);
  }
  return matchMap(m.mapName, m.zone);
}

function collectDrops(m, dt, map) {
  for (let n = m.drops.length - 1; n >= 0; n--) {
    const tag = m.drops[n];
    tag.ttl -= dt;
    if (tag.ttl <= 1e-7) {
      m.drops.splice(n, 1);
      continue;
    }
    if (tag.ttl > 24.8) continue;
    let nearest = null,
      r = 1.3;
    for (const p of m.players.values()) {
      if (p.hp <= 0 || p.disconnected) continue;
      const d = dist(p, tag);
      if (d >= r) continue;
      if (d > 0.001 && wallDistance(p.x, p.z, (tag.x - p.x) / d, (tag.z - p.z) / d, map) < d) continue;
      nearest = p;
      r = d;
    }
    if (!nearest) continue;
    const denied = tag.team === nearest.team;
    if (denied) nearest.denies++;
    else {
      nearest.confirms++;
      m.score[nearest.team]++;
    }
    m.events.push({ type: 'pickup', id: nearest.id, team: nearest.team, denied, dropId: tag.id });
    m.drops.splice(n, 1);
  }
}
function roundEnd(m) {
  m.finished = 8;
  m.events.push({ type: 'finish', winner: m.score[0] === m.score[1] ? -1 : m.score[0] > m.score[1] ? 0 : 1 });
}
function zoneControl(m, dt) {
  const zone = m.zone,
    active = [],
    held = [0, 0];
  for (const p of m.players.values()) {
    if (p.hp <= 0 || p.disconnected) continue;
    if (Math.hypot(p.x - (zone.x || 0), p.z - (zone.z || 0)) >= (zone.radius || 5.5)) continue;
    held[p.team]++;
    active.push(p);
  }
  zone.contested = held[0] > 0 && held[1] > 0;
  zone.owner = zone.contested || !held.some(Boolean) ? -1 : held[0] > 0 ? 0 : 1;
  const team = zone.owner;
  if (team >= 0) {
    for (const p of active) p.held += dt;
    m.points[team] += dt * (zone.weight || 1);
    m.score[team] = Math.floor(m.points[team] + 1e-7);
    if (zone.held) zone.held[team] += dt;
  }
  if (m.rule === 'patrol') {
    zone.remaining = Math.max(0, zone.remaining - dt);
    if (zone.remaining < 1e-7 && m.time > 0 && Math.max(...m.score) < 75) {
      zone.phase = (zone.phase + 1) % PATROL.length;
      Object.assign(zone, PATROL[zone.phase], { remaining: 40, owner: -1, contested: false });
      m.events.push({ type: 'phase', phase: zone.phase, x: zone.x, z: zone.z, name: zone.name });
      for (const p of m.players.values())
        if (p.bot)
          Object.assign(p.mind, { waypoint: null, route: [], routeAt: 0, target: null, remember: 0 });
    }
    return;
  }
  if (!cityCampaign(m.rule)) return;
  zone.remaining = Math.max(0, zone.remaining - dt);
  if (zone.remaining > 1e-7) return;
  const delta = zone.held[0] - zone.held[1],
    winner = Math.abs(delta) < 1e-7 ? -1 : delta > 0 ? 0 : 1;
  zone.wins.push(winner);
  if (zone.phase + 1 === stages(m.rule).length) {
    zone.remaining = 0;
    return;
  }
  zone.phase++;
  Object.assign(zone, stages(m.rule)[zone.phase], {
    held: [0, 0],
    remaining: stageTime(m.rule),
    owner: -1,
    contested: false,
  });
  m.events.push({ type: 'phase', phase: zone.phase, winner, x: zone.x, z: zone.z, name: zone.name });
  for (const p of m.players.values())
    if (p.bot) {
      Object.assign(p.mind, { waypoint: null, route: [], routeAt: 0, target: null, remember: 0 });
    }
}
// Medical cabinets are shared by the whole server, including their cooldown.
// Losing a building's power disables the cabinet until the map resets.
function fieldAid(m, dt) {
  for (const [building, time] of m.aidTimers) {
    if (time > dt + 1e-7) m.aidTimers.set(building, time - dt);
    else {
      m.aidTimers.delete(building);
      m.zone.aidMask &= ~(1 << building);
    }
  }
  for (const p of m.players.values()) {
    if (p.hp <= 0 || p.hp >= 100 || p.disconnected || !p.grounded || Math.abs(p.y) > 0.15) continue;
    const b = nearBuilding(p.x, p.z);
    if (!b) continue;
    const flag = 1 << b.id;
    if ((m.zone.powerOff | m.zone.aidMask) & flag) continue;
    const station = AID[b.id];
    if (!station || dist(p, station) > 1.25) continue;
    const hp = Math.min(45, 100 - p.hp);
    p.hp += hp;
    m.zone.aidMask |= flag;
    m.aidTimers.set(b.id, 30);
    m.events.push({
      type: 'aid',
      id: p.id,
      building: b.id,
      hp: Math.ceil(hp),
      x: station.x,
      y: station.y,
      z: station.z,
    });
  }
}
function endLeg(m, winner, reason) {
  const z = m.zone;
  z.winner = winner;
  z.reason = reason;
  z.actor = null;
  z.progress = 0;
  z.contested = false;
  m.time = 0;
  m.score[winner]++;
  m.locked = true;
  m.events.push({ type: 'legEnd', winner, reason, leg: z.leg });
  if (m.score[winner] >= 3) roundEnd(m);
  else z.pause = 4;
}
function startLeg(m) {
  const leg = m.zone.leg + 1;
  m.zone = firstZone(m.mapName === 'crossing', m.rule, leg);
  m.time = SEARCH_TIME;
  m.locked = false;
  m.damageToFixtures.clear();
  m.aidTimers.clear();
  m.smokes = [];
  m.projectiles = [];
  for (const p of m.players.values()) p.hp = 0;
  for (const p of m.players.values()) respawn(m, p);
  m.zone.alive = aliveTeams(m);
  m.events.push({ type: 'legStart', leg, attack: m.zone.attack });
}
function aliveTeams(m) {
  const alive = [0, 0];
  for (const p of m.players.values()) if (!p.disconnected && p.hp > 0) alive[p.team]++;
  return alive;
}
function sabotage(m, dt) {
  const z = m.zone,
    attack = z.attack,
    defend = 1 - attack,
    armed = z.planted !== -1;
  const alive = (z.alive = aliveTeams(m));
  // A plant remains live even if the entire attacking team goes down.
  if (!alive[attack] && !armed) return endLeg(m, defend, 'eliminated');
  if (!alive[defend]) return endLeg(m, attack, 'eliminated');
  if (!m.time) {
    if (armed) m.events.push({ type: 'detonate', site: z.planted, ...z.sites[z.planted] });
    return endLeg(m, armed ? attack : defend, armed ? 'detonated' : 'timeout');
  }
  const activeTeam = armed ? defend : attack;
  let choice = null,
    site = -1;
  z.contested = false;
  for (let i = 0; i < 2; i++) {
    if (armed && i !== z.planted) continue;
    const loc = z.sites[i];
    let candidate = null,
      opposed = false;
    for (const p of m.players.values()) {
      if (p.hp <= 0 || p.disconnected || dist(p, loc) > loc.radius || Math.abs(p.y) > 1.2) continue;
      if (p.team !== activeTeam) {
        opposed = true;
        continue;
      }
      if (!p.grounded || p.firing > 0 || p.reloading > 0 || p.swapping || p.melee || p.throwing) continue;
      if (!candidate || p.id === z.actor || (candidate.bot && !p.bot && candidate.id !== z.actor))
        candidate = p;
    }
    if (!candidate) continue;
    if (opposed) {
      z.contested = true;
      continue;
    }
    if (!choice || candidate.id === z.actor) {
      choice = candidate;
      site = i;
    }
  }
  if (!choice) {
    z.progress = 0;
    z.actor = null;
    z.site = z.planted;
    return;
  }
  z.contested = false;
  if (z.actor !== choice.id || site !== z.site) z.progress = 0;
  z.actor = choice.id;
  z.site = site;
  choice.safeUntil = 0;
  choice.protect = 0;
  choice.held += dt;
  z.progress = Math.min(1, z.progress + dt / (armed ? DEFUSE_TIME : PLANT_TIME));
  if (z.progress < 1 - 1e-7) return;
  m.events.push({
    type: armed ? 'defuse' : 'plant',
    id: choice.id,
    site,
    team: activeTeam,
    ...z.sites[site],
  });
  if (armed) return endLeg(m, defend, 'defused');
  z.planted = site;
  z.actor = null;
  z.progress = 0;
  m.time = FUSE;
  m.locked = true;
  for (const p of m.players.values())
    if (p.bot) Object.assign(p.mind, { waypoint: null, route: [], routeAt: 0, remember: 0 });
}
export function advance(m, dt = TICK) {
  m.tick++;
  m.events = [];
  if (m.finished > 0) {
    m.finished = Math.max(0, m.finished - dt);
    if (m.finished < 1e-7) {
      m.finished = 0;
      m.round++;
      m.time = roundTime(m.mapName, m.rule);
      m.score = [0, 0];
      m.points = [0, 0];
      m.zone = firstZone(m.mapName === 'crossing', m.rule);
      m.damageToFixtures.clear();
      m.aidTimers.clear();
      m.locked = false;
      m.drops = [];
      m.smokes = [];
      m.mines = [];
      m.fires = [];
      m.projectiles = [];
      for (const p of m.players.values()) {
        p.kills = 0;
        p.humanKills = 0;
        p.denies = 0;
        p.confirms = 0;
        if (m.rule === 'arsenal') p.weapon = 'VELA';
        p.deaths = 0;
        p.held = 0;
        respawn(m, p);
      }
    }
    return;
  }
  const search = m.rule === 'sabotage';
  if (search && m.zone.pause > 0) {
    m.zone.pause = Math.max(0, m.zone.pause - dt);
    if (m.zone.pause < 1e-7) startLeg(m);
    return;
  }
  if (search && m.players.size === 0) return;
  if (search && m.time <= SEARCH_TIME - 8 + 1e-7) m.locked = true;
  m.time = Math.max(0, m.time - dt);
  if (m.time < 1e-7) m.time = 0;
  const map = updateOrdnance(m, matchMap(m.mapName, m.zone), dt);
  if (m.mapName === 'crossing' && !search) investigate(m, map);
  updateHazards(m, map, dt);
  const contacts = [];
  // Snapshot everyone before motion, then resolve shots from the same time slice.
  for (const p of m.players.values()) {
    if (p.hp <= 0) {
      if (!search) p.dead -= dt;
      p.firing = 0;
      p.reloading = 0;
      p.slide = 0;
      p.swapping = p.melee = p.throwing = 0;
      p.throwingKind = '';
      p.windup = null;
      p.sprint = false;
      if (!search && p.dead <= 1e-7) respawn(m, p);
      continue;
    }
    if (m.mode === 'team') {
      p.history.push({
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: p.yaw,
        pitch: p.pitch,
        vx: p.vx,
        vz: p.vz,
        crouch: p.crouch,
        slide: p.slide,
        sprint: p.sprint,
        aim: p.aim,
      });
      if (p.history.length > ticks(MAX_REWIND) + 1) p.history.shift();
    }
    if (m.rule === 'range') rangeStep(m, p, dt);
    p.protect = Math.max(0, p.protect - dt);
    if (p.blind) p.blind = Math.max(0, p.blind - dt);
    p.recoil *= Math.exp(-dt * 5);
    settleRecoil(p, dt, stats(WEAPONS[p.weapon], p.build).delay);
    p.firing = Math.max(0, p.firing - dt);
    p.cooldown = p.cooldown > 0 ? p.cooldown - dt : 0;
    if (p.regen > 0) p.regen = Math.max(0, p.regen - dt);
    else if (p.hp < 100) p.hp = Math.min(100, p.hp + dt * 20);
    const w = stats(WEAPONS[p.weapon], p.build);
    if (p.reloading > 0) {
      p.reloading -= dt;
      if (p.reloading <= 1e-7) {
        p.reloading = 0;
        p.ammo = w.mag;
      }
    }
    let i = p.bot
      ? botInput(m, p, map, dt)
      : m.tick - p.lastInput > ticks(0.35) || p.disconnected
        ? sanitizeInput({ yaw: p.yaw, pitch: p.pitch })
        : p.input;
    // Never extrapolate a stale trigger into another shot. A real press may
    // arrive one sample early due to the independently phased clocks.
    if (!p.bot && i.fire && m.tick - p.lastInput > ticks(0.07)) i = { ...i, fire: false };
    const held = !p.disconnected && p.intent;
    const tap = held?.tap;
    if (p.intent && !p.disconnected) {
      i = {
        ...i,
        fire: i.fire || p.intent.fire,
        aim: p.intent.fire ? !!p.intent.aim : i.aim,
        jump: i.jump || p.intent.jump,
        reload: i.reload || p.intent.reload,
        slide: !!held.slide,
      };
    }
    p.intent = null;
    // Only the latched edge may initiate a slide. Do not start a stale
    // slide after a sequence was received before attaining running speed.
    if (!held && i.slide) i = { ...i, slide: false };
    const busy = equipment(m, p, held, dt, contacts);
    if (busy) i = { ...i, fire: false, aim: false, reload: false, sprint: false };
    move(p, i, map, dt);
    if (p.breakThrough != null) {
      damageFixture(m, p, BREAKABLES[p.breakThrough], 1);
      p.breakThrough = null;
    }
    if (p.landSpeed > 8.1) {
      const damage = Math.min(p.hp, Math.round(15 * (p.landSpeed - 8.1)));
      if (damage > 0) {
        p.hp -= damage;
        p.regen = 5;
        m.events.push({ type: 'fall', id: p.id, damage, x: p.x, y: p.y, z: p.z });
        if (p.hp <= 0) {
          p.dead = search ? 0 : 3;
          if (search) m.locked = true;
          p.deaths++;
          p.bufferedShot = null;
          continue;
        }
      }
    }
    if (busy) {
      p.bufferedShot = null;
      p.trigger = false;
      continue;
    }
    if ((i.reload || !p.ammo) && p.ammo < w.mag && !p.reloading) p.reloading = w.reload * (readGear(p.gear).perk === 'hands' ? 0.82 : 1);
    if (!p.ammo || p.reloading || p.disconnected) p.bufferedShot = null;
    else if (tap && p.cooldown > 1e-7 && p.cooldown <= 0.05 + 1e-7) p.bufferedShot = { seq: tap };
    p.trigger =
      (i.fire || !!p.bufferedShot) && p.ammo > 0 && p.cooldown <= 1e-7 && !p.reloading && !p.disconnected;
    if (p.trigger) {
      p.shotSeq = p.bufferedShot?.seq || tap || p.seq;
      p.bufferedShot = null;
    }
    if (p.trigger) p.protect = 0;
  }
  // Resolve contact against the same post-movement poses seen by firearms.
  for (const p of contacts) {
    if (p.hp > 0 && !p.disconnected) {
      if (p.windup === 'melee') strike(m, p, map);
      else launch(m, p, p.windup);
    }
    p.windup = null;
  }
  for (const p of m.players.values()) {
    // Both players can fire on the same tick, even when the first shot is lethal.
    if (p.trigger) shoot(m, p, map);
    p.trigger = false;
  }
  if (m.mapName === 'crossing') fieldAid(m, dt);
  if (search) {
    sabotage(m, dt);
    return;
  }
  if (m.rule === 'range') return;
  if (m.rule === 'control' || cityCampaign(m.rule) || m.rule === 'patrol') zoneControl(m, dt);
  if (m.rule === 'confirmed') collectDrops(m, dt, map);
  if (
    !m.time ||
    (!cityCampaign(m.rule) &&
      Math.max(...m.score) >=
        (m.rule === 'frontline'
          ? 40
          : m.rule === 'control'
            ? 60
            : m.rule === 'confirmed'
              ? 20
              : m.rule === 'patrol'
                ? 75
                : m.rule === 'precision'
                  ? 25
                  : 30))
  )
    roundEnd(m);
}
// One network frame: every event from the ticks inside it reaches the players.
export function advanceFrame(m) {
  const events = [];
  for (let i = 0; i < Math.round(NET * RATE); i++) {
    advance(m);
    events.push(...m.events);
  }
  m.events = events;
}
export function applyInput(m, p, v) {
  const i = sanitizeInput(v);
  if (i.seq <= p.seq) return false;
  // A down/up pair can arrive in one tick on a fast touchscreen.
  if (i.fire || i.jump || i.reload || i.slide || i.swap || i.melee || i.throw || i.frag) {
    const hold = p.intent || (p.intent = { fire: false, jump: false, reload: false });
    hold.fire ||= i.fire;
    if (i.fire) hold.aim = i.aim;
    if (i.fire && (i.fireTap || v.fireTap === undefined || !p.input.fire)) hold.tap = i.seq;
    hold.jump ||= i.jump;
    hold.reload ||= i.reload;
    for (const k of ACTIONS) if (i[k] && !p.input[k]) hold[k] = true;
  }
  p.seq = i.seq;
  p.input = i;
  p.lastInput = m.tick;
  return true;
}
const round3 = (v) => Math.round(v * 1000) / 1000;
const round2 = (v) => Math.round(v * 100) / 100;
// Effects need centimetres, not the 17 digits a raw number prints.
const lean = (e) => {
  const out = {};
  for (const k in e) {
    const v = e[k];
    if (v === undefined || (v === null && k !== 'hit')) continue;
    out[k] =
      typeof v !== 'number' || Number.isInteger(v) ? v : k === 'yaw' || k === 'pitch' ? round3(v) : round2(v);
  }
  return out;
};
export function snapshot(m) {
  return {
    type: 'state',
    smokes: m.smokes.map((c) => ({ ...c })),
    projectiles: m.projectiles.map(({ id, kind, x, y, z, ttl }) => ({
      id,
      kind,
      x: round3(x),
      y: round3(y),
      z: round3(z),
      ttl: round3(ttl),
    })),
    mines: m.mines.map(({ owner, arm, ...v }) => ({ ...v, live: arm <= 0 })),
    fires: m.fires.map(({ id, x, y, z, radius }) => ({ id, x, y, z, radius })),
    matchId: m.matchId,
    drops: m.drops.map((t) => ({ ...t, x: round3(t.x), z: round3(t.z), ttl: round3(t.ttl) })),
    tick: m.tick,
    time: round3(m.time),
    score: [...m.score],
    zone:
      m.rule === 'sabotage'
        ? {
            ...m.zone,
            sites: m.zone.sites.map((s) => ({ ...s })),
            alive: aliveTeams(m),
            pause: round3(m.zone.pause),
            progress: round3(m.zone.progress),
            ...(m.zone.shutters
              ? {
                  shutters: [...m.zone.shutters],
                  broken: [...m.zone.broken],
                  wins: [...m.zone.wins],
                  held: [...m.zone.held],
                }
              : {}),
          }
        : m.mapName === 'crossing'
          ? {
              ...m.zone,
              held: m.zone.held.map(round3),
              remaining: round3(m.zone.remaining),
              shutters: [...m.zone.shutters],
              wins: [...m.zone.wins],
              broken: [...m.zone.broken],
            }
          : m.rule === 'patrol'
            ? { ...m.zone, remaining: round3(m.zone.remaining) }
            : { ...m.zone },
    rule: m.rule,
    round: m.round,
    finished: round3(m.finished),
    events: m.events.map(lean),
    players: Array.from(m.players.values(), (p) => ({
      id: p.id,
      name: p.name,
      x: round3(p.x),
      z: round3(p.z),
      y: round3(p.y),
      vx: round2(p.vx),
      vz: round2(p.vz),
      vy: round2(p.vy),
      yaw: round3(p.yaw),
      pitch: round3(p.pitch),
      hp: Math.ceil(p.hp),
      ammo: p.ammo,
      kills: p.kills,
      grounded: p.grounded,
      confirms: p.confirms,
      denies: p.denies,
      held: round3(p.held),
      deaths: p.deaths,
      team: p.team,
      bot: p.bot,
      skill: p.bot ? p.profile.skill : null,
      archetype: p.bot ? p.profile.name : null,
      dead: round3(p.dead),
      protect: round3(p.protect),
      reloading: round3(p.reloading),
      crouch: p.crouch,
      aim: p.aim,
      sprint: p.sprint,
      voice: p.voice,
      weapon: p.weapon,
      primary: p.primary,
      secondary: p.weapon === 'ROOK',
      stowedAmmo: p.stowedAmmo,
      swapping: round3(p.swapping),
      melee: round3(p.melee),
      throwing: round3(p.throwing),
      throwingKind: p.throwingKind,
      grenades: p.grenades,
      frags: p.frags,
      gear: p.gear,
      blind: round2(p.blind || 0),
      build: p.build,
      seq: p.seq,
      jumpHeld: p.jumpHeld,
      slide: round3(p.slide),
      slideLock: round3(p.slideLock),
      life: p.life,
      firing: round3(p.firing),
      disconnected: !!p.disconnected,
    })),
  };
}
