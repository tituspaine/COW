// Detailed vehicles, cargo and street furniture. One instanced draw per model,
// all sharing one baked colour sheet, one normal map and one gloss sheet.
import * as T from 'three';
import { burstLight, skies, skyLookup } from './surface.mjs';
import { PARKED } from './parked.mjs';
import { BUILDINGS } from './interiors.mjs';
let pack = null,
  arch = null,
  loading = null;
const sheets = {};
const keep = (t) => ((t.userData.keep = true), t);
const sheet = (name) =>
  new Promise((done, fail) =>
    new T.TextureLoader().load('/' + name, (t) => ((t.anisotropy = 4), (sheets[name] = keep(t)), done()), undefined, fail),
  );
export const kitReady = () => !!pack;
export const archPack = () => arch;
export const archSheet = (kind) => sheets['arch-' + kind + '.webp'];
async function open(prefix) {
  const [raw] = await Promise.all([
    fetch('/' + prefix + '.bin').then((r) => {
      if (!r.ok) throw Error(prefix + ' ' + r.status);
      return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    }),
    ...['color', 'normal', 'gloss'].map((k) => sheet(prefix + '-' + k + '.webp')),
  ]);
  const size = new DataView(raw).getUint32(0, true),
    head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, size))),
    types = { i2: Int16Array, i1: Int8Array, u2: Uint16Array },
    out = {};
  for (const [name, m] of Object.entries(head)) {
    const part = (k) => new types[m[k][2]](raw, 4 + size + m[k][0], m[k][1]);
    out[name] = { p: part('p'), n: part('n'), uv: part('uv'), i: part('i'), size: m.size, q: m.q };
  }
  return out;
}
// Either pack can fail on its own. The simple shapes remain as a fallback.
export function loadKit() {
  return (loading ??= Promise.all([
    open('kit').then((p) => (pack = p)),
    open('arch').then((p) => (arch = p)),
  ]).catch(() => {
    loading = null;
  }));
}
function geometry(name) {
  const { p, n, uv, i } = pack[name],
    g = new T.BufferGeometry(),
    pos = new Float32Array(p.length);
  for (let k = 0; k < p.length; k++) pos[k] = p[k] / 4096;
  g.setAttribute('position', new T.BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.BufferAttribute(n, 3, true));
  g.setAttribute('uv', new T.BufferAttribute(uv, 2, true));
  g.setIndex(new T.BufferAttribute(i, 1));
  return g;
}
const PAINT = [0x9c2f22, 0x2f4d63, 0xc9c6bb, 0x3a4240, 0x6e7c5a, 0x99793f].map((c) => new T.Color().setHex(c, T.LinearSRGBColorSpace)),
  BOXES = [0xc0502c, 0x2c6672, 0x2a5684, 0xb27d3c, 0x9c4434, 0x68737a].map((c) => new T.Color().setHex(c, T.LinearSRGBColorSpace)),
  LIVERY = [0xae4a34, 0x2c6a74].map((c) => new T.Color().setHex(c, T.LinearSRGBColorSpace));
export function furnish(scene, name, map, hue, sky, rn) {
  if (!pack) return;
  const snow = map.theme === 'snow',
    places = {};
  const put = (model, x, y, z, turn, sx = 1, sy = 1, sz = 1, tint = PAINT[0]) =>
    (places[model] ??= []).push([x, y, z, turn, sx, sy, sz, tint]);
  // Stretch a model to an existing collision box. Long axis follows the box.
  const fit = (model, x, z, w, d, h, tint, flip = 0) => {
    const [mw, mh, ml] = pack[model].size,
      flat = w > d;
    put(model, x, 0, z, (flat ? Math.PI / 2 : 0) + flip * Math.PI, (flat ? d : w) / mw, h / mh, (flat ? w : d) / ml, tint);
  };
  map.blocks.forEach(([x, z, w, d, h, kind, id], i) => {
    if (typeof id === 'string') return;
    if (kind === 'container') {
      if (name === 'crossing') fit(i % 5 === 2 || i % 5 === 4 ? 'truck' : 'bus', x, z, w, d, h, LIVERY[x * z < 0 ? 0 : 1], i % 2);
      else if (Math.min(w, d) > 4.5) {
        for (const s of [-1, 1]) fit('box14', x + (w < d ? (s * w) / 4 : 0), z + (w < d ? 0 : (s * d) / 4), w < d ? w / 2 - 0.03 : w, w < d ? d : d / 2 - 0.03, h, BOXES[(i + (s > 0 ? 2 : 0)) % 6], s > 0 ? 1 : 0);
      } else fit(Math.max(w, d) < 8 ? 'box7' : 'box14', x, z, w, d, h, BOXES[(i * 5) % 6], i % 2);
    } else if (kind === 'crate' && !(name === 'crossing' && w > 3.1)) {
      const s = pack.cargo.size;
      put(h > 1.9 ? 'cargotall' : 'cargo', x, 0, z, 0, w / s[0], h / (h > 1.9 ? pack.cargotall.size[1] : s[1]), d / s[2], BOXES[i % 6]);
      if (h <= 1.9)
        [[0.44, 0.44], [1.06, 0.46], [0.46, 1.08], [1.08, 1.1]].forEach(([dx, dz], k) =>
          put('barrel', x + (dx * w) / 3, 0, z + (dz * d) / 3, k * 1.3, Math.min(w, d) / 3, h / 0.95, Math.min(w, d) / 3, BOXES[(i + (k > 2 ? 1 : 0)) % 6]),
        );
    }
  });
  for (const [model, x, z, turn, colour] of PARKED[name]) {
    // Front is -z. A quarter turn faces -x, matching the solids.
    put(model, x, 0, z, (turn * Math.PI) / 2, 1, 1, 1, model === 'barrel' ? BOXES[colour] : PAINT[colour]);
  }
  // Light furniture that never blocks a player.
  if (name === 'crossing') {
    for (const [x, z, w, d, h, kind] of map.blocks) {
      if (kind !== 'barrier' || Math.min(w, d) > 2.3 || x < -40) continue;
      const s = Math.sign(z) || 1;
      if (w > 3.4 && Math.abs(z) > 5) put('bench', x + (rn() - 0.5) * 0.7, 0, z + s * (d / 2 + 0.36), s > 0 ? Math.PI : 0);
      put('cone', x + w / 2 + 0.32, 0, z - d / 2 + 0.1, rn() * 6);
    }
    for (const b of BUILDINGS) {
      const s = Math.sign(b.z);
      for (const e of [-1, 1]) {
        const cx = b.x + e * (b.w / 2 + 1.35);
        if ((b.id + (e > 0 ? 1 : 0)) % 3 === 0) put('hydrant', cx, 0, b.z - s * (b.d / 2 + 1.2), rn() * 6);
        else if ((b.id + (e > 0 ? 1 : 0)) % 3 === 1) put('bin', cx, 0, b.z - s * (b.d / 2 + 1.1), 0, 1, 1, 1, PAINT[3]);
        for (let k = 0; k < 3; k++) put('bollard', cx + e * 0.55, 0, b.z - s * (b.d / 2 - 0.2 - k * 1.5), 0);
      }
    }
  } else {
    for (const [x, z, w, d, h, kind] of map.blocks) {
      if (kind === 'crate' && w > 2 && h < 2) put('pallet', x + (w / 2 + 0.66) * (x > 0 ? 1 : -1), 0, z + 0.3, rn() * 0.3);
      if (kind === 'barrier') put('cone', x + w / 2 + 0.3, 0, z + d / 2 + 0.1, rn() * 6);
      if (kind === 'warehouse')
        for (const e of [-1, 1]) put('bollard', x + e * (w / 2 + 0.24), 0, z + (d / 2 + 0.24) * (z > 0 ? -1 : 1), 0);
    }
  }
  const material = new T.ShaderMaterial({
    uniforms: {
      sheet: { value: sheets['kit-color.webp'] },
      relief: { value: sheets['kit-normal.webp'] },
      shine: { value: sheets['kit-gloss.webp'] },
      hazeColor: hue,
      burstLight,
      skyMap: { value: sky },
    },
    vertexShader: `attribute vec3 paint;varying vec2 st;varying vec3 wp,N,tint;varying float up;
    void main(){st=uv;tint=paint;up=position.y;wp=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;
      mat3 a=mat3(instanceMatrix);N=normalize(a*(normal/vec3(dot(a[0],a[0]),dot(a[1],a[1]),dot(a[2],a[2]))));
      gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);}`,
    fragmentShader: `uniform sampler2D sheet,relief,shine;uniform vec3 hazeColor;uniform vec4 burstLight;varying vec2 st;varying vec3 wp,N,tint;varying float up;
    vec3 fog(vec3 color,vec3 p){vec3 ray=p-cameraPosition;float dist=length(ray);float mist=1.-exp(-dist*dist*.00019);
      float glow=pow(max(dot(normalize(ray),normalize(vec3(-.82,.36,-.59))),0.),6.);
      return mix(color,mix(hazeColor,vec3(1.,.89,.68),glow*.64),mist*.86);}
    ${skyLookup(...skies[name])}
    void main(){
      vec3 n=normalize(N),away=wp-cameraPosition,v=normalize(away);
      vec3 px=dFdx(wp),py=dFdy(wp);vec2 a=dFdx(st),b=dFdy(st);
      vec3 q1=cross(py,n),q0=cross(n,px),t=q1*a.x+q0*b.x,u=q1*a.y+q0*b.y;
      float d=max(dot(t,t),dot(u,u)),s=d==0.?0.:inversesqrt(d);
      vec3 m=texture2D(relief,st).xyz*2.-1.;
      n=normalize(t*s*m.x+u*s*m.y+n*max(m.z,.2));
      float g=texture2D(shine,st).r;
      vec4 base=texture2D(sheet,st);
      // The sheet's alpha says how much of a texel is body paint.
      float painted=clamp((base.a-.4)/.6,0.,1.),glass=smoothstep(.86,.95,g);
      vec3 c=base.rgb*mix(vec3(1.),tint*1.12,painted);
      vec3 key=vec3(-.5599,.6899,-.4599);
      float sun=max(dot(n,key),0.),ambient=.71+.17*n.y;
      c*=vec3(ambient)+vec3(0.,.03,.09)+sun*vec3(.82,.63,.46);
      vec3 r=reflect(v,n);
      float nv=clamp(-dot(v,n),0.,1.),fr=pow(1.-nv,5.);
      float gloss=min(g,1.);
      float mirror=mix(.018,.075,gloss)+glass*.13+fr*mix(.07,.72,gloss);
      c=mix(c,skyColor(r,mix(6.4,1.2,gloss)),mirror);
      c+=vec3(1.,.86,.66)*pow(max(dot(r,key),0.),mix(9.,220.,gloss))*mix(.03,.95,gloss*gloss);
      ${snow ? 'float cap=smoothstep(.62,.9,n.y)*smoothstep(.25,.5,up+N.y*.3);c=mix(c,vec3(.86,.9,.95)*(.8+.25*sun),cap*.86);' : ''}
      if(burstLight.w>0.){vec3 to=burstLight.xyz-wp;float d2=dot(to,to);c+=(c*vec3(4.4,2.5,1.05)+vec3(.05,.026,.01))*burstLight.w*max(dot(n,to)*inversesqrt(d2+.001),.06)/(1.+d2*.13);}
      gl_FragColor=vec4(fog(c,wp),1.);
    }`,
  });
  const pose = new T.Object3D(),
    groups = [];
  for (const [model, list] of Object.entries(places)) {
    const g = geometry(model),
      mesh = new T.InstancedMesh(g, material, list.length),
      paint = new Float32Array(list.length * 3);
    list.forEach(([x, y, z, turn, sx, sy, sz, tint], i) => {
      pose.position.set(x, y, z);
      pose.rotation.y = turn;
      pose.scale.set(sx, sy, sz);
      pose.updateMatrix();
      mesh.setMatrixAt(i, pose.matrix);
      paint.set([tint.r, tint.g, tint.b], i * 3);
    });
    g.setAttribute('paint', new T.InstancedBufferAttribute(paint, 3));
    mesh.name = 'kit-' + model;
    mesh.frustumCulled = false;
    scene.add(mesh);
    const [w, h, l] = pack[model].size;
    groups.push({
      mesh,
      small: Math.max(w, h, l) < 1.3,
      all: mesh.instanceMatrix.array.slice(),
      paint: paint.slice(),
      balls: list.map(([x, y, z, , sx, sy, sz]) => [x, y + (h * sy) / 2, z, Math.hypot(w * sx, h * sy, l * sz) / 2]),
      last: '',
    });
  }
  // One instanced draw per model, holding only what the camera can see.
  const eye = new T.Frustum(),
    view = new T.Matrix4(),
    ball = new T.Sphere();
  // Wet-road reflections skip trim and small furniture.
  const trim = [];
  scene.userData.cullKit = (camera, mirror = false) => {
    if (!trim.length) scene.traverse((o) => o.name === 'arch-trim' && trim.push(o));
    for (const o of trim) o.visible = !mirror;
    eye.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const g of groups) {
      let key = '';
      const keep = [];
      g.balls.forEach(([x, y, z, r], i) => {
        ball.center.set(x, y, z);
        ball.radius = r;
        if (g.small && mirror) return;
        if (g.small && ball.center.distanceToSquared(camera.position) > 3000) return;
        if (eye.intersectsSphere(ball)) keep.push(i), (key += i + ',');
      });
      g.mesh.visible = keep.length > 0;
      if (key === g.last || !keep.length) continue;
      g.last = key;
      const m = g.mesh.instanceMatrix,
        p = g.mesh.geometry.attributes.paint;
      keep.forEach((from, to) => {
        m.array.set(g.all.subarray(from * 16, from * 16 + 16), to * 16);
        p.array.set(g.paint.subarray(from * 3, from * 3 + 3), to * 3);
      });
      m.needsUpdate = p.needsUpdate = true;
      g.mesh.count = keep.length;
    }
  };
}
