// The sculpted operator: one baked mesh with cloth, armour and gloves, plus a
// reduced copy of every weapon. Built offline by tools/soldier. Positions sit
// in the same bind space as the skeleton in equipment.mjs.
import * as T from 'three';
import { WEAPONS } from './sim.mjs';
let pack = null,
  loading = null;
const TYPES = { i2: Int16Array, i1: Int8Array, u2: Uint16Array, u1: Uint8Array };
const textures = {};
const keep = (item) => ((item.userData.equipmentShared = true), item);
function texture(name, srgb) {
  return new Promise((done, fail) =>
    new T.TextureLoader().load(
      '/' + name,
      (t) => {
        t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
        t.anisotropy = 4;
        textures[name] = keep(t);
        done(t);
      },
      undefined,
      fail,
    ),
  );
}
export function loadOperators() {
  return (loading ??= (async () => {
    const [packed] = await Promise.all([
      fetch('/soldier.bin').then((r) => {
        if (!r.ok) throw Error('soldier ' + r.status);
        return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      }),
      texture('soldier-color.webp', true),
      texture('soldier-normal.webp', false),
      texture('arms-color.webp', true),
      texture('arms-normal.webp', false),
    ]);
    const size = new DataView(packed).getUint32(0, true),
      head = JSON.parse(new TextDecoder().decode(new Uint8Array(packed, 4, size))),
      meshes = {};
    for (const [name, m] of Object.entries(head.meshes))
      meshes[name] = Object.fromEntries(
        Object.entries(m).map(([k, [at, count, type]]) => [k, new TYPES[type](packed, 4 + size + at, count)]),
      );
    pack = meshes;
  })().catch(() => {
    // Older browsers keep the built-in figure.
    loading = null;
  }));
}
export const operatorsReady = () => !!pack;
// Linear tints over a near-neutral sheet: cloth, webbing, hard parts, skin,
// lens, team band, leather, helmet cover, knit.
const TINT = [
  [
    [0.56, 0.7, 0.8], [0.27, 0.335, 0.39], [0.11, 0.115, 0.125], [1, 1, 1], [0.05, 0.065, 0.085], [0.04, 0.4, 1], [0.2, 0.2, 0.21], [0.52, 0.65, 0.75], [0.085, 0.1, 0.12],
  ],
  [
    [1, 0.85, 0.6], [0.66, 0.51, 0.32], [0.11, 0.108, 0.1], [1, 1, 1], [0.09, 0.055, 0.03], [1, 0.25, 0.035], [0.5, 0.35, 0.21], [0.95, 0.8, 0.56], [0.2, 0.165, 0.125],
  ],
];
const GLOSS = [0.05, 0.07, 0.5, 0.3, 1, 0.1, 0.24, 0.06, 0.03];
const figures = new Map();
export function operatorFigure(team, id, distant, face) {
  const key = [team, id, +!!distant, face].join('.');
  if (figures.has(key)) return figures.get(key);
  const body = pack[distant ? 'far' : 'near'],
    gun = pack[(WEAPONS[id] && pack[id + '_near'] ? id : 'VELA') + (distant ? '_far' : '_near')],
    n = body.m.length,
    k = gun.s.length,
    total = n + k;
  const p = new Float32Array(total * 3),
    normal = new Int8Array(total * 3),
    uv = new Float32Array(total * 2).fill(-1),
    color = new Uint8Array(total * 3),
    gloss = new Uint8Array(total),
    joints = new Uint8Array(total * 4),
    weights = new Uint8Array(total * 4);
  for (let i = 0; i < n * 3; i++) p[i] = body.p[i] / 8192;
  normal.set(body.n);
  for (let i = 0; i < n * 2; i++) uv[i] = body.uv[i] / 65535;
  joints.set(body.j);
  weights.set(body.w);
  for (let i = 0; i < n; i++) {
    const m = body.m[i],
      t = m === 3 && face ? [0.36, 0.29, 0.26] : TINT[team][m];
    for (let c = 0; c < 3; c++) color[i * 3 + c] = Math.round(t[c] * 255);
    gloss[i] = GLOSS[m] * 255;
  }
  // The rifle is stored in its own space, at first-person scale.
  const pistol = id === 'ROOK',
    [ox, oy, oz] = pistol ? [0.106, 1.42, -0.268] : [0.106, 1.42, -0.262];
  normal.set(gun.n, n * 3);
  for (let i = 0; i < k; i++) {
    const v = n + i;
    p[v * 3] = (gun.p[i * 3] / 8192) * 0.86 + ox;
    p[v * 3 + 1] = (gun.p[i * 3 + 1] / 8192) * 0.86 + oy;
    p[v * 3 + 2] = (gun.p[i * 3 + 2] / 8192) * 0.86 + oz;
    for (let c = 0; c < 3; c++) color[v * 3 + c] = ((gun.c[i * 3 + c] / 255) ** 2 * 0.8 + 0.004) * 255;
    gloss[v] = 130;
    joints[v * 4] = gun.s[i];
    weights[v * 4] = 255;
  }
  const index = new Uint16Array(body.i.length + gun.i.length);
  index.set(body.i);
  for (let i = 0; i < gun.i.length; i++) index[body.i.length + i] = gun.i[i] + n;
  const g = keep(new T.BufferGeometry());
  g.setAttribute('position', new T.BufferAttribute(p, 3));
  g.setAttribute('normal', new T.BufferAttribute(normal, 3, true));
  g.setAttribute('uv', new T.BufferAttribute(uv, 2));
  g.setAttribute('color', new T.BufferAttribute(color, 3, true));
  g.setAttribute('gloss', new T.BufferAttribute(gloss, 1, true));
  g.setAttribute('skinIndex', new T.BufferAttribute(joints, 4));
  g.setAttribute('skinWeight', new T.BufferAttribute(weights, 4, true));
  g.setIndex(new T.BufferAttribute(index, 1));
  g.boundingSphere = new T.Sphere(new T.Vector3(0, 0.87, 0), 1.91);
  figures.set(key, g);
  return g;
}
// What a player sees of themselves: belt, legs and boots.
const own = new Map();
export function operatorBody(team) {
  if (own.has(team)) return own.get(team);
  const full = operatorFigure(team, 'VELA', false, 0),
    { i, j, w, p, m } = pack.near,
    seen = (v) => {
      let best = 0;
      for (let k = 1; k < 4; k++) if (w[v * 4 + k] > w[v * 4 + best]) best = k;
      const slot = j[v * 4 + best],
        y = p[v * 3 + 1] / 8192;
      if (slot === 1) return m[v] === 0 && y < 1.03;
      return slot === 0 || (slot >= 4 && slot <= 9);
    },
    index = [],
    from = new Map(),
    order = [];
  const take = (v) => {
    if (!from.has(v)) from.set(v, order.push(v) - 1);
    return from.get(v);
  };
  for (let k = 0; k < i.length; k += 3)
    if (seen(i[k]) && seen(i[k + 1]) && seen(i[k + 2])) index.push(take(i[k]), take(i[k + 1]), take(i[k + 2]));
  // A shirt front closes the waist, so the rig never looks hollow from above.
  const n = order.length,
    RIM = 20,
    extra = RIM + 1,
    g = keep(new T.BufferGeometry());
  for (const [name, at] of Object.entries(full.attributes)) {
    const size = at.itemSize,
      data = new at.array.constructor((n + extra) * size);
    order.forEach((v, k) => {
      for (let c = 0; c < size; c++) data[k * size + c] = at.array[v * size + c];
    });
    for (let k = 0; k < extra; k++) {
      const v = (n + k) * size,
        t = (k / RIM) * Math.PI * 2,
        r = k === RIM ? 0 : 1;
      if (name === 'position') data.set([Math.sin(t) * 0.176 * r, 1.0 + 0.045 * (1 - r), -Math.cos(t) * 0.142 * r], v);
      else if (name === 'normal') data.set([0, 127, 0], v);
      else if (name === 'uv') data.set([-1, -1], v);
      else if (name === 'color') data.set(TINT[team][0].map((x) => x * 11), v);
      else if (name === 'skinIndex') data[v] = 1;
      else if (name === 'skinWeight') data[v] = 255;
    }
    g.setAttribute(name, new T.BufferAttribute(data, size, at.normalized));
  }
  for (let k = 0; k < RIM; k++) index.push(n + RIM, n + ((k + 1) % RIM), n + k);
  g.setIndex(index);
  g.boundingSphere = full.boundingSphere;
  own.set(team, g);
  return g;
}
let material = null,
  dark = null;
export function operatorMaterial(unlit) {
  material ??= keep(
    Object.assign(
      new T.MeshPhongMaterial({
        vertexColors: true,
        map: textures['soldier-color.webp'],
        normalMap: textures['soldier-normal.webp'],
        shininess: 18,
        specular: 0x1a1b1c,
      }),
      { userData: { baked: true } },
    ),
  );
  if (!unlit) return material;
  if (!dark) {
    dark = keep(material.clone());
    dark.userData = { baked: true, equipmentShared: true };
    dark.color.setRGB(0.16, 0.24, 0.33);
    dark.specular.setHex(0x0f1419);
  }
  return dark;
}
// Shader pieces used by receiveSun for this material.
export const bakedVertex = (s) =>
  'attribute float gloss;varying float vGloss;\n' + s.replace('#include <begin_vertex>', '#include <begin_vertex>\nvGloss=gloss;');
export const bakedFragment = (s) =>
  s
    .replace(
      '#include <map_fragment>',
      `float painted=step(0.,vMapUv.x);
      vec4 sheet=mix(vec4(1.),texture2D(map,max(vMapUv,0.)),painted);
      diffuseColor*=sheet;`,
    )
    .replace(
      '#include <normal_fragment_maps>',
      `vec3 mapN=mix(vec3(0.,0.,1.),texture2D(normalMap,max(vNormalMapUv,0.)).xyz*2.-1.,painted);
      mapN.xy*=normalScale*1.15;
      normal=normalize(tbn*mapN);`,
    )
    .replace(
      '#include <lights_phong_fragment>',
      `#include <lights_phong_fragment>
      material.specularShininess=mix(7.,140.,vGloss*vGloss);
      material.specularColor=vec3(mix(.03,.5,vGloss*vGloss));`,
    );
export function armGeometry(side, team) {
  const a = pack[side],
    n = a.m.length,
    g = new T.BufferGeometry(),
    p = new Float32Array(n * 3),
    uv = new Float32Array(n * 2),
    color = new Float32Array(n * 3),
    finish = new Float32Array(n);
  for (let i = 0; i < n * 3; i++) p[i] = a.p[i] / 8192;
  for (let i = 0; i < n * 2; i++) uv[i] = a.uv[i] / 65535;
  for (let i = 0; i < n; i++) {
    color.set(TINT[team][a.m[i]], i * 3);
    finish[i] = GLOSS[a.m[i]];
  }
  g.setAttribute('position', new T.BufferAttribute(p, 3));
  g.setAttribute('normal', new T.BufferAttribute(a.n, 3, true));
  g.setAttribute('uv', new T.BufferAttribute(uv, 2));
  g.setAttribute('color', new T.BufferAttribute(color, 3));
  g.setAttribute('finish', new T.BufferAttribute(finish, 1));
  g.setIndex(new T.BufferAttribute(a.i, 1));
  return g;
}
let sleeve = null;
// Lit with the same sun, sky and flash uniforms as the weapon it holds.
export function armMaterial(gun) {
  return (sleeve ??= keep(
    new T.ShaderMaterial({
      uniforms: { ...gun.uniforms, sheet: { value: textures['arms-color.webp'] }, relief: { value: textures['arms-normal.webp'] } },
      vertexShader: `attribute vec3 color;attribute float finish;varying vec3 tint,N,V;varying vec2 st;varying float gloss;
      void main(){vec4 p=modelViewMatrix*vec4(position,1.);N=normalMatrix*normal;V=-p.xyz;tint=color;gloss=finish;st=uv;gl_Position=projectionMatrix*p;}`,
      fragmentShader: `uniform sampler2D sheet,relief,skyMap;uniform float glow,dusk,blackout,openSky;uniform vec3 heading,skyShift;uniform mat4 toWorld;
      varying vec3 tint,N,V;varying vec2 st;varying float gloss;
      vec3 around(vec3 d,float blur){
        vec2 uv=vec2(atan(d.z,-d.x)*.15915494,.5+asin(clamp(d.y,-1.,1.))*.31830989);
        uv.x=skyShift.z>.5?skyShift.x-uv.x:uv.x+skyShift.x;uv.y-=skyShift.y;
        vec3 c=textureLod(skyMap,fract(uv),blur).rgb;
        return mix(vec3(.028,.03,.033),c*c*mix(.16,1.25,openSky),smoothstep(-.2,.16,d.y));
      }
      void main(){
        vec3 n=normalize(N),v=normalize(V),px=dFdx(-V),py=dFdy(-V);vec2 a=dFdx(st),b=dFdy(st);
        vec3 q1=cross(py,n),q0=cross(n,px),t=q1*a.x+q0*b.x,u=q1*a.y+q0*b.y;
        float d=max(dot(t,t),dot(u,u)),s=d==0.?0.:inversesqrt(d);
        vec3 m=texture2D(relief,st).xyz*2.-1.;
        n=normalize(t*s*m.x*1.2+u*s*m.y*1.2+n*m.z);
        vec3 base=pow(texture2D(sheet,st).rgb,vec3(1.75))*tint;base=mix(vec3(dot(base,vec3(.3,.59,.11))),base,.72);
        vec3 key=normalize(heading),wn=normalize(mat3(toWorld)*n);
        float wrap=max((dot(n,key)+.22)/1.22,0.);
        vec3 result=base*(around(wn,7.)*1.6+.17+1.7*wrap*vec3(1.,.93,.82));
        float facing=clamp(dot(n,v),0.,1.),rough=mix(.92,.12,gloss);
        float fr=mix(.035,.09,gloss)+pow(1.-facing,5.)*mix(.16,.7,gloss);
        result+=around(normalize(mat3(toWorld)*reflect(-v,n)),mix(1.5,7.,rough))*fr;
        vec3 h=normalize(key+v);
        result+=vec3(1.,.87,.68)*pow(max(dot(n,h),0.),mix(8.,220.,gloss))*mix(.03,.9,gloss*gloss);
        result*=mix(vec3(1.),vec3(.7,.8,.88),dusk);
        result*=mix(vec3(1.),vec3(.13,.22,.35),blackout);
        result+=vec3(1.,.47,.12)*glow*(.03+.3*max(0.,-n.z))*(.2+base);
        gl_FragColor=vec4(max(result,vec3(.002)),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }),
  ));
}
