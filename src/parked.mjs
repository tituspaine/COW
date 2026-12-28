// Vehicles and loose cargo that act as cover. Each vehicle is two solids, a
// low body and a cabin, so players can see and shoot over a bonnet.
// [model, x, z, quarter turns, colour]
const SIZE = {
  sedan: [1.8, 4.5, 0.95, 1.6, 2.1, 1.42, 0.2],
  suv: [1.86, 4.35, 1.03, 1.66, 2.75, 1.65, 0.55],
  van: [1.96, 4.95, 1.1, 1.85, 3.7, 2.02, 0.5],
  forklift: [1.1, 1.75, 2.06],
  barrel: [0.62, 0.62, 0.88],
  spool: [1.2, 1.2, 0.7],
  tires: [1.2, 0.72, 0.6],
};
const city = (side) => [
  ['sedan', -17.5, 32.4, 1, 0],
  ['suv', -29.5, 34.8, 3, 1],
  ['van', 16.5, 31.4, 1, 2],
  ['sedan', 34.6, 33.5, 0, 3],
  ['suv', 1.9, 50.5, 0, 4],
  ['sedan', -72, 51.6, 3, 5],
  ['van', -62, 65.4, 1, 0],
  ['sedan', -36.5, 5.7, 3, 4],
  ['sedan', -73.5, 4.6, 1, 2],
  ['suv', 20.5, 65.6, 3, 5],
  ['suv', -44.6, 48.4, 0, 3],
  ['barrel', -8, 28.25, 0, 1],
  ['barrel', -8.75, 28.3, 0, 0],
  ['spool', -36.9, 26.2, 0, 0],
  ['tires', -57.3, 32.9, 0, 0],
  ['barrel', 32.9, 63.7, 0, 3],
].map(([m, x, z, q, c]) => [m, x, side * z, side < 0 ? (2 - q + 4) % 4 : q, c]);
const spin = (list) => [...list, ...list.map(([m, x, z, q, c]) => [m, -x, -z, (q + 2) % 4, (c + 2) % 6])];
export const PARKED = {
  crossing: [...city(-1), ...city(1)],
  harbor: spin([
    ['van', 37.4, -21.5, 0, 2],
    ['suv', 13.4, -21, 0, 4],
    ['sedan', 21.5, -1.6, 1, 3],
    ['forklift', -1.2, -21.6, 0, 0],
    ['barrel', -10.6, -26.1, 0, 1],
    ['barrel', -11.27, -26.12, 0, 0],
    ['spool', -12.6, -9.6, 0, 0],
    ['tires', 15.6, -9.2, 1, 0],
  ]),
  meridian: spin([
    ['van', -2.6, 23, 0, 0],
    ['suv', 26.5, 2.7, 1, 3],
    ['suv', 36.5, -14, 0, 5],
    ['forklift', -12, 21.4, 0, 0],
    ['barrel', 9.1, 27.6, 0, 1],
    ['barrel', 9.8, 27.5, 0, 0],
    ['spool', -9.2, 18.4, 0, 0],
  ]),
};
export function solids(name) {
  const out = [];
  PARKED[name].forEach(([model, x, z, turn], index) => {
    const [w, l, h, cw, cl, ch, back] = SIZE[model],
      flat = turn % 2,
      kind = model === 'tires' ? 'tyre' : model === 'spool' ? 'crate' : 'car';
    out.push([x, z, flat ? l : w, flat ? w : l, h, kind, 'p' + index]);
    if (!cw) return;
    // The cabin sits towards the tail. Front is -z before turning.
    const [dx, dz] = [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0],
    ][turn];
    out.push([x + dx * back, z + dz * back, flat ? cl : cw, flat ? cw : cl, ch, kind, 'c' + index]);
  });
  return out;
}
