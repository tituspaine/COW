import { rooms } from './architecture.mjs';
// Last Crossing. Distances in metres. Structural footprints come from the
// authority. All other geometry is finish work or lies outside the playspace.
import * as T from 'three';

export function terminals() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  const labels = [
    'LAST CROSSING',
    'FERRY   /   03   →',
    'WEST    /    POWER',
    'TICKET HALL',
    '←   GENERATOR',
    '02    /    ARRIVALS',
    '01    /    DEPARTURES',
    'PIER   03',
    'NORTHBANK',
    'CAUTION   //   11 kV',
    'EASTBOUND',
    'MERCURY   •   08',
    'POSTE   /   07',
    'CLOSED',
    'BUS     12    →',
    'CORSA',
  ];
  for (let i = 0; i < 16; i++) {
    g.save();
    g.translate(0, 64 * i);
    g.fillStyle = i === 9 || i === 1 ? '#edb352' : i === 13 ? '#ab4032' : i === 15 ? '#9f3326' : '#0b3439';
    g.fillRect(0, 0, 1024, 64);
    g.strokeStyle = '#d6c9ab';
    g.lineWidth = 2;
    g.strokeRect(4, 4, 1016, 56);
    g.font = 'bold 47px sans-serif';
    g.textAlign = 'center';
    g.fillStyle = i === 9 || i === 1 ? '#272d2b' : '#ffefc7';
    g.scale(1.6, 1);
    g.fillText(labels[i], 320, 49, 610);
    g.restore();
  }
  return new T.CanvasTexture(c);
}

// All these architectural elements share the terrain draw batches.
export function buildQuay({ scene, map, rn, box, wall, face, beam, lights, floor, photo, batches }) {
  const trim = 0x526060,
    iron = 0x28393d,
    warm = 0xf9b968,
    white = 0xcbd0c5,
    red = 0xa14d35,
    teal = 0x255761;
  const gr = 'concrete_wall_007',
    slab = 'concrete_slab_wall_02',
    metal = 'rusty_painted_metal';
  const sign = (x, y, z, dx, dz, w, h, key) => wall(x, z, dx, dz, y, h, w, 'sign', 0xffffff, 1, 1.5, key);
  function front(x, z, dx, dz, y, w, h, tile, light = 1) {
    const a = dx * w * 0.5,
      b = dz * w * 0.5,
      u = (tile % 2) * 0.5 + 0.003,
      v = (tile < 2 ? 0.5 : 0) + 0.003;
    face(
      'quay',
      0xffffff,
      [
        [x - a, y, z - b],
        [x + a, y, z + b],
        [x + a, y + h, z + b],
        [x - a, y + h, z - b],
      ],
      [-dz, 0, dx],
      [u, v, u + 0.494, v, u + 0.494, v + 0.494, u, v + 0.494],
      light,
    );
  }
  function sides(x, z, w, d, cb) {
    for (let [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const xx = x - dz * w * 0.5,
        zz = z + dx * d * 0.5,
        span = dx ? w : d;
      const part = (u, y, q, a, b, c, col, tx = '', k = 4, v = 1) =>
        box(xx + dx * u - dz * q, y, zz + dz * u + dx * q, dx ? a : c, b, dx ? c : a, col, tx, k, v);
      const f = (u, y, q, a, b, i, l) =>
        front(xx + dx * u - dz * q, zz + dz * u + dx * q, dx, dz, y, a, b, i, l);
      const label = (u, y, q, a, b, i) =>
        sign(xx + dx * u - dz * q, y, zz + dz * u + dx * q, dx, dz, a, b, i);
      cb(part, f, label, span, dx, dz);
    }
  }
  function shop(x, z, w, d, h, k, near) {
    const base = 3.5;
    box(x, 0, z, w, h, d, 0x7d7b6b);
    sides(x, z, w, d, (p, f, label, width, dx, dz) => {
      if (!near && ((Math.abs(z) > 42 && Math.sign(z) === dx) || (Math.abs(x) > 42 && Math.sign(x) === -dz)))
        return;
      const n = Math.max(1, Math.round(width / 4.3));
      for (let j = 0; j < n; j++) {
        const start = ((j + 0.5) * width) / n - width / 2;
        f(start, 0, 0.018, width / n, base, (j + k) % 3 === 1 ? 3 : 2, 1.21);
        if ((j + k) % 3 !== 1) {
          p(start, 3.05, 0.29, width / n - 0.14, 0.13, 0.66, (k + j) % 2 ? red : teal);
          p(start, 2.91, 0.59, width / n - 0.1, 0.17, 0.05, (k + j) % 2 ? red : teal);
          p(start, 2.93, 0.61, width / n - 0.08, 0.02, 0.08, white);
        } else if (near) {
          p(start, 0.01, 0.05, (width / n) * 0.78, 2.67, 0.06, 0xb9beba, 'painted_metal_shutter', 3, 1.16);
          label(start, 2.72, 0.09, (width / n) * 0.8, 0.44, k % 2 ? 8 : 15);
        }
      }
      const floors = Math.max(1, Math.round((h - base) / 9));
      for (let i = 0; i < floors; i++)
        f(0, base + (i * (h - base)) / floors, 0.022, width, (h - base) / floors, k % 2, 1.17);
      if (near) {
        p(width / 2 - 0.18, 0.02, 0.105, 0.105, h, 0.1, 0x584936);
        for (let j = 0.53; j < h; j += 2.68) p(width / 2 - 0.18, j, 0.11, 0.149, 0.06, 0.14, white);
        p(0, 0, 0.025, width, 0.18, 0.09, trim);
        p(0, 3.45, 0.08, width, 0.19, 0.25, 0x897c64);
        for (let j = 1; j < n; j++) p((j * width) / n - width / 2, 0, 0.04, 0.12, 3.43, 0.12, iron);
        if (k % 2)
          for (let j = 0; j < 3; j++) {
            const yy = base + 0.12 + (j * (h - base)) / 3;
            p(0, yy, 0.15, width * 0.69, 0.1, 0.48, trim);
            p(0, yy + 0.73, 0.38, width * 0.69, 0.045, 0.043, iron);
            for (let i = -4; i <= 4; i++) p(i * width * 0.085, yy, 0.38, 0.026, 0.73, 0.026, iron);
          }
      }
    });
    box(x, h, z, w + 0.33, 0.24, d + 0.33, trim);
    box(x, h + 0.23, z, w + 0.53, 0.08, d + 0.53, iron);
    box(x + 0.23 * w, h + 0.3, z, 1.3, 1 + rn() * 1.9, 1.03, 0x978872, slab, 2);
    box(x - w * 0.24, h, z, 0.09, 3.2, 0.09, iron);
    box(x - w * 0.24, h + 2.75, z, 1.42, 0.06, 0.048, trim);
  }
  // Built-up riverfront beyond the pedestrian seawall. Offset heights and
  // setback leave the water open to the east.
  for (let j = -5; j <= 5; j++) shop(-47.1 - rn() * 1.6, j * 9.8, 10.5, 9.7, 10 + rn() * 13, j + 5, false);
  for (const s of [-1, 1]) {
    for (let j = -4; j <= 3; j++)
      shop(j * 10, s * (47 + rn() * 2), 9.98, 10, 9 + rn() * 11, j + 4 + (s + 1) / 2, false);
    for (let i = 0; i < 4; i++) {
      const x = -32 + i * 20;
      box(x, 0, s * 41.25, 0.17, 7, 0.17, iron);
      for (let j = 0; j < 9; j++) {
        const y = (t) => 6.8 - 1.35 * Math.sin((Math.PI * t) / 9);
        beam([x + j * 2.22, y(j), s * 41.25], [x + (j + 1) * 2.22, y(j + 1), s * 41.25], 0.035, iron);
      }
    }
  }
  // Covered ferry concourse with arched clerestories and an open grab rail.
  for (const [x, z, w, d, h, kind] of map.blocks) {
    if (kind === 'shutter') continue;
    const side = Math.sign(z) || 1;
    if (kind === 'warehouse') {
      continue;
    } else if (kind === 'wall' && Math.abs(z) < 10) {
      box(x, 0, z, w, h, d, 0x8c8578, slab, 3, 1.4);
      sides(x, z, w, d, (p, f, label, len) => {
        if (len < 2) return;
        f(0, 0, 0.02, len, 4.4, 3, 1.35);
        p(0, 0.02, 0.06, len, 0.51, 0.13, 0x526467, gr, 3, 1.5);
        p(0, 3.78, 0.06, len, 0.17, 0.15, teal);
        for (let j = -1; j < 2; j++) {
          let u = j * len * 0.289;
          p(u, 1.02, 0.049, len * 0.267, 2.4, 0.065, iron);
          p(u, 1.14, 0.09, len * 0.242, 2.16, 0.029, j === 1 ? 0xcc944c : 0x365362, 'glass', 3.7);
          p(u, 1.06, 0.12, 0.055, 2.4, 0.06, iron);
          p(u, 2.69, 0.12, len * 0.267, 0.07, 0.06, iron);
          p(u, 1.01, 0.1, len * 0.27, 0.11, 0.24, trim);
        }
        for (let u of [-1, 1]) p(u * (len / 2 - 0.18), 0, 0.05, 0.32, 4.55, 0.23, 0xdbceb6, gr, 3, 1.6);
      });
    } else if (kind === 'container') {
      // Stranded trolley buses take the place of freight boxes.
      const col = x * z < 0 ? 0xae5338 : 0x30636b;
      box(x, 0.08, z, w, h - 0.22, d, col);
      box(x, h - 0.155, z, w + 0.055, 0.2, d + 0.055, white);
      box(x, h + 0.04, z, w * 0.64, 0.24, d * 0.46, trim);
      sides(x, z, w, d, (p, f, label, len, dx, dz) => {
        const vertex = (u, y, q) => [
          x + dx * u - dz * ((dz ? w : d) * 0.5 + q),
          y,
          z + dz * u + dx * ((dz ? w : d) * 0.5 + q),
        ];
        p(0, 0.78, 0.04, len, 0.15, 0.09, 0xe2b466);
        p(0, 0.05, 0.04, len, 0.26, 0.09, iron);
        const n = len > 4 ? 5 : 2;
        for (let j = 0; j < n; j++) {
          const u = ((j + 0.5) / n - 0.5) * len;
          p(u, 1.23, 0.03, len / n - 0.07, 1.31, 0.06, iron);
          p(u, 1.32, 0.067, len / n - 0.18, 1.1, 0.025, j === 2 ? 0x805d40 : 0x263744, 'glass', 2.3);
          p(u, 2.12, 0.082, len / n - 0.18, 0.039, 0.025, 0x798888);
          p(u, 2.43, 0.082, len / n - 0.185, 0.018, 0.028, 0xbdc1a5);
        }
        if (len < 4) {
          label(0, 2.51, 0.064, 2.32, 0.27, 14);
          for (let i = 0; i < 5; i++) p(0, 0.41 + i * 0.063, 0.099, 1.21, 0.042, 0.05, iron);
          p(0, 0.27, 0.12, 0.52, 0.13, 0.02, white);
          for (const a of [-1, 1]) {
            p(a * 0.96, 0.48, 0.081, 0.44, 0.18, 0.093, 0xffd69a, '', 1, 1.75);
            beam(vertex(a * 0.43, 1.32, 0.108), vertex(a * 1.04, 1.92, 0.115), 0.033, iron);
            beam(vertex(a * 0.74, 1.51, 0.12), vertex(a * 1.21, 2.11, 0.121), 0.034, iron);
            p(a * (len * 0.5 + 0.1), 1.79, 0.085, 0.15, 0.42, 0.129, iron);
            p(a * (len * 0.5 + 0.05), 2.16, 0.11, 0.38, 0.032, 0.04, iron);
            p(a * 0.74, 0.51, 0.09, 0.033, 0.12, 0.132, iron);
            p(a * (len * 0.5 - 0.12), 0.51, 0.09, 0.14, 0.12, 0.132, red);
          }
        } else {
          for (const a of [-1, 1]) {
            const u = len * 0.31 * a;
            // Concentric tire, steel rim and hub with a real curved silhouette.
            const rim = (r, q, j) =>
              vertex(u + r * Math.cos((j * Math.PI) / 9), 0.515 + r * Math.sin((j * Math.PI) / 9), q);
            for (const [r1, q1, r2, q2, color] of [
              [0.57, 0.048, 0.52, 0.16, 0x151719],
              [0.52, 0.16, 0.44, 0.195, 0x22252a],
              [0.44, 0.195, 0.303, 0.19, 0x10141a],
              [0.303, 0.19, 0.268, 0.203, 0x948f83],
              [0.268, 0.203, 0.155, 0.166, 0x4a5051],
              [0.155, 0.166, 0, 0.21, 0x878787],
            ]) {
              for (let j = 0; j < 18; j++) {
                face(
                  '',
                  color,
                  [rim(r1, q1, j), rim(r1, q1, j + 1), rim(r2, q2, j + 1), rim(r2, q2, j)],
                  [-dz, 0, dx],
                  [0, 0, 1, 0, 1, 1, 0, 1],
                  0.94 + 0.18 * Math.sin(j * 0.35),
                );
              }
            }
            for (let j = 0; j < 6; j++)
              p(
                u + 0.202 * Math.cos(j * 1.047),
                0.493 + 0.202 * Math.sin(j * 1.047),
                0.197,
                0.058,
                0.057,
                0.035,
                iron,
              );
          }
          for (let a of [-1, 1]) {
            p(a * 0.38, 0.24, 0.105, 0.724, 2.27, 0.058, iron);
            p(a * 0.38, 0.412, 0.152, 0.6, 1.96, 0.051, 0x2c3537, 'glass', 2.35);
            p(a * 0.69, 0.37, 0.18, 0.045, 2.03, 0.04, white);
          }
          for (let i = 0; i < 5; i++) p(-len * 0.428, 0.37 + i * 0.059, 0.099, 0.65, 0.034, 0.05, iron);
          p(0, 0.24, 0.09, 0.04, 2.28, 0.055, white);
          label(len * 0.24, 0.91, 0.092, len * 0.23, 0.28, 8);
        }
      });
    } else if (kind === 'barrier') {
      // Capped planters with weathered stonework.
      box(x, 0, z, w, h, d, 0xd3c7b8, slab, 2.8, 1.43);
      box(x, h - 0.15, z, w + 0.09, 0.13, d + 0.09, 0x978f7d);
      box(x, h - 0.01, z, w - 0.19, 0.02, d - 0.19, 0x3f3e30);
      for (let j = 0; j < 38; j++) {
        const u = x + (rn() - 0.5) * (w - 0.4),
          v = z + (rn() - 0.5) * (d - 0.36);
        beam(
          [u, h, v],
          [u + 0.23 * rn() - 0.12, h + 0.1 + rn() * 0.21, v + 0.23 * rn() - 0.12],
          0.056,
          rn() < 0.55 ? 0x526440 : 0x74814e,
        );
      }
    } else {
      box(x, 0, z, w, h, d, 0x86948d, metal, 2, 2.1);
      sides(x, z, w, d, (p, f, label, len) => {
        p(0, 0, 0.055, len, 0.17, 0.15, iron);
        p(0, h - 0.18, 0.05, len, 0.16, 0.14, trim);
        for (let s of [-1, 1]) {
          p(s * 0.41 * len, 0, 0.08, 0.086, h, 0.125, trim);
          p(s * 0.22 * len, 0.45, 0.05, len * 0.33, 1, 0.08, 0x536368, 'painted_metal_shutter', 2, 2.4);
        }
        label(0, 1.58, 0.09, Math.min(1.96, len - 0.12), 0.33, 9);
      });
    }
  }
  box(0, 4.38, 0, 21.4, 0.24, 19.8, iron);
  box(0, 4.6, 0, 21.7, 0.12, 20.03, 0x778489);
  for (let s of [-1, 1]) {
    box(0, 3.5, s * 9, 6.2, 0.92, 0.55, teal);
    box(0, 3.49, s * 9.61, 7, 0.1, 2.2, iron);
    sign(0, 3.62, s * 9.32, s, 0, 5.7, 0.67, 3);
    box(0, 3.52, s * 10.67, 6.98, 0.074, 0.07, warm, '', 1, 2.25);
    box(s * 10, 3.5, 0, 0.57, 1, 5.1, teal);
    sign(s * 10.31, 3.6, 0, 0, -s, 4.85, 0.59, s === 1 ? 7 : 2);
    for (let j = -4; j <= 4; j++) {
      let x = j * 2.19;
      box(x, 4.71, s * 8.25, 2.14, 1.75, 0.17, iron);
      box(x, 4.78, s * 8.32, 2, 1.54, 0.18, j % 3 === 0 ? 0xe1ac6e : 0x739496, 'glass', 4);
      box(x, 5.01, s * 8.44, 0.038, 1.42, 0.041, iron);
      beam([x, 6.42, s * 8.63], [x, 8.68, 0], 0.14, trim);
    }
    // Corrugated gable pitches, with a truss visible under the canopy.
    const v = [
      [-10.9, 6.42, s * 8.67],
      [10.9, 6.42, s * 8.67],
      [10.9, 8.68, 0],
      [-10.9, 8.68, 0],
    ];
    face(metal, 0x89988e, s > 0 ? v : v.reverse(), [0, 1, 0], [0, 0, 5, 0, 5, 2, 0, 2], 1.58);
    for (let j of [-1, 1]) {
      box(10 * j, 4.68, 4.15 * s, 0.18, 1.78, 8.31, 0x526871);
      beam([10 * j, 6.42, s * 8.63], [10 * j, 8.68, 0], 0.2, iron);
    }
    for (let x of [-6, -3, 0, 3, 6]) {
      box(x, 4.11, 4 * s, 0.069, 0.25, 0.06, iron);
      box(x, 4.06, 4 * s, 1.96, 0.1, 0.33, 0xffce89, '', 1, 2);
      lights.push(x, 4.03, 4 * s);
    }
  }
  for (let i = -2; i < 3; i++) box(0, 4.17, i * 3.92, 19.96, 0.19, 0.13, trim);
  // Power switchboard, wayfinding, island lights and a wall-mounted clock.
  box(-40.9, 0, 0, 0.35, 4.05, 8, teal);
  sign(-40.69, 2.41, 0, 0, -1, 7.5, 1.04, 2);
  for (let i = -2; i <= 2; i++) {
    box(-40.63, 0.03, i * 1.47, 0.15, 2, 1.38, white, 'painted_metal_shutter', 2, 1.26);
    box(-40.52, 1.51, i * 1.47, 0.07, 0.12, 0.48, warm, '', 1, 2.35);
  }
  for (let k = -6; k <= 6; k++) {
    const z = k * 6.66;
    box(41.1, -0.1, z, 0.26, 1.27, 0.26, iron);
    if (k < 6) {
      for (const y of [0.42, 0.91]) box(41.1, y, z + 3.33, 0.058, 0.058, 6.66, trim);
      if (k % 3 === 0) {
        box(41.05, 0, z, 0.14, 5.73, 0.14, iron);
        box(40.41, 5.6, z, 1.46, 0.09, 0.12, iron);
        box(39.74, 5.45, z, 0.61, 0.15, 0.61, 0xffbd56, '', 1, 2);
        lights.push(39.74, 5.37, z);
      }
    }
  }
  for (let i = 0; i < 350; i++) {
    let x = rn() * 79 - 40,
      z = rn() * 79 - 40;
    if (rn() > 0.45) {
      const piece = map.blocks[Math.floor(rn() * map.blocks.length)];
      x = piece[0] + (rn() - 0.5) * (piece[2] + 1.5);
      z = piece[1] + (piece[3] / 2 + rn()) * (rn() < 0.5 ? -1 : 1);
    }
    let q = 0.035 + rn() * 0.105;
    face(
      '',
      rn() < 0.6 ? 0x483833 : 0xc9b89b,
      [
        [x, 0.014, z],
        [x + q, 0.022, z + q * 0.36],
        [x + q * 1.34, 0.012, z - q * 0.51],
        [x + q * 0.42, 0.036, z - q],
      ],
      [0, 1, 0],
      [0, 0, 1, 0, 1, 1, 0, 1],
    );
  }
  setupWater(scene, photo);
  floor.userData.interior = rooms({ scene, photo, box, beam, lights, sign });
  return setupMotion(scene, floor, photo, box, beam, sign, batches);
}

function setupWater(scene, photo) {
  const material = new T.ShaderMaterial({
    uniforms: { clock: { value: 0 }, grain: { value: photo('concrete_wall_007') } },
    vertexShader: `varying vec3 pos;void main(){pos=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);}`,
    fragmentShader: `uniform sampler2D grain;uniform float clock;varying vec3 pos;
 void main(){vec2 uv=pos.xz;float a=texture2D(grain,uv*vec2(.07,.24)+vec2(.013,-.079)*clock).r;
 float b=texture2D(grain,uv.yx*vec2(.12,.15)+vec2(.024,.018)*clock).r;
 vec3 ray=normalize(pos-cameraPosition);float glint=pow(abs(ray.x),17.);
 float v=(a-.46)*1.2+(b-.46)*.5;
 vec3 c=mix(vec3(.044,.148,.181),vec3(.396,.533,.596),clamp(v+.68+ray.y,0.,1.));
 c+=glint*vec3(1.,.67,.33)*smoothstep(.21,.49,v);
 c+=vec3(.27,.35,.36)*smoothstep(.15,.48,v)*max(0.,1.-abs(41.5-uv.x)*.3);
 gl_FragColor=vec4(c,1.);
 }`,
  });
  const surf = new T.Mesh(new T.PlaneGeometry(125, 222).rotateX(-Math.PI / 2), material);
  surf.position.set(103.58, -0.64, 0);
  scene.add(surf);
  scene.userData.sea = surf;
}
function setupMotion(scene, floor, photo, box, beam, sign, batches) {
  // Build the ferry in its own coordinate system. Quay, vessel, and doors
  // use separate transform groups so the static world never needs rebuilding.
  const city = new Map(batches);
  batches.clear();
  const boat = new T.Group();
  scene.add(boat);
  const hull = 0x1a303b,
    trim = 0x526674,
    ivory = 0xe6e3cf,
    red = 0xad3c22;
  box(0, -2, 0, 13, 2.83, 36, hull);
  box(0, 0.65, 0, 13.12, 0.31, 36.1, red);
  box(0, 0.96, 0, 13.21, 0.2, 36.21, ivory);
  for (let i = 0; i < 7; i++)
    box(0, -1.7 + i * 0.38, 18.08 + i * 0.39, 12.74 - i * 0.49, 0.43, 0.46, i === 6 ? red : hull);
  for (let lv = 0; lv < 2; lv++) {
    const y = 1.15 + lv * 3.03;
    box(0, y, 0, 11.37, 3.06, 30, ivory);
    for (let s of [-1, 1]) {
      box(s * 5.71, y + 0.82, 0, 0.07, 1.56, 29.85, hull);
      for (let i = -8; i <= 8; i++) {
        box(s * 5.78, y + 0.96, i * 1.69, 0.05, 1.25, 1.43, rnLight(i, lv), 'glass', 2.9);
        box(s * 6.43, y, i * 1.92, 0.067, 0.98, 0.064, trim);
        if (!(i % 2)) box(s * 6.47, y, 1.93 * i, 0.14, 3, 0.17, ivory);
      }
      for (let h of [0.47, 0.97]) box(s * 6.43, y + h, 0, 0.075, 0.066, 32, ivory);
      box(0, y + 0.86, s * 15.04, 10.8, 1.38, 0.15, trim);
      for (let i = -3; i <= 3; i++) box(i * 1.5, y + 0.9, s * 15.13, 0.09, 1.31, 0.09, ivory);
    }
    box(0, y + 2.87, 0, 13.39, 0.31, 32, ivory);
  }
  box(0, 7.3, 10, 11.88, 2.28, 6.4, ivory);
  box(0, 8.04, 10, 12, 1.34, 6.56, hull);
  box(0, 9.5, 10, 12.8, 0.24, 6.93, ivory);
  for (let s of [-1, 1]) {
    for (let i = 0; i < 5; i++) box(6 * s, 8.1, 7.12 + i * 1.38, 0.076, 1.24, 0.081, ivory);
    box(s * 6.53, 0.14, 0, 0.09, 0.17, 32, trim);
    for (let j = -5; j <= 5; j++) box(s * 6.62, -0.32, j * 3, 0.23, 1.24, 0.44, 0x171e23);
    sign(s * 6.72, 0.06, 10, 0, -s, 7.2, 0.88, 11);
  }
  for (let h of [8.05, 8.89, 9.72, 10.55]) box(0, h, -7, 3.5, 0.87, 4.1, h === 10.55 ? hull : red);
  for (let j = -3; j <= 3; j++) box(j * 1.34, 7.28, 0, 1.08, 0.51, 5.09, whiteOf(j));
  box(0, 9.67, 9, 0.16, 6, 0.16, trim);
  box(0, 13.85, 9, 4.6, 0.15, 0.18, ivory);
  box(0, 15.66, 9, 0.3, 0.35, 0.3, 0xff5938, '', 1, 2);
  beam([0, 15.6, 9], [0, 10, -6], 0.06, trim);
  for (const [tex, batch] of batches) city.set('boat' + tex, batch);
  batches.clear();
  for (const [key, batch] of city) batches.set(key, batch);
  const gates = [];
  for (const side of [-1, 1]) {
    const group = new T.Group();
    scene.add(group);
    group.position.set(10 * side, 0, 0);
    const mat = new T.ShaderMaterial({
      uniforms: { albedo: { value: photo('painted_metal_shutter') }, health: { value: 1 } },
      vertexShader: `varying vec2 st;void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform float health;uniform sampler2D albedo;varying vec2 st;void main(){
     vec2 uv=vec2(st.x,st.y);vec3 c=texture2D(albedo,uv).rgb*vec3(.89,1.03,1.13);
     c*=.8+.24*smoothstep(.0,.13,fract(uv.y*29.));
     if(abs(uv.y-.48)<.045)c=mix(c,mix(vec3(.12),vec3(.99,.61,.16),step(.5,fract(uv.x*13.-uv.y*6.))),.83);
     float scorch=texture2D(albedo,uv.yx*2.).r*.3+length((uv-.5)*vec2(1.4,1.));
     c*=1.-.84*(1.-smoothstep(.0,.18,scorch-(1.-health)*.53));gl_FragColor=vec4(c,1.);
   }`,
    });
    const panel = new T.Mesh(new T.BoxGeometry(0.45, 3.5, 5), mat);
    panel.position.y = 1.75;
    group.add(panel);
    gates.push({ group, mat, opening: 0, initialized: false });
  }
  const lamps = new T.Group();
  scene.add(lamps);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d'),
    glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  glow.addColorStop(0, '#ffffec');
  glow.addColorStop(0.1, '#ffe69cbf');
  glow.addColorStop(0.4, '#ffbc5e4e');
  glow.addColorStop(1, '#ff843800');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);
  const mat = new T.SpriteMaterial({
    map: new T.CanvasTexture(canvas),
    depthWrite: false,
    blending: T.AdditiveBlending,
    transparent: true,
  });
  mat.userData.disposableTexture = true;
  for (let s of [-1, 1]) {
    const sprite = new T.Sprite(mat);
    sprite.position.set(0, 3.59, s * 10.74);
    sprite.scale.set(4.2, 2.2, 1);
    lamps.add(sprite);
  }
  let elapsed = 0,
    lastPhase = 0;
  const sea = scene.userData.sea;
  return {
    boat,
    sync(zone) {
      if (!zone?.shutters) return;
      lastPhase = zone.phase;
      elapsed = zone.phase * 100 + 100 - zone.remaining;
      for (let i = 0; i < 2; i++) {
        const gate = gates[i];
        const wasShut = gate.mat.uniforms.health.value > 0;
        gate.mat.uniforms.health.value = zone.shutters[i] / 145;
        if (zone.shutters[i] > 0) {
          gate.group.visible = true;
          gate.group.scale.y = 1;
          gate.group.position.y = 0;
          gate.opening = 0;
        } else if (gate.initialized && wasShut) gate.opening = 0.235;
        else if (!gate.opening) gate.group.visible = false;
        gate.initialized = true;
      }
    },
    frame(t, dt, reduced) {
      for (const g of gates)
        if (g.opening > 0) {
          g.opening = reduced ? 0 : Math.max(0, g.opening - dt);
          const h = (g.opening / 0.235) ** 2;
          g.group.position.y = 3.5 * (1 - h);
          g.group.scale.y = h;
          g.group.visible = h > 0.002;
        }
      const p = T.MathUtils.smoothstep(elapsed, 79, 207);
      boat.position.set(78 - p * 27, Math.sin(t * 1.2) * 0.095, -79 + p * 79);
      boat.rotation.y = -0.37 * (1 - p);
      boat.rotation.z = 0.012 * Math.sin(t * 0.93);
      sea.material.uniforms.clock.value = t % 3600;
      lamps.visible = lastPhase > 0 || (!reduced && elapsed % 9 < 0.75);
      mat.opacity = 0.67 + Math.sin(t * 3.4) * 0.08;
    },
  };
}
function rnLight(i, lv) {
  return (7 * i + lv) % 3 === 0 ? 0x52737c : 0xffb55f;
}
function whiteOf(j) {
  return j % 2 === 0 ? 0x8c9ca0 : 0x596567;
}
