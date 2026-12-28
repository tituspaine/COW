import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { MAPS } from '../src/sim.mjs';
import { CITY } from '../src/interiors.mjs';
test('the architecture pack holds every model the maps place', () => {
  const raw = zlib.gunzipSync(fs.readFileSync('public/arch.bin')),
    size = raw.readUInt32LE(0),
    head = JSON.parse(raw.subarray(4, 4 + size).toString());
  const source = fs.readFileSync('src/skyline.mjs', 'utf8');
  for (const name of ['baybrick', 'bayshutter', 'baybalcony', 'bayplain', 'cornice', 'corner', 'escape', 'tank', 'hvac', 'stairhead', 'mast', 'chimney', 'skylight', 'wpanel', 'wblank', 'wdoor', 'wroof', 'gantry']) {
    assert.ok(source.includes("'" + name + "'"), name + ' is placed');
    const m = head[name];
    assert.equal(m.p[1] % 3, 0);
    assert.equal(m.p[1] / 3, m.uv[1] / 2);
    assert.ok(4 + size + m.i[0] + m.i[1] * 2 <= raw.length);
  }
});
test('the far street stands clear of the ground players can reach', () => {
  assert.ok(89 - 1.7 > CITY.maxZ + 12);
  assert.equal(MAPS.harbor.blocks.filter((b) => b[5] === 'warehouse').length, 4);
});
