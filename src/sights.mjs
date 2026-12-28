import { WEAPONS } from './sim.mjs';

const $ = (id) => document.getElementById(id);
const defaults = {
  VELA: ['ring', '#ff4936'],
  ARK: ['dot', '#a5ff53'],
  TERN: ['chevron', '#ffbb45'],
};
export function sights(get, set) {
  const stored = get('sights', {}),
    tabs = $('gunTabs');
  let selected, draft;
  for (const [id, gun] of Object.entries(WEAPONS)) {
    const opts = stored[id];
    if (
      !Array.isArray(opts) ||
      !['dot', 'ring', 'chevron'].includes(opts[0]) ||
      !Array.from($('sightColor').options).some((o) => o.value === opts[1])
    )
      stored[id] = defaults[id];
    const b = document.createElement('button');
    b.dataset.id = id;
    b.textContent = gun.name;
    b.onclick = () => select(id);
    tabs.append(b);
  }
  function select(id) {
    selected = id;
    for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.id === id));
    $('reticle').value = draft[id][0];
    $('sightColor').value = draft[id][1];
    const w = WEAPONS[id];
    $('specs').textContent =
      w.mag + ' rounds · ' + Math.round(60 / w.delay) + ' RPM · ' + w.reload + 's reload';
    update();
  }
  function update() {
    const color = $('sightColor').value,
      type = $('reticle').value;
    draft[selected] = [type, color];
    $('preview').dataset.type = type;
    $('preview').style.setProperty('--lens', color);
  }
  $('reticle').onchange = $('sightColor').onchange = update;
  $('tune').onclick = () => {
    draft = { ...stored };
    $('tunePanel').classList.remove('hidden');
    select($('kit').value);
  };
  $('saveSight').onclick = () => {
    Object.assign(stored, draft);
    set('sights', stored);
    $('tunePanel').classList.add('hidden');
  };
  return (world, id) => {
    world.buildWeapon(id);
    world.setReticle(...stored[id]);
  };
}
