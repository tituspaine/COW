import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, blocked, matchMap, routeTo, DISTRICT, CROSSING, SABOTAGE_SITES, RANGE } from '../src/sim.mjs';
import { PARKED } from '../src/parked.mjs';
import { BUILDINGS } from '../src/interiors.mjs';
const solid = (b) => typeof b[6] === 'string';
test('parked vehicles overlap nothing and leave room to walk around them', () => {
  for (const [name, m] of Object.entries(MAPS)) {
    const own = m.blocks.filter((b) => solid(b) && b[6][0] === 'p'),
      rest = m.blocks.filter((b) => !solid(b));
    assert.equal(own.length, PARKED[name].length);
    for (const a of own) {
      const car = Math.max(a[2], a[3]) > 3;
      for (const b of [...rest, ...own.filter((c) => c !== a && (car || Math.max(c[2], c[3]) > 3))]) {
        const gx = Math.abs(a[0] - b[0]) - (a[2] + b[2]) / 2,
          gz = Math.abs(a[1] - b[1]) - (a[3] + b[3]) / 2,
          gap = Math.max(gx, gz);
        assert.ok(gap >= (car ? 0.9 : 0), name + ' ' + a + ' near ' + b + ' gap ' + gap.toFixed(2));
      }
    }
  }
});
test('parked vehicles keep objectives, doors and the firing lane clear', () => {
  const gap = (b, x, z) => Math.hypot(Math.max(0, Math.abs(b[0] - x) - b[2] / 2), Math.max(0, Math.abs(b[1] - z) - b[3] / 2));
  for (const b of MAPS.crossing.blocks.filter(solid)) {
    for (const z of [...DISTRICT, ...CROSSING]) assert.ok(gap(b, z.x, z.z) > z.radius, b + ' in ' + z.name);
    for (const z of SABOTAGE_SITES) assert.ok(gap(b, z.x, z.z) > z.radius + 1, String(b));
    if (Math.max(b[2], b[3]) > 3)
      for (const h of BUILDINGS) assert.ok(Math.max(Math.abs(b[0] - h.x) - (b[2] + h.w) / 2, Math.abs(b[1] - h.z) - (b[3] + h.d) / 2) > 2, b + ' blocks ' + h.id);
  }
  for (const b of MAPS.harbor.blocks.filter(solid)) assert.ok(!(Math.abs(b[0] - RANGE.x) - b[2] / 2 < 3.2 && b[1] + b[3] / 2 > 2), 'range lane ' + b);
});
test('every open spot near a vehicle still has a route to the middle', () => {
  for (const name of Object.keys(MAPS)) {
    const map = matchMap(name);
    let tried = 0;
    for (const b of MAPS[name].blocks.filter((q) => solid(q) && q[6][0] === 'p'))
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = b[0] + dx * (b[2] / 2 + 0.95),
          z = b[1] + dz * (b[3] / 2 + 0.95);
        if (blocked(x, z, map, 0.5)) continue;
        tried++;
        assert.ok(routeTo({ x, z, y: 0 }, { x: 0, z: name === 'crossing' ? 12 : 0, y: 0 }, map), name + ' ' + x + ',' + z);
      }
    assert.ok(tried > 20);
  }
});
