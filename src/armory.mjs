// Stable wire order. Each index maps to a bounded factory part. Numeric modifiers
// are computed locally from these tables on both ends of the connection.
export const slots = ['Stock', 'Barrel', 'Magazine', 'Muzzle', 'Optic', 'Grip', 'Finish'];
export const catalog = [
  [
    ['Field', 'Balanced support', {}],
    ['Skeleton', 'Faster movement and aim, more kick', { mobility: 1.045, ads: 1.09, recoil: 1.13 }],
    ['Anchor', 'Tames kick at the cost of speed', { mobility: 0.96, ads: 0.93, recoil: 0.88 }],
  ],
  [
    ['Service', 'Factory reach', {}],
    [
      'Short',
      'Quick handling with less reach',
      { falloff: 0.82, range: 0.9, ads: 1.11, mobility: 1.025, spread: 1.06 },
    ],
    [
      'Extended',
      'More reach and accuracy, slower handling',
      { falloff: 1.19, range: 1.1, ads: 0.89, mobility: 0.965, spread: 0.94 },
    ],
  ],
  [
    ['Standard', 'Factory capacity', {}],
    ['Fast pull', 'Quick changes with fewer rounds', { mag: 0.8, reload: 0.76, ads: 1.04 }],
    ['High cap', 'More rounds, longer changes', { mag: 1.33, reload: 1.24, ads: 0.94, mobility: 0.985 }],
  ],
  [
    ['Crown', 'Standard muzzle', {}],
    ['Brake', 'Less kick with wider spread', { recoil: 0.86, spread: 1.09 }],
    ['Shroud', 'Less flash and spread, slower aim', { ads: 0.93, spread: 0.925, falloff: 0.94 }],
  ],
  [
    ['Issue', 'Factory sight', {}],
    ['Reflex', 'Wide view and fast aim', { ads: 1.13, zoom: 0.71 }],
    ['Recon', 'Deeper zoom, slower aim', { ads: 0.86, zoom: 1.24 }],
  ],
  [
    ['Standard', 'Neutral hold', {}],
    ['Angled', 'Snaps up quickly with more kick', { ads: 1.09, recoil: 1.09 }],
    ['Hand stop', 'Tighter spread, slower reload', { spread: 0.915, reload: 1.11 }],
  ],
  [
    ['Factory', 'Original coating', {}],
    ['Dune', 'Sand and bronze', {}],
    ['Pine', 'Woodland camouflage', {}],
    ['Glacier', 'Ice and slate', {}],
    ['Oxide', 'Burnished copper', {}],
    ['Carbon', 'Dark woven composite', {}],
  ],
];
export const standard = '0000000';
export const cleanBuild = (raw) => (typeof raw === 'string' && /^[012]{6}[0-5]$/.test(raw) ? raw : standard);
export const guns = ['VELA', 'ARK', 'TERN', 'WASP', 'MAKO', 'HERON'];
export const cleanBuilds = (raw) => Object.fromEntries(guns.map((id) => [id, cleanBuild(raw?.[id])]));
const caches = new WeakMap();
export function stats(base, raw) {
  const key = cleanBuild(raw);
  let cache = caches.get(base);
  if (!cache) caches.set(base, (cache = new Map()));
  let result = cache.get(key);
  if (result) return result;
  result = { ...base, ads: 1, zoom: 1, recoil: 1, mobility: 1 };
  for (let i = 0; i < 6; i++) {
    const changes = catalog[i][Number(key[i])][2];
    for (const field in changes) result[field] *= changes[field];
  }
  result.mag = Math.round(result.mag);
  result.reload = Math.round(result.reload * 1000) / 1000;
  if (cache.size >= 128) cache.delete(cache.keys().next().value);
  cache.set(key, Object.freeze(result));
  return result;
}
export const shapes = ['ring', 'dot', 'chevron'];
export const tints = ['#ff4936', '#a5ff53', '#58e6ff', '#ffbb45'];
export function encodeBuild(id, code, shape, tint) {
  if (!guns.includes(id) || !shapes.includes(shape) || !tints.includes(tint)) return '';
  return 'C1-' + id + '-' + cleanBuild(code) + '-' + shapes.indexOf(shape) + tints.indexOf(tint);
}
export function decodeBuild(input) {
  if (typeof input !== 'string' || input.length > 40) return null;
  const value = input
    .trim()
    .toUpperCase()
    .match(/^C1-(VELA|ARK|TERN|WASP|MAKO|HERON)-([012]{6}[0-5])-([012])([0-3])$/);
  return value ? { id: value[1], code: value[2], shape: shapes[+value[3]], tint: tints[+value[4]] } : null;
}
