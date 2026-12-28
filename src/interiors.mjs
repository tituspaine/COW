// Coordinates are shared by the renderer and the authoritative controller.
// x/z designate the center of the footprint; y is always the bottom face.
export const LEVEL = 3.2;
export const CITY = Object.freeze({ minX: -84, maxX: 41, minZ: -72, maxZ: 72 });
const RUN = 4.8,
  STAIR_WIDTH = 1.8,
  TREAD = 0.3,
  RISER = 0.2;
export const BREAKABLES = [];
export const BUILDINGS = [];
export const BASEMENTS = [];
// Feet positions in the approach lane in front of the powered clinic lockers.
export const AID = [];
// Electrical panels sit inside the wall's player clearance. Bullets hit
// their actual face, while the partitions remain the movement blockers.
function panelLayout(b) {
  const result = [];
  const radius = b.w / 2;
  for (let floor = b.basement ? -LEVEL : 0; floor < b.h; floor += LEVEL) {
    for (const side of [-1, 1]) {
      const main = floor === 0 && side === -Math.sign(b.z);
      const fitted =
        main || floor < 0 || b.x < -45 || (b.id + Math.sign(floor) + (side > 0 ? 1 : 0)) % 3 !== 1;
      if (!fitted) continue;
      const electric = main || floor < 0 || b.x < -45 || b.id % 3 === 1;
      result.push({
        kind: electric ? 'cabinet' : 'bookcase',
        building: b.id,
        side,
        floor,
        x: b.x + (radius + 0.87) * 0.5,
        y: floor + (electric ? 0.32 : 0.095),
        z: b.z + side * 0.128,
        w: Math.min(2.53, radius - 1.59),
        h: electric ? 2.07 : 2.49,
        d: 0.1,
      });
    }
  }
  return result;
}
// Preserve the original six address and break IDs before adding the
// freight depots, north and south market streets and the custom houses.
// A specific address owns its use, frontage and ground-floor fittings.
// Upper rooms have a separate use from the shop underneath.
const premises = [
  ['Beacon Radio', 3, 0x1a5962],
  ['Pier Pharmacy', 1, 0x287466],
  ['Line Five', 0, 0xa95728],
  ['Quayside Foods', 2, 0x942d29],
  ['Harbor Signal', 3, 0x315771],
  ['Generator House', 0, 0xa87632],
  ['Dry Dock Tools', 0, 0xb36532],
  ['Cable & Coil', 3, 0x325664],
  ['Yard Supply', 2, 0x735527],
  ['The Dispensary', 1, 0x28706e],
  ['North Market', 2, 0x883832],
  ['Small Hours FM', 3, 0x3c556d],
  ['Ferry First Aid', 1, 0x1a6a64],
  ['The Chandlery', 0, 0xad6030],
  ['West Crane Co.', 0, 0x8c4d2b],
  ['Union Stores', 2, 0x6e6327],
  ['Foundry Medical', 1, 0x287367],
  ['Tide Wireless', 3, 0x53487a],
  ['Square Hardware', 0, 0x844735],
  ['Salt & Olive', 2, 0xa0492b],
  ['South Clinic', 1, 0x176853],
  ['Customs Radio', 3, 0x264e76],
];
const mirrored = (plots) => [-1, 1].flatMap((side) => plots.map(([x, z, w, d]) => [x, z * side, w, d]));
const addresses = [
  ...mirrored([
    [-16.5, 17, 8, 10],
    [16.5, 17, 8, 10],
    [-35, 16, 7, 12],
  ]),
  ...mirrored([
    [-71, 16, 10, 12],
    [-54, 16, 8, 10],
    [-71, 40, 8, 10],
    [-54, 40, 10, 12],
    [-34, 53, 9, 12],
    [-13, 53, 8, 10],
    [10, 53, 10, 12],
    [30, 53, 8, 10],
  ]),
];
for (const [x, z, w, d] of addresses) {
  const side = Math.sign(z);
  const basement = x === -35,
    pieces = [],
    h = 2 * LEVEL,
    radius = w / 2,
    end = d / 2;
  const shaft = -radius + 1.15,
    left = shaft - STAIR_WIDTH / 2,
    right = shaft + STAIR_WIDTH / 2;
  const building = { id: BUILDINGS.length, x, z, w, d, h, basement, pieces, stairX: x + shaft };
  [building.title, building.trade, building.accent] = premises[building.id];
  AID.push({ x: x + radius * 0.59, y: 0, z: z - side * (end - 2.4), building: building.id });
  building.panels = panelLayout(building);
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

// Fixtures share collision and shot bounds with the rendered shell. Append
// internal glass after all original openings so older break IDs stay stable.
for (const b of BUILDINGS) {
  const R = b.w / 2,
    D = b.d / 2;
  const entry = -Math.sign(b.z);
  const place = (kind, x, y, z, w, h, d, side, trade) => {
    const p = { kind, x: b.x + x, y, z: b.z + z, w, h, d, side, trade };
    if (kind === 'glass') {
      p.screen = true;
      p.breakId = BREAKABLES.length;
      BREAKABLES.push(p);
    }
    b.pieces.push(p);
    return p;
  };
  for (let level = b.basement ? -1 : 0; level < 2; level++) {
    const y = level * LEVEL;
    for (const side of [-1, 1]) {
      const front = side === entry,
        clinic = front && level === 0;
      const use = level < 0 ? 3 : level === 0 ? b.trade : (b.id + (front ? 0 : 1)) % 4;
      const cx = R * 0.59,
        span = R - 0.41 * 2 - 1.06;
      const screen = !clinic && (use === 1 || use === 2);
      const depth = screen && D === 5 ? 0.6 : use === 0 ? 0.98 : use === 3 ? 0.8 : 0.72;
      const tall = use === 1 ? 1.15 : use === 3 ? 0.86 : 1;
      const center = side * (D - (screen ? (D === 5 ? 1.62 : 1.95) : 0.32 + depth * 0.5));
      // Inset cupboards and display backs sit behind the work surface.
      place('stock', cx, y + tall, side * (D - 0.37), span - 0.08, 1.61, 0.29, -side, use);
      const work = place(
        ['bench', 'dispensary', 'till', 'studio'][use],
        cx,
        y,
        center,
        span,
        tall,
        depth,
        -side,
        use,
      );
      work.aid = clinic;
      if (screen) {
        // A real impact opens a firing line above the service counter.
        place(
          'glass',
          cx,
          y + tall + 0.04,
          center - side * (depth * 0.5 - 0.025),
          span - 0.16,
          1.16,
          0.043,
          -side,
          use,
        );
      }
      // A side return, low reading bench, or parcel station changes the
      // approach to the breaker while preserving the central stair passage.
      if (use === 0 || use === 3) {
        const width = use === 0 ? R - 1.68 : 1.4;
        place(
          use === 0 ? 'drawers' : 'benchSeat',
          1.19 + width / 2,
          y,
          side * 0.64,
          width,
          use === 0 ? 0.87 : 0.49,
          0.77,
          side,
          use,
        );
      } else if (R >= 4) {
        place(
          use === 1 ? 'locker' : 'bins',
          R - 0.65,
          y,
          side * 0.68,
          0.79,
          use === 1 ? 1.85 : 0.79,
          0.85,
          side,
          use,
        );
      }
      // Stairwell cladding and seats are entirely outside the 0.72m player
      // route. Clear both landings, including the transverse AI path.
      if (front && R >= 4 && (level !== 0 || use !== 1)) {
        const kind = level > 0 ? 'sofa' : 'benchSeat';
        place(kind, -R + 2.52, y, side * 1.2, 0.61, 0.48, 1.92, side, use);
        if (level > 0) place('backrest', -R + 2.29, y + 0.48, side * 1.2, 0.16, 0.49, 1.92, side, use);
      }
      // Larger workshops and apartments gain an separate sleeping alcove
      // or a row of full-height metal lockers opposite the shop display.
      if (level > 0 && D === 6) {
        place('bed', -R * 0.58, y, side * 5.06, 2.05, 0.53, 1.24, -side, use);
        place('headboard', -R * 0.58 - 0.95, y + 0.53, side * 5.06, 0.15, 0.6, 1.24, -side, use);
      } else if (D === 6 && !front && use !== 1) {
        place('lockers', -R * 0.58, y, side * 5.33, 1.88, 2.22, 0.84, -side, use);
      } else if (!front || level > 0) {
        place('shelf', -R * 0.58, y, side * (D - 0.49), R - 1.93, 1.74, 0.55, -side, use);
      }
    }
  }
}

// Alley props share the exterior wall's broad phase. Leave every entry clear.
for (const b of BUILDINGS) {
  if (b.id % 4 === 0) continue;
  const side = b.id % 2 ? 1 : -1;
  const count = 1 + (b.id % 3);
  for (let j = 0; j < count; j++) {
    const can = j === 0 && b.id % 5 !== 0;
    const w = can ? 0.59 : 0.45 + 0.04 * j;
    b.pieces.push({
      kind: can ? 'dustbin' : 'refuse',
      street: can ? 2 : 1,
      x: b.x - b.w * 0.5 - w / 2 - 0.045,
      y: 0,
      z: b.z + side * (b.d * 0.5 - 1.38 - j * 0.61),
      w,
      d: w,
      h: can ? 0.9 : w * 1.06,
    });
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
// Coarse building lookup for motion and a hierarchy of bounding boxes
// for hitscan. These structures are immutable and shared by every room.
const sectors = new Map(),
  cell = (n) => Math.floor(n / 12);
for (const b of BUILDINGS) {
  for (let i = cell(b.x - b.w / 2 - 1.8); i <= cell(b.x + b.w / 2 + 1.8); i++) {
    for (let j = cell(b.z - b.d / 2 - 1.8); j <= cell(b.z + b.d / 2 + 1.8); j++) {
      const k = i * 64 + j;
      if (!sectors.has(k)) sectors.set(k, []);
      sectors.get(k).push(b);
    }
  }
}
export function nearBuilding(x, z) {
  const bucket = sectors.get(cell(x) * 64 + cell(z));
  if (bucket) for (const b of bucket) if (contains(b, x, z, 1.8)) return b;
}
function volume(parts) {
  let x0 = Infinity,
    y0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity,
    z1 = -Infinity;
  for (const p of parts) {
    x0 = Math.min(x0, p.x - p.w / 2);
    x1 = Math.max(x1, p.x + p.w / 2);
    z0 = Math.min(z0, p.z - p.d / 2);
    z1 = Math.max(z1, p.z + p.d / 2);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y + p.h);
  }
  const v = {
    x: (x0 + x1) / 2,
    z: (z0 + z1) / 2,
    y: y0 - EPS,
    w: x1 - x0 + EPS * 2,
    d: z1 - z0 + EPS * 2,
    h: y1 - y0 + EPS * 2,
  };
  if (parts.length <= 6) v.parts = parts;
  else {
    const key = v.w > v.d ? (v.w > v.h ? 'x' : 'y') : v.d > v.h ? 'z' : 'y';
    parts.sort((a, b) => a[key] - b[key]);
    const middle = parts.length >> 1;
    v.left = volume(parts.slice(0, middle));
    v.right = volume(parts.slice(middle));
  }
  return v;
}
const cityTree = volume(
  BUILDINGS.flatMap((b) => b.pieces.concat(b.panels.filter((p) => p.kind === 'cabinet'))),
);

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
function cast(node, x, y, z, dx, slope, dz, map, max, contact, seeGlass) {
  if (boxDepth(node, x, y, z, dx, slope, dz) >= max) return max;
  if (!node.parts) {
    const d = cast(node.left, x, y, z, dx, slope, dz, map, max, contact, seeGlass);
    return cast(node.right, x, y, z, dx, slope, dz, map, d, contact, seeGlass);
  }
  for (const part of node.parts) {
    if (broken(map, part) || (seeGlass && part.kind === 'glass')) continue;
    const n = boxDepth(part, x, y, z, dx, slope, dz);
    if (n < max) {
      max = n;
      if (contact) contact.piece = part;
    }
  }
  return max;
}
export function interiorRay(x, y, z, dx, slope, dz, map, max, contact, seeGlass) {
  return cast(cityTree, x, y, z, dx, slope, dz, map, max, contact, seeGlass);
}
