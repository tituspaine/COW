// Baked architecture: waterfront streets, roof equipment, freight sheds and
// ship cranes. Each building is one merged mesh, so the camera culls it whole.
import * as T from 'three';
import { archPack, archSheet, kitReady } from './props.mjs';
import { burstLight, skies, skyLookup } from './surface.mjs';
import { BUILDINGS } from './interiors.mjs';
const FLOOR = 3.2,
  // Paint slots 0-3 are photographed walls, 4 is red brick, 5 is plain paint.
  PLAIN = 5,
  LIT = 8,
  FLAT = 16;
const hex = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const WHITE = [255, 255, 255];
function builder() {
  const pos = [],
    normal = [],
    uv = [],
    tint = [],
    index = [];
  function put(name, x, y, z, turn = 0, sx = 1, sy = 1, sz = 1, color = WHITE, slot = PLAIN) {
    const m = archPack()[name],
      base = pos.length / 3,
      c = Math.cos(turn),
      s = Math.sin(turn),
      q = m.q || 4096;
    for (let k = 0; k < m.p.length; k += 3) {
      const a = (m.p[k] / q) * sx,
        b = (m.p[k + 2] / q) * sz,
        na = m.n[k] / sx,
        nb = m.n[k + 2] / sz,
        nu = m.n[k + 1] / sy,
        l = Math.hypot(na, nb, nu) || 1;
      pos.push(x + a * c + b * s, y + (m.p[k + 1] / q) * sy, z - a * s + b * c);
      normal.push(((na * c + nb * s) / l) * 127, (nu / l) * 127, ((-na * s + nb * c) / l) * 127);
      tint.push(...color, slot);
    }
    for (const v of m.uv) uv.push(v);
    for (const i of m.i) index.push(base + i);
  }
  function block(x, y, z, w, h, d, color, slot = PLAIN) {
    const g = new T.BoxGeometry(w, h, d),
      base = pos.length / 3,
      p = g.attributes.position,
      n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      pos.push(x + p.getX(i), y + h / 2 + p.getY(i), z + p.getZ(i));
      normal.push(n.getX(i) * 127, n.getY(i) * 127, n.getZ(i) * 127);
      uv.push(0, 0);
      tint.push(...color, slot + FLAT);
    }
    for (const i of g.index.array) index.push(base + i);
    g.dispose();
  }
  function done(scene, material, name) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.BufferAttribute(new Int8Array(normal), 3, true));
    g.setAttribute('uv', new T.BufferAttribute(new Uint16Array(uv), 2, true));
    g.setAttribute('paint', new T.BufferAttribute(new Uint8Array(tint), 4));
    g.setIndex(index);
    g.computeBoundingSphere();
    const mesh = new T.Mesh(g, material);
    mesh.name = 'arch-' + name;
    scene.add(mesh);
  }
  return { put, block, done };
}
const SIDES = [
  [0, 1],
  [0, -1],
  [1, 0],
  [-1, 0],
];
// Run a row of equal modules along one side of a footprint.
function along([nx, nz], x, z, w, d, size, cb) {
  const span = nx ? d : w,
    n = Math.max(1, Math.round(span / size)),
    turn = Math.atan2(nx, nz);
  for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) / n - 0.5) * span;
    cb(x + (nx * w) / 2 + nz * u, z + (nz * d) / 2 - nx * u, turn, span / n / size, i, n);
  }
}
const corners = (x, z, w, d, inset, cb) => {
  for (const a of [-1, 1]) for (const b of [-1, 1]) cb(x + a * (w / 2 - inset), z + b * (d / 2 - inset));
};
function roof(b, x, y, z, w, d, k, slot, color) {
  // Sort equipment into the four quarters so nothing overlaps.
  const at = (i) => [x + (i % 2 ? 1 : -1) * w * 0.24, z + (i > 1 ? 1 : -1) * d * 0.22];
  const list = [
    ['tank', 'stairhead', 'hvac', 'chimney'],
    ['hvac', 'chimney', 'skylight', 'stairhead'],
    ['stairhead', 'mast', 'hvac', 'skylight'],
    ['chimney', 'stairhead', 'tank', 'hvac'],
  ][k % 4];
  list.slice(0, 3).forEach((name, i) => {
    const [a, c] = at(i);
    b.put(name, a, y, c, (k % 3) * 1.5708 + (name === 'stairhead' ? 0 : i), 1, 1, 1, color, slot);
  });
}
function street(b, x, z, w, d, storeys, toward, k, rn, open) {
  const slot = [4, 0, 2, 3, 4, 1][k % 6],
    color = [WHITE, [255, 240, 220], [236, 226, 214]][k % 3],
    main = ['baybrick', 'bayshutter', 'baybrick', 'bayshutter'][k % 4],
    top = storeys * FLOOR;
  for (const side of SIDES) {
    const front = side[1] === toward;
    if (side[1] === -toward) continue;
    for (let f = 0; f < storeys; f++)
      along(side, x, z, w, d, 2, (px, pz, turn, sx, i, n) => {
        const lit = rn() < 0.24 ? LIT : 0;
        let model = main;
        if (front) {
          const mid = i === n >> 1 || i === (n - 1) >> 1;
          if (f && k % 3 === 0 && mid && i === n >> 1) model = 'baybalcony';
          else if ((i === 0 || i === n - 1) && k % 3 === 1) model = 'bayplain';
        } else model = side[0] === open && i % 3 === 1 ? 'baybrick' : '';
        if (model) b.put(model, px, f * FLOOR, pz, turn, sx, 1, 1, color, slot + lit);
        else {
          const flat = Math.abs(Math.sin(turn)) > 0.5;
          b.block(px - Math.sin(turn) * 0.05, f * FLOOR, pz - Math.cos(turn) * 0.05, flat ? 0.1 : 2 * sx, FLOOR, flat ? 2 * sx : 0.1, color, slot);
        }
      });
    if (front || side[0] === open) along(side, x, z, w, d, 2, (px, pz, turn, sx) => b.put('cornice', px, top, pz, turn, sx, 1, 1, color, slot));
  }
  corners(x, z, w, d, 0.13, (cx, cz) => {
    if ((cz - z) * toward < 0) return;
    for (let f = 0; f < storeys; f++) b.put('corner', cx, f * FLOOR, cz, 0, 1, 1, 1, color, slot);
  });
  // One iron stair climbs the end wall that players see from the street.
  const e = open;
  for (let f = 1; e && f < storeys; f++) b.put('escape', x + (e * w) / 2, f * FLOOR, z + toward * d * 0.08, (e * Math.PI) / 2);
  b.block(x, top + 0.1, z, w - 0.3, 0.16, d - 0.3, [96, 97, 94]);
  roof(b, x, top + 0.26, z, w, d, k, slot, color);
}
function city(scene, material, rn) {
  for (const s of [-1, 1]) {
    let x = -86,
      k = s > 0 ? 3 : 0;
    while (x < 36) {
      const w = 2 * [6, 7, 5, 8, 6, 7][k % 6],
        d = 12 + (k % 3) * 2,
        b = builder();
      street(b, x + w / 2, s * (89 + d / 2), w, d, [4, 5, 4, 6, 5, 4, 5][k % 7], -s, k, rn, k % 4 === 2 ? 1 : k % 4 === 3 ? -1 : 0);
      b.done(scene, material, 'street');
      // Two alleys break each row and let the evening light through.
      x += w + (k % 4 === 2 ? 5 : 0.5);
      k++;
    }
    const quay = builder();
    quay.block(-24, -1.2, s * 98, 130, 1.25, 22, [140, 133, 120], 3);
    quay.block(-24, -1.2, s * 86.9, 130.4, 1.5, 0.5, [170, 162, 146], 3);
    quay.done(scene, material, 'quay');
  }
  // The buildings players enter keep their walkable roofs, so trim stays on
  // the outside faces and equipment stays on the parapet corners.
  for (const h of BUILDINGS) {
    const b = builder(),
      slot = [4, 0, 2, 3][h.id % 4],
      stone = [250, 244, 232];
    for (const side of SIDES) along(side, h.x, h.z, h.w, h.d, 2, (px, pz, turn, sx) => b.put('cornice', px, h.h - 0.36, pz, turn, sx, 1, 1, stone, slot));
    corners(h.x, h.z, h.w, h.d, 0.12, (cx, cz) => {
      for (let f = 0; f < 2; f++) b.put('corner', cx, f * FLOOR, cz, 0, 1, f ? 0.98 : 1, 1, stone, slot);
    });
    if (h.id % 2) b.put('mast', h.x + h.w / 2 - 0.1, h.h + 0.62, h.z + (Math.sign(h.z) * h.d) / 2 - Math.sign(h.z) * 0.1, h.id, 0.34, 0.62, 0.34);
    b.done(scene, material, 'trim');
  }
  for (const s of [-1, 1])
    for (const [x, turn] of [[-66, 0.5], [2, -0.35]]) {
      const b = builder();
      b.put('gantry', x, 0, s * 122, turn, 1, 1, 1, hex(x < 0 ? 0xb8503a : 0xc08a34));
      b.done(scene, material, 'crane');
    }
}
function shed(b, x, z, w, d, h, k, snow) {
  const paint = hex((snow ? [0x4f6b80, 0x8c4336, 0x5f7074, 0x3f5a6e] : [0x4d7280, 0x9a6a35, 0x5b7a68, 0x7c4a3c])[k % 4]),
    up = h / 4.5;
  for (const side of SIDES) {
    const long = side[0] ? d : w,
      n = Math.max(0, Math.round((long - 4.2) / 3)),
      s = long / (4.2 + 3 * n),
      turn = Math.atan2(side[0], side[1]),
      // The door sits where the old one did, a fifth of the way from center.
      slot = Math.min(n, Math.max(0, Math.round((0.3 * long) / s / 3 - 0.7)));
    let u = -long / 2;
    for (let i = 0; i <= n; i++) {
      const door = i === slot,
        size = (door ? 4.2 : 3) * s;
      b.put(
        door ? 'wdoor' : (i + k) % 3 === 2 ? 'wblank' : 'wpanel',
        x + (side[0] * w) / 2 + side[1] * (u + size / 2),
        0,
        z + (side[1] * d) / 2 - side[0] * (u + size / 2),
        turn,
        s,
        up,
        1,
        paint,
        PLAIN + ((i * 7 + k) % 4 === 1 ? LIT : 0),
      );
      u += size;
    }
    along(side, x, z, w, d, 3, (px, pz, t, sx) => b.put('wroof', px, h, pz, t, sx, 1, 1, paint));
  }
  b.block(x, h - 0.02, z, w - 0.4, 0.2, d - 0.4, snow ? [226, 234, 242] : [84, 88, 90]);
  b.put('hvac', x - w * 0.22, h + 0.18, z, k, 1, 1, 1, WHITE);
  b.put('skylight', x + w * 0.2, h + 0.18, z - d * 0.16, 0);
  b.put('skylight', x + w * 0.2, h + 0.18, z + d * 0.18, 0);
  if (k % 2) b.put('mast', x - w * 0.33, h + 0.18, z + d * 0.33, k, 0.6, 0.8, 0.6);
}
export const archReady = () => kitReady() && !!archPack();
export function skyline(scene, name, map, hue, sky, photo, rn) {
  if (!archReady()) return;
  const snow = map.theme === 'snow',
    walls = name === 'crossing';
  const material = new T.ShaderMaterial({
    uniforms: {
      sheet: { value: archSheet('color') },
      relief: { value: archSheet('normal') },
      shine: { value: archSheet('gloss') },
      ...(walls ? { facades: { value: photo('facades') }, brick: { value: photo('interior') } } : {}),
      hazeColor: hue,
      burstLight,
      skyMap: { value: sky },
    },
    vertexShader: `attribute vec4 paint;varying vec2 st;varying vec3 wp,N,tint;varying float slot;
    void main(){st=uv;tint=paint.rgb/255.;slot=paint.a;wp=(modelMatrix*vec4(position,1.)).xyz;N=normal;
      gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);}`,
    fragmentShader: `uniform sampler2D sheet,relief,shine;uniform vec3 hazeColor;uniform vec4 burstLight;varying vec2 st;varying vec3 wp,N,tint;varying float slot;
    ${walls ? 'uniform sampler2D facades,brick;' : ''}
    vec3 fog(vec3 color,vec3 p){vec3 ray=p-cameraPosition;float dist=length(ray);float mist=1.-exp(-dist*dist*.00019);
      float glow=pow(max(dot(normalize(ray),normalize(vec3(-.82,.36,-.59))),0.),6.);
      return mix(color,mix(hazeColor,vec3(1.,.89,.68),glow*.64),mist*.86);}
    ${skyLookup(...skies[name])}
    void main(){
      float code=floor(slot+.5),plain=step(15.5,code);code-=16.*plain;float lamp=step(7.5,code);code-=8.*lamp;
      vec3 n=normalize(N),face=n,away=wp-cameraPosition,v=normalize(away);
      vec3 px=dFdx(wp),py=dFdy(wp);vec2 a=dFdx(st),b=dFdy(st);
      vec3 q1=cross(py,n),q0=cross(n,px),t=q1*a.x+q0*b.x,u=q1*a.y+q0*b.y;
      float d=max(dot(t,t),dot(u,u)),s=d==0.?0.:inversesqrt(d);
      vec3 m=texture2D(relief,st).xyz*2.-1.;
      if(plain<.5)n=normalize(t*s*m.x+u*s*m.y+n*max(m.z,.2));
      float g=plain>.5?.06:texture2D(shine,st).r;
      vec4 base=plain>.5?vec4(.8,.8,.8,1.):texture2D(sheet,st);
      float painted=clamp((base.a-.4)/.6,0.,1.),glass=smoothstep(.86,.95,g);
      vec3 body=tint*1.1;
      ${
        walls
          ? `if(code<4.5&&painted>.02){
        vec2 w=(abs(face.x)>.6?vec2(-wp.z*sign(face.x),wp.y):abs(face.y)>.6?wp.xz:vec2(wp.x*sign(face.z),wp.y))/(code>3.5?2.95:code<.5?2.43:3.52);
        vec2 gx=dFdx(w)*.488,gy=dFdy(w)*.488,f=fract(w)*.488+.006;
        vec3 photo=code>3.5?textureGrad(brick,f+vec2(0.,.5),gx,gy).rgb:textureGrad(facades,f+vec2(mod(code,2.),1.-floor(code*.5))*.5,gx,gy).rgb;
        body=photo*tint*1.16;g=mix(g,.06+.05*photo.g,painted);
      }`
          : ''
      }
      vec3 c=base.rgb*mix(vec3(1.),body,painted);
      vec3 key=vec3(-.5599,.6899,-.4599);
      float sun=max(dot(n,key),0.),ambient=.71+.17*n.y;
      c*=vec3(ambient)+vec3(0.,.03,.09)+sun*vec3(.82,.63,.46);
      vec3 r=reflect(v,n);
      float nv=clamp(-dot(v,n),0.,1.),fr=pow(1.-nv,5.),gloss=min(g,1.);
      float mirror=mix(.012,.075,gloss)+glass*.2+fr*mix(.05,.7,gloss);
      c=mix(c,skyColor(r,mix(6.4,1.2,gloss)),mirror);
      c+=vec3(1.,.86,.66)*pow(max(dot(r,key),0.),mix(9.,220.,gloss))*mix(.02,.95,gloss*gloss);
      if(lamp>.5){float fold=.82+.18*sin((wp.x+wp.z)*21.);c=mix(c,vec3(1.,.66,.33)*(.95-.22*fract(wp.y/3.2))*fold,glass*.86);}
      ${snow ? 'float cap=smoothstep(.62,.9,n.y)*(1.-glass*.4);c=mix(c,vec3(.86,.9,.95)*(.8+.25*sun),cap*.9);' : ''}
      if(burstLight.w>0.){vec3 to=burstLight.xyz-wp;float d2=dot(to,to);c+=(c*vec3(4.4,2.5,1.05)+vec3(.05,.026,.01))*burstLight.w*max(dot(n,to)*inversesqrt(d2+.001),.06)/(1.+d2*.13);}
      gl_FragColor=vec4(fog(c,wp),1.);
    }`,
  });
  if (walls) return city(scene, material, rn);
  map.blocks.forEach(([x, z, w, d, h, kind], i) => {
    if (kind !== 'warehouse') return;
    const b = builder();
    shed(b, x, z, w, d, h, i, snow);
    b.done(scene, material, 'shed');
  });
  if (!snow)
    for (const s of [-1, 1])
      for (const x of [-30, 18]) {
        const b = builder();
        b.put('gantry', x, 0, s * 60, s > 0 ? 0.0 : Math.PI, 1, x < 0 ? 1 : 0.86, 1, hex(x < 0 ? 0xc0562e : 0x3f6e84));
        b.done(scene, material, 'crane');
      }
}
