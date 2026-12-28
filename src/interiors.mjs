// Coordinates are shared by the renderer and the authoritative controller.
// x/z designate the center of the footprint; y is always the bottom face.
export const LEVEL = 3.2;
const RUN = 4.8,
  STAIR_WIDTH = 1.8,
  TREAD = 0.3,
  RISER = 0.2;
export const BREAKABLES = [];
export const BUILDINGS = [];
export const BASEMENTS = [];
for (const side of [-1, 1]) {
  for (const [x, z, w, d] of [
    [-16.5, 17 * side, 8, 10],
    [16.5, 17 * side, 8, 10],
    [-35, 16 * side, 7, 12],
  ]) {
    const basement = x === -35,
      pieces = [],
      h = 2 * LEVEL,
      radius = w / 2,
      end = d / 2;
    const shaft = -radius + 1.15,
      left = shaft - STAIR_WIDTH / 2,
      right = shaft + STAIR_WIDTH / 2;
    const building = { id: BUILDINGS.length, x, z, w, d, h, basement, pieces, stairX: x + shaft };
    BUILDINGS.push(building);
    if (basement) BASEMENTS.push({ x, z, w, d });
    function add(kind, cx, y, cz, width, height, depth) {
      const part = { kind, x: x + cx, y, z: z + cz, w: width, h: height, d: depth };
      if (kind === 'door' || kind === 'glass') {
        part.breakId = BREAKABLES.length;
        BREAKABLES.push(part);
      }
      pieces.push(part);
    }
    function floor(y, opening) {
      if (!opening) {
        add('floor', 0, y - 0.16, 0, w, 0.16, d);
        return;
      }
      // The opening is real: there is no floor plane under the descending stair.
      const margin = (d - RUN) / 2;
      for (const s of [-1, 1]) add('floor', 0, y - 0.16, s * (end - margin / 2), w, 0.16, margin);
      add('floor', (-radius + left) / 2, y - 0.16, 0, radius + left, 0.16, RUN);
      add('floor', (radius + right) / 2, y - 0.16, 0, radius - right, 0.16, RUN);
    }
    function flight(y) {
      for (let j = 0; j < 16; j++) {
        add('step', shaft, y + j * RISER, RUN / 2 - (j + 0.5) * TREAD, STAIR_WIDTH, RISER, TREAD);
      }
      add('partition', right + 0.07, y, 0, 0.14, LEVEL, RUN);
    }
    function divide(y) {
      // Interior rooms separated by a partition with a central passage.
      add('partition', (radius + 1.03) / 2, y, 0, radius - 1.03, LEVEL, 0.15);
      add('lintel', (1.03 + right) / 2, y + 2.57, 0, 1.03 - right, 0.63, 0.15);
    }
    function glazing(cx, y, cz, width, depth) {
      add('sill', cx, y, cz, width, 0.58, depth);
      add('glass', cx, y + 0.58, cz, width < 0.25 ? 0.044 : width, 2.06, depth < 0.25 ? 0.044 : depth);
      add('lintel', cx, y + 2.64, cz, width, LEVEL - 2.64, depth);
    }
    if (basement) {
      floor(-LEVEL, false);
      flight(-LEVEL);
      divide(-LEVEL);
      for (const s of [-1, 1]) {
        add('wall', s * (radius - 0.1), -LEVEL, 0, 0.2, LEVEL, d);
        add('wall', 0, -LEVEL, s * (end - 0.1), w - 0.4, LEVEL, 0.2);
      }
    }
    for (let level = 0; level < 2; level++) {
      const y = level * LEVEL;
      floor(y, basement || level > 0);
      flight(y);
      divide(y);
      add('wall', -radius + 0.1, y, 0, 0.2, LEVEL, d);
      add('wall', radius - 0.1, y, 0, 0.2, LEVEL, 2.1);
      for (const s of [-1, 1]) {
        const face = s * (end - 0.1),
          span = radius - 1.15;
        for (const j of [-1, 1]) add('wall', j * (1.05 + span * 0.5), y, face, span - 0.2, LEVEL, 0.2);
        if (level === 0) {
          add('lintel', 0, y + 2.58, face, 2.3, LEVEL - 2.58, 0.2);
          if (s === side) add('door', 0, y, face, 2.3, 2.58, 0.1);
        } else glazing(0, y, face, 2.3, 0.2);
        const margin = end - 3.65;
        add('wall', radius - 0.1, y, s * (end - margin * 0.5), 0.2, LEVEL, margin);
        glazing(radius - 0.1, y, s * 2.35, 0.2, 2.6);
      }
    }
    floor(h, true);
    for (const s of [-1, 1]) {
      add('rail', s * (radius - 0.08), h, 0, 0.16, 0.62, d);
      add('rail', 0, h, s * (end - 0.08), w - 0.32, 0.62, 0.16);
    }
    add('rail', right + 0.07, h, 0, 0.14, 0.78, RUN);
  }
}

const EPS = 1e-6,
  R = 0.36,
  MAX_STEP = 0.225;
const contains = (p, x, z, r = 0) =>
  Math.abs(x - p.x) < p.w / 2 + r - EPS && Math.abs(z - p.z) < p.d / 2 + r - EPS;
export function basementAt(x, z) {
  return BASEMENTS.some((part) => contains(part, x, z));
}
export function nearBuilding(x, z) {
  return BUILDINGS.find((b) => contains(b, x, z, 1.8));
}
const broken = (map, s) => s.breakId !== undefined && map.broken?.includes(s.breakId);
const broadFoot = (s) => s.kind !== 'floor' && s.kind !== 'step';

// Sweep in short increments so even sprinting uphill at 20 Hz only needs to
// clear one riser in each substep. Horizontal contact and vertical support
// are separate: players can move freely both above and below the same slab.
function canStep(p, x, z, b, map, actorHeight) {
  const stomp = p.grounded ? MAX_STEP : 0.002;
  for (const part of b.pieces) {
    if (!contains(part, x, z, broadFoot(part) ? R : 0) || broken(map, part)) continue;
    if (part.y + part.h <= p.y + stomp + EPS || part.y >= p.y + actorHeight - EPS) continue;
    if (part.kind === 'glass' && p.y >= part.y - EPS && p.y + actorHeight <= part.y + part.h + EPS) {
      if (!p.grounded || p.breakThrough === part.breakId) {
        p.breakThrough = part.breakId;
        continue;
      }
    }
    return false;
  }
  return true;
}
export function moveIndoors(p, dx, dz, dt, b, map, streetBlocked) {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / 0.15));
  const actorHeight = p.crouch ? 1.36 : 1.8;
  let stopX = false,
    stopZ = false;
  for (let i = 0; i < steps; i++) {
    const x = p.x + dx / steps,
      z = p.z + dz / steps;
    const time = dt / steps;
    if (!stopX && dx) {
      if (!streetBlocked(x, p.z) && canStep(p, x, p.z, b, map, actorHeight)) p.x = x;
      else stopX = true;
    }
    if (!stopZ && dz) {
      if (!streetBlocked(p.x, z) && canStep(p, p.x, z, b, map, actorHeight)) p.z = z;
      else stopZ = true;
    }
    let floor = b.basement && contains(b, p.x, p.z) ? -LEVEL : 0;
    let ceiling = Infinity;
    for (const part of b.pieces) {
      if (
        !contains(part, p.x, p.z, broadFoot(part) ? R : 0.00001) ||
        broken(map, part) ||
        (part.breakId === p.breakThrough && part.kind === 'glass')
      )
        continue;
      const top = part.y + part.h;
      if (top <= p.y + (p.grounded ? MAX_STEP : 0.002) + EPS) floor = Math.max(floor, top);
      else if (part.y >= p.y + actorHeight - EPS) ceiling = Math.min(ceiling, part.y - actorHeight);
    }
    if (p.grounded && p.y - floor <= MAX_STEP + EPS) {
      p.y = floor;
      p.vy = 0;
      continue;
    }
    p.grounded = false;
    p.y += p.vy * time - 5.85 * time * time;
    p.vy -= 11.7 * time;
    if (p.y > ceiling) {
      p.y = ceiling;
      p.vy = 0;
    }
    if (p.y <= floor + EPS && p.vy <= 0) {
      p.landSpeed = Math.max(p.landSpeed || 0, -p.vy);
      p.y = floor;
      p.vy = 0;
      p.grounded = true;
    }
  }
  return [stopX, stopZ];
}

// Parametric depth is the horizontal distance, matching the existing weapon
// ray and player hitboxes. A finite lower bound matters for ceilings and stairs.
function boxDepth(o, x, y, z, dx, dy, dz, low = o.y) {
  let near = 0,
    far = Infinity;
  if (Math.abs(dx) < 1e-8) {
    if (Math.abs(x - o.x) > o.w * 0.5) return Infinity;
  } else {
    const a = (o.x - o.w * 0.5 - x) / dx,
      c = (o.x + o.w * 0.5 - x) / dx;
    near = Math.max(near, Math.min(a, c));
    far = Math.max(a, c);
  }
  if (Math.abs(dz) < 1e-8) {
    if (Math.abs(z - o.z) > o.d * 0.5) return Infinity;
  } else {
    const a = (o.z - o.d * 0.5 - z) / dz,
      c = (o.z + o.d * 0.5 - z) / dz;
    near = Math.max(near, Math.min(a, c));
    far = Math.min(far, Math.max(a, c));
  }
  if (near > far) return Infinity;
  const high = o.y === undefined ? o.h + 0.8 : o.y + o.h;
  if (Math.abs(dy) < 1e-8) return y < low || y > high ? Infinity : near;
  const a = (low - y) / dy,
    c = (high - y) / dy;
  near = Math.max(near, Math.min(a, c));
  far = Math.min(far, Math.max(a, c));
  return near <= far ? near : Infinity;
}
export function interiorRay(x, y, z, dx, slope, dz, map, max, contact, seeGlass) {
  for (const b of BUILDINGS) {
    if (boxDepth(b, x, y, z, dx, slope, dz, b.basement ? -3.36 : -0.16) >= max) continue;
    for (const part of b.pieces) {
      if (broken(map, part) || (seeGlass && part.kind === 'glass')) continue;
      const n = boxDepth(part, x, y, z, dx, slope, dz);
      if (n < max) {
        max = n;
        if (contact) contact.piece = part;
      }
    }
  }
  return max;
}
