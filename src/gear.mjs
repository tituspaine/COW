// Equipment and perks. One lethal, one tactical, one perk per loadout.
export const LETHAL = {
  frag: ['Frag', 'Bounces, then bursts after 1.8 seconds'],
  mine: ['Tripwire', 'Sticks to a surface. A laser beam sets it off. Two at once'],
  fire: ['Incendiary', 'Breaks on impact and burns the ground for 6 seconds'],
};
export const TACTICAL = {
  smoke: ['Smoke', 'Blocks sight for 10 seconds and puts out fire'],
  flash: ['Flash', 'Blinds anyone looking at it'],
  stim: ['Stim', 'Restores 45 HP and ends a flash'],
};
export const PERKS = {
  hands: ['Quick hands', 'Reload 18% faster'],
  flak: ['Flak vest', 'Take 35% less from blasts and fire'],
  medic: ['Medic', 'Health returns 2 seconds sooner'],
  belt: ['Bandolier', 'Carry one more lethal and tactical'],
};
export const standardGear = 'frag.smoke.hands';
const has = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
export function cleanGear(raw) {
  const [l, t, p] = typeof raw === 'string' && raw.length < 40 ? raw.split('.') : [];
  return (
    (has(LETHAL, l) ? l : 'frag') + '.' + (has(TACTICAL, t) ? t : 'smoke') + '.' + (has(PERKS, p) ? p : 'hands')
  );
}
export function readGear(code) {
  const [lethal, tactical, perk] = String(code).split('.');
  return { lethal, tactical, perk };
}
