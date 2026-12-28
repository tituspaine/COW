// Hit volumes are posed from the same stance values that drive the visible
// skeleton. Local axes: r = right, u = up, f = toward the muzzle.
const LEG = 0.424;
const zone = (part, a, b, r) => ({ part, a, b, r });
export function hitZones(q) {
  const duck = q.crouch ? 1 : 0,
    slide = q.slide > 0 ? 1 : 0,
    run = q.sprint && !q.aim ? 1 : 0;
  const hip = 0.922 - 0.344 * duck - 0.119 * slide,
    back = -0.091 * duck;
  const lean = 0.158 + 0.17 * duck + 0.104 * run - 0.14 * slide,
    s = Math.sin(lean),
    c = Math.cos(lean);
  const spine = (r, h, f) => [r, hip + 0.047 + h * c - f * s, back + h * s + f * c];
  const zones = [
    zone('head', spine(0, 0.68, 0.05), spine(0, 0.735, 0.05), 0.135),
    zone('chest', spine(-0.07, 0.36, 0.01), spine(0.07, 0.36, 0.01), 0.19),
    zone('stomach', [0, hip - 0.02, back], spine(0, 0.14, 0), 0.165),
  ];
  // Shoulders, elbows and hands follow the weapon's vertical angle.
  const tilt = Math.max(-0.7, Math.min(0.7, q.pitch || 0)) * 0.82 - 0.49 * run,
    ts = Math.sin(tilt),
    tc = Math.cos(tilt);
  const chest = spine(0, 0.45, 0);
  const arm = (r, u, f) => [r, chest[1] + u * tc + f * ts, chest[2] + f * tc - u * ts];
  for (const [shoulder, elbow, hand] of [
    [arm(-0.204, 0, 0), arm(-0.17, -0.17, 0.27), arm(0.03, -0.06, 0.52)],
    [arm(0.204, 0, 0), arm(0.27, -0.24, 0.12), arm(0.096, -0.09, 0.29)],
  ])
    zones.push(zone('arm', shoulder, elbow, 0.062), zone('arm', elbow, hand, 0.052));
  // Same two-bone solution as the animated legs, without the step phase.
  const pace = Math.min(1, Math.hypot(q.vx || 0, q.vz || 0) / 5);
  for (const side of [-1, 1]) {
    const reach = 0.088 * duck + side * 0.09 + slide * (side > 0 ? 0.47 : -0.12),
      drop = Math.max(0.12, hip - 0.096),
      bend = Math.acos(Math.min(0.999, Math.hypot(drop, reach) / (2 * LEG))),
      thigh = Math.atan2(reach, drop) + bend;
    const top = [side * 0.099, hip, back],
      knee = [side * (0.11 + 0.03 * duck), hip - LEG * Math.cos(thigh), back + LEG * Math.sin(thigh)],
      foot = [side * (0.13 + 0.05 * duck), 0.1, back + reach];
    zones.push(zone('leg', top, knee, 0.09 + 0.02 * pace), zone('leg', knee, foot, 0.066 + 0.045 * pace));
  }
  return zones;
}
// Distance along a unit ray to a capsule, or Infinity.
function capsule(ox, oy, oz, dx, dy, dz, a, b, r) {
  const bx = b[0] - a[0],
    by = b[1] - a[1],
    bz = b[2] - a[2],
    ax = ox - a[0],
    ay = oy - a[1],
    az = oz - a[2];
  const bb = bx * bx + by * by + bz * bz,
    bd = bx * dx + by * dy + bz * dz,
    ba = bx * ax + by * ay + bz * az,
    da = dx * ax + dy * ay + dz * az,
    aa = ax * ax + ay * ay + az * az;
  const A = bb - bd * bd,
    B = bb * da - ba * bd,
    C = bb * aa - ba * ba - r * r * bb,
    H = B * B - A * C;
  if (A > 1e-9 && H >= 0) {
    const t = (-B - Math.sqrt(H)) / A,
      y = ba + t * bd;
    if (y > 0 && y < bb) return t >= 0 ? t : Infinity;
  }
  let best = Infinity;
  for (const e of [a, b]) {
    const x = ox - e[0],
      y = oy - e[1],
      z = oz - e[2],
      k = x * dx + y * dy + z * dz,
      h = k * k - (x * x + y * y + z * z - r * r);
    if (h >= 0) {
      const t = -k - Math.sqrt(h);
      if (t >= 0 && t < best) best = t;
    }
  }
  return best;
}
// The caller works in horizontal distance, with slope = rise over run.
export function traceBody(x, y, z, dx, slope, dz, q, max) {
  const ox = x - q.x,
    oz = z - q.z;
  const along = -(ox * dx + oz * dz),
    side = ox * dz - oz * dx;
  if (Math.abs(side) > 0.95 || along < -0.95 || along > max + 0.95) return null;
  const n = Math.hypot(1, slope),
    sin = Math.sin(q.yaw || 0),
    cos = Math.cos(q.yaw || 0);
  const local = (wx, wz) => [wx * cos - wz * sin, -wx * sin - wz * cos];
  const [or, of] = local(ox, oz),
    [dr, df] = local(dx / n, dz / n),
    oy = y - (q.y || 0);
  let hit = null;
  for (const { part, a, b, r } of hitZones(q)) {
    const t = capsule(or, oy, of, dr, slope / n, df, a, b, r) / n;
    if (t < max) {
      hit = { distance: t, part, headshot: part === 'head' };
      max = t;
    }
  }
  return hit;
}
