import { WEAPONS } from './sim.mjs';
import {
  slots,
  catalog,
  stats,
  cleanBuilds,
  cleanBuild,
  encodeBuild,
  decodeBuild,
  shapes,
  tints,
} from './armory.mjs';
import { createInspection } from './equipment.mjs';

const $ = (id) => document.getElementById(id);
const defaults = { VELA: ['ring', '#ff4936'], ARK: ['dot', '#a5ff53'], TERN: ['chevron', '#ffbb45'], WASP: ['dot', '#58e6ff'], MAKO: ['ring', '#ffbb45'], HERON: ['dot', '#ff4936'] };
const titles = ['Alpha', 'Bravo', 'Charlie'];
const ids = Object.keys(WEAPONS).filter((id) => id !== 'ROOK');
const names = {
  mag: 'Rounds',
  reload: 'Reload',
  spread: 'Spread',
  recoil: 'Kick',
  ads: 'ADS speed',
  mobility: 'Move',
  zoom: 'Zoom',
  range: 'Reach',
  falloff: 'Falloff',
};
const values = (k, v, b) =>
  k === 'mag'
    ? v
    : k === 'reload'
      ? v.toFixed(2) + 's'
      : k === 'range' || k === 'falloff'
        ? Number(v.toFixed(1)) + 'm'
        : Math.round((v / b) * 100) + '%';
const sign = (k, v, b) => Math.sign(v - b) * (['reload', 'spread', 'recoil'].includes(k) ? -1 : 1);
const template = `
<div class="armory" aria-label="Gunsmith">
<div class="armHead"><button id="armBack" aria-label="Exit without saving">‹</button><h2>Gunsmith</h2><div id="gunTabs"></div><button id="saveSight" class="primary">Save & equip</button></div>
<div class="armBench">
  <div class="armTop"><div id="blueprints"></div><button id="buildCode">Share / import</button></div>
  <div class="viewer"><canvas id="inspection" aria-label="Drag to inspect the equipped weapon"></canvas>
  <div id="inspectLabel"></div>
  <div class="inspectTools"><button id="recenter" title="Reset view" aria-label="Reset view">⟳</button><button id="magnify" aria-label="Magnify weapon">+</button></div>
  <div class="armHint" id="armHint">Drag to rotate</div></div>
  <div id="armStats"></div>
</div>
<div class="armParts">
<div class="armSub"><b>Attachments</b><button id="factory">Reset build</button></div>
<div id="parts"></div>
<div class="reticleRow"><div id="preview" aria-hidden="true"><i></i></div><select id="reticle" aria-label="Reticle"><option value="dot">Dot</option><option value="ring">Ring</option><option value="chevron">Chevron</option></select>
<select id="sightColor" aria-label="Reticle color"><option value="#ff4936">Red</option><option value="#a5ff53">Lime</option><option value="#58e6ff">Ice</option><option value="#ffbb45">Amber</option></select></div>
<div id="partOptions" class="armSheet hidden"></div>
</div>
<div id="shareBuild" class="hidden"><div>
<div class="armSub"><b>Build code</b><button id="codeBack">Back</button></div>
<p>Share your parts, finish and reticle. Paste another code to preview it in the selected slot for its weapon.</p>
<input id="codeValue" type="text" maxlength="40" autocomplete="off" spellcheck="false" aria-label="Weapon build code"/>
<div id="codeStatus" role="status"></div>
<div class="armTop"><button id="copyBuild">Copy code</button><button id="importBuild">Preview code</button></div>
</div></div>
</div>`;

function button(parent, label, click) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.onclick = click;
  parent.append(b);
  return b;
}
function readStore(get) {
  const data = get('armoryV1', {}),
    legacy = get('sights', {}),
    guns = {};
  for (const id of ids) {
    const gun = data[id];
    guns[id] = {
      active: [0, 1, 2].includes(gun?.active) ? gun.active : 0,
      presets: titles.map((_, n) => {
        const preset = gun?.presets?.[n];
        const pair = legacy[id] || defaults[id];
        const shape = preset?.shape ?? pair[0],
          tint = preset?.tint ?? pair[1];
        return {
          code: cleanBuild(preset?.code),
          shape: shapes.includes(shape) ? shape : defaults[id][0],
          tint: tints.includes(tint) ? tint : defaults[id][1],
        };
      }),
    };
  }
  return guns;
}
function modifiers(entry) {
  const mods = [];
  for (const [k, v] of Object.entries(entry[2])) {
    const delta = Math.round((v - 1) * 100);
    mods.push(
      '<span data-better="' +
        sign(k, v, 1) +
        '">' +
        names[k] +
        ' ' +
        (delta > 0 ? '+' : '') +
        delta +
        '%</span>',
    );
  }
  return mods.join(' ');
}
export function sights(get, set) {
  const panel = $('tunePanel');
  panel.innerHTML = template;
  let saved = readStore(get),
    draft,
    id,
    preview;
  const active = (gun) => gun.presets[gun.active];
  const selected = () => active(draft[id]);
  const tabs = ids.map((key) => button($('gunTabs'), WEAPONS[key].name, () => select(key)));
  const presets = titles.map((name, index) =>
    button($('blueprints'), name, () => {
      draft[id].active = index;
      select(id);
    }),
  );
  const parts = slots.map((label, index) => {
    const row = button($('parts'), '', () => options(index));
    row.innerHTML = '<small>' + label + '</small><b></b><span>›</span>';
    return row;
  });
  function select(key) {
    id = key;
    const preset = selected(),
      base = WEAPONS[id],
      w = stats(base, preset.code),
      normal = stats(base);
    $('partOptions').classList.add('hidden');
    tabs.forEach((b, n) => b.setAttribute('aria-pressed', String(ids[n] === id)));
    presets.forEach((b, n) => b.setAttribute('aria-pressed', String(draft[id].active === n)));
    for (const [n, row] of parts.entries()) {
      const i = +preset.code[n];
      row.querySelector('b').textContent = catalog[n][i][0];
      row.classList.toggle('fitted', i > 0);
    }
    $('reticle').value = preset.shape;
    $('sightColor').value = preset.tint;
    $('preview').dataset.type = preset.shape;
    $('preview').style.setProperty('--lens', preset.tint);
    $('inspectLabel').textContent = w.name + '  /  ' + Math.round(60 / w.delay) + ' RPM';
    $('armStats').innerHTML = ['mag', 'reload', 'ads', 'recoil', 'spread', 'mobility', 'range', 'zoom']
      .map(
        (k) =>
          '<div><small>' +
          names[k] +
          '</small><b data-better="' +
          sign(k, w[k], normal[k]) +
          '">' +
          values(k, w[k], normal[k]) +
          '</b></div>',
      )
      .join('');
    try {
      preview ??= createInspection($('inspection'));
      preview.model(
        id,
        preset.code,
        preset.shape,
        preset.tint,
        get('reduced', false) || matchMedia('(prefers-reduced-motion: reduce)').matches,
      );
    } catch (err) {
      $('armHint').textContent = '3D preview unavailable';
      console.error(err);
    }
  }
  function options(n) {
    const sheet = $('partOptions'),
      preset = selected();
    sheet.replaceChildren();
    const back = button(sheet, '‹  ' + slots[n], () => sheet.classList.add('hidden'));
    back.className = 'partBack';
    catalog[n].forEach((entry, i) => {
      const o = button(sheet, '', () => {
        preset.code = preset.code.slice(0, n) + i + preset.code.slice(n + 1);
        select(id);
        parts[n].focus({ preventScroll: true });
      });
      o.className = 'partOption';
      o.setAttribute('aria-pressed', String(+preset.code[n] === i));
      o.innerHTML =
        '<b>' +
        entry[0] +
        '</b><div>' +
        entry[1] +
        '</div><div class="effect">' +
        modifiers(entry) +
        '</div>';
    });
    sheet.classList.remove('hidden');
    sheet.scrollTop = 0;
    back.focus({ preventScroll: true });
  }
  $('reticle').onchange = $('sightColor').onchange = () => {
    selected().shape = $('reticle').value;
    selected().tint = $('sightColor').value;
    select(id);
  };
  $('factory').onclick = () => {
    draft[id].presets[draft[id].active] = {
      code: cleanBuild(),
      shape: defaults[id][0],
      tint: defaults[id][1],
    };
    select(id);
  };
  $('tune').onclick = () => {
    draft = JSON.parse(JSON.stringify(saved));
    panel.classList.remove('hidden');
    select($('kit').value);
  };
  function close() {
    preview?.close();
    $('magnify').textContent = '+';
    $('shareBuild').classList.add('hidden');
    panel.classList.add('hidden');
    $('tune').focus({ preventScroll: true });
  }
  $('armBack').onclick = close;
  $('saveSight').onclick = () => {
    saved = draft;
    set('armoryV1', saved);
    const pairs = {};
    for (const key of ids) {
      const a = active(saved[key]);
      pairs[key] = [a.shape, a.tint];
    }
    set('sights', pairs);
    const kit = $('kit');
    if (!kit.disabled) {
      kit.value = id;
      set('weapon', id);
      kit.dispatchEvent(new Event('change'));
    }
    close();
  };
  $('magnify').onclick = () => {
    $('magnify').textContent = preview?.zoom() ? '−' : '+';
  };
  $('recenter').onclick = () => {
    preview?.reset();
    $('magnify').textContent = '+';
  };
  $('buildCode').onclick = () => {
    const a = selected();
    $('codeValue').value = encodeBuild(id, a.code, a.shape, a.tint);
    $('shareBuild').classList.remove('hidden');
    $('codeStatus').textContent = WEAPONS[id].name + ' · ' + titles[draft[id].active];
  };
  $('codeBack').onclick = () => $('shareBuild').classList.add('hidden');
  $('copyBuild').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('codeValue').value);
      $('codeStatus').textContent = 'Code copied';
    } catch {
      $('codeValue').focus();
      $('codeValue').select();
      $('codeStatus').textContent = 'Select Copy to copy this code';
    }
  };
  $('importBuild').onclick = () => {
    const decoded = decodeBuild($('codeValue').value);
    if (!decoded) {
      $('codeStatus').textContent = 'Check the code and try again.';
      return;
    }
    const { id: key, ...preset } = decoded;
    Object.assign(active(draft[key]), preset);
    select(key);
    $('codeBack').click();
  };
  document.addEventListener('keydown', (e) => {
    if (panel.classList.contains('hidden') || e.code !== 'Escape') return;
    if (!$('shareBuild').classList.contains('hidden')) $('codeBack').click();
    else if (!$('partOptions').classList.contains('hidden')) $('partOptions').classList.add('hidden');
    else close();
  });
  const equip = (world, key, build) => {
    if (key === 'ROOK') {
      world.buildWeapon(key, build);
      world.setReticle('dot', '#ffa55c');
      return;
    }
    const a = active(saved[key]);
    world.buildWeapon(key, build ?? a.code);
    world.setReticle(a.shape, a.tint);
  };
  equip.builds = () => cleanBuilds(Object.fromEntries(ids.map((key) => [key, active(saved[key]).code])));
  return equip;
}
