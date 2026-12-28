import { furnish, kitReady } from './props.mjs';
import { archReady, skyline } from './skyline.mjs';
import { foliage } from './foliage.mjs';
import { burstLight, wear, relief, skies, skyLookup } from './surface.mjs';
import { landmarks, serviceTracks } from './landmarks.mjs';
import { horizon } from './horizon.mjs';
import { dressStreet } from './street.mjs';
import { BUILDINGS, CITY } from './interiors.mjs';
// Static arena mesh compiler. Faces share baked directional lighting and a small
// set of repeating photographic textures. The floor gets a separate light map.
import * as T from 'three';
import { buildQuay, terminals } from './crossing.mjs';
import { MAPS } from './sim.mjs';
const cache = new Map();
const rnd = (s) => () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
const rgb = (c) => [(c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
function photo(name) {
  if (cache.has(name)) return cache.get(name);
  let tex = new T.TextureLoader().load('/' + name + '.webp');
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = 1;
  tex.userData.keep = true;
  cache.set(name, tex);
  return tex;
}
export function preload(map) {
  return [
    'concrete_road_barrier_02',
    'concrete_wall_007',
    'rusty_painted_metal',
    'concrete_slab_wall_02',
    'painted_metal_shutter',
    'plywood',
    ...(map === 'crossing'
      ? [
          'quay',
          'interior',
          'market',
          'fittings',
          'rooms',
          'facades',
          'metal_trash_can',
          'trashbag',
          'concrete_debris',
          'cobblestone_pavement',
        ]
      : []),
    ...(map !== 'meridian' ? [map === 'crossing' ? 'crossing-sky' : 'harbor-sky', 'asphalt_02'] : ['alpine-sky', 'snow_02', 'snow_04']),
  ].map(photo);
}
function paintMap(blocks, snow, quay) {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const b = c.getContext('2d'),
    k = 1024 / (quay ? 176 : 90);
  b.fillStyle = 'white';
  b.fillRect(0, 0, 1024, 1024);
  b.translate(512, 512);
  b.scale(k, k);
  if (quay) {
    blocks = [...blocks, ...BUILDINGS.map(({ x, z, w, d, h }) => [x, z, w, d, h])];
    for (const { x, z, w, d } of BUILDINGS) {
      for (const inset of [2.1, 1.75]) {
        b.fillStyle = inset > 2 ? '#4b5055' : '#fff4de';
        b.fillRect(x - w / 2 - inset, z - d / 2 - inset, w + 2 * inset, d + 2 * inset);
      }
    }
  }
  for (const [x, z, w, d, h] of quay ? blocks : [...blocks, [-41.6, 0, 1, 84, 2.3], [0, -41.6, 84, 1, 2.3]]) {
    let l = x - w / 2,
      r = x + w / 2,
      t = z - d / 2,
      u = z + d / 2,
      i = h * 0.82,
      j = h * 0.59;
    b.fillStyle = snow ? '#bbc6dc' : '#9aa8bc';
    b.beginPath();
    b.moveTo(l, t);
    b.lineTo(r, t);
    b.lineTo(r + i, t + j);
    b.lineTo(r + i, u + j);
    b.lineTo(l + i, u + j);
    b.lineTo(l, u);
    b.fill();
  }
  for (const [x, z, w, d, h] of blocks) {
    for (let q = 1; q <= 12; q++) {
      let s = q * 0.115 * Math.min(1, h / 3);
      b.fillStyle = 'rgba(18,23,31,.059)';
      b.fillRect(x - w / 2 - s, z - d / 2 - s, w + 2 * s, d + 2 * s);
    }
  }
  if (quay) {
    // Baked pools of light, service stains, and dense shade beneath the roof.
    const rand = rnd(8753);
    b.fillStyle = 'rgba(19,32,44,.52)';
    b.fillRect(-10.45, -9.45, 20.9, 18.9);
    for (const [x, z] of [
      [0, 0],
      [-6, 4],
      [6, -4],
      [0, 10],
      [0, -10],
      [-29, 0],
      [31, 0],
      [-17, 23],
      [17, -23],
    ]) {
      const grad = b.createRadialGradient(x, z, 0.1, x, z, 5);
      grad.addColorStop(0, 'rgba(255,200,115,.51)');
      grad.addColorStop(1, 'rgba(245,178,74,0)');
      b.fillStyle = grad;
      b.fillRect(x - 5, z - 5, 10, 10);
    }
    b.save();
    for (let i = 0; i < 135; i++) {
      const x = rand() * 125 - 84,
        z = rand() * 144 - 72;
      b.save();
      b.translate(x, z);
      b.rotate(rand() * 2);
      b.scale(0.4 + rand(), 0.18 + rand() * 0.5);
      const smear = b.createRadialGradient(0, 0, 0, 0, 0, 2.7);
      smear.addColorStop(0, 'rgba(38,27,16,.24)');
      smear.addColorStop(1, 'rgba(56,39,24,0)');
      b.fillStyle = smear;
      b.fillRect(-3, -3, 6, 6);
      b.restore();
    }
    b.strokeStyle = 'rgba(33,24,16,.12)';
    for (const v of [-1, 1])
      for (let j = 0; j < 4; j++) {
        b.beginPath();
        b.lineWidth = 0.19;
        b.moveTo(v * 34 + j * 1.66, -40);
        b.bezierCurveTo(v * 28 + j * 1.66, -12, v * 25 + j * 1.66, 14, v * 35 + j * 1.66, 39);
        b.stroke();
      }
    b.restore();
  }
  if (!quay) serviceTracks(b, snow, blocks);
  const texture = new T.CanvasTexture(c);
  texture.flipY = false;
  texture.anisotropy = 1;
  return texture;
}
function signAtlas(snow) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  let ctx = c.getContext('2d'),
    rn = rnd(1);
  for (let i = 0; i < 16; i++) {
    ctx.save();
    ctx.translate(0, 64 * i);
    ctx.scale(2, 1);
    let label = [
      snow ? '01  /  TELEMETRY' : '01  /  TRANSIT',
      snow ? '02  /  UPLINK' : '02  /  DEPOT',
      snow ? '03  /  BATTERIES' : '03  /  SERVICE',
      snow ? '04  /  RESCUE' : '04  /  FREIGHT',
      'NORTH   ››',
      '‹‹   SOUTH',
      '⚠   HIGH VOLTAGE',
      'NO ENTRY',
      'CXU  712034  9',
      'COLD STORAGE',
      'KEEP CLEAR',
      'RESTRICTED',
      'H9   //   DOCKS',
      'M   //   RELAY',
      'CAUTION',
      '',
    ][i];
    ctx.fillStyle =
      i === 15
        ? '#edad3f'
        : i === 7
          ? '#b33019'
          : i === 6 || i === 10 || i === 14
            ? '#e8a43b'
            : i < 4
              ? snow
                ? '#96351b'
                : '#175260'
              : '#182228';
    ctx.fillRect(0, 0, 512, 64);
    ctx.strokeStyle = '#f1e5ca99';
    ctx.lineWidth = 2;
    ctx.strokeRect(3, 3, 506, 58);
    ctx.fillStyle = i === 6 || i === 10 || i === 14 ? '#11171a' : '#efeada';
    ctx.font = '900 46px sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(label, 256, 35, 474);
    if (i === 15) {
      ctx.fillStyle = '#191a1a';
      for (let j = -1; j < 13; j++) {
        ctx.beginPath();
        ctx.moveTo(j * 46, 0);
        ctx.lineTo(j * 46 + 23, 0);
        ctx.lineTo(j * 46, 64);
        ctx.lineTo(j * 46 - 23, 64);
        ctx.fill();
      }
    }
    ctx.fillStyle = '#0e131551';
    for (let q = 0; q < 1250; q++) ctx.fillRect(rn() * 512, rn() * 64, rn() * 3, rn() * 2);
    ctx.restore();
  }
  const texture = new T.CanvasTexture(c);
  texture.anisotropy = 2;
  return texture;
}
const vertex = `attribute vec3 tint;varying vec3 vTint;varying vec2 vUv;varying vec3 wp;
void main(){wp=(modelMatrix*vec4(position,1.)).xyz;vUv=uv;vTint=tint;gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);}`;
const haze = `vec3 fog(vec3 color, vec3 p){
 vec3 ray=p-cameraPosition; float dist=length(ray); float mist=1.-exp(-dist*dist*.00019);
 float glow=pow(max(dot(normalize(ray),normalize(vec3(-.82,.36,-.59))),0.),6.);
 vec3 fogCol=mix(hazeColor,vec3(1.,.89,.68),glow*.64);
 return mix(color,fogCol,mist*.86);
}`;
function ground(scene, snow, map, sky, hue) {
  let mat = new T.ShaderMaterial({
    uniforms: {
      ...(map === MAPS.crossing
        ? { pavement: { value: photo('cobblestone_pavement') }, rubble: { value: photo('concrete_debris') } }
        : {}),
      road: { value: photo(snow ? 'snow_04' : 'asphalt_02') },
      grain: { value: photo(snow ? 'snow_02' : 'concrete_wall_007') },
      lightmap: { value: paintMap(map.blocks, snow, map === MAPS.crossing) },
      hazeColor: hue,
      burstLight,
      skyMap: { value: sky },
      env: { value: sky },
      mirror: { value: null },
      proj: { value: new T.Matrix4() },
      mirrorPower: { value: 0 },
    },
    vertexShader: `varying vec3 wp;void main(){wp=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform sampler2D pavement,rubble,road,lightmap,grain,env,mirror;uniform vec3 hazeColor;uniform float mirrorPower;uniform mat4 proj;varying vec3 wp;
 ${haze}
 ${skyLookup(...skies[snow ? 'meridian' : map === MAPS.crossing ? 'crossing' : 'harbor'])}
 ${relief}
 void main(){
 vec2 uv=wp.xz;
 vec3 sh=texture2D(lightmap,uv/${map === MAPS.crossing ? '176.' : '90.'}+.5).rgb;
 vec3 dust=texture2D(grain,uv*.083).rgb;
 vec3 c=texture2D(road,uv*.135).rgb;
 ${
   map === MAPS.crossing
     ? `
 // Reclaimed paving in the old market, broken aggregate in freight alleys.
 float market=(1.-smoothstep(4.4,6.,abs(abs(uv.y)-49.)+dust.r*1.9)) * smoothstep(-51.,-46.,uv.x);
 float alley=smoothstep(45.,55.,-uv.x)*smoothstep(.39,.62,dust.r+.18*texture2D(grain,uv*.027).g);
 c=mix(c,texture2D(pavement,uv*.285).rgb*vec3(.99,.914,.828),market*.93);
 c=mix(c,texture2D(rubble,uv*.175).rgb*.89,alley*.87);
 `
     : ''
 }
 float grainy=dot(c,vec3(.34))+dust.r*.4;
 vec3 ray=normalize(wp-cameraPosition);
 ${
   snow
     ? `
 c=mix(c,dust,0.61)*vec3(1.19,1.23,1.28);
 c*=sh;
 `
     : `
 c=(c*.86+dust*.28)*vec3(.94,1.,1.04);
 float wetMask=texture2D(grain,uv.yx*.026).g;
 float wet=smoothstep(.445,.525,wetMask+.14*(dust.g-.5)+.23*(c.g-.4));
 vec2 wobble=(c.rg-.41)*.065;
 vec3 reflection=vec3(.64,.74,.79);
 if(mirrorPower>.0){
 vec4 q=proj*vec4(wp,1.);vec2 uv2=q.xy/q.w*.5+.5;
 float valid=step(.01,min(uv2.x,uv2.y))*step(max(uv2.x,uv2.y),.99)*step(0.,q.w);
 reflection=mix(reflection,texture2D(mirror,uv2+wobble).rgb,valid);
 }
 float spec=pow(max(dot(reflect(ray,vec3(0.,1.,0.)),normalize(vec3(-.82,.48,-.59))),0.),22.);
 c=(c*(.8-.28*wet))*sh;
 c=mix(c,reflection*vec3(.91,.96,1.),(.06+wet*.46)*pow(1.-abs(ray.y),1.55));
 c+=vec3(.75,.53,.29)*spec*(.12+wet*.9)*sh;
 `
 }
 ${
   map === MAPS.crossing
     ? `

 vec2 curb=abs(uv);
 vec2 pave=uv*vec2(1.4,2.65);pave.x+=.5*mod(floor(pave.y),2.);
 vec2 paver=abs(fract(pave)-.5);
 float fade=1.-smoothstep(5.,24.,length(wp-cameraPosition));
 float seam=smoothstep(.434,.496,max(paver.x,paver.y));
 float paving=step(curb.x,10.)*step(curb.y,9.)+step(33.,uv.x);
 c*=1.-paving*seam*.42*fade;
 float stripe=step(abs(curb.y-29.7),.074)*step(.4,fract(uv.x*.25));
 stripe+=step(abs(curb.x-31.),.068)*step(curb.y,40.);
 stripe+=step(abs(uv.x+62.),.086)*step(.34,fract(uv.y*.23));
 stripe+=step(abs(curb.y-66.),.078)*step(.36,fract(uv.x*.2));
 stripe+=step(abs(uv.x+23.),1.65)*step(abs(curb.y-49.),.95)*step(.45,fract(uv.x*1.5));
 stripe+=step(abs(uv.x+64.),.94)*step(abs(curb.y-29.),3.75)*step(.47,fract(uv.y));
 stripe=min(stripe,1.);
 stripe+=step(abs(curb.y-11.8),1.0)*step(curb.x,3.8)*step(.47,fract(uv.x));
 c=mix(c,vec3(.87,.73,.46)*sh,stripe*smoothstep(.24,.54,dust.r)*.68);
 c=(c-.29)*1.17+.26;c+=vec3(.033,.035,.047)*fade;
 `
     : ''
 }
 gl_FragColor=vec4(fog(respond(c,wp,grainy,${snow ? '.05' : '.022'},${snow ? '.05' : '.12'},1.),wp),1.);
 }`,
  });
  let geo;
  if (map === MAPS.crossing) {
    // Triangulate once at map load, so every basement stays open without a
    // building loop or costly discards in the screen-space road shader.
    const rect = (x, z, w, d) => [
      new T.Vector2(x, -z),
      new T.Vector2(x + w, -z),
      new T.Vector2(x + w, -z - d),
      new T.Vector2(x, -z - d),
    ];
    const slab = new T.Shape(
      rect(CITY.minX - 0.17, CITY.minZ - 0.17, CITY.maxX - CITY.minX + 0.34, CITY.maxZ - CITY.minZ + 0.34),
    );
    for (const { x, z, w, d } of BUILDINGS)
      slab.holes.push(new T.Path(rect(x - w / 2 + 0.025, z - d / 2 + 0.025, w - 0.05, d - 0.05)));
    geo = new T.ShapeGeometry(slab);
  } else geo = new T.PlaneGeometry(110, 110);
  geo.rotateX(-Math.PI / 2);
  let o = new T.Mesh(geo, mat);
  // Opaque walls establish depth before the wet pavement shader.
  o.renderOrder = map === MAPS.crossing ? 2 : -2;
  scene.add(o);
  return o;
}
export function terrain(scene, name) {
  const map = MAPS[name],
    snow = map.theme === 'snow',
    rn = rnd(snow ? 987 : 19);
  const quay = name === 'crossing',
    beds = [];
  const sky = photo(quay ? 'crossing-sky' : snow ? 'alpine-sky' : 'harbor-sky'),
    hue = {
      value: new T.Vector3(...(quay ? [0.415, 0.501, 0.55] : snow ? [0.75, 0.81, 0.87] : [0.62, 0.69, 0.74])),
    };
  let dome = new T.Mesh(
    new T.SphereGeometry(148, 48, 22),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { tex: { value: sky }, hazeColor: hue },
      vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);}`,
      fragmentShader: `varying vec2 vUv;uniform sampler2D tex;uniform vec3 hazeColor;
 void main(){vec3 c=texture2D(tex,vec2(${quay ? '1.446-vUv.x' : snow ? 'vUv.x+.12' : 'vUv.x+.24'},vUv.y-${snow ? '.066' : '.004'})).rgb;gl_FragColor=vec4(mix(hazeColor,c,smoothstep(${quay ? '.477,.523' : '.46,.54'},vUv.y)),1.);}`,
    }),
  );
  dome.frustumCulled = false;
  dome.renderOrder = 4;
  scene.add(dome);
  const floor = ground(scene, snow, map, sky, hue);
  let atlas = quay ? terminals() : signAtlas(snow),
    batches = new Map();
  function face(tex, color, verts, n, uv, light = 1) {
    // Partition small painted fittings into city blocks. The camera can
    // reject the opposite end of the island with a single frustum test.
    if (quay && !tex) {
      const [x, , z] = verts[0];
      tex = '@' + Math.floor((x + 85) / 32) + '.' + Math.floor((z + 73) / 36);
    }
    let b = batches.get(tex);
    if (!b) {
      b = { v: [], t: [], uv: [], ix: [] };
      batches.set(tex, b);
    }
    const offset = b.v.length / 3;
    const sun = Math.max(0, -n[0] * 0.56 + n[1] * 0.69 - n[2] * 0.46);
    let [r, g, a] = rgb(color);
    const ambient = 0.71 + 0.13 * n[1];
    for (let i = 0; i < 4; i++) {
      const v = verts[i];
      b.v.push(...v);
      let k = light * (v[1] < 0.15 && Math.abs(n[1]) < 0.1 ? 0.68 : 1);
      b.t.push(
        r * (ambient + sun * 0.78) * k,
        g * (ambient + 0.03 + sun * 0.59) * k,
        a * (ambient + 0.09 + sun * 0.42) * k,
      );
      b.uv.push(uv[i * 2], uv[i * 2 + 1]);
    }
    b.ix.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3);
  }
  // Quadrilaterals are consistently counter-clockwise, including rotated side panels.
  function wall(x, z, dx, dz, y, h, w, tex, color, scale = 4, light = 1, label = -1) {
    let ax = x - dx * w * 0.5,
      az = z - dz * w * 0.5,
      bx = x + dx * w * 0.5,
      bz = z + dz * w * 0.5;
    let u = label >= 0 ? 0.003 : 0,
      v = label >= 0 ? 1 - (label + 1) / 16 + 0.002 : 0,
      r = label >= 0 ? 0.997 : w / scale,
      t = label >= 0 ? v + 1 / 16 - 0.004 : h / scale;
    face(
      tex,
      color,
      [
        [ax, y, az],
        [bx, y, bz],
        [bx, y + h, bz],
        [ax, y + h, az],
      ],
      [-dz, 0, dx],
      [u, v, r, v, r, t, u, t],
      light,
    );
  }
  function box(x, y, z, w, h, d, color, tex = '', scale = 4, light = 1) {
    let l = x - w / 2,
      r = x + w / 2,
      f = z + d / 2,
      b = z - d / 2,
      u = y + h;
    wall(x, f, 1, 0, y, h, w, tex, color, scale, light);
    wall(x, b, -1, 0, y, h, w, tex, color, scale, light);
    wall(l, z, 0, 1, y, h, d, tex, color, scale, light);
    wall(r, z, 0, -1, y, h, d, tex, color, scale, light);
    face(
      tex,
      color,
      [
        [l, u, f],
        [r, u, f],
        [r, u, b],
        [l, u, b],
      ],
      [0, 1, 0],
      [0, 0, w / scale, 0, w / scale, d / scale, 0, d / scale],
      light,
    );
    if (y > 0.1)
      face(
        '',
        color,
        [
          [l, y, b],
          [r, y, b],
          [r, y, f],
          [l, y, f],
        ],
        [0, -1, 0],
        [0, 0, 1, 0, 1, 1, 0, 1],
        light,
      );
  }
  function beam(a, b, width, color) {
    const s = new T.Vector3(...a),
      t = new T.Vector3(...b),
      dir = t.clone().sub(s).normalize();
    let ox = dir
        .clone()
        .cross(Math.abs(dir.y) > 0.9 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0))
        .normalize()
        .multiplyScalar(width * 0.5),
      oz = ox.clone().cross(dir);
    let vs = [ox, oz, ox.clone().negate(), oz.clone().negate()];
    for (let j = 0; j < 4; j++) {
      let p = vs[j],
        q = vs[(j + 1) % 4],
        norm = p.clone().add(q).normalize();
      face(
        '',
        color,
        [
          s.clone().add(p).toArray(),
          t.clone().add(p).toArray(),
          t.clone().add(q).toArray(),
          s.clone().add(q).toArray(),
        ],
        norm.toArray(),
        [0, 0, 1, 0, 1, 1, 0, 1],
      );
    }
  }
  let steel = 0x46515b,
    dark = 0x1c272e,
    trim = 0x9ea7aa,
    bright = 0xffb545,
    red = snow ? 0xb64022 : 0xd86b2d;
  let concrete = 'concrete_wall_007',
    sheet = 'painted_metal_shutter',
    slab = 'concrete_slab_wall_02',
    lights = [];
  if (quay) {
    floor.userData.crossing = buildQuay({
      scene,
      map,
      rn,
      box,
      wall,
      face,
      beam,
      lights,
      floor,
      photo,
      batches,
      beds,
    });
  } else {
    for (let i = 0; i < map.blocks.length; i++) {
      let [x, z, w, d, h, kind] = map.blocks[i],
        house = kind === 'warehouse',
        container = kind === 'container',
        crate = kind === 'crate',
        low = kind === 'barrier';
      if (low && Math.min(w, d) <= 1.4) continue;
      if (typeof map.blocks[i][6] === 'string') {
        if (!kitReady()) box(x, 0, z, w, h, d, 0x4a545a);
        continue;
      }
      if (kitReady() && (container || crate)) continue;
      let col = [0xc55126, 0x24545e, 0x244c61, 0xb17647, 0x9b4333][i % 5];
      const baked = house && archReady();
      if (house && !baked) {
        box(x, 0, z, w, h, d, 0xf0f3f5, concrete, 5);
        box(x, h * 0.49, z, w + 0.035, h * 0.51, d + 0.035, snow ? 0x405564 : 0x475960, sheet, 3.5, 1.6);
        box(x, h, z, w + 0.55, 0.22, d + 0.55, snow ? 0xd7e2ea : dark);
        box(x, 0.05, z, w + 0.08, 0.32, d + 0.08, 0x737f85, concrete, 4);
        box(x, h * 0.49 - 0.12, z, w + 0.085, 0.14, d + 0.085, snow ? red : bright);
        let sx = x - w * 0.22;
        box(sx, h + 0.23, z, 2.3, 0.93, 1.8, 0xb9c2bd);
        box(sx, h + 0.29, z + 0.92, 2, 0.68, 0.03, steel, sheet, 2);
        for (let q = 0; q < 3; q++) box(x + w * 0.24 + q * 0.4, h, z - 0.5, 0.24, 1.2 + q * 0.4, 0.24, steel);
        for (let side of [-1, 1]) {
          box(x, h + 0.85, z + side * d * 0.48, w, 0.065, 0.06, trim);
          for (let s = -w * 0.48; s < w * 0.49; s += 1.8)
            box(x + s, h + 0.15, z + side * d * 0.48, 0.055, 0.73, 0.055, trim);
        }
      } else if (baked) {
        box(x, 0, z, w - 0.5, h - 0.1, d - 0.5, dark);
      } else if (container) {
        box(x, 0, z, w, h, d, col, 'rusty_painted_metal', 3.25, 2.35);
        for (let k of [0.02, h - 0.14]) box(x, k, z, w + 0.08, 0.13, d + 0.08, dark);
      } else if (crate) {
        box(x, 0, z, w, h, d, 0xe1ceac, 'plywood', 2.1, 1.4);
        for (let k of [0, h - 0.12]) box(x, k, z, w + 0.08, 0.12, d + 0.08, 0x675240);
      } else {
        box(x, 0, z, w, h, d, 0xcdd0d0, slab, 3);
        box(x, h - 0.1, z, w + 0.07, 0.11, d + 0.07, snow ? 0xe2e7ed : trim);
      }
      for (let [nx, nz] of [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ]) {
        let dx = nz,
          dz = -nx,
          width = nx ? d : w,
          xx = x + (nx * w) / 2,
          zz = z + (nz * d) / 2;
        const panel = (u, y, q, a, b, c, col, tex = '', scale = 3, light = 1) =>
          box(
            xx + u * dx + nx * q,
            y,
            zz + u * dz + nz * q,
            nx ? c : a,
            b,
            nx ? a : c,
            col,
            tex,
            scale,
            light,
          );
        const sign = (u, y, q, a, b, key) =>
          wall(xx + u * dx + nx * q, zz + u * dz + nz * q, dx, dz, y, b, a, 'sign', 0xffffff, 1, 1.23, key);
        if (baked) {
          if (width > 7) {
            sign(width * 0.23, 1.23, 0.19, 2.87, 0.67, i % 4);
            sign(width * 0.23, 0.76, 0.19, 1.37, 0.32, 7);
            panel(width * 0.23, 1.19, 0.123, 2.98, 0.76, 0.1, steel);
          }
        } else if (house) {
          for (let j = -width / 2 + 0.28; j < width / 2; j += 3.5) panel(j, 0, 0.05, 0.12, h, 0.13, steel);
          let wide = width > 7,
            door = -width * 0.2,
            dh = 2.78;
          panel(door, 0, 0.122, 3.14, dh + 0.12, 0.1, dark);
          panel(door, 0.06, 0.18, 2.91, dh - 0.07, 0.045, 0xb8bec5, sheet, 3);
          panel(door, dh + 0.07, 0.15, 3.48, 0.19, 0.38, steel);
          panel(door, dh + 0.11, 0.35, 1.8, 0.065, 0.06, 0xffe6ba, '', 1, 1.65);
          for (let s of [-1, 1]) {
            panel(door + s * 1.46, 0, 0.2, 0.1, 1.22, 0.12, bright);
            for (let k = 0; k < 3; k++) panel(door + s * 1.46, 0.23 + k * 0.32, 0.21, 0.11, 0.14, 0.13, dark);
          }
          if (wide) {
            sign(width * 0.23, 1.23, 0.19, 2.87, 0.67, i % 4);
            sign(width * 0.23, 0.76, 0.19, 1.37, 0.32, 7);
            panel(width * 0.23, 1.19, 0.123, 2.98, 0.76, 0.1, steel);
          }
          for (let u = -width * 0.5 + 1.43; u < width * 0.5 - 0.85; u += 2.48) {
            let cy = h - 0.99;
            panel(u, cy - 0.49, 0.115, 2.24, 0.96, 0.09, dark);
            for (let k = 0; k < 4; k++)
              panel(
                u + (k - 1.5) * 0.527,
                cy - 0.42,
                0.166,
                0.49,
                0.8,
                0.035,
                rn() > 0.84 ? 0xfbc686 : 0x7593a0,
                '',
                1,
                0.57 + rn() * 0.52,
              );
            panel(u, cy - 0.06, 0.194, 2.17, 0.048, 0.04, dark);
            panel(u, cy - 0.54, 0.15, 2.33, 0.065, 0.23, steel);
          }
          panel(width / 2 - 0.3, 0, 0.14, 0.12, h, 0.13, 0x515956);
          for (let j = 0.5; j < h; j += 1.2) panel(width / 2 - 0.3, j, 0.15, 0.15, 0.048, 0.15, trim);
        } else if (container) {
          for (let s of [-1, 1]) panel(s * (width * 0.5 - 0.074), 0, 0.025, 0.15, h, 0.105, col);
          if (width > Math.min(w, d) + 0.1) {
            for (let j = -width / 2 + 0.24; j < width / 2 - 0.2; j += 0.365)
              panel(j, 0.14, 0.035, 0.146, h - 0.28, 0.075, col, 'rusty_painted_metal', 3, 2.78);
            sign(-width * 0.28, h * 0.59, 0.1, 2.1, 0.42, 8);
            sign(width * 0.32, 0.22, 0.098, 0.69, 0.27, 6);
          } else {
            for (let j of [-0.34, -0.13, 0.13, 0.34]) {
              panel(j * width, 0.11, 0.077, 0.06, h - 0.22, 0.075, trim);
              panel(j * width, 0.7, 0.13, 0.38, 0.045, 0.05, trim);
            }
            panel(0, 0.09, 0.04, 0.06, h - 0.18, 0.06, dark);
            sign(0.23 * width, h - 0.78, 0.108, 0.61, 0.41, 6);
          }
        } else if (crate) {
          for (let k of [-0.46, -0.26, 0.26, 0.46])
            panel(width * k, 0, 0.04, 0.09, h, 0.095, k === -0.26 || k === 0.26 ? dark : 0x886c48);
          sign(0, 0.45 * h, 0.06, Math.min(0.9, width * 0.36), 0.27, 10);
        } else if (width > 1.6) {
          sign(0, h * 0.58, 0.015, width - 0.32, 0.21, 15);
          for (let q = -width * 0.5 + 0.22; q < width * 0.5; q += 2.4)
            panel(q, 0, 0.02, 0.065, h, 0.045, steel);
          if (!low) sign(0, 0.52, 0.045, 1.7, 0.43, 11);
        }
      }
    }
    // Mark out vehicle lanes and drainage grilles with broken, sun-bleached paint.
    for (let s of [-1, 1]) {
      for (let j = -39; j < 39; j += 4.2) {
        box(s * 36, 0.012, j, 0.105, 0.004, 2.43, 0xd59b45);
        box(j, 0.012, s * 32, 2.44, 0.004, 0.12, 0xe6d3ac);
      }
      for (let j = -28; j <= 28; j += 7) {
        box(s * 32, 0.013, j, 4.7, 0.004, 0.075, 0xbdb7a4);
        box(j, 0.014, s * 36, 0.085, 0.004, 3.51, 0xbdb7a4);
      }
      for (let j = -36; j <= 36; j += 12) {
        box(s * 37.5, 0.009, j, 0.75, 0.009, 1.43, dark);
        for (let k = 0; k < 11; k++) box(s * 37.5, 0.019, j - 0.64 + k * 0.125, 0.77, 0.005, 0.066, steel);
      }
    }
    // Perimeter service roads, cable runs, floodlights and industrial silhouettes.
    for (let s of [-1, 1]) {
      box(s * 41.65, 0, 0, 0.65, 2.44, 84, 0x999da3, slab, 5);
      box(0, 0, s * 41.65, 84, 2.44, 0.65, 0x999da3, slab, 5);
      for (let i = -40; i < 42; i += 5) {
        box(s * 41.4, 0, i, 0.22, 3.36, 0.22, dark);
        box(i, 0, s * 41.4, 0.22, 3.36, 0.22, dark);
      }
      for (let i = 0; i < 3; i++) {
        box(s * 41.4, 2.7 + i * 0.29, 0, 0.027, 0.027, 82, steel);
        box(0, 2.7 + i * 0.29, s * 41.4, 82, 0.027, 0.027, steel);
      }
      for (let z = -36; z <= 36; z += 18) {
        box(s * 41.27, 0, z, 0.2, 9, 0.2, dark);
        box(s * 40.57, 8.6, z, 1.55, 0.12, 0.19, steel);
        box(s * 39.9, 8.4, z, 0.57, 0.23, 1.26, dark);
        box(s * 39.9, 8.39, z, 0.61, 0.14, 1.19, 0xffe2a3, '', 1, 2.1);
        lights.push(s * 39.9, 8.4, z);
        if (z < 36)
          for (let j = 0; j < 6; j++) {
            let height = (k) => 8.7 - Math.sin((k * Math.PI) / 6) * 1.24;
            beam([s * 41.27, height(j), z + j * 3], [s * 41.27, height(j + 1), z + j * 3 + 3], 0.051, dark);
          }
      }
      if (!snow) {
        for (let i = -44; i < 46; i += 8) {
          let y = rn() * 9 + 4;
          box(s * 53, 0, i, 11, y, 7.9, 0x5c6c74, concrete, 7);
          for (let j = 0; j < 4; j++)
            box(s * 47.43, y - 2, i + j * 1.7 - 2.45, 0.15, 0.78, 1.43, rn() > 0.74 ? 0xffc268 : dark);
          box(s * 53, y, i, 11.5, 0.38, 8, steel);
          for (let j = 0; j < 2; j++) box(s * 54, y, i + j * 2, 0.53, rn() * 6, 0.53, dark);
        }
        for (let i = -42; i < 42; i += 10)
          for (let j = 0; j < Math.floor(1 + rn() * 3); j++)
            box(
              i,
              j * 2.78,
              s * 49,
              9.9,
              2.74,
              3.4,
              [0x3f606c, 0x80392f, 0x977449, 0x524837][Math.floor(rn() * 4)],
              'rusty_painted_metal',
              3,
              1.66,
            );
        for (let x of archReady() ? [] : [-30, 18]) {
          let z = s * 54,
            h = x < 0 ? 23 : 18;
          for (let k of [-1, 1]) {
            beam([x + k * 7, 0, z], [x + k * 3, h, z], 1.6, red);
            beam([x + k * 3, h, z], [x, h + 9, z], 0.8, red);
            beam([x, h + 9, z], [x + k * 19, h, z], 0.15, dark);
            beam([x, h + 9, z], [x + k * 13, h, z], 0.12, dark);
            beam([x + k * 3, h, z], [x - k * 6, 4, z], 0.44, red);
          }
          box(x, h, z, 45, 1.1, 2.6, red);
          box(x, h + 1.15, z, 45, 0.27, 2.8, steel);
          box(x - 16, h + 1.4, z, 5, 2.7, 3.4, 0xd3caba);
          box(x + 13, h - 1.9, z, 2.5, 2, 2.7, steel);
          for (let j of [12.5, 13.5]) box(x + j, 6, z, 0.074, h - 6, 0.06, dark);
          box(x + 13, 6, z, 5, 0.5, 1.3, bright);
          box(x, h + 9, z, 0.32, 0.41, 0.32, 0xff1d0b, '', 1, 2);
        }
      } else {
        let x = 26 * s,
          z = -47 * s;
        for (let k = 0; k < 9; k++) {
          let col = k % 2 ? 0xc2482c : 0xeeeeee;
          for (let j of [-1, 1]) {
            box(x + j * 1.45, k * 3, z, 0.23, 3, 0.23, col);
            beam([x + j * 1.45, k * 3, z], [x - j * 1.45, (k + 1) * 3, z], 0.135, col);
          }
          box(x, k * 3, z, 3, 0.15, 0.17, col);
          if (k > 5) box(x + 2.17, k * 3, z, 0.78, 2, 0.67, trim);
        }
        box(x, 27, z, 0.16, 5, 0.16, dark);
        box(x, 32, z, 0.33, 0.39, 0.33, 0xf01904, '', 1, 2);
      }
    }
  }
  landmarks(name, map, { box, face, wall, beam, lights });
  for (const [keyName, b] of batches) {
    const ferry = keyName.startsWith('boat'),
      key = ferry ? keyName.slice(4) : keyName,
      tex = key.startsWith('@') ? '' : key;
    let geo = new T.BufferGeometry();
    for (let [key, attr, num] of [
      ['position', b.v, 3],
      ['uv', b.uv, 2],
      ['tint', b.t, 3],
    ])
      geo.setAttribute(key, new T.Float32BufferAttribute(attr, num));
    geo.setIndex(b.ix);
    geo.computeBoundingSphere();
    const glass = tex === 'glass';
    const painted = !tex && quay;
    const steelish = tex === 'rusty_painted_metal' || tex === 'painted_metal_shutter';
    const mat = new T.ShaderMaterial({
      uniforms: {
        albedo: {
          value: glass
            ? photo('quay')
            : painted
              ? photo('concrete_wall_007')
              : tex === 'sign'
                ? atlas
                : tex
                  ? photo(tex)
                  : null,
        },
        hazeColor: hue,
        burstLight,
        skyMap: { value: sky },
        detailMap: { value: photo('concrete_wall_007') },
      },
      vertexShader: vertex,
      fragmentShader: `varying vec3 vTint;varying vec2 vUv;varying vec3 wp;uniform sampler2D albedo;uniform vec3 hazeColor;
   ${haze}
   ${skyLookup(...skies[name])}
   ${relief}
   ${wear}
   void main(){vec3 c=vTint;float grainy=.5;
    ${
      glass
        ? `
     vec3 ray=normalize(wp-cameraPosition);
     vec2 a=vec2(vUv.x+.18*(ray.x+ray.z),vUv.y+.11*ray.y);
     vec3 facade=texture2D(albedo,fract(a*.71)*.49+vec2(.005,.004)).rgb;
     vec3 street=texture2D(albedo,fract(vec2(1.-a.x,a.y))*.49+vec2(.503,.504)).rgb;
     float rim=pow(clamp(1.-abs(ray.y),0.,1.),3.);
     c=c*(.32+facade*1.02)+street*.49*rim+vec3(.1,.14,.18)*max(0.,-ray.y);
    `
        : painted
          ? `
     vec2 weatherUV=(wp.xz+vec2(.83,1.12)*wp.y)*vec2(.42,.16);
     float patina=texture2D(albedo,weatherUV).r;
     grainy=patina;
     c*=.49+.85*patina;
     c*=.7+.3*smoothstep(.03,1.15,wp.y);
     `
          : tex
            ? tex === 'rusty_painted_metal'
              ? 'vec3 paint=texture2D(albedo,vUv).rgb;grainy=paint.g;c*=.16+paint.r*.64+paint.g*.35;'
              : 'vec3 photo=texture2D(albedo,vUv).rgb;grainy=dot(photo,vec3(.3,.5,.2));c*=photo;'
            : ''
    }
    ${glass || tex === 'sign' ? '' : `weather(c,grainy,wp,${steelish || painted ? '1.' : '.45'},${steelish ? '0.' : painted ? '.35' : '1.'});`}
    gl_FragColor=vec4(fog(respond(c,wp,grainy,${
      glass || tex === 'sign' ? '0.' : steelish ? '.012' : painted ? '.012' : '.03'
    },${glass ? '.95' : tex === 'rusty_painted_metal' ? '.42' : tex === 'painted_metal_shutter' ? '.34' : painted ? '.2' : '.06'},1.),wp),1.);
   }`,
    });
    const obj = new T.Mesh(geo, mat);
    obj.renderOrder = tex === 'sign' ? 1 : 0;
    (ferry ? floor.userData.crossing.boat : scene).add(obj);
  }
  if (lights.length) {
    let geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(lights, 3));
    let mat = new T.ShaderMaterial({
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      vertexShader: `void main(){vec4 v=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*v;gl_PointSize=clamp(1024./max(.1,-v.z),2.,130.);}`,
      fragmentShader: `void main(){vec2 p=gl_PointCoord-.5;float l=max(0.,1.-length(p)*2.);gl_FragColor=vec4(1.,.66,.27,l*l*.43);}`,
    });
    scene.add(new T.Points(geo, mat));
  }
  foliage(scene, beds, hue, rnd(4471));
  dressStreet(scene, map, quay, photo, hue);
  furnish(scene, name, map, hue, sky, rnd(771));
  skyline(scene, name, map, hue, sky, photo, rnd(1207));
  horizon(scene, name);
  return floor;
}
