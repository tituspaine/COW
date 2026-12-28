import { archReady } from './skyline.mjs';
import { ridge } from './ridge.mjs';
// Static silhouettes and terrain beyond the movement boundary. Coordinates and
// colors are baked once per map. Only the canopy shader reads a wind clock.
import * as T from 'three';
import { MAPS } from './sim.mjs';
const { sin, cos, abs, pow, max, min, PI } = Math;
const V = T.Vector3,
  tau = PI * 2;
const tint = (hex, l = 1) => [
  ((hex >> 16) * l) / 255,
  (((hex >> 8) & 255) * l) / 255,
  ((hex & 255) * l) / 255,
];
function batch(scene, snow) {
  const v = [],
    c = [],
    uv = [],
    index = [];
  function face(a, b, d, e, color, lo = 0, hi = 1) {
    const i = v.length / 3;
    v.push(...a, ...b, ...d);
    if (Array.isArray(color[0])) for (const q of color) c.push(...q);
    else c.push(...color, ...color, ...color);
    index.push(i, i + 1, i + 2);
    if (e) {
      v.push(...e);
      c.push(...color);
      index.push(i, i + 2, i + 3);
    }
    if (e) uv.push(lo, 0, hi, 0, hi, 1, lo, 1);
    else uv.push(0, 0, 1, 0, 0.5, 1);
  }
  function done(texture, rock = false) {
    if (rock) {
      const bytes = new Uint8Array(256 * 256);
      let r = 336;
      for (let i = 0; i < bytes.length; i++) bytes[i] = (r = Math.imul(r, 1664525) + 1013904223) >>> 24;
      texture = new T.DataTexture(bytes, 256, 256, T.RedFormat);
      texture.magFilter = T.LinearFilter;
      texture.minFilter = T.LinearMipmapLinearFilter;
      texture.wrapS = texture.wrapT = T.RepeatWrapping;
      texture.generateMipmaps = true;
      texture.needsUpdate = true;
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(v, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(c, 3));
    if (texture && !rock) g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    const forest = texture && !rock;
    const wind = { value: 0 };
    if (forest) scene.userData.pineWind = wind;
    const m = new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { albedo: { value: texture || null }, wind },
      vertexShader: `attribute vec3 color; varying vec3 t,rp; varying vec2 u; uniform float wind;
    void main(){
      vec3 point=position;
      ${forest ? `
      float gust=sin(wind*1.09-position.x*.109+position.z*.073);
      float sway=gust*.34+.09*sin(wind*2.31+position.z*.17);
      point.xz+=vec2(.92,-.36)*sway*uv.y*clamp(position.y*.06,0.,1.);` : ''}
      rp=point;vec4 p=modelViewMatrix*vec4(point,1.);
      float haze=smoothstep(10.,148.,length(p.xyz));
      ${rock ? 't=color;' : `t=mix(color,vec3(${snow ? '.75,.81,.87' : '.62,.69,.74'}),haze*.67);`}
      u=${rock ? 'vec2(length(position.xz)*.08+position.x*.265+position.z*.183+position.y*.07, position.y*.61-(position.x+position.z)*.14)/256.;' : 'uv;'}gl_Position=projectionMatrix*p;
    }`,
      fragmentShader: `varying vec3 t,rp;varying vec2 u;uniform sampler2D albedo;
      ${rock ? 'float mass(vec2 q){return texture2D(albedo,q*.32).r*.44+texture2D(albedo,q*.83+.31).r*.29+texture2D(albedo,q*2.1+.13).r*.17+texture2D(albedo,q*5.3).r*.10;}' : ''}
      void main(){${
        rock
          ? `
         vec3 n=normalize(t),away=rp-cameraPosition;
         // Rock is laid out along the face, so strata run level around the bowl.
         vec2 q=vec2(abs(atan(rp.z,rp.x))*95.,rp.y+length(rp.xz)*.35)/256.;
         float a=mass(q),e=.0055;
         vec2 grad=vec2(mass(q+vec2(e,0.))-a,mass(q+vec2(0.,e))-a);
         float strata=texture2D(albedo,vec2(q.x*.5+a*.03,q.y*4.2+a*.05)).r;
         float cracks=1.-abs(2.*texture2D(albedo,q*vec2(1.7,.75)+a*.03).r-1.);
         vec3 side=normalize(vec3(n.z,0.,-n.x)+.0001),rise=cross(side,n);if(rise.y<0.)rise=-rise;
         vec3 b=normalize(n-(side*grad.x+rise*grad.y)*5.2);
         vec3 key=vec3(-.5599,.6899,-.4599);
         float sun=max(dot(b,key),0.),up=b.y*.65+n.y*.35;
         float snow=smoothstep(.44,.62,up+(a-.5)*.62-(cracks-.5)*.10+(rp.y-14.)*.005);
         vec3 rock=mix(vec3(.25,.27,.31),vec3(.46,.45,.45),strata*.55+a*.45)*(.62+.45*cracks);
         vec3 lit=mix(rock*(vec3(.62,.72,.88)+sun*vec3(1.05,.92,.74)),vec3(.62,.72,.87)+sun*vec3(.48,.40,.27),snow);
         float haze=smoothstep(14.,165.,length(away));
         gl_FragColor=vec4(mix(lit,vec3(.70,.785,.88),haze*.55),1.);`
          : texture
            ? 'vec4 pine=texture2D(albedo,u);if(pine.a<.37)discard;gl_FragColor=vec4(t*pine.rgb,1.);'
            : 'gl_FragColor=vec4(t,1.);'
      }}`,
    });
    const mesh = new T.Mesh(g, m);
    mesh.name = 'horizon';
    mesh.renderOrder = 2;
    scene.add(mesh);
  }
  return { face, done };
}
function forest(rand) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const stroke = (x, y, a, b, w, col) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(a, b);
    ctx.stroke();
  };
  for (let k = 0; k < 4; k++) {
    const xc = 128 + k * 256,
      lean = (rand() - 0.5) * 16;
    ctx.save();
    ctx.beginPath();
    ctx.rect(k * 256 + 3, 0, 250, 512);
    ctx.clip();
    stroke(xc, 512, xc + lean, 9, 6, '#494439');
    for (let j = 0; j < 76; j++) {
      const t = j / 76,
        y = 443 - t * 427 + rand() * 7,
        x = xc + lean * t;
      const span = (9 + 100 * pow(1 - t, 0.76)) * (0.74 + rand() * 0.34);
      const base = k % 2 ? '#203734' : '#233a40';
      for (const s of [-1, 1]) {
        const reach = s * span * (0.38 + 0.62 * rand()),
          sag = (1 - t) * (14 + rand() * 31) + 6;
        const dark = rand() < 0.4 ? base : '#3c524f';
        stroke(x, y, x + reach, y + sag * 0.65, 3, dark);
        for (let n = 0; n < 11; n++) {
          const f = n * 0.09,
            xx = x + reach * f,
            yy = y + sag * (1.65 * f - f * f);
          const size = (2 + rand() * 13) * (1 - f * 0.18);
          stroke(xx, yy, xx + size * s, yy + size * 0.78, 3 + rand() * 3, dark);
          stroke(xx, yy, xx + size * s, yy - size * 0.9, 2 + rand() * 3, base);
          if (rand() < (k === 0 ? 0.41 : 0.72))
            stroke(
              xx,
              yy - 3,
              xx + size * s,
              yy - size * 0.53 - 4,
              2 + rand() * 4,
              rand() > 0.44 ? '#c2d1d6' : '#819d9e',
            );
        }
      }
    }
    ctx.restore();
  }
  return new T.CanvasTexture(canvas);
}
function alpine(scene, rand) {
  const { face, done } = batch(scene, true);
  const trees = batch(scene, true);
  const radial = (a, r, y) => [r * cos(a), y, r * sin(a)];
  // A compressed 4.3 km elevation survey around a glacial valley.
  // Preserve the two valley gaps, hanging valleys and exposed cliff faces.
  const samples = atob(ridge);
  const rings = [];
  const N = 304;
  for (let k = 0; k < 26; k++) {
    const ring = [], t = k/25;
    for (let j = 0; j < N; j++) {
      const a = j/N*tau;
      const elevation = samples.charCodeAt(k*N+j) * 8 + 1100;
      const y = -2 + Math.max(0,elevation-1235)*.043*Math.min(1,t*4) + 4*t;
      const edge = 44/max(abs(cos(a)),abs(sin(a)));
      ring.push(radial(a, edge + (115-edge)*t, y));
    }
    rings.push(ring);
  }
  // Smooth slopes: the shader splits rock from snow per pixel, so the grid
  // itself never shows.
  const slope = (k, j) => {
    const w = (n) => (n + N) % N,
      a = new V(...rings[max(0, k - 1)][j]),
      b = new V(...rings[min(25, k + 1)][j]),
      l = new V(...rings[k][w(j - 1)]),
      q = new V(...rings[k][w(j + 1)]);
    const n = b.sub(a).cross(q.sub(l)).normalize();
    if (n.y < 0) n.negate();
    return n.toArray();
  };
  const slopes = rings.map((ring, k) => ring.map((_, j) => slope(k, j)));
  for (let k = 1; k < rings.length; k++)
    for (let j = 0; j < N; j++) {
      const n = (j + 1) % N,
        [p, o, sp, so] = [rings[k - 1], rings[k], slopes[k - 1], slopes[k]];
      face(p[j], o[j], o[n], null, [sp[j], so[j], so[n]]);
      face(p[j], o[n], p[n], null, [sp[j], so[n], sp[n]]);
    }
  for (let i = 0; i < 320; i++) {
    const a = (i * tau) / 320,
      dist = 44 / max(abs(cos(a)), abs(sin(a))) + rand() * 22;
    const x = cos(a) * dist,
      z = sin(a) * dist,
      h = 6 + rand() * 10 + sin(a * 9) * 2.6;
    const y = -0.4 + max(0, dist - 56) * 0.29,
      w = h * (0.19 + 0.075 * rand());
    const tile = (i % 4) * 0.25,
      hue = tint(0xe1eef7, 0.72 + 0.38 * rand());
    for (let k = 0; k < 2; k++) {
      const dir = a + 0.93 + k * PI * 0.5,
        dx = w * cos(dir),
        dz = w * sin(dir);
      trees.face(
        [x - dx, y, z - dz],
        [x + dx, y, z + dz],
        [x + dx, y + h, z + dz],
        [x - dx, y + h, z - dz],
        hue,
        tile + 0.002,
        tile + 0.248,
      );
    }
  }
  // Wind-polished weeds and small drifts against windbreaks, below player feet.
  for (const [x, z, w, d] of MAPS.meridian.blocks) {
    for (let j = 0; j < 6; j++) {
      const s = rand() > 0.5 ? 1 : -1;
      const xx = x + (j % 2 ? (w / 2 + 0.19) * s : (rand() - 0.5) * w),
        zz = z + (j % 2 ? (rand() - 0.5) * d : (d / 2 + 0.19) * s);
      const radius = 0.18 + 0.36 * rand(),
        height = 0.037 + rand() * 0.062;
      for (let n = 0; n < 7; n++) {
        const p = (n * tau) / 7,
          q = ((n + 1) * tau) / 7;
        face(
          [xx + radius * cos(p), 0.004, zz + radius * 0.68 * sin(p)],
          [xx + radius * cos(q), 0.004, zz + radius * 0.68 * sin(q)],
          [xx, height, zz],
          null,
          tint(0xd0daee, 0.887 + 0.033 * cos(p) + rand() * 0.09),
        );
      }
      for (let n = 0; n < 15; n++) {
        const bx = xx + rand() * 0.26,
          bz = zz + rand() * 0.29,
          h = height + 0.038 + rand() * 0.267;
        face(
          [bx - 0.016, 0.005, bz - 0.012],
          [bx + 0.017, 0.005, bz + 0.012],
          [bx + (rand() - 0.39) * 0.24, h, bz + rand() * 0.1],
          null,
          tint(rand() > 0.27 ? 0xa39e81 : 0xe0dfcc, 0.62 + rand() * 0.48),
        );
      }
    }
  }
  done(null, true);
  trees.done(forest(rand));
}
export function horizon(scene, name) {
  let s = 6228;
  const rand = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  if (name === 'meridian') alpine(scene, rand);
  else if (name === 'harbor') port(scene, rand);
}
// Portal cranes folded toward the water. Thin webs and cables are full
// sections so they retain a silhouette when viewed through the long lens.
function port(scene, rand) {
  const { face, done } = batch(scene, false);
  const paint = 0xe0a040,
    steel = 0x45555f,
    cable = 0x293441,
    trim = 0xd8d4c8;
  function beam(a, b, w, color, depth = w) {
    const x = new V(...a),
      y = new V(...b),
      along = y.clone().sub(x).normalize();
    const side = new V()
      .crossVectors(along, abs(along.y) > 0.97 ? new V(1, 0, 0) : new V(0, 1, 0))
      .normalize();
    const normal = new V().crossVectors(side, along).normalize();
    const ring = (v) =>
      [-1, 1, 1, -1].map((s, j) =>
        v
          .clone()
          .addScaledVector(side, (w * s) / 2)
          .addScaledVector(normal, (depth * (j < 2 ? -1 : 1)) / 2)
          .toArray(),
      );
    const A = ring(x),
      B = ring(y);
    for (let k = 0; k < 4; k++) {
      const j = (k + 1) % 4;
      face(A[k], A[j], B[j], B[k], tint(color, [0.49, 0.7, 1, 0.84][k]));
    }
    if (w > 0.35) {
      face(...A, tint(color, 0.62));
      face(...B, tint(color, 0.88));
    }
  }
  for (const s of [-1, 1]) {
    for (let k = 0; k < 2; k++) {
      const x = s * (65 + k * 10),
        z = s * (k === 1 ? 26 : -27),
        h = k ? 24 : 20;
      const point = (u, v = 0, w = 0) => [x + w * s, v, z + u * s];
      const bar = (a, b, width, c, d) => beam(point(...a), point(...b), width, c, d);
      for (const i of [-1, 1]) {
        bar([i * 5, 0], [i * 3, h - 4], 1.7, steel, 2.1);
        bar([i * 5, 0], [0, h - 6], 0.53, paint);
        bar([i * 3, h - 4], [0, h], 1.3, paint);
        bar([-3, h, 1.8 * i], [0, h + 9, 1.5 * i], 0.77, paint);
        bar([0, h + 9, 1.5 * i], [6, h, i * 1.8], 0.57, paint);
        bar([0, h + 9, 1.5 * i], [-11, h + 1, i * 1.5], 0.12, cable);
        bar([-10, h + 2, i * 1.5], [-10, h + 6, i * 1.5], 0.11, trim);
      }
      bar([-6, h - 5], [6, h - 5], 5, steel, 2.1);
      bar([-12, h - 1], [8, h - 1], 5.6, paint, 1.95);
      bar([-11, h + 1.3], [-6, h + 1.3], 4.6, trim, 3.6);
      bar([-10, h + 1.5, -2.36], [-6, h + 1.5, -2.36], 0.18, cable, 1.42);
      bar([0, h + 9, -1.7], [0, h + 9, 1.7], 1.15, paint);
      const angle = k ? 0.65 : 0.33;
      const p = (u, v = 0, w = 0) => [
        5 + u * cos(angle) - v * sin(angle),
        h + u * sin(angle) + v * cos(angle),
        w,
      ];
      for (const i of [-1, 1]) {
        bar(p(0, 0, i * 1.1), p(34, 0, i * 1.1), 0.46, paint);
        bar(p(0, 2, i * 1.1), p(34, 2, i * 1.1), 0.31, paint);
        for (let j = 0; j < 14; j++) {
          const t = (34 * j) / 14;
          bar(
            p(t, (j % 2) * 2, i * 1.1),
            p(t + 34 / 14, (1 - (j % 2)) * 2, i * 1.1),
            0.19,
            j > 10 ? trim : paint,
          );
          if (i === 1) bar(p(t, 0, -1.1), p(t, 0, 1.1), 0.16, steel);
        }
        bar([0, h + 9, 1.5 * i], p(17, 2, i), 0.092, cable);
        bar([-9, h + 6, i * 1.5], p(33, 2, i), 0.105, cable);
      }
      const [hook, top] = p(33),
        base = k ? 17 : 12;
      bar(p(33, 0, -1.42), p(33, 0, 1.42), 1.25, steel);
      for (const i of [-1, 1]) bar([hook + i * 0.5, top], [hook + i * 0.53, base + 2.14], 0.088, cable);
      bar([hook - 1, base + 2.15], [hook + 1, base + 2.15], 1.19, paint, 0.75);
      for (const i of [-1, 1]) bar([hook, base + 2.27], [hook + i * 3.65, base], 0.092, cable);
      bar([hook - 4, base], [hook + 4, base], 2.7, steel, 0.5);
      if (k) bar([hook - 4, base - 1.52], [hook + 4, base - 1.52], 2.5, 0x9b4931, 2.66);
    }
    // Oil terminal flues behind the warehouse roofs.
    for (let i = 0; i < 7; i++) {
      const x = s * (89 + rand() * 5),
        z = -48 + i * 14,
        y = 14 + rand() * 17;
      beam([x, 0, z], [x, y, z], 5.7, steel);
      for (let j = 0; j < 5; j++)
        beam([x, y + j * 2.65, z], [x, y + (j + 1) * 2.65, z], 1.88, j % 2 ? 0x995243 : trim);
      beam([x, y + 13.25, z], [x, y + 13.55, z], 2.2, cable);
      beam([x - 5, y - 1, z], [x + 4, y - 1, z], 7.3, steel, 0.64);
    }
    for (const x of archReady() ? [] : [-30, 18]) {
      const y = x < 0 ? 23 : 18,
        z = s * 54;
      for (const k of [-1, 1]) {
        beam([x + k * 4, y - 1, z], [x + k * 9, y - 1, z], 0.46, steel);
        for (let j = 0; j < 9; j++) {
          const a = x + k * (j * 2.5);
          beam([a, y + 1.2, z + 1.15], [a, y + 2.5, z + 1.15], 0.089, trim);
          beam([a, y + 2.5, z + 1.15], [a + k * 2.5, y + 2.5, z + 1.15], 0.088, trim);
        }
      }
      beam([x - 18.4, y + 2.8, z - s * 1.73], [x - 13.6, y + 2.8, z - s * 1.73], 0.12, cable, 1.07);
    }
  }
  done();
}
