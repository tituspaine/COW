import { cadence as strideRate, samplePose } from './motion.mjs';
// Local-space geometry is batched by moving part. A rig is reused on subsequent spawns.
import * as T from 'three';
import { armGeometry, armMaterial, operatorFigure, operatorMaterial, operatorsReady } from './operator.mjs';
import { cleanBuild, stats } from './armory.mjs';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { WEAPONS, angle, clamp } from './sim.mjs';
const { PI, sin, cos, abs, max, min } = Math,
  half = PI / 2,
  tau = PI * 2;
const V = T.Vector3,
  Y = new V(0, 1, 0),
  up = new V(),
  norm = new V(),
  Q = new T.Quaternion();
const unit = new T.BoxGeometry(),
  sphere = new T.SphereGeometry(1, 12, 8),
  distantBall = new T.SphereGeometry(1, 6, 4),
  lowBall = new T.SphereGeometry(1, 8, 6);
const boxes = new Map(),
  poles = new Map(),
  colors = new Map();
function shared(item) {
  item.userData.equipmentShared = true;
  return item;
}
const soft = (a, b, x) => {
  x = clamp((x - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
};
const damper = (a, b, s, dt) => a + (b - a) * (1 - Math.exp(-s * dt));
const charcoal = 0x252929,
  iron = 0x444849,
  bright = 0x818481,
  black = 0x121516,
  seam = 0x0d1012,
  rubber = 0x1c2021,
  leather = 0x534f3d,
  olive = 0x686549,
  sand = 0xbdab7c;
class Batch {
  constructor(skin = false) {
    this.v = [];
    this.n = [];
    this.c = [];
    this.f = [];
    this.indices = [];
    this.joints = skin ? [] : null;
    this.slot = 0;
    this.uv = [];
  }
  add(g, color, x, y, z, w, h, d, rot, finish = 0.4) {
    const { position: p, normal: n } = g.attributes,
      start = this.v.length / 3,
      index = g.index?.array;
    if (!colors.has(color)) colors.set(color, new T.Color(color));
    const col = colors.get(color);
    if (rot?.isQuaternion) Q.copy(rot);
    else if (rot) Q.setFromEuler(new T.Euler(...rot));
    else Q.identity();
    const cloth = this.joints && this.fabric.has(color);
    for (let i = 0; i < p.count; i++) {
      up.fromBufferAttribute(p, i);
      up.set(up.x * w, up.y * h, up.z * d).applyQuaternion(Q);
      norm.fromBufferAttribute(n, i);
      norm
        .set(norm.x / w, norm.y / h, norm.z / d)
        .normalize()
        .applyQuaternion(Q);
      this.v.push(up.x + x, up.y + y, up.z + z);
      this.n.push(norm.x, norm.y, norm.z);
      // Low-frequency occlusion stays in bind space and follows the skinned mesh.
      const ao = this.joints
        ? (0.84 + 0.16 * norm.y) *
          (0.74 + 0.26 * clamp((y + up.y) / 0.36, 0, 1)) *
          (cloth ? 0.82 + 0.18 * clamp(abs(x + up.x) * 3.7 + abs(z + up.z) * 2.2, 0, 1) : 1)
        : 1;
      this.c.push(col.r * ao, col.g * ao, col.b * ao);
      this.f.push(this.joints ? 0 : finish);
      if (this.joints) {
        this.joints.push(this.slot, 0, 0, 0);
        if (cloth) {
          const gear = this.slot === 1;
          this.uv.push(
            gear ? 0.74 + 0.84 * (x + up.x) : 0.253 + 0.91 * (x + up.x + (z + up.z) * 0.34),
            gear
              ? 0.104 + 0.385 * clamp((y + up.y - 1.04) / 0.41, 0, 1)
              : 0.234 + 0.91 * (up.y + 0.45 * up.z),
          );
        } else this.uv.push(0.96, 0.04);
      }
    }
    if (index) for (let i = 0; i < index.length; i++) this.indices.push(start + index[i]);
    else for (let i = 0; i < p.count; i++) this.indices.push(start + i);
  }
  box(c, x, y, z, w, h, d, r = 0, rot = null, f = 0.38) {
    if (this.coating && c === this.coating[0]) f = this.coating[2];
    let shape = unit;
    if (this.distant && min(w, h, d) < 0.024 && max(w, h, d) < 0.32) return;
    if (r && !this.distant) {
      const key = [w, h, d, r].join(':');
      if (!boxes.has(key)) boxes.set(key, new RoundedBoxGeometry(w, h, d, 1, r));
      shape = boxes.get(key);
      w = h = d = 1;
    }
    this.add(shape, c, x, y, z, w, h, d, rot, f);
  }
  orb(c, x, y, z, w, h, d, rot = null, f = 0.06) {
    this.add(this.distant ? distantBall : this.joints ? lowBall : sphere, c, x, y, z, w, h, d, rot, f);
  }
  tube(c, a, b, r, top = r, sides = 10, f = 0.42) {
    if (this.distant) {
      if (r < 0.012) return;
      sides = 6;
    }
    const from = new V(...a),
      dir = new V(...b).sub(from),
      length = dir.length();
    const key = [top / r, sides].join(':');
    if (!poles.has(key)) poles.set(key, new T.CylinderGeometry(top / r, 1, 1, sides));
    from.addScaledVector(dir, 0.5);
    this.add(
      poles.get(key),
      c,
      from.x,
      from.y,
      from.z,
      r,
      length,
      r,
      new T.Quaternion().setFromUnitVectors(Y, dir.normalize()),
      f,
    );
  }
  axis(c, x, y, z, r, d, sides = 16, f = 0.63) {
    this.tube(c, [x, y, z - d / 2], [x, y, z + d / 2], r, r, sides, f);
  }
  // Profile lines in (radius,depth) create an open optical path through the actual sight.
  ring(c, x, y, z, ri, ro, d, sides = 40, f = 0.62) {
    const k = min((ro - ri) * 0.25, d * 0.25, 0.0014),
      a = d / 2;
    const points = [
      [ri, -a + k],
      [ri + k, -a],
      [ro - k, -a],
      [ro, -a + k],
      [ro, a - k],
      [ro - k, a],
      [ri + k, a],
      [ri, a - k],
      [ri, -a + k],
    ].map((v) => new T.Vector2(...v));
    this.add(new T.LatheGeometry(points, sides), c, x, y, z, 1, 1, 1, [half, 0, 0], f);
  }
  geometry() {
    const g = new T.BufferGeometry(),
      A = T.Float32BufferAttribute;
    g.setAttribute('position', new A(this.v, 3));
    g.setAttribute('normal', new A(this.n, 3));
    g.setAttribute('color', new A(this.c, 3));
    if (this.joints) {
      const weights = new Float32Array(this.joints.length);
      for (let i = 0; i < weights.length; i += 4) {
        const mix = this.f[i / 4];
        weights[i] = 1 - mix;
        weights[i + 1] = mix;
      }
      g.setAttribute('uv', new A(this.uv, 2));
      g.setAttribute('skinIndex', new T.Uint16BufferAttribute(this.joints, 4));
      g.setAttribute('skinWeight', new A(weights, 4));
    } else g.setAttribute('finish', new A(this.f, 1));
    g.setIndex(this.indices);
    g.computeBoundingSphere();
    return shared(g);
  }
  mesh(parent, material = surface()) {
    const mesh = new T.Mesh(this.geometry(), material);
    parent.add(mesh);
    return mesh;
  }
}
// Tileable, layered noise for the print on the sleeves and uniform. Pack it in
// the unused channel of the wear texture so it costs no extra texture reads.
let printTile;
function camouflage() {
  if (printTile) return printTile;
  const tile = new Float32Array(256 * 256);
  let seed = 5821;
  for (let level = 0; level < 5; level++) {
    const n = 4 << level,
      mask = n - 1;
    const lattice = new Float32Array(n * n);
    for (let k = 0; k < lattice.length; k++)
      lattice[k] =
        ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5) * 0.73 ** level;
    for (let j = 0; j < 256; j++) {
      const y = (j * n) / 256,
        py = Math.floor(y),
        t = y - py;
      const v = t * t * (3 - 2 * t),
        y0 = py * n,
        y1 = ((py + 1) & mask) * n;
      for (let i = 0; i < 256; i++) {
        const x = (i * n) / 256,
          l = Math.floor(x),
          h = (l + 1) & mask,
          q = x - l,
          u = q * q * (3 - 2 * q);
        const a = lattice[y0 + l] + u * (lattice[y0 + h] - lattice[y0 + l]);
        const b = lattice[y1 + l] + u * (lattice[y1 + h] - lattice[y1 + l]);
        tile[j * 256 + i] += a + v * (b - a);
      }
    }
  }
  printTile = new Uint8Array(256 * 256);
  for (let k = 0; k < tile.length; k++) printTile[k] = clamp(128 + tile[k] * 215, 0, 255);
  return printTile;
}
// Four channels of deterministic micro-detail. The shading is uniform-cost on small GPUs.
let gunMaterial;
function surface() {
  if (gunMaterial) return gunMaterial;
  const sz = 512,
    canvas = document.createElement('canvas');
  canvas.width = canvas.height = sz;
  const ctx = canvas.getContext('2d', { willReadFrequently: true }),
    img = ctx.createImageData(sz, sz);
  let state = 34091;
  const rand = () => (state = (1664525 * state + 1013904223) >>> 0) / 4294967296;
  for (let y = 0; y < sz; y++)
    for (let x = 0; x < sz; x++) {
      const i = 4 * (x + y * sz);
      img.data[i] = rand() * 255;
      img.data[i + 1] = 32 + rand() * 18;
      img.data[i + 2] = ((x + y) % 4 === 0 ? 45 : 0) + ((x & 1) === (y & 1) ? 95 : 160);
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  ctx.globalCompositeOperation = 'lighten';
  for (let i = 0; i < 480; i++) {
    let x = rand() * sz,
      y = rand() * sz,
      a = rand() * tau,
      l = rand() ** 3 * 64;
    ctx.strokeStyle = 'rgba(0,255,0,' + (0.16 + rand() * 0.53) + ')';
    ctx.lineWidth = 0.55 + rand();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + l * sin(a), y + l * cos(a));
    ctx.stroke();
  }
  const rgba = ctx.getImageData(0, 0, sz, sz).data,
    tile = camouflage();
  for (let y = 0; y < sz; y++)
    for (let x = 0; x < sz; x++) rgba[(y * sz + x) * 4 + 3] = tile[(y >> 1) * 256 + (x >> 1)];
  const map = shared(new T.DataTexture(new Uint8Array(rgba.buffer), sz, sz));
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.anisotropy = 2;
  gunMaterial = shared(
    new T.ShaderMaterial({
      uniforms: {
        grit: { value: map },
        glow: { value: 0 },
        blackout: { value: 0 },
        dusk: { value: 0 },
        heading: { value: new T.Vector3() },
        skyMap: { value: null },
        skyShift: { value: new T.Vector3() },
        toWorld: { value: new T.Matrix4() },
        openSky: { value: 1 },
      },
      vertexShader: `
  attribute vec3 color;
  attribute float finish;
  varying vec3 albedo,N,V;
  varying vec2 uv0;
  varying float gloss;
  void main(){
    vec4 p=modelViewMatrix*vec4(position,1.);
    N=normalMatrix*normal;V=-p.xyz;albedo=color;gloss=finish;
    uv0=vec2(position.z+position.x*.85,position.y+position.x*.58-position.z*.27)*3.5;
    gl_Position=projectionMatrix*p;
  }`,
      fragmentShader: `
  uniform sampler2D grit; uniform float glow,dusk,blackout,openSky;uniform vec3 heading,skyShift;uniform sampler2D skyMap;uniform mat4 toWorld;
  varying vec3 albedo,N,V;
  varying vec2 uv0;
  varying float gloss;
  // The photographed sky, blurred by roughness, over dark ground.
  vec3 around(vec3 d,float blur){
    vec2 uv=vec2(atan(d.z,-d.x)*.15915494,.5+asin(clamp(d.y,-1.,1.))*.31830989);
    uv.x=skyShift.z>.5?skyShift.x-uv.x:uv.x+skyShift.x;uv.y-=skyShift.y;
    vec3 c=textureLod(skyMap,fract(uv),blur).rgb;
    return mix(vec3(.028,.03,.033),c*c*mix(.16,1.25,openSky),smoothstep(-.2,.16,d.y));
  }
  void main(){
    vec4 g=texture2D(grit,uv0);
    vec4 d=texture2D(grit,uv0*.225);
    vec3 n=normalize(N);vec3 v=normalize(V);
    float metal=gloss< -1.5?.38:max(gloss,0.);
    float fabric=1.-smoothstep(.10,.25,metal);
    float grain=(g.r-.5)*.22+(d.r-.5)*.065+fabric*(g.b-.5)*.43;
    float cloud=g.a*.72+d.a*.28;
    float wear=max(0.,g.g-.2)*metal*.66+max(0.,d.g-.25)*metal*.11;
    n=normalize(n+vec3(g.r,d.r,g.b)*.044-.022);
    vec3 r=reflect(-v,n);
    vec3 key=normalize(heading);
    float diffuse=.28+.65*max(n.y,0.)+.6*max(dot(n,key),0.);
    diffuse*=mix(.79,1.14,d.a);
    vec3 base=albedo;
    if(gloss< -3.5){
      vec2 weave=floor(uv0*260.);
      float twill=step(1.5,mod(weave.x+weave.y,4.));
      base*=mix(.55,1.55,twill)*(.88+g.b*.35);
    } else if(gloss< -1.5){
      float field=cloud;
      if(gloss< -2.5) field+=step(.55,fract(uv0.x*34.))*.08-step(.5,fract(uv0.y*27.))*.08;
      base*=mix(.19,.62,smoothstep(.35,.38,field));
      base*=mix(.85,1.66,smoothstep(.48,.51,field));
      base*=mix(1.,.39,smoothstep(.68,.70,field));
    } else if(gloss<-.2) {
      base*=mix(vec3(.29,.32,.31),vec3(.8,.86,.64),smoothstep(.346,.358,cloud));
      base*=mix(vec3(.89,.8,.87),vec3(1.25,1.23,1.34),smoothstep(.45,.473,cloud));
      base*=mix(vec3(1.),vec3(1.38,1.21,1.57),smoothstep(.59,.605,cloud));
      base*=mix(1.,.5,smoothstep(.68,.705,cloud));
    }
    vec3 result=base*(diffuse+grain)*vec3(.98,1.,1.02);
    float coat=smoothstep(.1,.45,metal);
    float rough=clamp(.74-.44*metal+(g.r-.5)*.16+(d.a-.5)*.22-wear*.5,.2,.95);
    vec3 wr=normalize(mat3(toWorld)*r);
    float facing=clamp(dot(n,v),0.,1.);
    vec3 f0=mix(vec3(.036),mix(vec3(.16),base*1.6+.05,.45),coat);
    vec3 fr=f0+(max(vec3(1.-rough),f0)-f0)*pow(1.-facing,5.);
    // Seams and undersides see less sky than open faces.
    float cavity=mix(.55,1.,clamp(n.y*.5+.62,0.,1.));
    vec3 env=around(wr,mix(1.6,7.,rough));
    result+=env*fr*cavity*(1.-fabric*.72);
    vec3 h=normalize(key+v);float nh=max(dot(n,h),0.),a2=rough*rough*rough*rough;
    float q=nh*nh*(a2-1.)+1.;
    float ggx=a2/(3.1416*q*q+1e-4);
    result+=vec3(1.,.87,.68)*min(ggx,9.)*fr*max(dot(n,key),0.)*.62*(1.-fabric*.8);
    // Bare metal shows where the coating has rubbed off.
    result=mix(result,env*vec3(.62,.61,.6)+result*.35,clamp(wear*1.15,0.,.6)*coat);
    result*=mix(vec3(1.),vec3(.66,.78,.87),dusk);
    result*=mix(vec3(1.),vec3(.13,.22,.35),blackout);
    result+=vec3(1.,.47,.12)*glow*(.045+.36*max(0.,-n.z)+.04*metal);
    gl_FragColor=vec4(max(result,vec3(.002)),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`,
    }),
  );
  return gunMaterial;
}
function group(parent, x = 0, y = 0, z = 0) {
  const a = new T.Group();
  a.position.set(x, y, z);
  parent.add(a);
  return a;
}
function decal(parent, w, h, x, y, z, rot, paint) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');
  paint(ctx);
  const map = shared(new T.CanvasTexture(c));
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const m = shared(new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
  const decal = new T.Mesh(shared(new T.PlaneGeometry(w, h)), m);
  decal.position.set(x, y, z);
  decal.rotation.set(...rot);
  parent.add(decal);
  return decal;
}
function optical(g, b, id) {
  const marks = id === 'TERN',
    small = id === 'ARK',
    y = marks ? 0.118 : 0.107,
    z = marks ? -0.117 : small ? -0.169 : -0.135;
  const lens = marks ? 0.046 : small ? 0.036 : 0.038,
    steel = marks ? 0x665f4c : small ? 0x303639 : 0x565c5c;
  b.box(black, 0, 0.061, z, 0.073, 0.019, 0.132, 0.004);
  b.box(iron, 0, 0.073, z, 0.06, 0.016, 0.088, 0.003);
  for (const sign of [-1, 1]) {
    b.box(charcoal, sign * 0.032, 0.062, z, 0.013, 0.026, 0.108, 0.003);
    for (const delta of [-0.034, 0.034]) {
      b.tube(black, [sign * 0.035, 0.063, z + delta], [sign * 0.041, 0.063, z + delta], 0.009, 0.009, 8);
      b.tube(bright, [sign * 0.041, 0.063, z + delta], [sign * 0.042, 0.063, z + delta], 0.005, 0.005, 6);
    }
  }
  let back;
  if (small) {
    back = z + 0.019;
    for (let sign of [-1, 1]) {
      b.box(charcoal, sign * 0.044, y, z, 0.012, 0.084, 0.042, 0.004, [0, 0, sign * 0.08]);
      b.box(steel, sign * 0.043, y + 0.025, z, 0.008, 0.036, 0.039, 0.003, [0, 0, sign * 0.12]);
    }
    b.box(steel, 0, y + 0.043, z, 0.091, 0.011, 0.043, 0.004);
    b.box(black, 0, y - 0.033, z + 0.013, 0.085, 0.015, 0.056, 0.003);
    b.box(iron, 0, y - 0.034, z + 0.044, 0.052, 0.007, 0.009, 0.002);
  } else {
    back = z + (marks ? 0.096 : 0.053);
    b.ring(black, 0, y, z, lens, lens + 0.008, marks ? 0.19 : 0.104);
    b.ring(steel, 0, y, z - 0.024, lens + 0.006, lens + 0.012, marks ? 0.118 : 0.063);
    for (const e of [-1, 1]) {
      const zz = z + e * (marks ? 0.082 : 0.042);
      b.ring(charcoal, 0, y, zz, lens + 0.002, lens + 0.014, 0.024);
      for (let i = 0; i < 40; i++) {
        const a = (tau * i) / 40,
          r = lens + 0.014;
        b.box(iron, r * sin(a), y + r * cos(a), zz, 0.003, 0.003, 0.016, 0, [0, 0, -a]);
      }
    }
    b.ring(iron, 0, y, back, lens + 0.0004, lens + 0.013, 0.005);
    b.ring(black, 0, y, back + 0.002, lens - 0.002, lens + 0.01, 0.004);
    b.ring(steel, 0, y, back + 0.004, lens + 0.003, lens + 0.004, 0.003);
    b.ring(0x141c1d, 0, y, back - 0.012, lens - 0.003, lens + 0.001, 0.014);
    // Dials carry raised ridges along each knurled edge.
    for (const side of [0, 1]) {
      let a = (v) => [side * v, y + (1 - side) * v, z];
      b.tube(black, a(lens + 0.007), a(lens + 0.028), 0.021, 0.021, 20);
      b.tube(steel, a(lens + 0.017), a(lens + 0.031), 0.019, 0.019, 20);
      for (let i = 0; i < 20; i++) {
        const q = (i * tau) / 20,
          x = 0.0195 * cos(q),
          zz = z + 0.0195 * sin(q);
        b.box(
          iron,
          side ? lens + 0.024 : x,
          y + (side ? x : lens + 0.024),
          zz,
          side ? 0.01 : 0.003,
          side ? 0.003 : 0.01,
          0.003,
        );
      }
      b.tube(charcoal, a(lens + 0.031), a(lens + 0.032), 0.016, 0.016, 16);
    }
    // Paint-filled witness marks on the elevation ring and a worn bevel.
    for (let j = -5; j <= 5; j++) {
      const a = j * 0.094,
        radius = lens + 0.008;
      b.box(
        j === 0 ? sand : 0xa5a79c,
        sin(a) * radius,
        y + cos(a) * radius,
        back + 0.003,
        0.0014,
        j === 0 ? 0.006 : 0.0026,
        0.0006,
        0,
        [0, 0, -a],
        0.14,
      );
    }
    b.ring(0x66685d, 0, y, back + 0.0045, lens + 0.009, lens + 0.0097, 0.0011, 36, 0.4);
    if (marks) {
      for (let j = -1; j <= 1; j += 2) b.ring(black, 0, y, z + j * 0.032, lens + 0.011, lens + 0.016, 0.014);
      b.ring(black, 0, y, z - 0.132, lens, lens + 0.008, 0.091);
      b.ring(steel, 0, y, z - 0.172, lens, lens + 0.016, 0.033);
    }
  }
  const glass = new T.Mesh(
    shared(small ? new T.PlaneGeometry(0.077, 0.072) : new T.CircleGeometry(lens - 0.001, 40)),
    shared(
      new T.MeshBasicMaterial({
        color: 0x63d3de,
        transparent: true,
        opacity: 0.075,
        depthWrite: false,
        toneMapped: false,
      }),
    ),
  );
  glass.position.set(0, y, back - 0.013);
  g.add(glass);
  const mark = decal(g, lens * 2, lens * 2, 0, y, back - 0.011, [0, 0, 0], (ctx) => {
    ctx.scale(1, 0.5);
    ctx.translate(256, 256);
    ctx.shadowColor = '#ff2905';
    ctx.shadowBlur = 24;
    ctx.fillStyle = '#ff4f22';
    ctx.strokeStyle = '#ff482c';
    ctx.lineWidth = 6;
    if (marks) {
      ctx.strokeStyle = '#1a1211';
      ctx.lineWidth = 3;
      ctx.shadowBlur = 0;
      for (let i = 0; i < 4; i++) {
        ctx.rotate(half);
        ctx.fillStyle = '#151717';
        ctx.fillRect(55, -3, 167, 6);
        ctx.fillRect(18, -1, 38, 2);
        for (let j = 0; j < 5; j++) ctx.fillRect(47 + j * 26, -11, 2, 22);
      }
      ctx.fillStyle = '#ff482c';
    } else
      for (let i = 0; i < 4; i++) {
        ctx.rotate(half);
        ctx.beginPath();
        ctx.arc(0, 0, 68, 0.25, half - 0.25);
        ctx.stroke();
      }
    ctx.beginPath();
    ctx.arc(0, 0, marks ? 6 : 11, 0, tau);
    ctx.fill();
  });
  mark.renderOrder = 2;
  return { mark, glass, y };
}
const coatings = [
  null,
  [0xb2986c, 0x68553c, 0.42],
  [0x738353, 0x41483b, -2],
  [0xc8d6d8, 0x66737f, -3],
  [0xa65c35, 0x59382a, 0.73],
  [0x393e44, 0x20262a, -4],
];
// Short-slide sidearm. The top assembly travels independently, while the sight
// stays registered to the optical axis and the support glove follows the magazine.
function sidearm(parent) {
  const frame = new Batch(),
    slide = new Batch(),
    mag = new Batch();
  const receiver = 0x434746,
    satin = 0x5f615e,
    amber = 0xe9a448;
  frame.box(charcoal, 0, -0.019, -0.139, 0.052, 0.037, 0.257, 0.008);
  frame.box(iron, 0, -0.034, -0.2, 0.05, 0.022, 0.117, 0.004);
  frame.box(black, 0, -0.052, -0.179, 0.048, 0.014, 0.084, 0.003);
  for (let j = 0; j < 4; j++) frame.box(rubber, 0, -0.049, -0.186 - 0.018 * j, 0.052, 0.009, 0.011, 0.001);
  frame.box(black, 0, -0.088, -0.054, 0.049, 0.142, 0.073, 0.011, [0.215, 0, 0]);
  frame.box(rubber, 0, -0.102, -0.05, 0.052, 0.102, 0.072, 0.01, [0.215, 0, 0]);
  frame.box(iron, 0, -0.043, -0.138, 0.014, 0.039, 0.014, 0.004, [-0.23, 0, 0]);
  frame.box(black, 0, -0.066, -0.11, 0.021, 0.009, 0.068, 0.003);
  frame.box(iron, 0, -0.04, -0.107, 0.011, 0.034, 0.008, 0.002, [0.15, 0, 0]);
  frame.axis(black, 0, 0.022, -0.157, 0.014, 0.275, 16);
  frame.axis(bright, 0, 0.022, -0.29, 0.013, 0.013, 14);
  frame.axis(seam, 0, 0.022, -0.297, 0.01, 0.002, 12);
  for (const s of [-1, 1]) {
    frame.box(leather, 0.026 * s, -0.108, -0.05, 0.004, 0.085, 0.057, 0.001, [0.215, 0, 0]);
    for (let j = 0; j < 7; j++)
      frame.box(
        charcoal,
        0.028 * s,
        -0.08 - 0.01 * j,
        -0.053 + 0.002 * j,
        0.004,
        0.004,
        0.046,
        0,
        [0.34, 0, 0],
      );
    frame.box(black, 0.028 * s, -0.009, -0.095, 0.009, 0.011, 0.053, 0.003);
    frame.tube(bright, [0.027 * s, -0.016, -0.079], [0.032 * s, -0.016, -0.079], 0.005, 0.005, 8);
    frame.box(amber, 0.033 * s, -0.014, -0.106, 0.001, 0.002, 0.01);
  }
  // Heat-darkened slide, front and rear serrations, beveled backplate.
  slide.box(receiver, 0, 0.021, -0.144, 0.053, 0.049, 0.286, 0.007);
  slide.box(satin, 0, 0.04, -0.144, 0.042, 0.018, 0.28, 0.005);
  slide.box(iron, 0, 0.048, -0.133, 0.03, 0.004, 0.075, 0.001);
  slide.box(black, 0, 0.051, -0.138, 0.025, 0.003, 0.066);
  slide.box(0x827763, 0, 0.053, -0.128, 0.02, 0.003, 0.046);
  slide.box(charcoal, 0, 0.022, 0.001, 0.033, 0.036, 0.006, 0.004);
  slide.axis(iron, 0, 0.021, 0.005, 0.009, 0.004);
  slide.axis(black, 0, 0.021, 0.008, 0.005, 0.003);
  for (const s of [-1, 1]) {
    for (const z of [-0.024, -0.216]) {
      for (let j = 0; j < 6; j++) {
        slide.box(black, 0.026 * s, 0.024, z - j * 0.009, 0.003, 0.03, 0.004, 0, [-0.27, 0, 0]);
        slide.box(satin, 0.027 * s, 0.024, z - j * 0.009 - 0.003, 0.002, 0.03, 0.002, 0, [-0.27, 0, 0]);
      }
    }
    slide.box(iron, 0.026 * s, 0.006, -0.142, 0.003, 0.004, 0.253);
    slide.box(black, 0.013 * s, 0.053, -0.011, 0.015, 0.013, 0.017, 0.002);
    slide.axis(0xbbb285, 0.013 * s, 0.055, -0.002, 0.002, 0.003, 8);
  }
  slide.box(black, 0, 0.053, -0.27, 0.006, 0.014, 0.017, 0.001);
  slide.axis(amber, 0, 0.056, -0.261, 0.002, 0.003, 8);
  // Open micro reflex hood with a low central notch, not a rifle scope.
  const y = 0.084,
    z = -0.062;
  frame.box(charcoal, 0, 0.054, z, 0.06, 0.012, 0.047, 0.003);
  for (const s of [-1, 1]) {
    frame.box(black, 0.029 * s, y, z, 0.006, 0.053, 0.027, 0.002, [0, 0, 0.078 * s]);
    frame.box(receiver, 0.031 * s, y + 0.005, z, 0.005, 0.037, 0.028, 0.002, [0, 0, 0.078 * s]);
    frame.box(iron, 0.028 * s, y + 0.02, z, 0.005, 0.016, 0.027, 0.001, [0, 0, 0.38 * s]);
    frame.box(iron, 0.025 * s, 0.059, z + 0.015, 0.015, 0.011, 0.01, 0.002);
    frame.axis(black, 0.025 * s, 0.059, z + 0.021, 0.004, 0.004, 8);
    frame.axis(bright, 0.025 * s, 0.059, z + 0.024, 0.002, 0.003, 6);
  }
  frame.box(black, 0, 0.11, z, 0.053, 0.006, 0.028, 0.002);
  frame.box(receiver, 0, 0.113, z, 0.05, 0.004, 0.027, 0.002);
  const glass = new T.Mesh(
    shared(new T.PlaneGeometry(0.053, 0.046)),
    shared(
      new T.MeshBasicMaterial({
        transparent: true,
        color: 0x7ebcce,
        opacity: 0.08,
        depthWrite: false,
        toneMapped: false,
      }),
    ),
  );
  glass.position.set(0, y, z);
  parent.add(glass);
  const mark = decal(parent, 0.052, 0.052, 0, y, z + 0.002, [0, 0, 0], (ctx) => {
    ctx.fillStyle = '#ffa55c';
    ctx.beginPath();
    ctx.ellipse(256, 128, 15, 7.5, 0, 0, tau);
    ctx.fill();
  });
  mark.renderOrder = 2;
  // The magazine starts inside the grip, flush to the heel.
  mag.box(iron, 0, -0.052, 0, 0.035, 0.106, 0.047, 0.003, [0.215, 0, 0]);
  mag.box(black, 0, -0.108, 0.012, 0.055, 0.018, 0.072, 0.004, [0.215, 0, 0]);
  mag.box(0x8c7348, 0, -0.115, 0.013, 0.047, 0.006, 0.061, 0.002, [0.215, 0, 0]);
  frame.mesh(parent);
  const handle = slide.mesh(parent),
    magazine = mag.mesh(parent);
  magazine.position.set(0, -0.055, -0.058);
  decal(handle, 0.094, 0.035, -0.0273, 0.021, -0.139, [0, -half, 0], (ctx) => {
    ctx.fillStyle = '#c5c3a6';
    ctx.font = 'bold 94px monospace';
    ctx.fillText('ROOK', 41, 119);
    ctx.font = '38px monospace';
    ctx.fillText('CALDER  •  07', 42, 184);
    for (let n = 0; n < 3; n++) ctx.fillRect(340 + n * 27, 38, 14, 80);
  });
  return { sight: { mark, glass, y }, handle, magazine, muzzle: -0.298 };
}
function sidearmHands(parent) {
  const right = new Batch(),
    left = new Batch();
  sleeve(right, [0.043, -0.111, 0.008], [0.265, -0.232, 0.349], 0.049);
  right.orb(charcoal, 0.034, -0.09, -0.026, 0.044, 0.058, 0.062, [0.29, 0.19, 0.04]);
  right.orb(leather, 0.015, -0.092, -0.011, 0.044, 0.042, 0.042);
  for (let i = 0; i < 3; i++) {
    const y = -0.083 - i * 0.022,
      z = -0.087 + i * 0.006;
    right.tube(leather, [0.043, y, z + 0.035], [0.028, y, z], 0.013, 0.014, 10, 0.05);
    right.tube(rubber, [0.028, y, z], [-0.021, y, z], 0.013, 0.012, 10, 0.04);
  }
  right.tube(leather, [0.046, -0.066, -0.056], [0.041, -0.054, -0.113], 0.013, 0.012);
  right.tube(rubber, [0.041, -0.054, -0.113], [0.006, -0.048, -0.116], 0.012, 0.01);
  right.tube(leather, [0.012, -0.071, -0.012], [-0.032, -0.051, -0.058], 0.019, 0.016);
  right.mesh((parent.userData.right = group(parent)));
  const g = group(parent, 0, 0, 0);
  sleeve(left, [-0.061, -0.108, -0.006], [-0.258, -0.296, 0.312], 0.05);
  left.orb(0x5b553e, -0.045, -0.096, -0.065, 0.041, 0.054, 0.064, [0.15, 0.54, -0.27]);
  left.orb(charcoal, -0.044, -0.099, -0.043, 0.04, 0.056, 0.053, [0.29, 0.18, 0.3]);
  for (let j = 0; j < 4; j++) {
    const y = -0.075 - 0.022 * j,
      z = -0.115 + 0.006 * j;
    left.tube(leather, [-0.066, y, z + 0.045], [-0.033, y, z], 0.014, 0.013, 10, 0.09);
    left.tube(olive, [-0.033, y, z], [0.018, y, z + 0.003], 0.013, 0.013, 10, 0.06);
    left.tube(charcoal, [0.018, y, z + 0.003], [0.053, y, z + 0.022], 0.014, 0.012);
    left.orb(0x70664c, -0.064, y, z + 0.033, 0.016, 0.012, 0.019);
    left.box(black, -0.079, y, z + 0.038, 0.004, 0.012, 0.016, 0.001, [0, 0.46, 0]);
  }
  left.tube(leather, [-0.056, -0.078, -0.045], [-0.046, -0.042, -0.085], 0.024, 0.019, 12, 0.08);
  left.tube(olive, [-0.046, -0.042, -0.085], [-0.036, -0.03, -0.146], 0.019, 0.014, 12, 0.08);
  left.orb(rubber, -0.036, -0.03, -0.146, 0.015, 0.015, 0.016);
  left.box(0x847b5a, -0.052, -0.018, -0.112, 0.02, 0.006, 0.034, 0.002, [-0.1, 0.23, 0]);
  left.mesh(g);
  return g;
}

function receiver(parent, id, build) {
  if (id === 'ROOK') return sidearm(parent);
  const [butt, barrel, mag, tip, scope, grip, paint] = Array.from(build, Number),
    coating = coatings[paint];
  const long = id === 'TERN' || id === 'HERON',
    compact = id === 'ARK' || id === 'WASP',
    pump = id === 'MAKO',
    end = ({ WASP: -0.47, MAKO: -0.6, HERON: -0.83 }[id] ?? (compact ? -0.54 : long ? -0.79 : -0.68)) + [0, 0.054, -0.09][barrel],
    muzzle = end - ({ MAKO: 0.2, HERON: 0.36 }[id] ?? (long ? 0.24 : compact ? 0.105 : 0.145)) - [0, 0.019, 0.107][tip];
  const b = new Batch(),
    tone = { WASP: [0x3c4046, 0x22262b], MAKO: [0x33302d, 0x6b4527], HERON: [0x4d5648, 0x39412f] }[id],
    alloy = coating ? coating[0] : tone ? tone[0] : long ? 0x807355 : compact ? 0x32393b : 0x535750,
    stock = coating ? coating[1] : tone ? tone[1] : long ? 0x5b513f : compact ? 0x24292b : 0x3d423a;
  b.coating = coating;
  b.box(charcoal, 0, -0.018, -0.151, 0.068, 0.081, 0.325, 0.011);
  b.box(alloy, 0, 0.015, -0.163, 0.073, 0.063, 0.339, 0.009);
  b.box(black, 0, -0.042, -0.209, 0.068, 0.053, 0.119, 0.009);
  b.box(stock, 0, -0.03, -0.197, 0.076, 0.056, 0.149, 0.006);
  b.box(iron, 0, 0.016, -0.014, 0.082, 0.066, 0.043, 0.009);
  b.box(black, 0, 0.025, 0.005, 0.09, 0.027, 0.026, 0.006);
  b.box(0x5c6260, 0, 0.028, 0.017, 0.082, 0.018, 0.013, 0.004);
  for (const s of [-1, 1]) {
    b.box(rubber, 0.046 * s, 0.028, 0.01, 0.029, 0.021, 0.028, 0.004);
    for (let i = -2; i <= 2; i++) b.box(iron, s * (0.048 + i * 0.005), 0.028, 0.025, 0.002, 0.014, 0.003);
    b.box(iron, s * 0.036, 0.028, -0.153, 0.007, 0.011, 0.242, 0.003);
    b.box(black, s * 0.037, 0.004, -0.202, 0.006, 0.022, 0.104, 0.003);
    b.box(iron, s * 0.041, 0.007, -0.207, 0.004, 0.013, 0.078, 0.002);
    b.box(charcoal, s * 0.042, -0.031, -0.226, 0.008, 0.033, 0.082, 0.004);
    for (let j = 0; j < 4; j++)
      b.box(iron, 0.046 * s, -0.032, -0.205 - 0.013 * j, 0.003, 0.021, 0.003, 0, [0.18, 0, 0]);
    for (let [y, z] of [
      [-0.016, -0.07],
      [-0.011, -0.144],
      [0.009, -0.098],
      [0.011, -0.284],
      [0.006, -0.036],
    ]) {
      b.tube(black, [0.033 * s, y, z], [0.04 * s, y, z], 0.008, 0.008, 12);
      b.tube(bright, [0.04 * s, y, z], [0.041 * s, y, z], 0.0048, 0.0048, 8);
      b.tube(seam, [0.041 * s, y, z], [0.042 * s, y, z], 0.0027, 0.0027, 6);
    }
    b.tube(black, [s * 0.036, -0.019, -0.103], [s * 0.046, -0.019, -0.103], 0.01, 0.012);
    b.box(iron, s * 0.044, -0.023, -0.089, 0.009, 0.013, 0.037, 0.003, [-0.38, 0, 0]);
    b.box(0xe1ad60, s * 0.049, -0.019, -0.098, 0.002, 0.003, 0.012, 0, [-0.38, 0, 0]);
  }
  // Shoulder stock, grip and trigger guard.
  b.axis(black, 0, -0.004, 0.092, 0.029, 0.194);
  for (let i = 0; i < 5; i++) b.axis(iron, 0, -0.004, 0.029 + i * 0.006, 0.03, 0.003);
  if (butt === 1) {
    for (const x of [-0.024, 0.024]) {
      b.tube(stock, [x, 0, 0.093], [x, -0.071, 0.196], 0.012, 0.011, 12);
      b.tube(alloy, [x, 0.008, 0.075], [x, 0.01, 0.199], 0.011, 0.012, 12);
    }
    b.box(rubber, 0, -0.033, 0.198, 0.072, 0.118, 0.021, 0.007, [-0.1, 0, 0]);
  } else {
    b.box(stock, 0, -0.015, 0.159, 0.073, 0.091, 0.186, 0.018);
    b.box(rubber, 0, 0.021, 0.171, 0.079, 0.023, 0.161, 0.011);
    b.box(black, 0, -0.042, 0.247, 0.077, 0.155, 0.026, 0.009, [-0.12, 0, 0]);

    if (butt === 2) {
      b.box(alloy, 0, 0.011, 0.155, 0.09, 0.051, 0.149, 0.012);
      b.box(stock, 0, -0.068, 0.19, 0.064, 0.07, 0.121, 0.009, [-0.25, 0, 0]);
      b.box(rubber, 0, -0.047, 0.268, 0.077, 0.16, 0.025, 0.009, [-0.12, 0, 0]);
      for (let i = 0; i < 7; i++)
        b.box(iron, 0, -0.107 + 0.019 * i, 0.283 - 0.002 * i, 0.074, 0.006, 0.006, 0.002);
    }
  }
  // Seams along the pistol grip and preserved clearance under the trigger.
  for (let i = 0; i < 7; i++)
    b.box(charcoal, 0, -0.083 - 0.012 * i, -0.071 + i * 0.003, 0.05, 0.004, 0.064, 0.001, [-0.25, 0, 0]);
  b.box(rubber, 0, -0.1, -0.068, 0.047, 0.134, 0.07, 0.011, [-0.25, 0, 0]);
  b.box(iron, 0, -0.084, -0.127, 0.02, 0.009, 0.088, 0.003);
  b.tube(charcoal, [0, -0.043, -0.117], [0, -0.071, -0.112], 0.005);
  // Barrel jacket, vent slots and optic rail.
  const length = -end - 0.307,
    middle = end + length / 2;
  b.box(charcoal, 0, 0.005, middle, 0.077, 0.091, length, 0.018);
  b.box(alloy, 0, 0.004, middle, 0.08, 0.084, length - 0.012, 0.014);
  b.box(black, 0, -0.036, middle, 0.04, 0.012, length, 0.003);
  for (let j = 0; j < Math.floor(length / 0.053); j++)
    for (const s of [-1, 1]) {
      const z = end + 0.03 + j * 0.053;
      b.box(seam, 0.04 * s, 0.007, z, 0.003, 0.016, 0.041, 0.0014);
      b.box(seam, 0.034 * s, 0.033, z, 0.015, 0.004, 0.039, 0.001, [0, 0, -s * 0.74]);
      b.box(black, 0.04 * s, -0.018, z, 0.002, 0.007, 0.039);
      b.box(bright, 0.041 * s, 0.016, z, 0.001, 0.001, 0.033);
    }
  b.box(black, 0, 0.046, end / 2, 0.037, 0.009, -end);
  for (let i = -0.027; i > end + 0.013; i -= 0.019) {
    b.box(iron, 0, 0.052, i, 0.044, 0.009, 0.011, 0.002);
    b.box(black, 0, 0.055, i, 0.02, 0.005, 0.012);
  }
  b.axis(black, 0, 0, end, 0.03, 0.03);
  b.axis(iron, 0, 0, (muzzle + end) / 2, 0.016, end - muzzle);
  if (tip === 2) {
    b.axis(stock, 0, 0, muzzle + 0.086, 0.036, 0.172, 24);
    for (let j = 0; j < 13; j++)
      b.axis(j % 4 ? charcoal : alloy, 0, 0, muzzle + 0.008 + j * 0.012, 0.038, 0.004, 24);
    b.ring(iron, 0, 0, muzzle, 0.011, 0.034, 0.018, 22);
  } else if (tip === 1) {
    b.axis(iron, 0, 0, muzzle + 0.051, 0.023, 0.097, 12);
    for (let j = 0; j < 3; j++) b.box(stock, 0, 0, muzzle + 0.017 + j * 0.027, 0.069, 0.064, 0.016, 0.006);
    b.ring(iron, 0, 0, muzzle, 0.011, 0.026, 0.012, 16);
  } else {
    b.axis(charcoal, 0, 0, muzzle + 0.037, 0.026, 0.085);
    for (let i = 0; i < 5; i++) b.axis(iron, 0, 0, muzzle + 0.01 + i * 0.012, 0.027, 0.003);
  }
  b.axis(seam, 0, 0, muzzle - 0.006, 0.011, 0.003);
  if (grip) {
    const anchor = (compact ? -0.368 : long ? -0.473 : -0.438) - 0.058;
    b.box(stock, 0, -0.049, anchor, 0.052, 0.02, 0.079, 0.005);
    if (grip === 1) {
      b.box(rubber, 0, -0.082, anchor - 0.007, 0.042, 0.103, 0.039, 0.006, [0.64, 0, 0]);
      b.tube(iron, [0, -0.059, anchor + 0.027], [0, -0.108, anchor - 0.028], 0.012, 0.01);
    } else {
      b.box(rubber, 0, -0.072, anchor - 0.015, 0.047, 0.061, 0.037, 0.007, [0.22, 0, 0]);
      for (let i = 0; i < 4; i++)
        b.box(iron, 0, -0.066 - 0.009 * i, anchor - 0.017 - i * 0.002, 0.05, 0.003, 0.027);
    }
  }
  if (!compact) {
    b.tube(black, [0, 0.05, end + 0.026], [0, 0.075, end + 0.026], 0.014, 0.008);
    for (let s of [-1, 1])
      b.tube(iron, [0.008 * s, 0.067, end + 0.026], [0.014 * s, 0.082, end + 0.026], 0.004, 0.003);
  }
  if (id === 'MAKO') {
    // Heavy smoothbore with a ribbed sleeve and a carrier tube under it.
    b.axis(charcoal, 0, 0.004, (muzzle + end) / 2 + 0.03, 0.023, end - muzzle + 0.06, 20);
    b.axis(iron, 0, -0.04, (muzzle + end) / 2 + 0.06, 0.017, end - muzzle + 0.02, 16);
    b.box(iron, 0, -0.018, muzzle + 0.05, 0.03, 0.06, 0.018, 0.004);
    for (let j = 0; j < 7; j++) b.box(stock, 0, -0.004, end + 0.045 + j * 0.034, 0.092, 0.098, 0.022, 0.008);
    b.box(iron, 0, 0.034, muzzle + 0.02, 0.006, 0.02, 0.012, 0.001);
  } else if (id === 'HERON') {
    // Fluted free-floating barrel, folded bipod, raised cheek rest.
    for (let j = 0; j < 6; j++)
      b.box(seam, 0.0155 * cos((j * PI) / 3), 0.0155 * sin((j * PI) / 3), end - 0.1, 0.004, 0.004, 0.15, 0.001);
    for (const s of [-1, 1]) {
      b.tube(black, [0.022 * s, -0.052, end + 0.06], [0.03 * s, -0.062, end + 0.3], 0.008, 0.007, 8);
      b.orb(rubber, 0.03 * s, -0.062, end + 0.31, 0.011, 0.011, 0.014);
    }
    b.box(stock, 0, 0.052, 0.166, 0.046, 0.024, 0.13, 0.009);
    b.tube(bright, [0.043, 0.012, -0.075], [0.083, -0.012, -0.066], 0.006, 0.006, 10);
    b.orb(black, 0.088, -0.015, -0.065, 0.013, 0.013, 0.013);
  } else if (id === 'WASP') {
    b.box(charcoal, 0, -0.03, end + 0.02, 0.05, 0.04, 0.05, 0.008);
    b.ring(iron, 0, 0, muzzle + 0.02, 0.018, 0.026, 0.05, 20);
    for (const s of [-1, 1]) b.box(0xd59a3a, s * 0.0375, -0.012, -0.12, 0.002, 0.014, 0.05);
  }
  const opticId = scope === 1 ? 'ARK' : scope === 2 ? 'TERN' : { WASP: 'ARK', MAKO: 'ARK', HERON: 'TERN' }[id] || id;
  const sight = optical(parent, b, opticId);
  sight.long = opticId === 'TERN';
  if (scope === 1) b.box(alloy, 0, 0.154, -0.169, 0.095, 0.008, 0.054, 0.002);
  if (scope === 2)
    for (let k = 0; k < 4; k++) b.ring(alloy, 0, 0.118, -0.238 + k * 0.008, 0.051, 0.056, 0.005, 24);

  b.mesh(parent);
  decal(parent, 0.095, 0.042, -0.0374, -0.004, -0.203, [0, -half, 0], (ctx) => {
    ctx.fillStyle = '#aaa990';
    ctx.font = 'bold 69px monospace';
    ctx.fillText(WEAPONS[id].name, 9, 76);
    ctx.font = '33px monospace';
    ctx.fillText('MFG / 024-8C', 10, 140);
    for (let i = 0; i < 53; i++) ctx.fillRect(13 + i * 7, 163, (i % 3) + 1, 40);
  });
  const magazine = group(parent, 0, -0.048, -0.207),
    m = new Batch(),
    mw = compact ? 0.041 : 0.054,
    md = compact ? 0.054 : 0.09;
  m.box(charcoal, 0, -0.066, 0, mw, 0.145, md, 0.007, [0.08, 0, 0]);
  m.box(stock, 0, -0.119, -0.008, mw + 0.003, 0.079, md + 0.002, 0.006, [0.17, 0, 0]);
  for (let i = -1; i <= 1; i++)
    for (let s of [-1, 1])
      m.box(iron, s * mw * 0.51, -0.077, i * md * 0.236, 0.004, 0.119, 0.007, 0.001, [0.1, 0, 0]);
  m.box(black, 0, -0.152, -0.012, mw + 0.009, 0.018, md + 0.012, 0.005, [0.17, 0, 0]);
  m.box(long ? olive : 0x907852, 0, -0.104, -0.006, mw + 0.005, 0.02, md + 0.005, 0.002, [0.14, 0, 0]);
  if (mag === 2) {
    m.box(stock, 0, -0.186, -0.016, mw + 0.008, 0.061, md + 0.01, 0.006, [0.18, 0, 0]);
    m.box(alloy, 0, -0.218, -0.022, mw + 0.012, 0.012, md + 0.018, 0.004, [0.18, 0, 0]);
    for (let i = 0; i < 3; i++)
      m.box(
        black,
        0,
        -0.168 - 0.014 * i,
        -0.014 - i * 0.002,
        mw + 0.01,
        0.005,
        md + 0.01,
        0.001,
        [0.18, 0, 0],
      );
  }
  if (mag === 1) {
    magazine.scale.y = 0.79;
    for (const s of [-1, 1])
      m.tube(stock, [0, -0.151, s * 0.035 - 0.01], [0, -0.194, s * 0.026 - 0.01], 0.009);
    m.axis(stock, 0, -0.194, -0.01, 0.01, 0.055);
  }
  if (id === 'WASP') {
    magazine.scale.set(0.82, 1.3, 0.72);
  } else if (id === 'MAKO') magazine.scale.set(1.25, 0.78, 1.16);
  else if (id === 'HERON') magazine.scale.set(1.05, 0.55, 1.2);
  m.mesh(magazine);
  return { sight, muzzle, magazine };
}
function sleeve(b, a, d, r) {
  const end = new V(...d),
    start = new V(...a),
    dir = end.clone().sub(start),
    len = dir.length(),
    rot = new T.Quaternion().setFromUnitVectors(Y, dir.normalize());
  const profile = [
    [0.76, 0],
    [0.85, 0.04],
    [0.88, 0.08],
    [1, 0.11],
    [0.92, 0.16],
    [1.14, 0.219],
    [1.21, 0.24],
    [1.14, 0.27],
    [1.07, 0.31],
    [1.26, 0.356],
    [1.3, 0.381],
    [1.2, 0.4],
    [1.18, 0.49],
    [1.33, 0.52],
    [1.23, 0.56],
    [1.4, 0.62],
    [1.5, 0.71],
    [1.38, 0.745],
    [1.45, 0.82],
    [1.46, 1],
  ];
  const geo = new T.LatheGeometry(
      profile.map(([radius, y]) => new T.Vector2(r * radius, len * y)),
      24,
    ),
    p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const th = Math.atan2(p.getX(i), p.getZ(i)),
      v = p.getY(i) / len;
    p.setY(i, p.getY(i) + 0.013 * sin(th * 2 + v * 16) + 0.007 * sin(th * 3 + v * 36));
  }
  geo.computeVertexNormals();
  b.add(geo, olive, ...a, 1, 1, 1, rot, -1);
  const at = (v) =>
    start
      .clone()
      .addScaledVector(dir, len * v)
      .toArray();
  b.tube(black, at(-0.03), at(0.04), r * 0.85, r * 0.86, 18, 0.06);
  b.tube(leather, at(0.03), at(0.113), r * 0.9, r * 0.95, 18, 0.08);
  b.tube(charcoal, at(0.104), at(0.117), r * 0.96, r * 0.97, 18, 0.08);
  b.tube(0x88816a, at(0.075), at(0.081), r * 0.944, r * 0.946, 18, 0.1);
}
function hands(parent, id) {
  if (id === 'ROOK') return sidearmHands(parent);
  const g = group(parent, 0, 0, { ARK: -0.368, TERN: -0.473, WASP: -0.335, MAKO: -0.42, HERON: -0.48 }[id] ?? -0.438),
    left = new Batch(),
    right = new Batch();
  sleeve(left, [-0.083, -0.065, 0.067], [-0.383, -0.267, 0.35], 0.055);
  // Wrap the fingers around the near edge of the fore-end, with separate pads and seams.
  left.orb(charcoal, -0.065, -0.048, 0.032, 0.059, 0.048, 0.064, [0, -0.39, 0.3]);
  left.orb(leather, -0.066, -0.029, 0.004, 0.041, 0.053, 0.069, [0, -0.23, 0.1], 0.05);
  for (let i = 0; i < 4; i++) {
    const z = -0.048 + i * 0.028,
      y = -0.018 - 0.006 * i;
    const a = [-0.071, y, z],
      b = [-0.047, -0.053, z + 0.001],
      c = [0.014, -0.061, z + 0.002],
      d = [0.048, -0.03, z];
    left.tube(leather, a, b, 0.014, 0.015, 10, 0.09);
    left.tube(black, b, c, 0.014, 0.013, 10, 0.02);
    left.tube(rubber, c, d, 0.013, 0.011, 10, 0.02);
    left.orb(charcoal, ...d, 0.011, 0.012, 0.012);
    left.orb(0x776b4f, ...a, 0.014, 0.022, 0.013, [0.05, 0, 0.53]);
    left.orb(0x39372e, -0.093, y, z, 0.012, 0.019, 0.011, [0.05, 0, 0.32]);
    left.box(0x94866c, -0.101, y, z + 0.001, 0.005, 0.013, 0.003, 0.001, [0, 0, 0.32]);
  }
  left.tube(leather, [-0.068, -0.019, 0.042], [-0.059, 0.024, 0.012], 0.026, 0.02, 14, 0.06);
  left.orb(0x726749, -0.056, 0.023, 0.008, 0.02, 0.021, 0.023);
  left.tube(leather, [-0.057, 0.026, 0.009], [-0.047, 0.043, -0.047], 0.02, 0.017, 14, 0.06);
  left.orb(charcoal, -0.046, 0.043, -0.045, 0.017, 0.017, 0.018);
  left.box(0x807558, -0.06, 0.054, -0.027, 0.022, 0.006, 0.034, 0.002, [-0.28, 0, 0]);
  // Textile wrist strap and a recessed compass.
  left.tube(black, [-0.137, -0.102, 0.116], [-0.17, -0.126, 0.146], 0.064, 0.069, 20, 0.05);
  const face = [-0.172, -0.055, 0.133];
  for (const [h, r, c] of [
    [0, 0.038, charcoal],
    [0.009, 0.033, iron],
    [0.011, 0.03, black],
    [0.012, 0.027, 0x21312e],
  ])
    left.tube(c, [face[0], face[1] - 0.012, face[2]], [face[0], face[1] + h, face[2]], r, r, 22);
  for (let i = 0; i < 12; i++)
    left.box(
      i === 0 ? 0xff9656 : 0xc4d6bc,
      face[0] + sin((tau * i) / 12) * 0.023,
      face[1] + 0.013,
      face[2] - cos((tau * i) / 12) * 0.023,
      0.002,
      0.002,
      0.004,
      0,
      [0, (-tau * i) / 12, 0],
    );
  left.box(0xeae0ba, face[0], face[1] + 0.014, face[2], 0.003, 0.002, 0.036, 0, [0, 0.55, 0]);
  // Stitching is batched with the glove, including the keeper on the cuff.
  for (let j = -3; j <= 3; j++) {
    const theta = j * 0.135;
    left.box(
      0xb2a681,
      -0.158 - 0.045 * sin(theta),
      -0.057 - 0.01 * abs(theta),
      0.169 - 0.039 * sin(theta),
      0.008,
      0.002,
      0.002,
      0,
      [0, -0.76, 0],
      0.07,
    );
  }
  for (const sign of [-1, 1]) {
    left.box(
      charcoal,
      -0.174 + 0.031 * sign,
      -0.053,
      0.133 - 0.022 * sign,
      0.023,
      0.014,
      0.029,
      0.003,
      [0, -0.83, 0],
    );
    left.box(
      iron,
      -0.174 + 0.031 * sign,
      -0.045,
      0.133 - 0.022 * sign,
      0.008,
      0.003,
      0.017,
      0,
      [0, -0.83, 0],
    );
  }
  left.mesh(g);
  sleeve(right, [0.065, -0.117, -0.013], [0.283, -0.286, 0.259], 0.056);
  right.orb(leather, 0.049, -0.101, -0.057, 0.04, 0.057, 0.054, [0.17, 0, 0.18]);
  right.orb(charcoal, 0.051, -0.1, -0.027, 0.045, 0.059, 0.037);
  for (let i = 0; i < 3; i++) {
    let y = -0.092 - i * 0.022,
      z = -0.105 + i * 0.006;
    right.tube(leather, [0.049, y, z + 0.029], [0.022, y, z], 0.014, 0.013, 10, 0.08);
    right.tube(rubber, [0.022, y, z], [-0.024, y, z], 0.013, 0.012, 10, 0.04);
    right.orb(olive, 0.046, y, z + 0.017, 0.012, 0.013, 0.019);
  }
  right.tube(leather, [0.051, -0.073, -0.07], [0.042, -0.063, -0.115], 0.014, 0.012, 10, 0.07);
  right.tube(charcoal, [0.042, -0.063, -0.115], [0.006, -0.063, -0.121], 0.012, 0.011);
  right.tube(leather, [0.018, -0.079, -0.024], [-0.042, -0.06, -0.064], 0.019, 0.016);
  right.orb(olive, -0.038, -0.057, -0.066, 0.016, 0.018, 0.021);
  right.mesh((parent.userData.right = group(parent)));
  return g;
}
// The same body mesh is used in the hand and on the server-driven trajectory.
// Distinct shape and banding make the two payloads legible without a HUD.
export function throwableGeometry(kind) {
  const smoke = kind === 'smoke',
    b = new Batch(),
    c = smoke ? 0x586463 : 0x6d6746,
    color = smoke ? 0x94e2ec : 0xff9948;
  if (kind === 'flash') {
    // Vented steel body with a pale band.
    b.tube(0x8b9092, [0, -0.06, 0], [0, 0.05, 0], 0.029, 0.029, 6);
    for (const y of [-0.06, 0.044]) b.tube(charcoal, [0, y, 0], [0, y + 0.012, 0], 0.034, 0.034, 6);
    for (let k = 0; k < 6; k++)
      for (const y of [-0.028, 0.012])
        b.orb(black, 0.027 * cos((k * PI) / 3 + 0.52), y, 0.027 * sin((k * PI) / 3 + 0.52), 0.007, 0.009, 0.007);
    b.tube(0xe9eef0, [0, -0.01, 0], [0, -0.002, 0], 0.031, 0.031, 12);
  } else if (kind === 'fire') {
    b.tube(0x7c2f1c, [0, -0.06, 0], [0, 0.034, 0], 0.036, 0.036, 16);
    b.tube(0x7c2f1c, [0, 0.034, 0], [0, 0.052, 0], 0.036, 0.022, 16);
    for (const y of [-0.05, 0.02]) b.tube(0xf0a23c, [0, y, 0], [0, y + 0.007, 0], 0.037, 0.037, 16);
    b.box(black, 0, -0.016, 0.036, 0.034, 0.036, 0.002);
  } else if (kind === 'mine') {
    b.box(0x4d5240, 0, 0, 0, 0.078, 0.13, 0.045, 0.006);
    b.box(black, 0, 0.03, 0.024, 0.05, 0.03, 0.006, 0.002);
    b.orb(0xff5a2a, 0.0, 0.03, 0.028, 0.006, 0.006, 0.004);
    b.box(sand, 0, -0.03, 0.023, 0.06, 0.018, 0.002);
    return b.geometry();
  } else if (kind === 'stim') {
    b.tube(0xdfe6e6, [0, -0.06, 0], [0, 0.045, 0], 0.014, 0.014, 14);
    b.tube(0x39a98c, [0, -0.03, 0], [0, 0.02, 0], 0.0152, 0.0152, 14);
    b.tube(charcoal, [0, 0.045, 0], [0, 0.066, 0], 0.009, 0.009, 10);
    b.tube(bright, [0, -0.09, 0], [0, -0.06, 0], 0.0022, 0.0022, 6);
    return b.geometry();
  } else if (smoke) {
    b.tube(c, [0, -0.063, 0], [0, 0.056, 0], 0.037, 0.037, 16);
    for (let y of [-0.062, 0.052]) b.tube(iron, [0, y, 0], [0, y + 0.004, 0], 0.04, 0.04, 16);
    for (let y of [-0.047, 0.029]) b.tube(color, [0, y, 0], [0, y + 0.009, 0], 0.038, 0.038, 16);
    b.box(black, 0, 0, 0.037, 0.038, 0.038, 0.002);
    for (let k = 0; k < 3; k++)
      b.box(0xcadad0, -0.003, -0.009 + k * 0.009, 0.039, 0.023 + 0.004 * (k % 2), 0.003, 0.001);
  } else {
    b.orb(c, 0, -0.008, 0, 0.044, 0.056, 0.044);
    for (let j = -1; j <= 1; j++) {
      const y = -0.01 + j * 0.017;
      b.tube(0x47432e, [0, y, 0], [0, y + 0.003, 0], 0.045 - 0.002 * abs(j), 0.045 - 0.002 * abs(j), 14);
    }
    b.tube(color, [0, 0.024, 0], [0, 0.032, 0], 0.038, 0.034, 14);
  }
  b.tube(black, [0, 0.036, 0], [0, 0.072, 0], 0.021, 0.018, 12);
  b.box(iron, 0.011, 0.071, 0, 0.062, 0.011, 0.021, 0.002);
  b.box(charcoal, 0.041, 0.032, 0, 0.008, 0.087, 0.019, 0.002, [0, 0, 0.09]);
  b.ring(bright, -0.021, 0.056, 0.019, 0.012, 0.014, 0.003, 15);
  return b.geometry();
}
function actionGlove(scene) {
  const root = group(scene),
    palm = new Batch(),
    fingers = [],
    props = [];
  sleeve(palm, [-0.059, -0.046, 0.069], [-0.31, -0.222, 0.56], 0.059);
  palm.orb(leather, -0.042, -0.009, 0.025, 0.047, 0.065, 0.06, [0.14, -0.34, 0.2]);
  palm.orb(charcoal, -0.023, -0.013, 0.047, 0.044, 0.052, 0.052);
  palm.box(0x59523c, -0.05, -0.034, 0.066, 0.071, 0.054, 0.036, 0.012, [0.2, -0.16, 0.29]);
  for (let i = 0; i < 4; i++) {
    const y = 0.027 - i * 0.023;
    palm.orb(0x777057, -0.071, y, 0.034, 0.014, 0.011, 0.018);
    const b = new Batch();
    b.tube(leather, [0, 0, 0], [0.019, 0, -0.047], 0.014, 0.012, 10, 0.075);
    b.orb(olive, 0.013, 0, -0.03, 0.015, 0.013, 0.022);
    b.box(0x32322b, 0.003, 0.001, -0.032, 0.008, 0.015, 0.026, 0.003, [0, -0.34, 0]);
    b.tube(charcoal, [0.019, 0, -0.047], [0.052, 0, -0.07], 0.013, 0.012, 10, 0.04);
    b.tube(leather, [0.052, 0, -0.07], [0.081, 0, -0.065], 0.012, 0.011, 10, 0.08);
    b.orb(rubber, 0.081, 0, -0.065, 0.012, 0.011, 0.011);
    let finger = b.mesh(root);
    finger.position.set(-0.065, y, 0.017 + 0.004 * i);
    fingers.push(finger);
  }
  palm.tube(leather, [-0.054, 0.012, 0.052], [-0.037, 0.047, 0.021], 0.02, 0.018, 12);
  palm.tube(leather, [-0.037, 0.047, 0.021], [-0.017, 0.036, -0.016], 0.017, 0.015, 12);
  palm.orb(0x313022, -0.017, 0.036, -0.019, 0.016, 0.015, 0.016);
  // Woven cuff, fastening tab and contrasting stitch marks.
  palm.tube(black, [-0.081, -0.062, 0.113], [-0.094, -0.071, 0.137], 0.066, 0.067, 16);
  palm.box(iron, -0.087, -0.01, 0.118, 0.066, 0.018, 0.032, 0.004, [0.09, -0.29, 0]);
  palm.box(0x6d6553, -0.087, -0.001, 0.118, 0.051, 0.008, 0.022, 0.002, [0.09, -0.29, 0]);
  for (let j = 0; j < 6; j++)
    palm.box(sand, -0.106 + j * 0.007, 0.003, 0.122 - j * 0.002, 0.004, 0.001, 0.002);
  palm.mesh(root);
  for (const kind of ['smoke', 'frag', 'flash', 'fire', 'mine', 'stim']) {
    const prop = new T.Mesh(throwableGeometry(kind), surface());
    prop.userData.kind = kind;
    prop.position.set(-0.004, 0.01, -0.003);
    props.push(prop);
    root.add(prop);
  }
  root.visible = false;
  return { root, fingers, props };
}
// Smooth short server actions between snapshots while retaining the original
// contact/release times. Do not replay a strike after a late update.
function actionClock(m, key, seconds, dt) {
  if (!(seconds > 0)) return (m[key] = 0);
  const previous = m[key] || 0;
  return (m[key] =
    previous === 0 || seconds > previous + 0.12
      ? seconds
      : clamp(previous - dt, Math.max(0.001, seconds - 0.055), seconds));
}
function actionFrame(world, dt, me, root, hand, sight, m, reduced) {
  const melee = actionClock(m, 'strike', me.melee, dt),
    casting = actionClock(m, 'toss', me.throwing, dt);
  const rig = (world.glove ??= actionGlove(world.weaponScene));
  if (operatorsReady() && rig.team !== (me.team ? 1 : 0)) {
    rig.team = me.team ? 1 : 0;
    if (rig.arm) rig.arm.geometry.dispose();
    for (const old of [...rig.root.children]) if (!rig.props.includes(old)) rig.root.remove(old);
    rig.arm = new T.Mesh(armGeometry('left', rig.team), armMaterial(surface()));
    placeAround(rig.arm, PALM, [-0.004, -0.028, 0.004], [0.5, 0.35, -0.35]);
    rig.arm.frustumCulled = false;
    rig.root.add(rig.arm);
    for (const prop of rig.props) prop.position.set(-0.002, 0.012, -0.006);
  }
  rig.root.visible = false;
  hand.visible = true;
  if (!(melee || casting) || me.hp <= 0) return;
  const toss = casting > 0;
  const time = toss ? 0.53 - casting : 0.51 - melee;
  const envelope = soft(0, 0.072, time) * (1 - soft(0.32, toss ? 0.53 : 0.51, time));
  const release = toss ? 0.2 : 0.15;
  const drive =
    soft(toss ? 0.083 : 0.037, release, time) * (1 - soft(release + 0.02, toss ? 0.44 : 0.348, time));
  const open = toss ? soft(0.167, 0.231, time) * (1 - soft(0.31, 0.47, time)) : 0;
  const atStart = toss ? -0.438 : -0.3;
  const arm = rig.root;
  arm.visible = true;
  hand.visible = false;
  sight.mark.visible = false;
  const amount = reduced ? 0.45 : 1;
  root.position.x += 0.095 * envelope * amount;
  root.position.y -= 0.14 * envelope;
  root.rotation.z += 0.32 * envelope * amount;
  root.rotation.x -= 0.25 * envelope * amount;
  const x = atStart + 0.19 * envelope + (toss ? 0.175 : 0.097) * drive;
  arm.position.set(
    x * clamp(world.weaponCamera.aspect / 1.4, 0.62, 1),
    -0.34 + 0.25 * envelope + (toss ? 0.196 : 0.086) * drive,
    -0.39 + (toss ? 0.089 : 0.015) * envelope - (toss ? 0.33 : 0.31) * drive,
  );
  arm.rotation.set(
    (toss ? 0.34 : 0.12) * envelope - 0.15 * drive,
    -0.056 - 0.25 * drive,
    -0.08 + (toss ? 0.26 : 0.46) * drive,
    'YXZ',
  );
  for (let j = 0; j < 4; j++)
    rig.fingers[j].rotation.set(
      0.11 * (1.5 - j) * open,
      0.07 + (j - 1.5) * 0.02 + 1.03 * open,
      0.08 * (1.5 - j) * open,
    );
  const holding = me.throwingKind || world.throwKind || 'smoke';
  for (const prop of rig.props) prop.visible = toss && time < release && prop.userData.kind === holding;
}

const PALM = [-0.012, -0.058, -0.341];
// Moves a hand so that one point of it lands on a target, turned in place.
function placeAround(arm, from, to, turn) {
  arm.rotation.set(...turn);
  arm.position.set(...from).applyEuler(arm.rotation).negate().add(neutral.set(...to));
}
function dress(root, hand, rest, team, pistol) {
  if (!operatorsReady() || !hand || root.userData.dressed === team) return;
  root.userData.dressed = team;
  const right = root.userData.right;
  for (const [holder, side, shift] of [[hand, 'left', rest], [right, 'right', 0]]) {
    if (!holder) continue;
    for (const old of [...holder.children]) {
      holder.remove(old);
      old.geometry?.dispose();
    }
    const arm = new T.Mesh(armGeometry(side, team), armMaterial(surface()));
    if (pistol) {
      placeAround(arm, ...(side === 'left' ? [PALM, [-0.022, -0.158, -0.074], [0.34, 0.42, -0.42]] : [[0.004, -0.1, -0.068], [0.002, -0.098, -0.05], [0.26, 0, 0]]));
    } else
    // The support hand rides its own group, so its origin moves to the grip.
    if (side === 'left') arm.position.z = 0.341;
    arm.frustumCulled = false;
    holder.add(arm);
  }
}
function createRig(id, build) {
  const root = new T.Group(),
    { sight, muzzle, magazine, handle: slide } = receiver(root, id, build),
    hand = hands(root, id),
    bolt = new Batch();
  bolt.box(black, -0.047, 0.006, -0.168, 0.025, 0.017, 0.018, 0.004);
  bolt.box(iron, -0.058, 0.004, -0.168, 0.008, 0.023, 0.021, 0.003);
  const handle = slide || bolt.mesh(root);
  const flash = decal(root, 0.32, 0.32, 0, 0.003, muzzle - 0.025, [0, 0, 0], (ctx) => {
    ctx.scale(1, 0.5);
    ctx.translate(256, 256);
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 230);
    glow.addColorStop(0, '#ffffe8');
    glow.addColorStop(0.18, '#ffc355d0');
    glow.addColorStop(0.63, '#ff671424');
    glow.addColorStop(1, '#ff440000');
    ctx.fillStyle = glow;
    ctx.fillRect(-256, -256, 512, 512);
    for (let i = 0; i < 9; i++) {
      ctx.rotate(2.44);
      ctx.beginPath();
      ctx.moveTo(-18, 0);
      ctx.lineTo(7, 125 + 109 * abs(sin(i)));
      ctx.lineTo(25, 0);
      ctx.closePath();
      ctx.fill();
    }
  });
  flash.material.blending = T.AdditiveBlending;
  flash.visible = false;
  const casing = new Batch();
  casing.axis(0xab7631, 0, 0, 0, 0.006, 0.036, 10);
  casing.axis(0xd3b279, 0, 0, 0.017, 0.007, 0.003, 10);
  casing.axis(0x392915, 0, 0, -0.018, 0.004, 0.001, 10);
  const shells = [casing.mesh(root)];
  for (let j = 0; j < 2; j++) {
    const shell = shells[0].clone();
    shells.push(shell);
    root.add(shell);
  }
  for (const shell of shells) shell.visible = false;
  return {
    id,
    build,
    gun: stats(WEAPONS[id], build),
    root,
    sight,
    magazine,
    hand,
    handle,
    flash,
    shells,
    rest: hand.position.z,
  };
}
// Reticle material is local to the active optic. Repaint only when the preset changes.
function setReticle(shape = 'ring', color = '#ff4936') {
  const mark = this.gear?.sight?.mark;
  if (!mark || mark.userData.key === shape + color) return;
  mark.userData.key = shape + color;
  const map = mark.material.map,
    ctx = map.image.getContext('2d');
  ctx.setTransform(1, 0, 0, 0.5, 256, 128);
  ctx.clearRect(-256, -256, 512, 512);
  ctx.shadowColor = color;
  ctx.shadowBlur = 12;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineWidth = 8;
  ctx.fillStyle = color;
  if (this.gear.sight.long) {
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#161616';
    for (let j = 0; j < 4; j++) {
      ctx.rotate(half);
      ctx.fillRect(74, -2, 155, 4);
      for (let i = 0; i < 4; i++) ctx.fillRect(87 + i * 31, -9, 3, 18);
    }
    ctx.restore();
  }
  if (shape === 'ring') {
    for (let j = 0; j < 4; j++) {
      ctx.beginPath();
      ctx.arc(0, 0, 58, 0.18 + j * half, (j + 1) * half - 0.18);
      ctx.stroke();
    }
  }
  ctx.beginPath();
  if (shape === 'chevron') {
    ctx.moveTo(-43, 39);
    ctx.lineTo(0, 0);
    ctx.lineTo(43, 39);
    ctx.lineWidth = 12;
    ctx.stroke();
  } else {
    ctx.arc(0, 0, shape === 'ring' ? 10 : 14, 0, tau);
    ctx.fill();
  }
  map.needsUpdate = true;
}
function discard(root) {
  root.traverse((o) => {
    o.geometry?.dispose();
    if (o.material && o.material !== gunMaterial) {
      o.material.map?.dispose();
      o.material.dispose();
    }
  });
}
function buildWeapon(id, code) {
  if (this.weaponRig) this.weaponScene.remove(this.weaponRig);
  const build = cleanBuild(code),
    key = id + build;
  const cache = (this.gearCache ??= new Map());
  const rig = cache.get(key) || createRig(id, build);
  cache.delete(key);
  cache.set(key, rig);
  if (cache.size > 4) {
    const oldest = cache.keys().next().value;
    discard(cache.get(oldest).root);
    cache.delete(oldest);
  }
  if (this.gear !== rig) this.kick = this.flash = 0;
  if (this.glove) this.glove.root.visible = false;
  this.gear = rig;
  this.weaponRig = rig.root;
  this.weaponScene.add(rig.root);
  this.muzzleMesh = rig.flash;
  for (const shell of rig.shells) shell.visible = false;
  this.motion = {
    sprint: 0,
    cycle: 0,
    sample: new Float32Array(15),
    air: 0,
    drop: 0,
    draw: 0.93,
    move: 0,
    yaw: 0,
    pitch: 0,
    turn: 0,
    nod: 0,
    loaded: 0,
    shellIndex: 0,
    wasFlash: false,
    lastKick: 0,
    kickAge: 1,
    kickStrength: 0,
    strafe: 0,
    pace: 0,
    stop: 0,
    travel: 0,
    rack: 0,
    torsion: 0,
    twist: 0,
    lift: 0,
    lastHP: 100,
    flinch: 0,
    slide: 0,
  };
}
function updateWeapon(dt, me, i, reduced, t, movement) {
  if (this.gear.id !== me.weapon && WEAPONS[me.weapon]) this.buildWeapon(me.weapon, me.build);
  const { root, id, sight, hand, magazine, handle, rest, flash, gun, build } = this.gear,
    m = this.motion;
  dress(root, hand, rest, me.team ? 1 : 0, id === 'ROOK');
  const reload = me.reloading > 0 ? 1 - me.reloading / gun.reload : 0;
  m.loaded = reload ? max(reload, min(reload + 0.032, m.loaded + dt / gun.reload)) : 0;
  const r = m.loaded,
    swap = soft(0.025, 0.255, r) * (1 - soft(0.724, 0.947, r)),
    draw = soft(0.23, 0.409, r) * (1 - soft(0.51, 0.672, r)),
    reach = soft(0.06, 0.221, r) * (1 - soft(0.678, 0.856, r)),
    rack = soft(0.753, 0.808, r) * (1 - soft(0.808, 0.837, r)),
    grab = soft(0.663, 0.744, r) * (1 - soft(0.813, 0.923, r)),
    seat = soft(0.615, 0.666, r) * (1 - soft(0.666, 0.71, r));
  const ads = clamp(this.aimBlend, 0, 1) * (1 - swap),
    hip = 1 - ads;
  const input = !!i.sprint && movement > 0.25 && !i.aim && !i.fire && !me.crouch && !me.reloading;
  m.sprint = damper(m.sprint, input ? 1 : 0, 12, dt);
  m.move = damper(m.move, movement, 12, dt);
  // Foot cadence and the impulse after a stop are driven by measured motion.
  const vx = me.vx || 0,
    vz = me.vz || 0,
    speed = Math.hypot(vx, vz);
  const sideways = (cos(i.yaw) * vx - sin(i.yaw) * vz) / 4.55;
  const longitudinal = -(sin(i.yaw) * vx + cos(i.yaw) * vz) / 4.55;
  m.strafe = damper(m.strafe, sideways, 11, dt);
  m.travel = damper(m.travel, longitudinal, 9, dt);
  m.stop = damper(m.stop, clamp(m.travel - longitudinal, -1, 1), 21, dt);
  m.pace = damper(m.pace, speed, 16, dt);
  m.cycle = (m.cycle + dt * PI * strideRate(m.pace) * (m.air ? 0.23 : 1)) % tau;
  // Peak impulse and the damped stock return are sampled analytically so that
  // recoil remains stable when the render rate changes under load.
  const impulse = this.kick > m.lastKick + 0.009;
  if (impulse) {
    m.kickAge = 0;
    m.kickStrength = this.kick;
  } else m.kickAge += dt;
  m.lastKick = this.kick;
  const spark = this.flash > 0 && !reduced;
  if (spark && (!m.wasFlash || impulse)) {
    const shell = this.gear.shells[m.shellIndex++ % 3];
    shell.visible = true;
    shell.userData.age = 0;
    shell.userData.rise = 1.17 + Math.random() * 0.46;
    shell.userData.side = 1.73 + Math.random() * 0.75;
    shell.userData.spin = 45 + Math.random() * 37;
    m.torsion += (Math.random() - 0.5) * (gun.delay > 0.25 ? 2.3 : 1.22);
  }
  m.wasFlash = spark;
  m.torsion *= Math.exp(-dt * 19);
  m.twist = (m.twist + dt * m.torsion) * Math.exp(-dt * 12);
  m.lift = damper(m.lift, me.crouch ? 1 : 0, 14, dt);
  const uniforms = gunMaterial.uniforms;
  uniforms.heading.value.set(
    -0.58 * cos(i.yaw) + 0.42 * sin(i.yaw),
    0.75,
    -0.58 * sin(i.yaw) - 0.42 * cos(i.yaw),
  );
  uniforms.openSky.value = damper(uniforms.openSky.value, this.indoors ? 0 : 1, 6, dt);
  uniforms.dusk.value = this.mapName === 'crossing' ? 1 : 0;
  uniforms.blackout.value = damper(uniforms.blackout.value, this.inBlackout?.(me) ? 1 : 0, 13, dt);
  uniforms.glow.value = spark ? clamp(this.flash * 15, 0, build[3] === '2' ? 0.12 : 0.59) : 0;
  for (const shell of this.gear.shells) {
    if (!shell.visible) continue;
    const age = shell.userData.age;
    shell.userData.age += dt;
    shell.position.set(
      0.06 + shell.userData.side * age,
      0.019 + shell.userData.rise * age - 4.905 * age * age,
      (id === 'ROOK' ? -0.133 : -0.177) + 0.39 * age,
    );
    shell.rotation.set(age * shell.userData.spin, age * 27, 0.28 + age * 19);
    shell.visible = age < 0.32 && !reduced;
  }
  m.slide = damper(m.slide, me.slide > 0 ? 1 : 0, 13, dt);
  const turn = m.draw > 0.85 ? 0 : angle(i.yaw - m.yaw) / max(dt, 0.01),
    nod = m.draw > 0.85 ? 0 : angle(i.pitch - m.pitch) / max(dt, 0.01);
  m.yaw = i.yaw;
  m.pitch = i.pitch;
  m.turn = damper(m.turn, clamp(turn, -3, 3), 10, dt);
  m.nod = damper(m.nod, clamp(nod, -2, 2), 12, dt);
  m.draw = max(0, m.draw - dt * (i.aim || i.fire ? 6 : id === 'ROOK' ? 3.6 : 2.9) * gun.ads);
  const airborne = me.grounded === undefined ? me.y > 0.01 : !me.grounded;
  if (m.air && !airborne) m.drop = clamp(0.012 + (m.fallRate || 0) * 0.0038, 0.012, 0.065);
  m.fallRate = max(0, -(me.vy || 0));
  m.air = airborne;
  m.drop *= Math.exp(-dt * 14);
  if (me.hp < m.lastHP) m.flinch = 0.064;
  m.lastHP = me.hp;
  m.flinch *= Math.exp(-dt * 9);
  const recorded = samplePose(
    m.sample,
    m.cycle / tau,
    m.pace,
    (m.travel * 4.55) / max(0.25, m.pace),
    +!!me.crouch,
  );
  const response = reduced ? 0.16 : 1,
    run = m.sprint * response * hip,
    sway = hip * response,
    cycle = m.cycle,
    stride = m.move * (1 - m.slide) * (airborne ? 0.23 : 1),
    step = clamp(recorded[1] * 22, -1.05, 1.05),
    weight = clamp(-recorded[0] * 19 + recorded[4] * 2.8, -1.1, 1.1),
    breathe = sin(t * 2.31 + 0.29 * sin(t * 0.76)) + 0.17 * sin(t * 4.62),
    fatigue = sin(t * 7.1) * 0.00048 + cos(t * 11.72) * 0.00029;
  const dy = sway * (stride * (step * 0.008 - 0.0024 * cos(cycle * 4) + 0.003 * run * step) + fatigue),
    dx =
      sway *
      (stride * (weight * 0.011 + 0.0033 * sin(cycle * 2 + 0.68) + 0.009 * run * weight) -
        m.strafe * 0.011 +
        0.002 * cos(t * 2.35));
  const stockReturn = m.kickStrength * sin(m.kickAge * 37) * Math.exp(-m.kickAge * 15);
  const recoil =
      (this.kick * 0.76 + 0.52 * stockReturn) *
      gun.recoil *
      ({ TERN: 1.18, ARK: 0.72, WASP: 0.6, MAKO: 1.35, HERON: 1.4 }[id] ?? 1) *
      (reduced ? 0.36 : 1),
    sliding = m.slide * response;
  const lift = soft(0, 1, m.draw) * response,
    offset = clamp(this.weaponCamera.aspect / 1.5, 0.49, 1);
  root.position.set(
    0.197 * hip * offset + dx + m.turn * 0.006 * sway + run * 0.034 - swap * 0.046 - grab * 0.022,
    (-0.201 + 0.011 * m.lift) * hip -
      sight.y * ads +
      dy +
      (0.0036 * breathe - m.nod * 0.006 + m.stop * 0.012) * sway -
      m.drop * response -
      run * 0.032 -
      lift * 0.175 +
      swap * 0.054 +
      0.008 * seat -
      draw * 0.013,
    -0.279 +
      recoil * 0.79 +
      0.029 * ads -
      0.027 * run -
      0.047 * swap +
      0.03 * sliding +
      (0.022 * m.stop - 0.004 * step * stride) * sway,
  );
  root.rotation.order = 'YXZ';
  root.rotation.set(
    0.105 * hip +
      recoil * 0.69 +
      (cos(cycle * 2) * 0.009 * stride + breathe * 0.004 + m.stop * 0.043) * sway +
      0.082 * swap +
      0.018 * seat -
      0.032 * rack -
      run * 0.178 -
      lift * 0.7 -
      m.flinch * response -
      0.012 * (me.vy || 0) * sway,
    0.158 * hip * offset + dx * 0.5 + run * 0.43 + swap * 0.37 + 0.097 * grab - m.turn * 0.013 * sway,
    -0.072 * hip +
      m.twist * response +
      dx * 1.28 +
      0.18 * run -
      0.46 * swap -
      0.104 * grab +
      0.033 * seat +
      m.flinch * response +
      0.22 * sliding -
      lift * 0.36 +
      (0.008 * sin(t * 2) - 0.052 * m.strafe + 0.012 * m.turn + 0.06 * weight * run) * sway,
  );
  // The support hand separates from the magwell after seating the magazine,
  // follows the left-side handle on its return stroke, then wraps the handguard.
  const handReach = max(reach, grab);
  hand.position.set(
    -0.013 * reach - 0.048 * draw - 0.025 * sin(PI * handReach) + 0.015 * grab,
    -0.082 * reach - 0.284 * draw + 0.014 * seat + 0.041 * grab - 0.039 * sin(PI * handReach),
    rest + (-0.203 - rest) * handReach + 0.072 * draw + 0.035 * grab + 0.075 * rack,
  );
  hand.rotation.set(
    -0.17 * reach + 0.32 * draw - 0.05 * grab,
    0.41 * reach - 0.24 * grab,
    -0.21 * reach - 0.32 * grab,
  );
  magazine.position.set(-0.052 * draw, -0.048 - 0.284 * draw + 0.009 * seat, -0.207 + 0.072 * draw);
  magazine.rotation.set(0.05 * draw, 0.11 * draw, draw * 0.25);
  // The heavy weapons are worked by hand between shots.
  const manual = id === 'HERON' || id === 'MAKO',
    span = gun.delay,
    cyc = manual && !me.reloading && m.kickStrength ? clamp((m.kickAge - span * 0.26) / (span * 0.62), 0, 1) : 0,
    work = cyc > 0 && cyc < 1 ? soft(0, 0.4, cyc) * (1 - soft(0.55, 1, cyc)) : 0;
  handle.position.z = rack * 0.075 + recoil * 0.78 + work * 0.085;
  if (work) {
    root.rotation.z -= 0.13 * work * response * (1 - 0.6 * ads);
    root.rotation.x += 0.045 * work * response * (1 - 0.7 * ads);
    if (id === 'MAKO') hand.position.z += 0.1 * work;
  }
  if (id === 'ROOK') {
    root.position.z -= 0.113 + 0.037 * ads;
    root.position.y += 0.026 * hip;
    root.position.x -= 0.032 * hip;
    root.rotation.x += 1.66 * recoil;
    const latch = me.ammo === 0 ? 1 - soft(0.69, 0.795, r) : 0;
    handle.position.z = Math.max(0.051 * rack, 0.053 * latch, Math.min(0.058, 1.07 * recoil));
    hand.position.set(
      -0.039 * reach - 0.015 * draw,
      -0.067 * reach - 0.178 * draw + 0.014 * seat + 0.096 * grab,
      -0.018 * reach + 0.067 * draw + 0.012 * rack,
    );
    hand.rotation.set(-0.3 * reach + 0.28 * draw, 0.18 * reach, -0.32 * grab);
    magazine.position.set(-0.036 * draw, -0.055 - 0.196 * draw + 0.007 * seat, -0.058 + 0.051 * draw);
    magazine.rotation.set(0.018 * draw, 0.088 * draw, 0.083 * draw);
  }
  // Keep the sight on the camera ray under recoil, slide, landing and sprint cancellation.
  // Rotate the weapon around the optic when fully raised.
  const centered = soft(0.52, 0.985, ads);
  if (centered > 0) {
    up.copy(sight.mark.position).applyQuaternion(root.quaternion);
    root.position.x += (-up.x - root.position.x) * centered;
    root.position.y += (-up.y - root.position.y) * centered;
  }
  sight.mark.visible = ads > 0.43;
  sight.mark.material.opacity = soft(0.42, 0.9, ads);
  sight.glass.material.opacity = 0.055 + 0.07 * hip;
  actionFrame(this, dt, me, root, hand, sight, m, reduced);
  flash.visible = this.flash > 0 && !reduced;
  if (flash.visible) {
    flash.rotation.z = t * 127;
    flash.scale.setScalar(
      (id === 'ROOK' ? 0.49 : 1) * (build[3] === '2' ? 0.23 : 1) * (0.69 + 0.31 * abs(sin(t * 96))),
    );
  }
}

// One skinned draw per operator. Geometry and materials are shared across characters,
// while animation, bone textures and transforms remain local to each participant.
const figureCache = new Map();
let actorMat, unlitMat;
function fieldMaterial() {
  if (operatorsReady()) return operatorMaterial();
  if (actorMat) return actorMat;
  // All operators share one mipmapped atlas. Bake neutral fabric values and
  // adjust the light response in vertex colors, leaving faces in sRGB.
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#9b7156';
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = '#6e4d3d';
  ctx.fillRect(512, 0, 512, 512);
  const tile = camouflage(),
    img = ctx.createImageData(256, 256);
  for (let i = 0; i < tile.length; i++) {
    const v = tile[i] > 145 ? 221 : tile[i] > 97 ? 163 : 117;
    img.data.set([v, v, v, 255], 4 * i);
  }
  for (let i = 0; i < 8; i++) ctx.putImageData(img, 256 * (i % 4), 512 + 256 * (i >> 2));
  function white() {
    ctx.fillStyle = 'white';
    ctx.fillRect(940, 940, 84, 84);
  }
  white();
  const map = shared(new T.CanvasTexture(c));
  map.colorSpace = T.SRGBColorSpace;
  const photo = new Image();
  photo.decoding = 'async';
  photo.onload = () => {
    ctx.drawImage(photo, 0, 0, 1024, 1024);
    const tile = ctx.getImageData(0, 512, 1024, 512),
      data = tile.data;
    // Isolate the fabric's value so team colors stay distinct in deep shade.
    for (let i = 0; i < data.length; i += 4) {
      const value = clamp((data[i] * 0.27 + data[i + 1] * 0.62 + data[i + 2] * 0.11) * 1.39 + 52, 56, 255);
      data[i] = data[i + 1] = data[i + 2] = value;
    }
    ctx.putImageData(tile, 0, 512);
    white();
    map.needsUpdate = true;
  };
  photo.src = '/field.webp';
  actorMat = shared(
    new T.MeshPhongMaterial({
      vertexColors: true,
      map,
      shininess: 14,
      specular: 0x151617,
      emissive: 0x080907,
    }),
  );
  return actorMat;
}
// Sweep shaped cross sections along an axis. Rings carry independent depth,
// lateral offset, and a second joint weight for continuous cloth at bends.
function tailor(b, color, x, y, z, profile, opt = {}) {
  if (b.distant && profile.length > 6 && !opt.low)
    profile = profile.filter((_, i) => i % 3 === 0 || i === profile.length - 1);
  const { slot } = b,
    n = b.distant ? opt.low || 6 : opt.n || 12;
  const rot = opt.rot,
    detail = opt.detail || 0;
  const start = b.v.length / 3,
    stride = n + 1,
    first = profile[0][0],
    last = profile[profile.length - 1][0];
  const col = new T.Color(color),
    N = new V(),
    tangent = new V(),
    slope = new V(),
    v = new V();
  for (let i = 0; i < profile.length; i++) {
    const [h, rx, rz = rx, cz = 0, cx = 0, mix = 0] = profile[i];
    const t = (h - first) / (last - first);
    for (let k = 0; k <= n; k++) {
      const a = (k / n - 0.5) * tau,
        s = sin(a),
        f = cos(a);
      const fold =
        detail * (0.55 * sin(a * 3 + i * 0.97) + 0.32 * sin(a * 5 - i * 1.7) + 0.13 * sin(a * 7 + i * 0.32));
      v.set(cx + rx * s * (1 + fold), h + detail * 0.023 * sin(a * 2 + i * 0.95), cz - rz * f * (1 + fold));
      if (opt.shape) opt.shape(v, s, f, h);
      if (rot) v.applyQuaternion(rot);
      b.v.push(x + v.x, y + v.y, z + v.z);
      b.joints.push(slot, opt.adjacent || 0, 0, 0);
      b.f.push(mix);
      if (opt.uv) opt.uv(b.uv, v, s, f, t, h);
      else if (opt.gear) b.uv.push(0.523 + 0.434 * (0.5 + s * 0.5), 0.104 + 0.368 * t);
      else if (opt.flat) b.uv.push(0.96, 0.04);
      else b.uv.push(0.019 + (0.462 * k) / n, 0.024 + 0.443 * t);
      if (i && k) {
        const j = start + i * stride + k;
        b.indices.push(j - stride - 1, j - 1, j - stride, j - stride, j - 1, j);
      }
    }
  }
  // Average normals at the UV seam. Occlusion is stable in bind coordinates.
  for (let i = 0; i < profile.length; i++)
    for (let k = 0; k <= n; k++) {
      const j = start + stride * i + k,
        left = k === 0 ? j + n - 1 : j - 1,
        right = k === n ? j + 1 - n : j + 1;
      tangent.fromArray(b.v, 3 * right).sub(v.fromArray(b.v, 3 * left));
      slope
        .fromArray(b.v, 3 * (i + 1 < profile.length ? j + stride : j))
        .sub(v.fromArray(b.v, 3 * (i ? j - stride : j)));
      N.crossVectors(slope, tangent).normalize();
      const shade = (opt.gain || 1) * (0.85 + 0.15 * N.y) * (0.7 + 0.3 * soft(0, 0.32, b.v[3 * j + 1]));
      b.c.push(col.r * shade, col.g * shade, col.b * shade);
      b.n.push(N.x, N.y, N.z);
    }
}
function uniformArm(b, c, a, d, profile, opt = {}) {
  const axis = new V(...d).sub(new V(...a)),
    length = axis.length();
  const rot = new T.Quaternion().setFromUnitVectors(Y, axis.normalize());
  tailor(
    b,
    c,
    ...a,
    profile.map(([t, ...rest]) => [length * t, ...rest]),
    { rot, detail: 0.057, ...opt },
  );
}
const bind = [
  [-1, 0, 0.94, 0],
  [0, 0, 0.987, 0],
  [1, 0, 1.535, -0.038],
  [1, 0, 1.425, -0.025],
  [0, -0.099, 0.94, 0],
  [4, -0.099, 0.516, 0],
  [5, -0.099, 0.092, 0],
  [0, 0.099, 0.94, 0],
  [7, 0.099, 0.516, 0],
  [8, 0.099, 0.092, 0],
  // Torso-relative shoulders, elbows, wrists. The mag follows the weapon.
  [1, -0.204, 1.422, -0.012],
  [10, -0.162, 1.256, -0.277],
  [11, 0.044, 1.362, -0.555],
  [1, 0.204, 1.422, -0.012],
  [13, 0.273, 1.18, -0.126],
  [14, 0.096, 1.334, -0.305],
  [3, 0.106, 1.382, -0.418],
  // Optic and muzzle groups allow camera-independent, per-player attachments
  // without duplicating the whole uniform mesh for each build.
  [3, 0.106, 1.463, -0.344],
  [3, 0.106, 1.42, -0.566],
  [2, 0, 1.655, -0.092], // optional wraparound lenses
];
function figure(team, id, distant = false, faceIndex = 0) {
  if (operatorsReady()) return operatorFigure(team, id, distant, faceIndex);
  const key = [team, id, distant, faceIndex].join('.');
  if (figureCache.has(key)) return figureCache.get(key);
  // Both faces occur on either side. Only UVs differ. Share the larger vertex
  // buffers and the index, along with the materials and their texture.
  if (faceIndex) {
    const base = figure(team, id, distant);
    const alt = shared(new T.BufferGeometry());
    for (const [name, attribute] of Object.entries(base.attributes)) alt.setAttribute(name, attribute);
    const uv = base.attributes.uv.clone();
    for (let i = 0; i < uv.count; i++) if (uv.getY(i) > 0.501) uv.setX(i, uv.getX(i) + 0.493);
    alt.setAttribute('uv', uv);
    alt.setIndex(base.index);
    alt.boundingSphere = base.boundingSphere.clone();
    figureCache.set(key, alt);
    return alt;
  }
  const b = new Batch(true),
    cloth = team ? 0xc4b189 : 0x859898,
    canvas = team ? 0xb19e7a : 0x65797b,
    pad = team ? 0x605342 : 0x3c4c4f;
  const stitch = team ? 0xa38e70 : 0x738486,
    band = team ? 0xfd7e3e : 0x48bdff;
  b.fabric = new Set([cloth, canvas]);
  b.distant = distant;
  tailor(
    b,
    cloth,
    0,
    0,
    0,
    [
      [0.807, 0.052, 0.061],
      [0.841, 0.157, 0.1],
      [0.89, 0.185, 0.122],
      [0.937, 0.185, 0.134],
      [0.977, 0.168, 0.129],
      [1.054, 0.158, 0.111],
    ],
    { detail: 0.035 },
  );
  tailor(
    b,
    pad,
    0,
    0,
    0,
    [
      [0.964, 0.175, 0.134],
      [0.976, 0.188, 0.142],
      [1.022, 0.186, 0.145],
      [1.044, 0.171, 0.13],
    ],
    { flat: true },
  );
  b.box(iron, 0, 0.996, -0.144, 0.086, 0.05, 0.014);
  b.box(black, 0, 0.996, -0.154, 0.051, 0.028, 0.008);
  b.slot = 1;
  // Anatomical waist, clavicles and sloping deltoids under a fitted carrier.
  tailor(
    b,
    cloth,
    0,
    0,
    0,
    [
      [0.99, 0.157, 0.109, 0, 0, 0.75],
      [1.064, 0.163, 0.121, 0, 0, 0.21],
      [1.172, 0.164, 0.129],
      [1.262, 0.184, 0.14],
      [1.353, 0.208, 0.137],
      [1.431, 0.226, 0.122, -0.006],
      [1.468, 0.21, 0.107, -0.009],
      [1.495, 0.155, 0.09, -0.019],
      [1.521, 0.087, 0.077, -0.031],
    ],
    { n: 14, adjacent: 0, detail: 0.043 },
  );
  tailor(
    b,
    canvas,
    0,
    0,
    -0.035,
    [
      [1.474, 0.092, 0.094],
      [1.499, 0.116, 0.107],
      [1.518, 0.103, 0.102],
      [1.528, 0.11, 0.098],
      [1.551, 0.092, 0.089],
      [1.565, 0.085, 0.082],
      [1.558, 0.059, 0.063],
    ],
    { detail: 0.052 },
  );
  tailor(
    b,
    pad,
    0,
    0,
    0,
    [
      [1.025, 0.167, 0.128],
      [1.064, 0.19, 0.145],
      [1.118, 0.2, 0.154],
      [1.185, 0.198, 0.154],
      [1.308, 0.211, 0.161],
      [1.378, 0.217, 0.16],
      [1.413, 0.204, 0.147],
      [1.45, 0.158, 0.132],
    ],
    { n: 12, gear: true, gain: 1.35 },
  );
  function plate(x, y, z, w, h, d) {
    tailor(
      b,
      canvas,
      x,
      y,
      z,
      [
        [0, 0.39 * w, d * 0.38],
        [0.055 * h, 0.48 * w, d * 0.48],
        [0.19 * h, 0.5 * w, d * 0.51],
        [0.68 * h, 0.5 * w, d * 0.5],
        [0.85 * h, 0.446 * w, d * 0.48],
        [h, 0.348 * w, d * 0.409],
      ],
      {
        n: 14,
        low: 8,
        gear: true,
        gain: 1.31,
        shape(v, s, f) {
          v.x = Math.sign(s) * Math.pow(abs(s), 0.51) * w * 0.5 * (1 - 0.12 * soft(0.29, 0.39, v.y));
          v.z = -Math.sign(f) * Math.pow(abs(f), 0.42) * d * 0.5 * (1 - 0.21 * soft(0.304, 0.389, v.y));
        },
      },
    );
  }
  plate(0, 1.053, -0.144, 0.324, 0.389, 0.069);
  plate(0, 1.061, 0.164, 0.319, 0.387, 0.138);
  b.box(black, 0, 1.389, -0.182, 0.142, 0.043, 0.011);
  b.box(band, 0, 1.389, -0.189, 0.103, 0.009, 0.004);
  for (let k = -1; k <= 1; k++) {
    b.box(charcoal, k * 0.102, 1.18, -0.179, 0.079, 0.143, 0.045);
    b.box(canvas, k * 0.102, 1.136, -0.193, 0.096, 0.132, 0.066, distant ? 0 : 0.014);
    b.box(pad, k * 0.102, 1.17, -0.225, 0.09, 0.026, 0.008);
    b.box(stitch, k * 0.102, 1.203, -0.219, 0.019, 0.071, 0.008);
  }
  b.box(charcoal, 0, 1.375, 0.233, 0.154, 0.053, 0.012);
  b.box(band, 0, 1.375, 0.241, 0.109, 0.014, 0.005);
  b.tube(black, [-0.157, 1.182, 0.132], [-0.184, 1.706, 0.199], 0.007, 0.004, 5);
  b.box(pad, -0.163, 1.297, 0.129, 0.062, 0.189, 0.069);
  for (const s of [-1, 1]) {
    b.tube(pad, [s * 0.119, 1.417, -0.16], [s * 0.115, 1.479, -0.079], 0.033, 0.031, 7);
    b.tube(pad, [s * 0.115, 1.479, -0.079], [s * 0.115, 1.472, 0.08], 0.031, 0.029, 7);
    b.tube(pad, [s * 0.115, 1.472, 0.08], [s * 0.114, 1.392, 0.195], 0.029, 0.032, 7);
    b.box(canvas, s * 0.184, 1.105, 0.028, 0.056, 0.113, 0.167);
    b.box(charcoal, s * 0.185, 1.012, 0.069, 0.072, 0.141, 0.056);
  }
  if (!distant) {
    for (const s of [-1, 1]) {
      b.box(pad, s * 0.126, 1.365, -0.168, 0.045, 0.153, 0.024, 0, [0.04, 0, -s * 0.112]);
      b.box(iron, s * 0.126, 1.406, -0.185, 0.049, 0.033, 0.013);
      b.box(stitch, s * 0.126, 1.406, -0.193, 0.032, 0.015, 0.007);
      b.box(pad, s * 0.119, 1.391, 0.229, 0.026, 0.106, 0.019);
      b.box(iron, s * 0.119, 1.36, 0.239, 0.033, 0.026, 0.007);
    }
    b.tube(black, [-0.144, 1.382, 0.176], [-0.161, 1.481, -0.097], 0.006, 0.006, 5);
    b.tube(black, [-0.161, 1.481, -0.097], [-0.139, 1.382, -0.193], 0.006, 0.006, 5);
    b.box(charcoal, -0.134, 1.351, -0.189, 0.052, 0.068, 0.027);
    for (let k = 0; k < 4; k++) b.box(stitch, -0.134, 1.337 + k * 0.009, -0.204, 0.039, 0.003, 0.004);
  }
  b.slot = 2;
  // Sculpt the jaw, chin, cheekbones, nose and brow on a continuous skull.
  // Pull texture coordinates from the frontal projection instead of wrapping
  // eyes and lips over the temples.
  const tan = 0x614835;
  tailor(
    b,
    tan,
    0,
    1.47,
    -0.044,
    [
      [0, 0.067, 0.068],
      [0.083, 0.065, 0.069, -0.011],
      [0.145, 0.059, 0.07, -0.019],
      [0.2, 0.062, 0.07, -0.034],
    ],
    { flat: true, n: 10 },
  );
  const face = [
    [1.539, 0.012, 0.02, -0.078],
    [1.545, 0.033, 0.036, -0.065],
    [1.553, 0.05, 0.058, -0.044],
    [1.568, 0.063, 0.073, -0.027],
    [1.581, 0.067, 0.087, -0.018],
    [1.589, 0.069, 0.087, -0.015],
    [1.596, 0.072, 0.09, -0.015],
    [1.605, 0.074, 0.092, -0.01],
    [1.614, 0.076, 0.096, -0.006],
    [1.622, 0.078, 0.098, -0.003],
    [1.635, 0.08, 0.101, 0],
    [1.648, 0.081, 0.1, 0.001],
    [1.659, 0.08, 0.099, 0.003],
    [1.671, 0.079, 0.101, 0.001],
    [1.681, 0.079, 0.104, 0],
    [1.707, 0.081, 0.107, 0.001],
    [1.735, 0.078, 0.103, 0.004],
    [1.751, 0.071, 0.087, 0.009],
    [1.78, 0.046, 0.063, 0.006],
    [1.791, 0.012, 0.021, 0.004],
  ];
  tailor(b, 0xffffff, 0, 0, -0.088, b.distant ? face.filter((_, i) => i % 3 === 0) : face, {
    n: 28,
    low: 10,
    gain: 1.22,
    shape(v, s, f, h) {
      if (f <= 0) return;
      const nose = Math.exp(-((v.x * v.x) / 0.000205));
      const bridge =
        0.023 * Math.exp(-(((h - 1.624) / 0.014) ** 2)) + 0.012 * Math.exp(-(((h - 1.647) / 0.033) ** 2));
      const eye = Math.exp(-(((abs(v.x) - 0.033) / 0.019) ** 2) - ((h - 1.659) / 0.014) ** 2);
      const cheek = Math.exp(-(((abs(v.x) - 0.045) / 0.022) ** 2) - ((h - 1.63) / 0.027) ** 2);
      v.z += f * (0.007 * eye - 0.009 * cheek - bridge * nose);
    },
    uv(uv, v, s, f, t, h) {
      const ux = 0.514 - clamp(v.x, -0.074, 0.074) * 4.12;
      const uy = f < -0.12 ? 0.975 : clamp(0.09 + (h - 1.539) * 4.31, 0.028, 0.973);
      uv.push(ux * 0.5, 0.5 + 0.5 * uy);
    },
  });
  // The helmet fits a human cranium. Short side cuts leave the ear cups and
  // fasteners visible while the front rim casts a brow shadow.
  const shell = [
    [1.691, 0.096, 0.119, -0.003],
    [1.698, 0.103, 0.128, -0.004],
    [1.706, 0.108, 0.131, -0.005],
    [1.731, 0.11, 0.128, 0],
    [1.765, 0.102, 0.119, 0],
    [1.798, 0.083, 0.1, 0.002],
    [1.818, 0.062, 0.076, 0.005],
    [1.831, 0.032, 0.041, 0.006],
    [1.834, 0.001, 0.001, 0],
  ];
  const brim = (v, s, f, h) => {
    v.y -= 0.045 * (1 - f) * 0.5 * (1 - soft(1.7, 1.787, h));
  };
  tailor(b, cloth, 0, 0, -0.078, shell, { n: 16, low: 9, shape: brim, gain: 1.15 });
  tailor(
    b,
    pad,
    0,
    0,
    -0.078,
    [
      [1.687, 0.098, 0.122, -0.005],
      [1.69, 0.107, 0.135, -0.007],
      [1.703, 0.109, 0.135, -0.006],
      [1.707, 0.107, 0.13, -0.006],
    ],
    { shape: brim, flat: true, n: 16 },
  );
  b.box(charcoal, 0, 1.745, -0.212, 0.056, 0.071, 0.019, 0, [0.31, 0, 0]);
  if (!distant) {
    b.box(iron, 0, 1.764, -0.216, 0.044, 0.009, 0.012, 0, [0.31, 0, 0]);
    b.box(charcoal, 0, 1.739, -0.231, 0.018, 0.028, 0.007, 0, [0.31, 0, 0]);
    for (const s of [-1, 1]) b.box(iron, 0.021 * s, 1.742, -0.223, 0.005, 0.029, 0.007, 0, [0.31, 0, 0]);
  }
  b.box(pad, 0, 1.742, -0.224, 0.037, 0.048, 0.012, 0, [0.31, 0, 0]);
  b.box(charcoal, 0, 1.686, 0.051, 0.124, 0.061, 0.04);
  b.box(band, 0, 1.691, 0.073, 0.063, 0.009, 0.006);
  for (const s of [-1, 1]) {
    b.orb(charcoal, s * 0.089, 1.637, -0.063, 0.026, 0.05, 0.042);
    b.orb(pad, s * 0.103, 1.636, -0.064, 0.022, 0.044, 0.038);
    b.box(iron, s * 0.113, 1.706, -0.063, 0.012, 0.033, 0.104);
    if (!distant) {
      b.tube(black, [s * 0.113, 1.707, -0.08], [s * 0.121, 1.648, -0.087], 0.005, 0.004, 5);
      b.tube(black, [s * 0.113, 1.706, -0.029], [s * 0.12, 1.647, -0.038], 0.005, 0.004, 5);
      b.tube(pad, [s * 0.089, 1.692, -0.14], [s * 0.067, 1.586, -0.134], 0.009, 0.007, 6);
      b.tube(pad, [s * 0.086, 1.65, -0.074], [s * 0.068, 1.587, -0.131], 0.006, 0.006, 6);
      b.tube(charcoal, [s * 0.068, 1.59, -0.131], [s * 0.029, 1.542, -0.17], 0.008, 0.006, 6);
      b.tube(canvas, [s * 0.062, 1.798, -0.026], [s * 0.062, 1.799, -0.138], 0.008, 0.008, 6);
      b.tube(canvas, [s * 0.062, 1.799, -0.138], [s * 0.062, 1.735, -0.182], 0.008, 0.008, 6);
      for (let i = 0; i < 3; i++) b.box(black, s * 0.119, 1.706, -0.102 + i * 0.025, 0.005, 0.016, 0.014);
    }
  }
  b.tube(black, [0.109, 1.633, -0.079], [0.092, 1.585, -0.169], 0.005, 0.004, 6);
  b.tube(black, [0.092, 1.585, -0.169], [0.05, 1.582, -0.201], 0.004, 0.004, 6);
  b.orb(rubber, 0.044, 1.584, -0.201, 0.017, 0.011, 0.01);
  b.slot = 19;
  for (const s of [-1, 1]) {
    const cant = [-0.115, -s * 0.264, 0.07 * s];
    b.orb(black, 0.038 * s, 1.657, -0.181, 0.044, 0.026, 0.016, cant);
    b.orb(0x34434b, 0.038 * s, 1.658, -0.186, 0.041, 0.021, 0.015, cant);
    b.box(charcoal, 0.074 * s, 1.669, -0.141, 0.009, 0.012, 0.087, 0, [0, -s * 0.17, 0]);
  }
  b.box(charcoal, 0, 1.669, -0.201, 0.029, 0.009, 0.008);
  for (const s of [-1, 1]) {
    b.slot = s < 0 ? 10 : 13;
    const shoulder = bind[b.slot].slice(1),
      elbow = bind[b.slot + 1].slice(1),
      hand = bind[b.slot + 2].slice(1);
    uniformArm(
      b,
      cloth,
      shoulder,
      elbow,
      [
        [-0.265, 0.012],
        [-0.21, 0.048],
        [-0.121, 0.072],
        [0.029, 0.082],
        [0.22, 0.083],
        [0.38, 0.078],
        [0.52, 0.072],
        [0.63, 0.067],
        [0.782, 0.071],
        [0.817, 0.062],
        [0.897, 0.066],
        [1, 0.063, 0.062, 0, 0, 0.5],
        [1.13, 0.046, 0.052, 0, 0, 0.82],
      ],
      { n: 10, adjacent: b.slot + 1 },
    );
    const at = (t) => shoulder.map((n, k) => n + (elbow[k] - n) * t);
    b.tube(pad, at(0.215), at(0.534), 0.087, 0.08, 10);
    b.tube(band, at(0.278), at(0.432), 0.087, 0.085, 10);
    b.slot++;
    uniformArm(
      b,
      cloth,
      elbow,
      hand,
      [
        [-0.17, 0.027, 0.046, 0, 0, 0.66],
        [-0.087, 0.06, 0.061, 0, 0, 0.47],
        [0.06, 0.061],
        [0.19, 0.066],
        [0.3, 0.063],
        [0.35, 0.066],
        [0.405, 0.055],
        [0.46, 0.06],
        [0.51, 0.054],
        [0.56, 0.058],
        [0.62, 0.051],
        [0.75, 0.045],
        [0.898, 0.043],
        [0.934, 0.037],
      ],
      { adjacent: b.slot - 1, n: 10 },
    );
    const at2 = (t) => elbow.map((n, k) => n + (hand[k] - n) * t);
    b.tube(pad, at2(0.604), at2(0.725), 0.055, 0.05, 8);
    b.tube(black, at2(0.81), at2(0.956), 0.047, 0.042, 8);
    b.slot++;
    b.orb(charcoal, ...hand, 0.046, 0.05, 0.067);
    if (!distant) {
      for (let finger = -1; finger <= 2; finger++) {
        b.tube(
          pad,
          [hand[0] - 0.022, hand[1] - 0.015, hand[2] + finger * 0.019],
          [hand[0] + 0.038, hand[1] - 0.034, hand[2] + finger * 0.019],
          0.011,
          0.009,
          5,
        );
      }
      b.tube(
        charcoal,
        [hand[0], hand[1] + 0.014, hand[2] + 0.035],
        [hand[0] + 0.056, hand[1] + 0.039, hand[2] - 0.013],
        0.016,
        0.012,
        6,
      );
    }
  }
  if (id === 'ROOK') {
    b.slot = 3;
    b.box(charcoal, 0.106, 1.412, -0.386, 0.049, 0.052, 0.218, 0.006);
    b.box(iron, 0.106, 1.439, -0.389, 0.044, 0.029, 0.214, 0.005);
    b.box(black, 0.106, 1.368, -0.315, 0.044, 0.113, 0.05, 0.003, [0.19, 0, 0]);
    b.box(rubber, 0.106, 1.472, -0.325, 0.053, 0.039, 0.035);
    b.axis(black, 0.106, 1.425, -0.495, 0.012, 0.026, 8);
    b.slot = 16;
    b.box(black, 0.106, 1.314, -0.297, 0.042, 0.017, 0.062);
  } else {
    b.slot = 3;
    b.box(black, 0.106, 1.421, -0.379, 0.077, 0.086, 0.578);
    b.box(iron, 0.106, 1.435, -0.454, 0.082, 0.045, 0.334);
    if (!distant) {
      b.box(charcoal, 0.106, 1.406, -0.144, 0.085, 0.124, 0.176);
      b.box(rubber, 0.106, 1.388, -0.077, 0.092, 0.17, 0.028);
      b.box(iron, 0.106, 1.409, -0.31, 0.089, 0.069, 0.137);
      b.box(charcoal, 0.106, 1.401, -0.538, 0.089, 0.046, 0.251);
      b.box(iron, 0.106, 1.464, -0.482, 0.048, 0.014, 0.344);
      for (let k = 0; k < 5; k++) {
        b.box(seam, 0.106, 1.435, -0.488 - 0.035 * k, 0.086, 0.016, 0.024);
        b.box(black, 0.106, 1.473, -0.488 - 0.035 * k, 0.054, 0.012, 0.014);
      }
    }
    b.slot = 16;
    b.box(black, 0.106, 1.342, -0.418, 0.069, 0.157, 0.094, 0, [0.19, 0, 0]);
    b.box(iron, 0.106, 1.273, -0.432, 0.081, 0.024, 0.105);
    b.slot = 17;
    b.box(charcoal, 0.106, 1.492, -0.344, 0.061, 0.075, 0.107);
    b.axis(black, 0.106, 1.512, -0.332, 0.047, 0.143, 10);
    if (!distant) {
      b.axis(iron, 0.106, 1.512, -0.388, 0.053, 0.023, 10);
      b.axis(iron, 0.106, 1.512, -0.267, 0.052, 0.022, 10);
      b.axis(0x395462, 0.106, 1.512, -0.406, 0.038, 0.009, 10);
      b.box(charcoal, 0.106, 1.563, -0.332, 0.036, 0.024, 0.036);
    }
    b.slot = 18;
    const diff = { TERN: 0.15, ARK: -0.105, WASP: -0.16, MAKO: -0.02, HERON: 0.27 }[id] ?? 0;
    b.axis(black, 0.106, 1.42, -0.699 - diff * 0.5, 0.023, 0.26 + diff, 8);
    b.axis(iron, 0.106, 1.42, -0.807 - diff, 0.028, 0.105, 8);
  }
  for (let i = 0; i < 2; i++) {
    const s = i * 2 - 1,
      x = s * 0.099;
    b.slot = 4 + i * 3;
    tailor(
      b,
      cloth,
      x,
      0,
      0,
      [
        [0.465, 0.059, 0.069, 0, 0, 0.98],
        [0.493, 0.073, 0.073, 0, 0, 0.72],
        [0.525, 0.074, 0.079, 0, 0, 0.44],
        [0.552, 0.076, 0.078, 0, 0, 0.22],
        [0.583, 0.073, 0.079],
        [0.607, 0.076, 0.081],
        [0.634, 0.084, 0.087, -0.003],
        [0.665, 0.08, 0.094, -0.006],
        [0.724, 0.087, 0.099, -0.006],
        [0.774, 0.095, 0.105],
        [0.852, 0.097, 0.108, 0.008],
        [0.905, 0.099, 0.113, 0.014],
        [0.951, 0.095, 0.103, 0.013],
        [0.962, 0.061, 0.077, 0.012],
      ],
      { detail: 0.047, adjacent: b.slot + 1, n: 11 },
    );
    b.tube(pad, [x, 0.575, 0], [x, 0.6, 0], 0.081, 0.082, 9);
    b.box(canvas, x + s * 0.081, 0.739, -0.005, 0.057, 0.159, 0.121, distant ? 0 : 0.017, [
      0.082,
      0,
      s * 0.065,
    ]);
    b.box(pad, x + s * 0.109, 0.793, -0.002, 0.012, 0.033, 0.119);
    b.slot++;
    tailor(
      b,
      cloth,
      x,
      0,
      0,
      [
        [0.09, 0.043, 0.041, 0.002, 0, 1],
        [0.133, 0.049, 0.047, 0.002, 0, 0.76],
        [0.157, 0.058, 0.056, 0.005, 0, 0.5],
        [0.19, 0.063, 0.061, 0.007, 0, 0.31],
        [0.207, 0.071, 0.068, 0.006],
        [0.225, 0.074, 0.076, 0.008],
        [0.242, 0.061, 0.066, 0.01],
        [0.26, 0.073, 0.069, 0.014],
        [0.271, 0.064, 0.064, 0.013],
        [0.299, 0.068, 0.072, 0.013],
        [0.334, 0.071, 0.08, 0.014],
        [0.365, 0.076, 0.079, 0.016],
        [0.4, 0.073, 0.074, 0.007],
        [0.426, 0.065, 0.068],
        [0.449, 0.084, 0.073],
        [0.48, 0.073, 0.075],
        [0.515, 0.071, 0.071],
        [0.542, 0.065, 0.065],
      ],
      { detail: 0.055, n: 11, adjacent: b.slot + 1 },
    );
    b.orb(canvas, x, 0.508, -0.056, 0.073, 0.092, 0.048);
    b.orb(pad, x, 0.507, -0.079, 0.061, 0.074, 0.033);
    b.tube(pad, [x, 0.409, 0.008], [x, 0.432, 0.007], 0.079, 0.076, 8);
    if (!distant) {
      for (let k = 0; k < 3; k++) b.box(iron, x, 0.481 + 0.022 * k, -0.109, 0.065, 0.006, 0.007);
    }
    b.slot++;
    // A creased shaft, shaped vamp and a heel with sole extending past the toe.
    tailor(
      b,
      0x484638,
      x,
      0,
      0,
      [
        [0.013, 0.056, 0.131, -0.051],
        [0.05, 0.059, 0.133, -0.051],
        [0.077, 0.057, 0.129, -0.051],
        [0.09, 0.058, 0.107, -0.033],
        [0.119, 0.059, 0.085, -0.015],
        [0.148, 0.053, 0.067, -0.004],
        [0.149, 0.056, 0.066, 0.002],
        [0.166, 0.062, 0.07, 0.004],
        [0.168, 0.033, 0.033, 0.004],
      ],
      {
        flat: true,
        n: 12,
        shape(v, s, f, h) {
          if (h < 0.09) v.x *= 1.12 - 0.08 * f * f;
        },
      },
    );
    tailor(
      b,
      black,
      x,
      0,
      -0.053,
      [
        [0.003, 0.001, 0.001],
        [0.003, 0.059, 0.132],
        [0.011, 0.064, 0.138],
        [0.033, 0.064, 0.138],
        [0.037, 0.058, 0.132],
        [0.037, 0.001, 0.001],
      ],
      { flat: true, n: 12 },
    );
    if (!distant)
      for (let k = 0; k < 4; k++) b.box(iron, x, 0.091 + 0.015 * k, -0.138 + 0.019 * k, 0.066, 0.008, 0.011);
  }
  const geo = b.geometry();
  geo.boundingSphere.set(new V(0, 0.87, 0), 1.91);
  figureCache.set(key, geo);
  return geo;
}
let shadowMat, shadowPlane;
function shadow(parent) {
  if (!shadowMat) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d'),
      g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, '#000d');
    g.addColorStop(0.4, '#01050a82');
    g.addColorStop(1, '#0000');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    shadowMat = shared(
      new T.MeshBasicMaterial({
        map: shared(new T.CanvasTexture(c)),
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    shadowPlane = shared(new T.PlaneGeometry(1, 1));
  }
  const mesh = new T.Mesh(shadowPlane, shadowMat);
  mesh.rotation.x = -half;
  parent.add(mesh);
  return mesh;
}
function makeActor(p) {
  const a = group(this.scene, p.x, 0, p.z);
  a.rotation.y = p.yaw;
  let seed = 17;
  for (const c of String(p.id)) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
  const faceIndex = (seed ^ (seed >>> 9)) & 1;
  const model = new T.SkinnedMesh(figure(p.team, p.weapon, false, faceIndex), fieldMaterial()),
    bones = [];
  for (const [parent, x, y, z] of bind) {
    const node = new T.Bone();
    bones.push(node);
    if (parent === -1) {
      model.add(node);
      node.position.set(x, y, z);
    } else {
      const [, px, py, pz] = bind[parent];
      bones[parent].add(node);
      node.position.set(x - px, y - py, z - pz);
    }
  }
  model.bind(new T.Skeleton(bones));
  model.boundingSphere = model.geometry.boundingSphere.clone();
  model.addEventListener('removed', () => model.skeleton.dispose());
  a.add(model);
  // Vary silhouettes without moving eyes or feet away from the hit volumes.
  const identity = sin(seed * 31.177);
  model.scale.set(1 + identity * 0.071, 1 + identity * 0.007, 1 + cos(seed * 12.32) * 0.034);
  bones[19].scale.setScalar((seed % 4 === 1) !== operatorsReady() ? 1 : 0.001);
  const shade = shadow(a);
  a.userData = {
    model,
    bones,
    shade,
    faceIndex,
    identity,
    alert: 0,
    waist: 0,
    still: 0,
    planted: 0,
    sample: new Float32Array(15),
    x: p.x,
    z: p.z,
    walk: (Math.abs(p.x * 0.37 + p.z * 0.19) % 1) * tau,
    breath: Math.abs(p.x + p.z * 3.76 + identity * 8) % tau,
    sight: 0,
    tilt: 0,
    exchange: 0,
    motion: 0,
    duck: 0,
    slide: 0,
    fall: 0,
    hit: 0,
    hip: 0,
    hp: p.hp,
    fire: 0,
    previousFire: 0,
    previousYaw: p.yaw,
    run: 0,
    travel: 0,
    lean: 0,
    turn: 0,
    side: 0,
    pace: 0,
    air: 0,
    impact: 0,
    deathSide: identity < 0 ? -1 : 1,
    team: p.team,
    weapon: p.weapon,
  };
  this.actors.set(p.id, a);
  return a;
}
// Solve the elbow in chest space, then convert the two rotations back to the
// local skeleton. Fixed segment lengths keep both wrists attached across aim,
// reload, sprint and recoil even when the authoritative pose skips a sample.
const armDir = new V(),
  pole = new V(),
  elbowAt = new V(),
  wristAt = new V(),
  neutral = new V();
const inverse = new T.Quaternion(),
  globalForearm = new T.Quaternion();
function placeArm(b, left, reach, pull, run, fall, pistol, action) {
  const index = left ? 10 : 13,
    upper = b[index],
    fore = b[index + 1],
    wrist = b[index + 2],
    gun = b[3];
  if (left && pistol) wristAt.set(0.049, -0.102 - 0.15 * pull, -0.332 + 0.04 * pull);
  else if (left)
    wristAt.set(
      0.044 + 0.023 * reach,
      -0.063 - 0.069 * reach - 0.199 * pull,
      -0.53 + 0.136 * reach + 0.06 * pull,
    );
  else wristAt.set(0.096, -0.091, -0.28);
  wristAt.applyQuaternion(gun.quaternion).add(gun.position);
  if (left && action) wristAt.lerp(neutral.set(-0.175 + 0.069 * action, 0.49 + 0.18 * action, -0.61), action);
  if (fall > 0 && left) wristAt.lerp(gun.userData.face ? neutral.set(-0.38, 0.6, -0.1) : neutral.set(-0.47, 0.16, 0.13), fall);
  armDir.subVectors(wristAt, upper.position);
  const l1 = fore.position.length(),
    l2 = wrist.position.length();
  const length = clamp(armDir.length(), abs(l1 - l2) + 0.001, l1 + l2 - 0.001);
  armDir.normalize();
  const u = (l1 * l1 + length * length - l2 * l2) / (2 * length);
  pole.set((left ? -1 : 1) * (0.46 + run * 0.21 + fall * 0.53), -1, 0.29);
  pole.addScaledVector(armDir, -pole.dot(armDir)).normalize();
  elbowAt
    .copy(armDir)
    .multiplyScalar(u)
    .addScaledVector(pole, Math.sqrt(max(0, l1 * l1 - u * u)));
  upper.quaternion.setFromUnitVectors(neutral.copy(fore.position).normalize(), elbowAt.normalize());
  wristAt.copy(armDir).multiplyScalar(length).addScaledVector(elbowAt, -l1).normalize();
  globalForearm.setFromUnitVectors(neutral.copy(wrist.position).normalize(), wristAt);
  fore.quaternion.multiplyQuaternions(inverse.copy(upper.quaternion).invert(), globalForearm);
  wrist.quaternion.multiplyQuaternions(inverse.copy(globalForearm).invert(), gun.quaternion);
}
function updateActor(dt, a, p, t) {
  if (operatorsReady()) a.userData.model.material = operatorMaterial(this.inBlackout?.(p) && !(p.firing > 0));
  else if (this.inBlackout?.(p) && !(p.firing > 0)) {
    if (!unlitMat) {
      unlitMat = shared(fieldMaterial().clone());
      unlitMat.color.setRGB(0.16, 0.24, 0.33);
      unlitMat.specular.setHex(0x0f1419);
      unlitMat.emissive.setHex(0x05080b);
    }
    a.userData.model.material = unlitMat;
  } else a.userData.model.material = fieldMaterial();
  const u = a.userData,
    b = u.bones,
    alive = p.hp > 0;
  // Screen footprint accounts for zoom and dynamic resolution. Hysteresis
  // keeps a runner at the transition from flipping meshes every frame.
  const distance = max(0.25, a.position.distanceTo(this.camera.position));
  const pixels =
    (0.93 * this.renderer.domElement.height * this.camera.projectionMatrix.elements[5]) / distance;
  const distant = pixels < (u.distant ? 107 : 82);
  if (u.team !== p.team || u.weapon !== p.weapon || !!u.distant !== distant || u.sculpted !== operatorsReady()) {
    u.sculpted = operatorsReady();
    u.team = p.team;
    u.weapon = p.weapon;
    u.distant = distant;
    u.model.geometry = figure(p.team, p.weapon, distant, u.faceIndex);
  }
  let vx = p.vx ?? (a.position.x - u.x) / max(0.004, dt),
    vz = p.vz ?? (a.position.z - u.z) / max(0.004, dt);
  const speed = Math.hypot(vx, vz);
  u.x = a.position.x;
  u.z = a.position.z;
  const yaw = a.rotation.y,
    safe = 1 / max(speed, 0.42);
  const front = -(sin(yaw) * vx + cos(yaw) * vz) * safe,
    across = (cos(yaw) * vx - sin(yaw) * vz) * safe;
  // Filter the network-derived velocity before using it to solve the legs.
  // Abrupt changes in aim can then happen independently of foot placement.
  u.turn = damper(u.turn, clamp(angle(yaw - u.previousYaw) / max(dt, 0.01), -3, 3), 12, dt);
  u.previousYaw = yaw;
  u.travel = damper(u.travel, front, 14, dt);
  u.side = damper(u.side, across, 14, dt);
  u.pace = damper(u.pace, alive ? speed : 0, 18, dt);
  u.motion = damper(u.motion, alive ? min(1, speed / 1.8) : 0, 16, dt);
  u.run = damper(u.run, p.sprint && !p.aim && !p.reloading ? 1 : 0, 11, dt);
  const cadence = strideRate(u.pace);
  // Let the feet follow the heading with a lag. Weight shifts on an idle
  // pivot before the torso turns back to cover the new direction.
  u.waist = damper(clamp(u.waist - angle(yaw - (u.facing ?? yaw)), -0.57, 0.57), 0, 3.4 + u.motion * 6, dt);
  u.facing = yaw;
  u.planted = damper(u.planted, clamp(abs(u.waist) * 2.3 - 0.17, 0, 1), 13, dt);
  if (p.firing > 0) u.alert = 1;
  else u.alert = max(0, u.alert - dt * 0.9);
  u.still = damper(
    u.still,
    !p.aim && !p.sprint && !p.reloading && alive ? 1 - soft(0.26, 0.98, u.alert) : 0,
    p.aim ? 23 : 8,
    dt,
  );
  u.walk = (u.walk + dt * PI * cadence * (1 - 0.7 * u.air)) % tau;
  const gun = stats(WEAPONS[p.weapon], p.build);
  u.sight = damper(u.sight, p.aim && alive && !p.reloading ? 1 : 0, 14 * gun.ads, dt);
  u.tilt = damper(u.tilt, clamp(p.pitch || 0, -0.7, 0.7), 17, dt);
  u.duck = damper(u.duck, alive && p.crouch ? 1 : 0, 15, dt);
  u.slide = damper(u.slide, alive && p.slide > 0 ? 1 : 0, 15, dt);
  if (!alive && !u.fall) {
    // Two in five go down on their face. Runners pitch the way they moved.
    const roll = abs(sin((p.life || 1) * 12.9898 + u.identity * 78.233)) * 5;
    u.fallDir = u.pace > 2.4 ? (u.travel > 0.2 ? -1 : 1) : roll < 2 ? -1 : 1;
    u.deathSide = roll % 1 < 0.5 ? -1 : 1;
  }
  u.fall = alive ? 0 : min(1, u.fall + dt * (1.4 + 0.3 * abs(u.identity)));
  if (p.hp < u.hp) {
    u.hit = min(1.5, 0.55 + (u.hp - p.hp) * 0.018);
    u.hitSide = u.hitSide > 0 ? -1 : 1;
  }
  u.hit *= Math.exp(-dt * 8.5);
  u.hp = p.hp;
  if (p.firing > u.previousFire) u.fire = 1;
  else u.fire *= Math.exp(-dt * 24);
  u.previousFire = p.firing || 0;
  const fall = soft(0.018, 0.84, u.fall),
    collapse = soft(0.0, 0.39, u.fall) * (1 - soft(0.39, 0.72, u.fall)),
    settle = soft(0.58, 1, u.fall),
    jolt = soft(0.73, 0.82, u.fall) * (1 - soft(0.82, 0.965, u.fall)),
    duck = u.duck,
    slider = u.slide,
    stride = u.motion * (1 - fall) * (1 - slider);
  const offFloor = p.grounded === undefined ? clamp((p.y || 0) * 3, 0, 1) : Number(!p.grounded);
  u.air = damper(u.air, offFloor, offFloor ? 12 : 29, dt);
  const air = u.air,
    run = u.run * stride;
  // Knees compress with landing velocity, then the pelvis and shoulders recover
  // on different time constants so that jumping between floors has weight.
  if (u.inFlight && !offFloor) u.impact = clamp((u.descent || 0) * 0.012, 0, 0.108);
  u.inFlight = offFloor > 0.3;
  u.descent = max(0, -(p.vy || 0));
  u.impact = (u.impact || 0) * Math.exp(-dt * 9);
  const pose = samplePose(u.sample, u.walk / tau, u.pace, u.travel, duck, air, p.vy || 0);
  const moving = stride * (1 - air);
  const follow = Math.min(1, moving + air * (1 - fall));
  const hip = 0.922 - u.impact - 0.344 * duck - 0.04 * stride + pose[1] * follow * 0.85 - 0.119 * slider;
  const progress = p.reloading > 0 ? 1 - p.reloading / gun.reload : 0;
  u.exchange = progress ? max(progress, min(progress + 0.03, u.exchange + dt / gun.reload)) : 0;
  const r = u.exchange,
    reload = sin(PI * r),
    breathing = sin(t * (1.52 + u.identity * 0.32) + u.breath) * (1 - fall) * (1 - stride);
  const reach = soft(0.068, 0.222, r) * (1 - soft(0.685, 0.875, r)),
    pull = soft(0.236, 0.413, r) * (1 - soft(0.48, 0.648, r));
  const down = u.fallDir || 1,
    face = down < 0 ? 1 : 0,
    sting = (u.hitSide || 1) * u.hit * (1 - fall);
  const forward = u.travel,
    side = u.side;
  const weight = clamp(-pose[0] * 23, -1, 1) * moving;
  const stagger = u.deathSide * fall;
  const turnLean = u.turn * 0.026 * (1 - fall);
  u.lean = damper(u.lean, -side * stride * 0.09 + turnLean, 10, dt);
  a.visible = true;
  const floor = p.y || 0;
  a.position.y = !offFloor && abs(floor - a.position.y) < 0.39 ? damper(a.position.y, floor, 26, dt) : floor;
  u.shade.visible = air < 0.3;
  u.shade.position.set(0, 0.031, 0.17 * fall);
  u.shade.scale.set(1.18 - 0.33 * air, 1.02 + 2.02 * fall - 0.38 * air, 1);
  const casual = u.still * (1 - fall) * (1 - run);
  const idle = casual * (1 - stride) * (1 - air);
  const shift = sin(t * 0.98 + u.breath) * idle;
  const cant = u.waist * (1 - fall);
  const moveCycle = clamp(pose[2] * 8, -1, 1) * moving;
  const headBob = clamp(pose[1] * 21, -1, 1) * moving;
  const scan = sin(t * 1.53 + u.breath) * 0.083 + sin(t * 0.62 + u.breath) * 0.136;
  b[0].position.set(
    -0.032 * weight + 0.038 * stagger + 0.019 * shift,
    hip + (0.118 + 0.05 * face - hip) * fall - 0.193 * collapse + 0.026 * jolt,
    0.091 * duck * (1 - fall) + 0.09 * collapse,
  );
  b[1].position.y = 0.047 + 0.0038 * breathing;
  b[2].position.set(
    0.024 * u.sight,
    0.548 - 0.021 * u.sight - 0.007 * headBob,
    -0.038 - 0.027 * u.sight - 0.017 * run,
  );
  const wind = pose[2] * follow + 0.082 * side * stride;
  b[0].rotation.set(0, wind + cant - 0.087 * idle, pose[3] * follow * 0.6 + 0.018 * shift);
  b[1].rotation.set(
    -0.158 +
      0.038 * casual +
      0.014 * breathing -
      pose[6] * follow * 0.76 -
      u.impact * 0.59 -
      0.17 * duck -
      0.104 * run +
      0.14 * slider +
      0.12 * u.hit +
      (down * 1.38 - 0.1 * u.identity - 0.14 * face) * fall -
      0.09 * collapse -
      0.08 * jolt,
    -wind +
      pose[4] * follow * (0.76 - 0.54 * u.sight) -
      cant * 0.86 +
      0.203 * idle -
      0.037 * u.sight +
      0.049 * moveCycle * run +
      0.008 * breathing +
      0.09 * stagger +
      0.26 * sting,
    u.lean + (pose[5] - 0.6 * pose[3]) * follow * 0.8 - 0.025 * shift + 0.21 * stagger - 0.1 * sting,
  );
  b[2].rotation.set(
    0.124 -
      0.032 * casual +
      0.015 * breathing +
      0.018 * headBob +
      0.14 * duck +
      u.tilt * 0.76 +
      (0.42 - 0.2 * face) * fall -
      0.2 * collapse +
      0.121 * jolt -
      0.16 * reload -
      0.046 * u.sight,
    -0.026 + (scan - 0.113) * idle - (0.64 + 0.55 * face) * stagger - 0.3 * sting + 0.51 * wind + turnLean,
    0.11 * u.hit - 0.076 * u.sight + 0.016 * shift - 0.46 * u.lean - 0.09 * stagger,
  );
  b[3].rotation.set(
    0.156 -
      (0.265 + 0.077 * u.identity) * casual +
      0.03 * moveCycle +
      0.17 * duck +
      u.tilt * 0.82 +
      0.006 * breathing +
      0.054 * u.fire -
      0.49 * run +
      0.27 * reload -
      down * 1.2 * fall +
      0.1 * settle,
    0.22 * reload + 0.36 * run + 0.135 * run * sin(u.walk) + wind * 0.68 + 0.074 * casual - cant * 0.12 + 0.62 * settle,
    -0.52 * reload - 0.69 * stagger - 0.117 * run * sin(u.walk) - 0.129 * casual - 0.31 * run,
  );
  b[3].position.z = 0.013 + 0.018 * moveCycle * run + 0.036 * u.fire * gun.recoil;
  b[3].position.x = 0.3 * settle + 0.016 * fall - 0.047 * u.sight + 0.031 * moveCycle * run + 0.009 * shift;
  b[3].position.y =
    0.438 -
    0.047 * casual -
    0.044 * run -
    0.2 * settle -
    0.037 * fall +
    0.082 * u.sight +
    0.004 * breathing +
    0.016 * run * cos(u.walk * 2) -
    0.024 * slider;
  b[16].position.set(0.106, -0.043 - 0.199 * pull, -0.393 + 0.06 * pull);
  b[16].rotation.z = 0.18 * pull;
  b[16].scale.y = p.build?.[2] === '2' ? 1.29 : p.build?.[2] === '1' ? 0.82 : 1;
  const sight = p.build?.[4],
    tip = p.build?.[3],
    jacket = p.build?.[1];
  if (operatorsReady()) b[17].scale.set(1, sight === '1' ? 0.72 : 1, sight === '2' ? 1.45 : sight === '1' ? 0.7 : 1);
  else b[17].scale.set(0.77, sight === '1' ? 0.63 : 0.76, sight === '2' ? 1.62 : sight === '1' ? 0.48 : 0.93);
  const shroud = tip === '2' ? 1.24 : 1;
  b[18].scale.set(
    shroud,
    shroud,
    (jacket === '2' ? 1.23 : jacket === '1' ? 0.83 : 1) * (tip === '2' ? 1.26 : 1),
  );
  if (p.weapon === 'ROOK') {
    b[3].position.z -= 0.145 * (1 - fall);
    b[3].rotation.x += 0.125 * u.fire;
    b[16].position.set(0.106, -0.111 - 0.147 * pull, -0.273 + 0.055 * pull);
  }
  const strike = actionClock(u, 'strike', p.melee, dt),
    toss = actionClock(u, 'toss', p.throwing, dt);
  const act =
    alive && (strike > 0 || toss > 0)
      ? 1 - clamp(abs(toss > 0 ? toss - 0.33 : strike - 0.36) / (toss > 0 ? 0.19 : 0.15), 0, 1)
      : 0;
  const arm = soft(0, 1, act);
  b[3].rotation.x -= 0.65 * arm;
  b[1].rotation.y -= 0.36 * arm;
  b[1].rotation.x -= 0.14 * arm;
  b[3].position.y -= 0.11 * arm;
  b[3].userData.face = face;
  placeArm(b, true, reach, pull, run, fall, p.weapon === 'ROOK', arm);
  placeArm(b, false, reach, pull, run, fall);
  // The recording supplies ankle targets. Resolve them against COW's
  // shorter uniformed legs, heel clearance, live heading and floor height.
  const backpedal = clamp(-forward * 2, 0, 1);
  const lengthScale = clamp(0.73 + u.pace * 0.127, 0.66, 1.26);
  const travelScale = forward * (1 - backpedal) + abs(forward) * backpedal;
  for (let i = 0; i < 2; i++) {
    const j = 4 + i * 3,
      sgn = i * 2 - 1,
      o = 7 + i * 4,
      leading = sgn === u.deathSide;
    const toe = clamp(pose[o + 3], -1.04, 0.45) * follow;
    const lift = Math.max(0, pose[o + 1] - 0.012) * follow;
    const footClearance = Math.max(lift, 0.126 * Math.max(-sin(toe), 0));
    const plant = 0.096 + 0.003 * duck + 0.042 * u.planted * Number(sgn * turnLean < 0);
    const vertical = Math.max(0.12, hip - plant - footClearance);
    const push = pose[o + 2] * moving * lengthScale;
    const sideStep =
      sgn * (0.047 + 0.047 * duck) +
      pose[o] * follow * 0.72 +
      side * push * 0.69 * (1 - backpedal * 2) +
      0.028 * weight -
      0.019 * shift;
    const fore =
      travelScale * push +
      sgn * (0.102 + 0.022 * u.identity - 0.097 * stride) * (1 - air) +
      0.088 * duck +
      air * (pose[o + 2] + sgn * 0.052) +
      slider * (leading ? 0.47 : -0.12);
    const h = Math.hypot(vertical, sideStep);
    const bend = Math.acos(clamp(Math.hypot(h, fore) / 0.848, 0.06, 0.999));
    const thigh = Math.atan2(fore, h) + bend;
    const open = Math.atan2(sideStep, vertical);
    const footTurn = -sgn * (0.106 + 0.176 * duck) - wind;
    b[j].rotation.set(
      thigh + 0.52 * collapse + ((down * 1.5 + (leading ? 0.52 - 0.34 * face : 0.02)) - thigh) * fall,
      wind * -0.35,
      open * (1 - fall) + sgn * (leading ? 0.34 : 0.13) * fall,
      'ZXY',
    );
    b[j + 1].rotation.x = -1.05 * collapse - 2 * bend * (1 - fall) - (leading ? 1.02 - 0.45 * face : 0.05) * fall;
    b[j + 2].rotation.set(
      (2 * bend - thigh + toe) * (1 - fall) - (leading ? 0.1 : 0.42) * fall - 0.75 * face * fall,
      footTurn - (leading ? 0.2 : 0.62) * sgn * fall,
      -open * (1 - fall),
      'XYZ',
    );
  }
}
export function installEquipment(World) {
  Object.assign(World.prototype, { setReticle, buildWeapon, updateWeapon, makeActor, updateActor });
}

// The inspection scene uses the same receiver builder, material and decals as the
// view model. It has no game dependency and keeps a single small drawing buffer.
const studioView = new T.Matrix4().makeRotationY(2.4);
let studio = null;
function studioSky() {
  if (!studio) {
    studio = new T.TextureLoader().load('/crossing-sky.webp');
    studio.wrapS = studio.wrapT = T.RepeatWrapping;
  }
  return studio;
}
export function createInspection(canvas) {
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'low-power',
  });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.04, 8);
  const orbit = group(scene);
  camera.position.set(0, 0, 3);
  let prop,
    mag,
    span,
    frame = 0,
    active = false,
    last = 0,
    withMotion = true,
    pointer = null,
    yaw = 1.34,
    pitch = 0.14,
    dyaw = 0,
    dy = 0,
    turned = false,
    zoom = 1,
    targetZoom = 1,
    entrance = 0,
    swap = 0;
  function resize() {
    if (!active) return;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const aspect = w / h;
    const size = Math.max(0.54, span / aspect);
    camera.left = -aspect * size * 0.5;
    camera.right = -camera.left;
    camera.top = size * 0.5;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  function animate(now) {
    if (!active) return;
    frame = requestAnimationFrame(animate);
    if (now - last < 30 || document.hidden) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!pointer) {
      yaw += dyaw * dt;
      dyaw *= Math.exp(-dt * 5.2);
      pitch = clamp(pitch + dy * dt, -1.35, 1.35);
      dy *= Math.exp(-dt * 6);
    }
    zoom = damper(zoom, targetZoom, 13, dt);
    entrance = Math.max(0, entrance - dt * 1.8);
    if (swap > 0) swap = Math.max(0, swap - dt * 1.8);
    const breathe = withMotion && !turned ? 0.105 * sin(now * 0.00083) : 0;
    orbit.rotation.set(
      pitch + breathe * 0.42,
      yaw + breathe + entrance * entrance * 0.91,
      -0.041 + 0.025 * entrance,
      'XYZ',
    );
    orbit.scale.setScalar(zoom * (1 - entrance * 0.18));
    mag.position.y = -0.048 - 0.031 * sin(swap * PI);
    mag.rotation.z = 0.11 * sin(swap * PI);
    renderer.render(scene, camera);
  }
  canvas.onpointerdown = (e) => {
    if (pointer) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
    turned = true;
    dyaw = dy = 0;
  };
  canvas.onpointermove = (e) => {
    if (!pointer || e.pointerId !== pointer.id) return;
    const dx = (e.clientX - pointer.x) * 0.013,
      dp = (e.clientY - pointer.y) * 0.012;
    const rate = 1000 / max(9, e.timeStamp - pointer.t);
    yaw += dx;
    pitch = clamp(pitch + dp, -1.35, 1.35);
    dyaw = withMotion ? clamp(dx * rate, -4, 4) : 0;
    dy = withMotion ? clamp(dp * rate, -2, 2) : 0;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.t = e.timeStamp;
  };
  canvas.onpointerup =
    canvas.onlostpointercapture =
    canvas.onpointercancel =
      (e) => {
        if (e.pointerId === pointer?.id) pointer = null;
      };
  function clear() {
    if (!prop) return;
    orbit.remove(prop);
    discard(prop);
    prop = null;
    renderer.renderLists.dispose();
  }
  return {
    model(id, code, shape, tint, reduced) {
      const key = id + code;
      withMotion = !reduced;
      if (prop?.name !== key) {
        clear();
        prop = group(orbit);
        prop.name = key;
        const rig = receiver(prop, id, code);
        mag = rig.magazine;
        prop.position.set(0, 0.023, -(0.27 + rig.muzzle) * 0.5);
        span = (0.27 - rig.muzzle) * 1.09;
        prop.userData.sight = rig.sight;
        rig.sight.glass.material.side = T.DoubleSide;
        rig.sight.glass.material.opacity = 0.4;
        rig.sight.mark.material.side = T.DoubleSide;
        const u = surface().uniforms;
        u.heading.value.set(-0.4, 0.84, 0.48);
        u.dusk.value = 0;
        u.blackout.value = 0;
        u.glow.value = 0;
        // The rack is lit by the same dusk as the city, without a camera to follow.
        u.skyMap.value = studioSky();
        u.skyShift.value.set(1.446, 0.004, 1);
        u.toWorld.value = studioView;
        u.openSky.value = 1;
        entrance = withMotion ? (active ? 0.25 : 1) : 0;
        swap = withMotion && active ? 1 : 0;
        active = true;
        resize();
        if (!frame) frame = requestAnimationFrame(animate);
      }
      setReticle.call({ gear: { id, sight: prop.userData.sight } }, shape, tint);
    },
    zoom() {
      targetZoom = targetZoom > 1 ? 1 : 1.75;
      return targetZoom > 1;
    },
    reset() {
      pitch = 0.14;
      yaw = 1.34;
      dyaw = dy = 0;
      turned = false;
      targetZoom = 1;
    },
    close() {
      active = false;
      cancelAnimationFrame(frame);
      frame = 0;
      pointer = null;
      clear();
      renderer.setSize(1, 1, false);
      this.reset();
      zoom = 1;
    },
  };
}
