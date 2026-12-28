// Equipment and perk picker. One tap per slot, saved on this device.
import { LETHAL, TACTICAL, PERKS, cleanGear, readGear } from './gear.mjs';
const $ = (id) => document.getElementById(id);
export function createLoadout(get, set) {
  let code = cleanGear(get('gear', ''));
  const panel = $('gearPanel');
  const groups = { lethal: LETHAL, tactical: TACTICAL, perk: PERKS };
  function label() {
    const g = readGear(code);
    $('gearSummary').textContent = [LETHAL[g.lethal][0], TACTICAL[g.tactical][0], PERKS[g.perk][0]].join(' · ');
  }
  function render() {
    const g = readGear(code);
    for (const [slot, items] of Object.entries(groups)) {
      const row = $('gear-' + slot);
      row.replaceChildren(
        ...Object.entries(items).map(([key, [name, note]]) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.setAttribute('aria-pressed', String(g[slot] === key));
          b.innerHTML = '<b></b><small></small>';
          b.firstChild.textContent = name;
          b.lastChild.textContent = note;
          b.onclick = () => {
            code = cleanGear(Object.values({ ...g, [slot]: key }).join('.'));
            set('gear', code);
            label();
            render();
          };
          return b;
        }),
      );
    }
  }
  $('gear').onclick = () => {
    render();
    panel.classList.remove('hidden');
  };
  $('closeGear').onclick = () => panel.classList.add('hidden');
  label();
  return () => code;
}
