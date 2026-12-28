// These silhouettes are attached to inaccessible roofs. Street-level details
// hug existing walls and ledges. The same terrain batches own UVs, shadow
// capture, frustum culling and disposal without any per-frame scene traversal.
import { IcosahedronGeometry, Vector3 } from 'three';

const iron = 0x29353c,
  zinc = 0x8b9da1,
  amber = 0xf0b14e,
  red = 0xc84d27,
  cream = 0xf1e6c8;
const uv = [0, 0, 1, 0, 1, 1, 0, 1];
const tau = Math.PI * 2,
  { sin, cos } = Math;

export function landmarks(name, map, { box, face, wall, beam, lights }) {
  // Rotate a radial profile around either a vertical axis or the normal of a facade.
  function lathe(place, profile, count = 16) {
    for (let j = 0; j < count; j++) {
      const a = (tau * j) / count,
        b = (tau * (j + 1)) / count;
      const point = ([r, h], p) => place(r * cos(p), r * sin(p), h);
      for (let i = 1; i < profile.length; i++) {
        const lo = profile[i - 1],
          hi = profile[i];
        const ps = [point(lo, a), point(lo, b), point(hi, b), point(hi, a)];
        const n = new Vector3().fromArray(ps[2]).sub(new Vector3().fromArray(ps[0]));
        const u = new Vector3().fromArray(ps[3]).sub(new Vector3().fromArray(ps[1]));
        n.cross(u).normalize();
        const col = hi[2];
        face('', typeof col === 'function' ? col(j) : col, ps, n.toArray(), uv, hi[3] || 1);
      }
    }
  }
  const vertical = (x, y, z) => (u, v, d) => [x + u, y + d, z - v];
  const front = (x, y, z, nx, nz) => (u, v, d) => [x + nz * u + nx * d, y + v, z - nx * u + nz * d];

  function flask(x, y, z) {
    lathe(
      vertical(x, y, z),
      [
        [0.053, 0],
        [0.055, 0.043, iron],
        [0.055, 0.24, 0x476861],
        [0.051, 0.26, zinc],
        [0.041, 0.263, iron],
        [0.041, 0.305, iron],
        [0, 0.305, zinc],
      ],
      9,
    );
    lathe(
      vertical(x + 0.136, y, z - 0.027),
      [
        [0.035, 0],
        [0.045, 0.108, cream],
        [0.046, 0.119, iron],
        [0, 0.119, iron],
      ],
      8,
    );
  }

  if (name === 'crossing') {
    // Punched copper lantern, four glazed dials and a tapering roof.
    const copper = 0x426d69,
      stone = 0xdbc99e;
    box(0, 7.73, 0, 4.6, 4.77, 4.6, stone, 'concrete_slab_wall_02', 4, 1.39);
    for (const [h, w, c] of [
      [8.85, 4.84, copper],
      [9.27, 4.72, iron],
      [12.42, 4.96, iron],
      [12.64, 5.15, copper],
      [13.99, 4.94, copper],
    ])
      box(0, h, 0, w, 0.2, w, c);
    box(0, 12.83, 0, 4.37, 1.21, 4.37, iron);
    for (const [x, z] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const p = front(0, 10.92, 0, x, z);
      lathe(
        p,
        [
          [1.43, 2.28],
          [1.43, 2.46, iron],
          [1.4, 2.53, copper],
          [1.3, 2.54, amber],
          [1.27, 2.5, iron],
          [0, 2.5, 0xffdaa2, 1.32],
        ],
        32,
      );
      for (let i = 0; i < 12; i++) {
        const at = (r) => p(r * sin((i * tau) / 12), r * cos((i * tau) / 12), 2.54);
        beam(at(i % 3 === 0 ? 0.9 : 1.025), at(1.184), i % 3 === 0 ? 0.117 : 0.064, iron);
      }
      beam(p(0, 0, 2.57), p(-0.69, 0.4, 2.57), 0.146, iron);
      beam(p(0, 0, 2.58), p(0.9, 0.52, 2.58), 0.096, iron);
      for (let i = -3; i <= 3; i++) {
        const [a, , b] = p(i * 0.606, 0, 2.196);
        box(a, 12.93, b, x ? 0.06 : 0.45, 0.95, z ? 0.06 : 0.45, i === 2 ? 0x876749 : 0xfcbe69, '', 1, 1.31);
      }
      for (const u of [-2.12, 2.12]) {
        const [a, , b] = p(u, 0, 2.33);
        box(a, 8.96, b, 0.28, 3.42, 0.28, 0xf0dfbc);
        beam(p(u, 1.96, 2.21), p(u, 3.13, 2.21), 0.232, stone);
      }
    }
    lathe(
      vertical(0, 14.15, 0),
      [
        [2.48, 0],
        [1.64, 0.69, copper],
        [1.41, 1.36, 0x4e827b],
        [0.29, 3.24, copper],
        [0.21, 3.4, iron],
        [0.27, 3.56, amber],
        [0.04, 3.7, amber],
        [0.03, 4.68, iron],
      ],
      12,
    );
    // Reflective bands on rescue rings facing the station exits.
    for (const s of [-1, 1]) {
      for (const x of [-3.82, 3.82]) {
        const ring = front(x, 1.37, 9.419 * s, 0, s);
        box(x, 1, 9.37 * s, 0.7, 0.745, 0.09, iron);
        const stripe = (j) => (j % 6 < 2 ? cream : 0xf05420);
        lathe(
          ring,
          [
            [0.3, 0],
            [0.365, 0.044, stripe],
            [0.366, 0.099, stripe],
            [0.313, 0.145, stripe],
            [0.245, 0.145, stripe],
            [0.217, 0.088, stripe],
            [0.245, 0, stripe],
          ],
          24,
        );
      }
      flask(1.26, 1.16, s * 23 + 0.911);
    }
  } else if (name === 'meridian') {
    // Triangulated fabric panels meet along recessed dark seams.
    const globe = new IcosahedronGeometry(1, 2);
    const vertices = globe.attributes.position;
    for (const s of [-1, 1]) {
      const x = s * 17,
        z = s * 17;
      lathe(
        vertical(x, 5.73, z),
        [
          [3.14, 0],
          [3.14, 1.73, 0x647580],
          [3.3, 1.79, red],
          [3.3, 2.04, red],
          [3.25, 2.16, cream],
          [2.76, 2.35, zinc],
        ],
        20,
      );
      const center = new Vector3(x, 10.17, z);
      for (let j = 0; j < vertices.count; j += 3) {
        const pts = [0, 1, 2].map((k) =>
          new Vector3().fromBufferAttribute(vertices, j + k).multiplyScalar(3.72),
        );
        const n = pts.reduce((p, v) => p.add(v), new Vector3()).multiplyScalar(1 / 3);
        if (n.y < -2.53) continue;
        const normal = n.clone().normalize().toArray();
        for (const inset of [false, true]) {
          const v = pts.map((p) =>
            p
              .clone()
              .lerp(n, inset ? 0.029 : 0)
              .addScaledVector(n, inset ? 0.006 : 0)
              .add(center)
              .toArray(),
          );
          face('', inset ? (j % 7 === 0 ? 0xc1cbd0 : 0xe8f1f4) : 0x515d62, [...v, v[2]], normal, uv);
        }
      }
      // Survey skis and poles beside the heated loading door.
      for (const [a, b, w, d, , type] of map.blocks) {
        if (type !== 'warehouse' || Math.sign(b) !== s) continue;
        const p = front(a, 0, b - s * d * 0.5, 0, -s);
        const u = w * 0.5 - 0.93;
        for (const k of [-1, 1]) {
          const v = u + 0.102 * k;
          const path = (h, q) => p(v - h * 0.153, h, q);
          beam(path(0.03, 0.243), path(1.71, 0.123), 0.168, k < 0 ? red : 0x326476);
          beam(path(1.71, 0.123), path(1.84, 0.182), 0.139, amber);
          for (const h of [0.57, 0.86]) beam(path(h, 0.23), path(h + 0.12, 0.224), 0.13, iron);
          beam(p(u - 0.35 + 0.076 * k, 0.03, 0.23), p(u - 0.5 + 0.076 * k, 1.37, 0.125), 0.037, iron);
        }
      }
      flask(s * 7.5, 2.4, -s * 6 - 0.48);
    }
    globe.dispose();
  } else {
    // Overhead transfer lines between opposite freight sheds, with service
    // walks on both sides, open Warren trusses and flanged couplings.
    for (const s of [-1, 1]) {
      const x = -2 * s,
        z = 15 * s;
      box(x, 5.45, z, 38, 0.26, 2.16, iron);
      for (const side of [-1, 1]) {
        const edge = z + side * 1.04;
        box(x, 6.96, edge, 38, 0.145, 0.128, 0xb17a39);
        box(x, 7.52, edge, 38, 0.062, 0.066, zinc);
        for (let j = -18; j < 18; j += 2) {
          beam([x + j, 5.64, edge], [x + j + 2, 7.02, edge], 0.167, amber);
          box(x + j, 5.69, edge, 0.097, 1.85, 0.097, iron);
        }
        const line = (u, v, d) => [x + d, 6.25 + u, z + side * 0.48 + v];
        lathe(
          line,
          [
            [0.44, -18],
            [0.44, 18, side === 1 ? 0x56848a : 0x99aaa7],
          ],
          12,
        );
        for (const i of [-18, -12, -6, 0, 6, 12, 18]) {
          lathe(
            line,
            [
              [0.44, i - 0.13],
              [0.526, i - 0.11, iron],
              [0.526, i + 0.11, 0x58666a],
              [0.44, i + 0.13, iron],
            ],
            12,
          );
        }
        for (const i of [-16, 16]) box(x + i, 4.71, edge, 0.41, 0.8, 0.42, iron);
        for (const j of [-11, 11]) {
          box(x + j, 5.38, edge, 1.71, 0.075, 0.32, 0xffde95, '', 1, 1.51);
          lights.push(x + j, 5.31, edge);
        }
        wall(x, edge + 0.17 * side, side, 0, 5.6, 1.4, 6.1, 'sign', 0xffffff, 1, 1.28, 12);
      }
      // Wall-mounted hose reels with pull line at each loading bay.
      for (const [a, b, w, d, , type] of map.blocks) {
        if (type !== 'warehouse' || Math.sign(b) !== s) continue;
        const p = front(a + s * (w * 0.5 - 1.09), 1.26, b - s * d * 0.5, 0, -s);
        lathe(
          p,
          [
            [0.435, 0.02],
            [0.435, 0.101, iron],
            [0.37, 0.11, iron],
            [0.37, 0.202, red],
            [0.429, 0.202, red],
            [0.429, 0.228, red],
            [0.41, 0.237, red],
            [0.11, 0.237, 0xc13927],
            [0.1, 0.261, iron],
            [0, 0.264, zinc],
          ],
          20,
        );
        beam(p(-0.379, 0.02, 0.173), p(-0.41, -0.65, 0.182), 0.063, red);
        beam(p(-0.41, -0.65, 0.182), p(-0.28, -0.74, 0.182), 0.099, iron);
      }
      flask(13 * s, 1.2, -3 * s);
    }
  }
}

// The static lighting atlas already covers the walkable area. Compose faint
// tread and boot impressions there instead of adding translucent decals.
export function serviceTracks(ctx, snow, blocks) {
  ctx.save();
  for (const [x, z, w, d, , kind] of blocks) {
    if (kind !== 'warehouse') continue;
    const side = Math.sign(z);
    ctx.save();
    ctx.translate(x + side * w * 0.2, z - side * d * 0.5);
    ctx.scale(side, -side);
    if (snow) {
      for (let i = 0; i < 18; i++) {
        const foot = i % 2 ? 1 : -1;
        ctx.save();
        ctx.translate(0.127 * foot + sin(i * 0.22) * 0.67, i * 0.555 + 0.14);
        ctx.rotate(-0.23 * cos(i * 0.22) - foot * 0.165);
        ctx.fillStyle = 'rgba(41,59,93,.42)';
        ctx.fillRect(-0.072, -0.158, 0.144, 0.1);
        ctx.fillRect(-0.075, -0.026, 0.15, 0.186);
        ctx.fillStyle = 'rgba(239,249,255,.82)';
        ctx.fillRect(-0.072, -0.188, 0.144, 0.034);
        ctx.restore();
      }
    } else {
      ctx.strokeStyle = 'rgba(19,21,26,.38)';
      for (const wheel of [-0.8, 0.8])
        for (const edge of [-0.075, 0.075]) {
          const u = wheel + edge;
          ctx.beginPath();
          ctx.lineWidth = 0.106;
          ctx.moveTo(u, 0);
          ctx.bezierCurveTo(u, 5, u + 2, 8, u + 5, 10 + u);
          ctx.stroke();
        }
    }
    ctx.restore();
  }
  ctx.restore();
}
