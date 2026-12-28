import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stats, cleanBuild, cleanBuilds, standard, encodeBuild, decodeBuild } from '../src/armory.mjs';
import { advance, justStarted } from './steps.mjs';
import { WEAPONS, createMatch, addPlayer, snapshot, applyInput } from '../src/sim.mjs';

test('Server validates every digit and rejects unsupported parts without accepting stat overrides', () => {
  for (const raw of [null, 1111111, {}, ['0000000'], '9999999', '123', '2222226', '3333333', '2222225\n'])
    assert.equal(cleanBuild(raw), standard);
  assert.deepEqual(cleanBuilds({ ARK: '0120125', VELA: { mag: 999, damage: 400 } }), {
    VELA: standard,
    ARK: '0120125',
    TERN: standard,
    WASP: standard,
    MAKO: standard,
    HERON: standard,
  });
  assert.equal(decodeBuild('C1-VELA-2222222-94'), null);
  assert.equal(decodeBuild('C1-COPY-0000000-00'), null);
  assert.deepEqual(decodeBuild(encodeBuild('TERN', '1201204', 'dot', '#58e6ff')), {
    id: 'TERN',
    code: '1201204',
    shape: 'dot',
    tint: '#58e6ff',
  });
});
test('All configurations keep damage, cadence and movement bounded; finish is cosmetic', () => {
  for (const gun of Object.values(WEAPONS)) {
    assert.deepEqual(stats(gun), { ...gun, ads: 1, zoom: 1, mobility: 1, recoil: 1 });
    for (let i = 0; i < 3 ** 6; i++) {
      const code = i.toString(3).padStart(6, '0');
      const w = stats(gun, code + '0');
      assert.deepEqual(stats(gun, code + '5'), w);
      assert.equal(w.damage, gun.damage);
      assert.equal(w.delay, gun.delay);
      assert.ok(w.mobility >= 0.9 && w.mobility <= 1.08);
      assert.ok(w.ads > 0.55 && w.ads < 1.7);
      assert.ok(w.recoil >= 0.72 && w.recoil <= 1.25);
      assert.ok(Number.isInteger(w.mag));
    }
  }
});
test('Equipped magazine and reload are authoritative and persist through respawn', () => {
  for (const key of Object.keys(WEAPONS)) {
    const m = createMatch('harbor', 'team', 0),
      code = '0120213';
    addPlayer(m, 'local', 'Alpha', key, false, undefined, { [key]: code });
    const p = m.players.get('local'),
      w = stats(WEAPONS[key], code);
    assert.equal(snapshot(m).players[0].build, code);
    assert.equal(p.ammo, w.mag);
    assert.ok(w.mag > WEAPONS[key].mag);
    p.ammo = 1;
    applyInput(m, p, { reload: true, seq: 1 });
    advance(m);
    justStarted(p.reloading, w.reload);
    p.hp = 0;
    p.dead = 0.01;
    advance(m);
    assert.equal(p.ammo, w.mag);
  }
});
