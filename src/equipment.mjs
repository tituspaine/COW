// Local-space geometry is batched by moving part. A rig is reused on subsequent spawns.
import * as T from 'three';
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
      this.c.push(col.r, col.g, col.b);
      this.f.push(finish);
      if (this.joints) {
        this.joints.push(this.slot, 0, 0, 0);
        this.uv.push(
          this.fabric.has(color) ? (0.5 + up.x + x + (up.z + z) * 0.81) * 1.84 : 0.5,
          this.fabric.has(color) ? (y + up.y + (up.z + z) * 0.43) * 1.84 : 0.5,
        );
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
      for (let i = 0; i < weights.length; i += 4) weights[i] = 1;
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
// Four channels of deterministic micro-detail. The shading is uniform-cost on small GPUs.
let gunMaterial;
function surface() {
  if (gunMaterial) return gunMaterial;
  const sz = 512,
    canvas = document.createElement('canvas');
  canvas.width = canvas.height = sz;
  const ctx = canvas.getContext('2d'),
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
  const map = shared(new T.CanvasTexture(canvas));
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.anisotropy = 2;
  gunMaterial = shared(
    new T.ShaderMaterial({
      uniforms: {
        grit: { value: map },
        glow: { value: 0 },
        dusk: { value: 0 },
        heading: { value: new T.Vector3() },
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
  uniform sampler2D grit; uniform float glow,dusk;uniform vec3 heading;
  varying vec3 albedo,N,V;
  varying vec2 uv0;
  varying float gloss;
  void main(){
    vec3 g=texture2D(grit,uv0).rgb;
    vec3 d=texture2D(grit,uv0*.225).rgb;
    vec3 n=normalize(N);vec3 v=normalize(V);
    float metal=gloss< -1.5?.38:max(gloss,0.);
    float fabric=1.-smoothstep(.10,.25,metal);
    float grain=(g.r-.5)*.28+(d.r-.5)*.09+fabric*(g.b-.5)*.6;
    float wear=max(0.,g.g-.2)*metal+max(0.,d.g-.25)*metal*.22;
    n=normalize(n+vec3(g.r,d.r,g.b)*.044-.022);
    vec3 r=reflect(-v,n);
    vec3 key=normalize(heading);
    float diffuse=.22+.62*max(n.y,0.)+.58*max(dot(n,key),0.);
    float rim=pow(1.-clamp(dot(n,v),0.,1.),4.);
    float streak=smoothstep(.82,1.,dot(r,key));
    float band=smoothstep(.78,.99,dot(r,normalize(vec3(.78,.34,.2))));
    float sky=smoothstep(.03,.45,r.y);
    vec3 base=albedo;
    if(gloss< -3.5){
      vec2 weave=floor(uv0*260.);
      float twill=step(1.5,mod(weave.x+weave.y,4.));
      base*=mix(.55,1.55,twill)*(.88+g.b*.35);
    } else if(gloss< -1.5){
      vec2 uv=uv0*14.;
      if(gloss< -2.5)uv=floor(uv*3.)/3.;
      float field=sin(uv.x+1.7*cos(uv.y*1.3+d.r))+cos(uv.y*2.+uv.x*.74)+.5*sin(uv.x*4.1-uv.y*.91);
      base*=mix(.26,1.08,smoothstep(-.08,.09,field));
      base*=mix(1.,.64,smoothstep(.93,1.,field));
    } else if(gloss<-.2){float pattern=sin(uv0.x*42.+sin(uv0.y*17.)*2.+d.r*1.7)+cos(uv0.y*24.-g.g*.7+sin(uv0.x*29.));base*=mix(.52,1.32,smoothstep(-.1,.18,pattern));}
    vec3 result=base*(diffuse+grain)*vec3(.98,1.,1.02);
    result+=vec3(.75,.875,1.)*((.009+.045*metal)*sky+rim*(.04+metal*.15)+(.012+metal*.17)*band);
    result+=vec3(1.,.86,.63)*((.02+metal*.31)*streak+wear*.28);
    result*=mix(vec3(1.),vec3(.66,.78,.87),dusk);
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
    b.box(sand, 0, y + lens + 0.01, back + 0.003, 0.003, 0.006, 0.001);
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
function receiver(parent, id, build) {
  const [butt, barrel, mag, tip, scope, grip, paint] = Array.from(build, Number),
    coating = coatings[paint];
  const long = id === 'TERN',
    compact = id === 'ARK',
    end = (compact ? -0.54 : long ? -0.79 : -0.68) + [0, 0.054, -0.09][barrel],
    muzzle = end - (long ? 0.24 : compact ? 0.105 : 0.145) - [0, 0.019, 0.107][tip];
  const b = new Batch(),
    alloy = coating ? coating[0] : long ? 0x807355 : compact ? 0x32393b : 0x535750,
    stock = coating ? coating[1] : long ? 0x5b513f : compact ? 0x24292b : 0x3d423a;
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
  const opticId = scope === 1 ? 'ARK' : scope === 2 ? 'TERN' : id;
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
  const g = group(parent, 0, 0, id === 'ARK' ? -0.368 : id === 'TERN' ? -0.473 : -0.438),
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
  right.mesh(parent);
  return g;
}
function createRig(id, build) {
  const root = new T.Group(),
    { sight, muzzle, magazine } = receiver(root, id, build),
    hand = hands(root, id),
    bolt = new Batch();
  bolt.box(black, -0.047, 0.006, -0.168, 0.025, 0.017, 0.018, 0.004);
  bolt.box(iron, -0.058, 0.004, -0.168, 0.008, 0.023, 0.021, 0.003);
  const handle = bolt.mesh(root);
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
  this.gear = rig;
  this.weaponRig = rig.root;
  this.weaponScene.add(rig.root);
  this.muzzleMesh = rig.flash;
  for (const shell of rig.shells) shell.visible = false;
  this.motion = {
    sprint: 0,
    cycle: 0,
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
  const reload = me.reloading > 0 ? 1 - me.reloading / gun.reload : 0;
  m.loaded = reload ? max(reload, min(reload + 0.032, m.loaded + dt / gun.reload)) : 0;
  const r = m.loaded,
    swap = soft(0.025, 0.255, r) * (1 - soft(0.724, 0.947, r)),
    draw = soft(0.23, 0.409, r) * (1 - soft(0.51, 0.672, r)),
    reach = soft(0.06, 0.221, r) * (1 - soft(0.678, 0.856, r)),
    rack = soft(0.7, 0.781, r) * (1 - soft(0.781, 0.825, r));
  const ads = clamp(this.aimBlend, 0, 1) * (1 - swap),
    hip = 1 - ads;
  const input = !!i.sprint && movement > 0.25 && !i.aim && !i.fire && !me.crouch && !me.reloading;
  m.sprint = damper(m.sprint, input ? 1 : 0, 12, dt);
  m.move = damper(m.move, movement, 12, dt);
  m.cycle += dt * PI * clamp(Math.hypot(me.vx ?? 0, me.vz ?? 0) / 1.46, 1.4, 3.52);
  const spark = this.flash > 0 && !reduced;
  if (spark && !m.wasFlash) {
    const shell = this.gear.shells[m.shellIndex++ % 3];
    shell.visible = true;
    shell.userData.age = 0;
    shell.userData.rise = 1.23 + Math.random() * 0.37;
    m.torsion += (Math.random() - 0.5) * (id === 'TERN' ? 2.3 : 1.22);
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
  uniforms.dusk.value = this.mapName === 'crossing' ? 1 : 0;
  uniforms.glow.value = spark ? clamp(this.flash * 15, 0, build[3] === '2' ? 0.12 : 0.59) : 0;
  for (const shell of this.gear.shells) {
    if (!shell.visible) continue;
    const age = shell.userData.age;
    shell.userData.age += dt;
    shell.position.set(
      0.06 + 2.15 * age,
      0.019 + shell.userData.rise * age - 4.905 * age * age,
      -0.177 + 0.39 * age,
    );
    shell.rotation.set(age * 51, age * 27, 0.28 + age * 19);
    shell.visible = age < 0.32 && !reduced;
  }
  m.slide = damper(m.slide, me.slide > 0 ? 1 : 0, 13, dt);
  const turn = m.draw > 0.85 ? 0 : angle(i.yaw - m.yaw) / max(dt, 0.01),
    nod = m.draw > 0.85 ? 0 : angle(i.pitch - m.pitch) / max(dt, 0.01);
  m.yaw = i.yaw;
  m.pitch = i.pitch;
  m.turn = damper(m.turn, clamp(turn, -3, 3), 10, dt);
  m.nod = damper(m.nod, clamp(nod, -2, 2), 12, dt);
  m.draw = max(0, m.draw - dt * 2.75 * gun.ads);
  const airborne = me.grounded === undefined ? me.y > 0.01 : !me.grounded;
  if (m.air && !airborne) m.drop = clamp(0.012 + (m.fallRate || 0) * 0.0038, 0.012, 0.065);
  m.fallRate = max(0, -(me.vy || 0));
  m.air = airborne;
  m.drop *= Math.exp(-dt * 13);
  if (me.hp < m.lastHP) m.flinch = 0.064;
  m.lastHP = me.hp;
  m.flinch *= Math.exp(-dt * 9);
  const response = reduced ? 0.16 : 1,
    run = m.sprint * response * hip,
    sway = hip * response,
    cycle = m.cycle,
    dy = sway * m.move * sin(cycle * 2) * 0.008,
    dx = sway * m.move * sin(cycle) * 0.015;
  const recoil =
      this.kick * gun.recoil * (id === 'TERN' ? 1.22 : id === 'ARK' ? 0.66 : 1) * (reduced ? 0.36 : 1),
    sliding = m.slide * response;
  const lift = soft(0, 1, m.draw) * response,
    offset = clamp(this.weaponCamera.aspect / 1.5, 0.49, 1);
  root.position.set(
    0.2 * hip * offset + dx + m.turn * 0.006 * sway + run * 0.034 - swap * 0.035,
    (-0.201 + 0.011 * m.lift) * hip -
      sight.y * ads +
      dy +
      (0.0028 * sin(t * 2.55) - m.nod * 0.006) * sway -
      m.drop * response -
      run * 0.032 -
      lift * 0.175 +
      swap * 0.035 -
      draw * 0.01,
    -0.279 + recoil * 0.83 + 0.029 * ads - 0.027 * run - 0.047 * swap + 0.03 * sliding,
  );
  root.rotation.order = 'YXZ';
  root.rotation.set(
    0.105 * hip +
      recoil * 0.69 +
      (cos(cycle * 2) * 0.009 * m.move + sin(t * 2.55) * 0.003) * sway +
      0.054 * swap -
      run * 0.178 -
      lift * 0.7 -
      m.flinch * response -
      0.012 * (me.vy || 0) * sway,
    0.158 * hip * offset + dx * 0.5 + run * 0.43 + swap * 0.4 - m.turn * 0.013 * sway,
    -0.072 * hip +
      m.twist * response +
      dx * 1.28 +
      0.18 * run -
      0.42 * swap +
      m.flinch * response +
      0.22 * sliding -
      lift * 0.36 +
      0.01 * sin(t * 2) * sway,
  );
  hand.position.set(
    -0.013 * reach,
    -0.082 * reach - 0.292 * draw,
    rest + (-0.203 - rest) * reach + 0.071 * draw,
  );
  hand.rotation.set(-0.17 * reach + 0.28 * draw, 0.47 * reach, -0.21 * reach);
  magazine.position.set(-0.013 * draw, -0.048 - 0.292 * draw, -0.207 + 0.071 * draw);
  magazine.rotation.z = draw * 0.24;
  handle.position.z = rack * 0.075 + recoil * 0.87;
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
  flash.visible = this.flash > 0 && !reduced;
  if (flash.visible) {
    flash.rotation.z = t * 127;
    flash.scale.setScalar((build[3] === '2' ? 0.23 : 1) * (0.69 + 0.31 * abs(sin(t * 96))));
  }
}

// One skinned draw per operator. Geometry and materials are shared across characters,
// while animation, bone textures and transforms remain local to each participant.
const figureCache = new Map();
let actorMat;
function fieldMaterial() {
  if (actorMat) return actorMat;
  // The cloth color is sampled in bind space so the pattern follows each joint.
  const sz = 256,
    pixels = new Uint8Array(sz * sz * 4);
  let state = 21455;
  const rn = () => (state = (1664525 * state + 1013904223) >>> 0) / 4294967296;
  for (let j = 0; j < sz; j++)
    for (let i = 0; i < sz; i++) {
      let x = (tau * i) / sz,
        y = (tau * j) / sz,
        u = x * 4 + sin(2 * y + sin(5 * x)) * 0.7,
        v = y * 5 + sin(3 * x - y) * 1.3;
      let field =
        sin(u + v) +
        cos(v * 2 + sin(3 * u)) * 1.2 +
        sin(u * 2 - v) +
        0.6 * sin(4 * u + 3 * v) +
        0.33 * sin(u * 6 + v * 3);
      let w = field > 1.4 ? 226 : field > 0.28 ? 177 : field > -0.63 ? 133 : field > -1.5 ? 104 : 76;
      let value = abs(i - 128) < 2 && abs(j - 128) < 2 ? 255 : w + rn() * 32 + ((i + j) % 2 === 0 ? 8 : -8);
      const off = (j * sz + i) * 4;
      pixels[off] = pixels[off + 1] = pixels[off + 2] = clamp(value, 0, 255);
      pixels[off + 3] = 255;
    }
  const map = shared(new T.DataTexture(pixels, sz, sz));
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  actorMat = shared(
    new T.MeshPhongMaterial({
      vertexColors: true,
      map,
      shininess: 16,
      specular: 0x222423,
      emissive: 0x0a0c10,
    }),
  );
  return actorMat;
}
const bind = [
  [-1, 0, 0.94, 0],
  [0, 0, 0.987, 0],
  [1, 0, 1.535, -0.038],
  [1, 0, 1.425, -0.025],
  [0, -0.105, 0.94, 0],
  [4, -0.105, 0.516, 0],
  [5, -0.105, 0.092, 0],
  [0, 0.105, 0.94, 0],
  [7, 0.105, 0.516, 0],
  [8, 0.105, 0.092, 0],
  // Torso-relative shoulders, elbows, wrists. The mag follows the weapon.
  [1, -0.236, 1.422, -0.012],
  [10, -0.177, 1.269, -0.277],
  [11, 0.044, 1.362, -0.555],
  [1, 0.236, 1.422, -0.012],
  [13, 0.309, 1.217, -0.126],
  [14, 0.096, 1.334, -0.305],
  [3, 0.106, 1.382, -0.418],
];
function figure(team, id, distant = false) {
  const key = [team, id, distant].join('.');
  if (figureCache.has(key)) return figureCache.get(key);
  const b = new Batch(true),
    cloth = team ? 0xaf9e78 : 0x76888c,
    canvas = team ? 0x887353 : 0x526468,
    pad = team ? 0x5f513e : 0x424d4f;
  const stitch = team ? 0x998364 : 0x637175,
    band = team ? 0xfd7e3e : 0x48bdff;
  b.fabric = new Set([cloth, canvas]);
  b.distant = distant;
  b.orb(cloth, 0, 0.957, 0, 0.214, 0.153, 0.152);
  b.box(pad, 0, 1.0, 0, 0.405, 0.085, 0.282, 0.022);
  b.box(iron, 0, 0.989, -0.151, 0.092, 0.061, 0.018);
  b.box(black, 0, 0.99, -0.165, 0.055, 0.028, 0.01);
  b.slot = 1;
  b.tube(cloth, [0, 1, 0], [0, 1.46, 0], 0.166, 0.205, 10);
  b.orb(canvas, 0, 1.357, 0, 0.259, 0.182, 0.157);
  b.tube(canvas, [0, 1.4, -0.03], [0, 1.534, -0.04], 0.17, 0.124, 9);
  b.tube(pad, [0, 1.51, -0.04], [0, 1.548, -0.04], 0.149, 0.136, 9);
  b.box(pad, 0, 1.275, -0.035, 0.401, 0.405, 0.296, 0.057);
  b.box(canvas, 0, 1.331, -0.174, 0.33, 0.222, 0.062, 0.027);
  for (let j = 0; j < 4; j++) b.box(pad, 0, 1.251 + j * 0.041, -0.207, 0.308, 0.026, 0.011);
  b.box(black, 0, 1.388, -0.218, 0.161, 0.051, 0.012);
  b.box(band, 0, 1.39, -0.226, 0.12, 0.012, 0.003);
  for (let i = -1; i <= 1; i++) {
    b.box(black, i * 0.119, 1.201, -0.19, 0.092, 0.184, 0.068);
    b.box(canvas, i * 0.119, 1.146, -0.198, 0.114, 0.14, 0.088, 0.016);
    b.box(stitch, i * 0.119, 1.186, -0.243, 0.101, 0.025, 0.009);
    b.box(pad, i * 0.119, 1.145, -0.241, 0.107, 0.019, 0.008);
    b.box(pad, i * 0.119, 1.221, -0.232, 0.019, 0.106, 0.014);
  }
  b.box(canvas, 0, 1.264, 0.175, 0.359, 0.411, 0.173, 0.054);
  b.box(pad, 0, 1.227, 0.26, 0.273, 0.226, 0.08, 0.034);
  for (let j = 0; j < 3; j++) b.box(canvas, 0, 1.162 + j * 0.059, 0.301, 0.24, 0.031, 0.013);
  b.box(black, 0, 1.405, 0.251, 0.186, 0.062, 0.013);
  b.box(band, 0, 1.405, 0.259, 0.126, 0.021, 0.006);
  b.tube(black, [-0.181, 1.191, 0.154], [-0.209, 1.771, 0.219], 0.009, 0.005, 6);
  b.box(pad, -0.181, 1.305, 0.149, 0.078, 0.212, 0.093);
  for (let s of [-1, 1]) {
    b.box(pad, s * 0.143, 1.467, -0.028, 0.08, 0.085, 0.331, 0.035);
    b.box(canvas, s * 0.214, 1.079, 0.021, 0.082, 0.119, 0.214);
    b.box(black, s * 0.214, 0.99, 0.105, 0.085, 0.174, 0.074);
    b.box(stitch, s * 0.215, 1.054, 0.108, 0.088, 0.031, 0.075);
  }
  b.slot = 2;
  b.tube(charcoal, [0, 1.473, -0.028], [0, 1.681, -0.059], 0.098, 0.089, 9);
  b.orb(rubber, 0, 1.655, -0.071, 0.116, 0.153, 0.125);
  b.orb(iron, 0, 1.596, -0.146, 0.09, 0.087, 0.066);
  for (let i = 0; i < 3; i++) b.box(charcoal, 0, 1.568 + i * 0.017, -0.211, 0.089, 0.006, 0.008);
  b.box(black, 0, 1.675, -0.163, 0.214, 0.091, 0.091, 0.032);
  b.box(team ? 0x94552a : 0x2a5268, 0, 1.678, -0.183, 0.201, 0.066, 0.067, 0.023);
  for (let sign of [-1, 1])
    b.box(0x50534b, sign * 0.098, 1.675, -0.184, 0.025, 0.059, 0.075, 0.009, [0, -sign * 0.48, 0]);
  b.box(team ? 0xe4b880 : 0x97bbc5, 0, 1.694, -0.217, 0.176, 0.01, 0.005);
  b.tube(pad, [0, 1.71, -0.068], [0, 1.76, -0.068], 0.151, 0.146, 12);
  b.orb(canvas, 0, 1.758, -0.061, 0.149, 0.101, 0.155);
  b.box(pad, 0, 1.733, -0.187, 0.234, 0.026, 0.09, 0.012);
  b.box(charcoal, 0, 1.773, -0.21, 0.087, 0.093, 0.041);
  for (const s of [-1, 1]) b.box(iron, 0.03 * s, 1.773, -0.235, 0.011, 0.072, 0.012);
  b.box(iron, 0, 1.77, -0.236, 0.037, 0.039, 0.016);
  b.box(charcoal, 0, 1.739, 0.092, 0.153, 0.067, 0.05);
  b.box(band, 0, 1.743, 0.119, 0.072, 0.019, 0.01);
  for (const s of [-1, 1]) {
    b.tube(charcoal, [s * 0.104, 1.658, -0.062], [s * 0.145, 1.658, -0.062], 0.056, 0.055, 8);
    b.tube(pad, [s * 0.145, 1.658, -0.062], [s * 0.159, 1.658, -0.062], 0.042, 0.04, 8);
    b.box(pad, s * 0.143, 1.753, -0.055, 0.018, 0.047, 0.132);
  }
  b.tube(black, [0.15, 1.65, -0.065], [0.087, 1.584, -0.215], 0.008, 0.006, 6);
  b.orb(rubber, 0.082, 1.584, -0.215, 0.024, 0.017, 0.014);
  b.slot = 3;
  for (const s of [-1, 1]) {
    const shoulder = [s * 0.236, 1.422, -0.012],
      elbow = s === 1 ? [0.309, 1.217, -0.126] : [-0.177, 1.269, -0.277],
      hand = s === 1 ? [0.096, 1.334, -0.305] : [0.044, 1.362, -0.555];
    b.slot = s < 0 ? 10 : 13;
    b.orb(cloth, ...shoulder, 0.105, 0.114, 0.114);
    b.tube(cloth, shoulder, elbow, 0.098, 0.072, 9);
    const at = (t) => shoulder.map((n, k) => n + (elbow[k] - n) * t);
    b.tube(pad, at(0.16), at(0.54), 0.105, 0.098, 9);
    b.tube(band, at(0.25), at(0.46), 0.106, 0.101, 9);
    b.slot++;
    b.orb(pad, ...elbow, 0.082, 0.081, 0.082);
    b.tube(canvas, elbow, hand, 0.079, 0.047, 9);
    const at2 = (t) => elbow.map((n, k) => n + (hand[k] - n) * t);
    b.tube(pad, at2(0.41), at2(0.52), 0.071, 0.064, 8);
    b.tube(black, at2(0.78), at2(0.94), 0.058, 0.052, 8);
    b.slot++;
    b.orb(charcoal, ...hand, 0.061, 0.065, 0.078);
    if (!distant)
      for (let finger = -1; finger <= 2; finger++)
        b.tube(
          pad,
          [hand[0] - 0.022, hand[1] - 0.015, hand[2] + finger * 0.019],
          [hand[0] + 0.035, hand[1] - 0.044, hand[2] + finger * 0.019],
          0.013,
          0.011,
          6,
        );
    b.slot = 3;
  }
  b.box(black, 0.106, 1.421, -0.379, 0.077, 0.086, 0.578);
  b.box(iron, 0.106, 1.435, -0.454, 0.082, 0.045, 0.334);
  b.slot = 16;
  b.box(black, 0.106, 1.342, -0.418, 0.069, 0.157, 0.094, 0, [0.19, 0, 0]);
  b.box(iron, 0.106, 1.273, -0.432, 0.081, 0.024, 0.105);
  b.slot = 3;
  b.box(charcoal, 0.106, 1.492, -0.344, 0.061, 0.075, 0.107);
  b.axis(black, 0.106, 1.512, -0.332, 0.047, 0.143, 10);
  const diff = id === 'TERN' ? 0.15 : id === 'ARK' ? -0.105 : 0;
  b.axis(black, 0.106, 1.42, -0.699 - diff * 0.5, 0.023, 0.26 + diff, 8);
  b.axis(iron, 0.106, 1.42, -0.807 - diff, 0.028, 0.105, 8);
  for (let i = 0; i < 2; i++) {
    const s = i * 2 - 1,
      x = s * 0.105;
    b.slot = 4 + i * 3;
    b.tube(cloth, [x, 0.515, 0], [x, 0.952, 0], 0.094, 0.114, 9);
    b.orb(cloth, x, 0.923, 0, 0.116, 0.119, 0.121);
    b.tube(canvas, [x, 0.698, 0], [x, 0.741, 0], 0.108, 0.107, 9);
    b.box(canvas, s * 0.183, 0.723, 0.013, 0.091, 0.192, 0.163, 0.022);
    b.box(pad, s * 0.226, 0.778, 0.012, 0.019, 0.041, 0.163);
    b.tube(pad, [x, 0.581, 0], [x, 0.612, 0], 0.096, 0.097, 9);
    b.slot++;
    b.orb(cloth, x, 0.522, 0, 0.098, 0.127, 0.106);
    b.orb(pad, x, 0.511, -0.067, 0.084, 0.107, 0.055);
    b.box(charcoal, x, 0.503, -0.116, 0.087, 0.067, 0.019);
    b.tube(canvas, [x, 0.15, 0.002], [x, 0.513, 0], 0.074, 0.091, 9);
    b.tube(cloth, [x, 0.224, 0.002], [x, 0.379, -0.007], 0.09, 0.099, 9);
    b.tube(cloth, [x, 0.377, -0.007], [x, 0.41, 0.0], 0.099, 0.088, 9);
    b.tube(pad, [x, 0.419, 0], [x, 0.451, 0], 0.094, 0.094, 9);
    b.tube(charcoal, [x, 0.077, 0.006], [x, 0.244, 0.005], 0.071, 0.084, 9);
    b.slot++;
    b.box(rubber, x, 0.054, -0.042, 0.151, 0.109, 0.26, 0.035);
    b.box(black, x, 0.018, -0.052, 0.159, 0.038, 0.279, 0.015);
    b.orb(pad, x, 0.097, -0.065, 0.071, 0.065, 0.096);
    for (let j = 0; j < 3; j++) b.box(iron, x, 0.118 + j * 0.017, -0.135 + j * 0.027, 0.083, 0.008, 0.009);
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
  const model = new T.SkinnedMesh(figure(p.team, p.weapon), fieldMaterial()),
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
  const shade = shadow(a);
  a.userData = {
    model,
    bones,
    shade,
    x: p.x,
    z: p.z,
    walk: (Math.abs(p.x * 0.37 + p.z * 0.19) % 1) * tau,
    breath: Math.abs(p.x + p.z * 3.76) % tau,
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
function placeArm(b, left, reach, pull, run, fall) {
  const index = left ? 10 : 13,
    upper = b[index],
    fore = b[index + 1],
    wrist = b[index + 2],
    gun = b[3];
  if (left)
    wristAt.set(
      0.044 + 0.023 * reach,
      -0.063 - 0.069 * reach - 0.199 * pull,
      -0.53 + 0.136 * reach + 0.06 * pull,
    );
  else wristAt.set(0.096, -0.091, -0.28);
  wristAt.applyQuaternion(gun.quaternion).add(gun.position);
  if (fall > 0 && left) wristAt.lerp(neutral.set(-0.28, -0.05, 0.08), fall);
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
  const u = a.userData,
    b = u.bones,
    alive = p.hp > 0;
  // Screen footprint accounts for zoom and dynamic resolution. Hysteresis
  // keeps a runner at the transition from flipping meshes every frame.
  const distance = max(0.25, a.position.distanceTo(this.camera.position));
  const pixels =
    (0.93 * this.renderer.domElement.height * this.camera.projectionMatrix.elements[5]) / distance;
  const distant = pixels < (u.distant ? 84 : 65);
  if (u.team !== p.team || u.weapon !== p.weapon || !!u.distant !== distant) {
    u.team = p.team;
    u.weapon = p.weapon;
    u.distant = distant;
    u.model.geometry = figure(p.team, p.weapon, distant);
  }
  let vx = p.vx ?? (a.position.x - u.x) / max(0.004, dt),
    vz = p.vz ?? (a.position.z - u.z) / max(0.004, dt);
  const speed = Math.hypot(vx, vz);
  u.x = a.position.x;
  u.z = a.position.z;
  u.motion = damper(u.motion, alive ? min(1, speed / 2.9) : 0, 16, dt);
  u.walk += dt * PI * clamp(speed / 1.46, 1.4, 3.52) * min(1, speed * 3);
  const gun = stats(WEAPONS[p.weapon], p.build);
  u.sight = damper(u.sight, p.aim && alive && !p.reloading ? 1 : 0, 14 * gun.ads, dt);
  u.tilt = damper(u.tilt, clamp(p.pitch || 0, -0.7, 0.7), 17, dt);
  u.duck = damper(u.duck, alive && p.crouch ? 1 : 0, 15, dt);
  u.slide = damper(u.slide, alive && p.slide > 0 ? 1 : 0, 15, dt);
  u.fall = alive ? 0 : min(1, u.fall + dt * 1.52);
  if (p.hp < u.hp) u.hit = 1;
  u.hit *= Math.exp(-dt * 12);
  u.hp = p.hp;
  if (p.firing > 0) u.fire = 1;
  u.fire *= Math.exp(-dt * 19);
  const fall = soft(0, 0.84, u.fall),
    duck = u.duck,
    slider = u.slide,
    stride = u.motion * (1 - fall) * (1 - slider);
  const air = p.grounded === undefined ? clamp((p.y || 0) * 3, 0, 1) : Number(!p.grounded),
    run = !!(p.sprint && !p.aim) ? stride : 0;
  // Knees compress with landing velocity, then the pelvis and shoulders recover
  // on different time constants so that jumping between floors has weight.
  if (u.inFlight && !air) u.impact = clamp((u.descent || 0) * 0.012, 0, 0.108);
  u.inFlight = air > 0.3;
  u.descent = max(0, -(p.vy || 0));
  u.impact = (u.impact || 0) * Math.exp(-dt * 9);
  const hip =
    0.911 - u.impact - 0.344 * duck - 0.031 * stride + 0.011 * cos(u.walk * 2) * stride - 0.066 * slider;
  const progress = p.reloading > 0 ? 1 - p.reloading / gun.reload : 0;
  u.exchange = progress ? max(progress, min(progress + 0.03, u.exchange + dt / gun.reload)) : 0;
  const r = u.exchange,
    reload = sin(PI * r),
    breathing = sin(t * 2.53 + u.breath) * (1 - fall) * (1 - stride);
  const reach = soft(0.068, 0.222, r) * (1 - soft(0.685, 0.875, r)),
    pull = soft(0.236, 0.413, r) * (1 - soft(0.48, 0.648, r));
  const yaw = a.rotation.y,
    forward = -(sin(yaw) * vx + cos(yaw) * vz) / max(0.01, speed),
    side = (cos(yaw) * vx - sin(yaw) * vz) / max(0.01, speed);
  a.visible = true;
  a.position.y = p.y || 0;
  u.shade.visible = air < 0.3;
  u.shade.position.set(0, 0.031, 0.17 * fall);
  u.shade.scale.set(1.18 - 0.33 * air, 1.02 + 2.02 * fall - 0.38 * air, 1);
  b[0].position.set(0.023 * stride * sin(u.walk), hip + (0.189 - hip) * fall, duck * 0.088 * (1 - fall));
  b[1].rotation.set(
    -0.115 - u.impact * 0.59 - 0.17 * duck - 0.104 * run + 0.14 * slider + 0.12 * u.hit + 1.6 * fall,
    0.061 * sin(u.walk) * stride - 0.037 * u.sight + 0.008 * breathing,
    0.068 * side * stride + 0.1 * fall,
  );
  b[2].rotation.set(
    0.119 + 0.14 * duck + u.tilt * 0.76 + 0.29 * fall - 0.16 * reload - 0.046 * u.sight,
    -0.026 - 0.22 * fall,
    0.11 * u.hit,
  );
  b[3].rotation.set(
    0.111 +
      0.17 * duck +
      u.tilt * 0.82 +
      0.006 * breathing +
      0.054 * u.fire -
      0.49 * run +
      0.27 * reload -
      1.18 * fall,
    0.22 * reload + 0.18 * run + 0.043 * run * sin(u.walk),
    -0.52 * reload - 0.24 * fall,
  );
  b[3].position.z = 0.013 + 0.036 * u.fire * gun.recoil;
  b[3].position.x = 0.016 * fall - 0.062 * u.sight;
  b[3].position.y =
    0.438 - 0.037 * fall + 0.082 * u.sight + 0.004 * breathing + 0.023 * run * cos(u.walk * 2);
  b[16].position.set(0.106, -0.043 - 0.199 * pull, -0.393 + 0.06 * pull);
  b[16].rotation.z = 0.18 * pull;
  b[16].scale.y = p.build?.[2] === '2' ? 1.29 : p.build?.[2] === '1' ? 0.82 : 1;
  placeArm(b, true, reach, pull, run, fall);
  placeArm(b, false, reach, pull, run, fall);
  for (let i = 0; i < 2; i++) {
    const j = 4 + 3 * i,
      sgn = i * 2 - 1,
      phase = u.walk + i * PI;
    const push = stride * sin(phase),
      lift = max(0, cos(phase)) * stride;
    const z = forward * push * 0.304 + sgn * 0.108 + 0.048 * duck;
    const h = hip - 0.092 - 0.165 * lift - air * (0.13 + 0.068 * sgn);
    const bend = Math.acos(clamp(Math.hypot(h, z) / 0.848, 0.06, 1));
    const thigh = Math.atan2(z, h) + bend;
    b[j].rotation.set(
      thigh + (1.71 + sgn * 0.099 - thigh) * fall + slider * (sgn > 0 ? 0.25 : -0.23),
      0.06 * sgn,
      0.066 * sgn + 0.32 * push * side + 0.2 * fall * sgn,
    );
    b[j + 1].rotation.x = -2 * bend * (1 - fall) - 0.25 * fall;
    b[j + 2].rotation.set((2 * bend - thigh - 0.48 * lift) * (1 - fall) - 0.34 * fall, -0.12 * sgn, 0);
  }
}
export function installEquipment(World) {
  Object.assign(World.prototype, { setReticle, buildWeapon, updateWeapon, makeActor, updateActor });
}

// The inspection scene uses the same receiver builder, material and decals as the
// view model. It has no game dependency and keeps a single small drawing buffer.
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
        u.glow.value = 0;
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
