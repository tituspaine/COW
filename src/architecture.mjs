// Structural geometry comes directly from the authoritative player controller.
// One static mesh per building keeps the interior cullable on small screens.
import * as T from 'three';
import { BUILDINGS, BREAKABLES, LEVEL } from './interiors.mjs';

export const floorCutout = BUILDINGS.map(
  (b) =>
    'if(all(lessThan(abs(uv-vec2(' +
    b.x.toFixed(2) +
    ',' +
    b.z.toFixed(2) +
    ')),vec2(' +
    (b.w / 2 - 0.025).toFixed(3) +
    ',' +
    (b.d / 2 - 0.025).toFixed(3) +
    '))))discard;',
).join('\n');

export function rooms({ scene, photo, box, beam, lights, sign }) {
  const interior = photo('interior');
  const material = new T.ShaderMaterial({
    uniforms: { albedo: { value: interior }, cement: { value: photo('concrete_slab_wall_02') } },
    vertexShader: `attribute vec3 shade; attribute float tile;varying vec3 light;varying vec2 st;varying float kind;varying vec3 pos;
   void main(){pos=position;light=shade;st=uv;kind=tile;
    gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);}`,
    fragmentShader: `varying vec3 light;varying vec2 st;varying float kind;varying vec3 pos;uniform sampler2D albedo,cement;
    void main(){vec3 c;
      if(kind>2.5)c=texture2D(cement,st).rgb;
      else{
        vec2 base=kind<.5?vec2(0.,.5):kind<1.5?vec2(.5,.5):vec2(0.);
        vec2 uv=base+.006+fract(st)*.488;
        c=textureGrad(albedo,uv,dFdx(st)*.488,dFdy(st)*.488).rgb;
      }
      float mist=1.-exp(-dot(pos-cameraPosition,pos-cameraPosition)*.00019);
      gl_FragColor=vec4(mix(c*light,vec3(.415,.501,.55),mist*.86),1.);
    }`,
  });
  const unit = new T.BoxGeometry(),
    faces = unit.attributes.position,
    normal = unit.attributes.normal;
  for (const b of BUILDINGS) {
    const verts = [],
      uv = [],
      shade = [],
      tile = [],
      indices = [];
    const X = b.x,
      Z = b.z,
      W = b.w / 2,
      D = b.d / 2,
      side = Math.sign(Z);
    const accent = b.id % 2 ? 0x245150 : 0x9f4432;
    for (const p of b.pieces) {
      if (p.breakId !== undefined) continue;
      const start = verts.length / 3;
      for (let i = 0; i < faces.count; i++) {
        const nx = normal.getX(i),
          ny = normal.getY(i),
          nz = normal.getZ(i);
        const x = p.x + faces.getX(i) * p.w,
          y = p.y + (faces.getY(i) + 0.5) * p.h,
          z = p.z + faces.getZ(i) * p.d;
        verts.push(x, y, z);
        const outer = nx * (x - X) >= W - 0.01 || nz * (z - Z) >= D - 0.01;
        const upper = p.y > 6.2,
          sub = p.y < -0.17;
        const step = p.kind === 'step',
          floor = p.kind === 'floor',
          roof = floor && p.y > 6;
        let tex = outer ? 0 : 1;
        if (ny || floor || step || p.kind === 'rail') tex = 3;
        if ((floor && ny > 0 && !roof && !sub) || (step && !sub)) tex = 2;
        const facing = nx ? -nx * z : nz * x;
        let U = (ny ? x : facing) / (tex === 0 ? 2.95 : 3.25),
          V = ny ? z / 3.25 : y / (tex === 0 ? 2.95 : 3.2);
        if (tex === 1) V = 0.015 + 0.97 * V + 0.03 * Math.floor((p.y + 0.02) / LEVEL);
        uv.push(U, V);
        tile.push(tex);
        const edge = Math.min(W - Math.abs(x - X), D - Math.abs(z - Z));
        const top = ny > 0;
        const light = outer
          ? 1.11 + Math.max(0, -nx * 0.39 - nz * 0.36)
          : (roof && top) || upper
            ? 1.4
            : sub
              ? 0.69
              : 0.91;
        const glow = outer ? 0 : (0.05 + (i % 2 === 0 ? 0.06 : 0)) * (sub ? 0.28 : 1);
        const ao =
          (floor && top ? Math.min(1, 0.68 + Math.max(edge, 0) * 0.25) : 1) *
          (ny < 0 ? 0.74 : 1) *
          (ny === 0 && faces.getY(i) < 0 && !step ? 0.78 : 1);
        const v = light * ao;
        const warm = outer ? 0 : b.id % 3 === 1 ? 0.04 : 0.105;
        shade.push(
          v * (1 + warm) + glow,
          v * (1.02 - warm * 0.31) + glow * 0.62,
          v * (1.06 - warm * 1.26) + glow * 0.33,
        );
      }
      for (let i = 0; i < unit.index.count; i++) indices.push(start + unit.index.getX(i));
      if (p.kind === 'step') {
        box(p.x, p.y + p.h - 0.019, p.z + 0.138, p.w, 0.021, 0.027, 0xb4a47b);
      }
      if (p.kind === 'rail') {
        box(p.x, p.y + p.h, p.z, p.w + 0.05, 0.059, p.d + 0.05, 0x837968, 'concrete_wall_007', 1.2, 1.32);
      }
      if (p.kind === 'glass' || p.kind === 'door') continue;
    }
    const mesh = new T.BufferGeometry();
    for (const [name, data, n] of [
      ['position', verts, 3],
      ['uv', uv, 2],
      ['shade', shade, 3],
      ['tile', tile, 1],
    ])
      mesh.setAttribute(name, new T.Float32BufferAttribute(data, n));
    mesh.setIndex(indices);
    mesh.computeBoundingSphere();
    scene.add(new T.Mesh(mesh, material));
    // Recessed jambs stay in place after an impact. Avoid opaque fake windows.
    for (const p of b.pieces) {
      if (p.breakId === undefined) continue;
      const alongX = p.w > p.d,
        width = alongX ? p.w : p.d;
      function frame(offset, y, w, h, d, c) {
        box(
          p.x + (alongX ? offset : 0),
          p.y + y,
          p.z + (alongX ? 0 : offset),
          alongX ? w : d,
          h,
          alongX ? d : w,
          c,
        );
      }
      const trim = p.kind === 'door' ? 0x473730 : 0x334744;
      for (const s of [-1, 1]) frame(s * width * 0.5, -0.046, 0.096, p.h + 0.092, 0.276, trim);
      frame(0, p.h - 0.02, width + 0.18, 0.109, 0.283, trim);
      if (p.kind === 'glass') frame(0, -0.074, width + 0.23, 0.104, 0.39, 0xaba593);
      else {
        const facing = Math.sign(p.z - Z);
        sign(p.x, p.h + 0.164, p.z + facing * 0.116, facing, 0, 1.84, 0.304, 13);
      }
    }
    for (const s of [-1, 1]) {
      const wallZ = Z + s * D;
      for (let y of [3.1, 6.26]) {
        box(X, y, wallZ, W * 2 + 0.135, 0.14, 0.22, 0xb4aa94, 'concrete_slab_wall_02', 3, 1.46);
        box(X + s * W, y, Z, 0.21, 0.14, D * 2, 0xb4aa94, 'concrete_slab_wall_02', 3, 1.46);
      }
      const pipe = X + s * (W - 0.34);
      box(pipe, 0.05, wallZ + s * 0.081, 0.089, 6.32, 0.115, 0x374540);
      for (let y of [0.3, 1.94, 3.58, 5.31]) box(pipe, y, wallZ + s * 0.08, 0.134, 0.047, 0.16, 0x9d9982);
      // Plaques, fixed lamps, gutter brackets and the first-storey cornice.
      for (let j of [-1, 1]) {
        const panel = X + j * 1.52;
        box(panel, 1.87, wallZ + s * 0.048, 0.126, 0.55, 0.102, 0x373735);
        box(panel, 2.085, wallZ + s * 0.138, 0.181, 0.265, 0.178, 0xffc578, '', 1, 2.1);
        box(panel, 2.35, wallZ + s * 0.138, 0.25, 0.053, 0.238, 0x494e47);
        lights.push(panel, 2.19, wallZ + s * 0.273);
      }
      box(X + s * W, 0.0, Z, 0.14, 0.28, D * 2, 0x71756f, 'concrete_wall_007', 2, 1.26);
    }
    const enter = Z - side * D;
    box(X, 2.68, enter - side * 0.28, 3.28, 0.12, 0.68, accent);
    box(X, 2.57, enter - side * 0.61, 3.33, 0.19, 0.078, accent);
    box(X, 2.55, enter - side * 0.632, 3.35, 0.04, 0.089, 0xcfc4a9);
    sign(X, 2.747, enter - side * 0.055, -side, 0, 2.79, 0.363, [8, 15, 4, 12, 5, 6][b.id]);
    for (let y = b.basement ? -3.2 : 0; y < 6; y += LEVEL) {
      const sX = b.stairX - 0.79;
      beam([sX, y + 0.92, Z + 2.39], [sX, y + 4.12, Z - 2.39], 0.045, 0x87684b);
      for (const s of [-1, 1]) {
        const lX = X + 0.65,
          lZ = Z + s * (D - 1.73);
        box(lX, y + 2.92, lZ, 0.83, 0.108, 0.22, 0x404443);
        box(lX, y + 2.886, lZ, 0.739, 0.055, 0.161, y < 0 ? 0x89bfcc : 0xf9c088, '', 1, 1.88);
        lights.push(lX, y + 2.85, lZ);
        const place = X + W - 0.25;
        // Cast iron wall radiators inset well inside the controller margin.
        box(place, y + 0.138, Z + s * 2.29, 0.092, 0.44, 1.375, 0x2c3534);
        for (let k = -5; k < 6; k++)
          box(place - 0.036, y + 0.125, Z + s * 2.29 + k * 0.119, 0.08, 0.418, 0.066, 0x6e7569);
        const zz = Z + s * 0.093;
        const xx = X + 2.31;
        box(xx, y + 1.09, zz, 1.32, 1.17, 0.058, 0x543c2a);
        box(xx, y + 1.15, zz + s * 0.035, 1.22, 1.05, 0.032, 0xdec7a6, 'plywood', 1.7, 1.18);
        for (let j = -1; j <= 1; j++)
          box(xx + j * 0.342, y + 1.374, zz + s * 0.071, 0.276, 0.472, 0.016, j === 0 ? 0x79877b : 0xb1ad98);
        sign(X - 0.42, y + 2.665, Z + s * 0.084, s, 0, 2.015, 0.29, y < 0 ? 4 : y === 0 ? 5 : 7);
      }
    }
  }
  unit.dispose();
  return makeOpenings(scene, photo);
}

function makeOpenings(scene, photo) {
  const pose = new T.Object3D(),
    panels = [];
  for (const glass of [false, true]) {
    const parts = BREAKABLES.filter((p) => (p.kind === 'glass') === glass);
    const mat = new T.ShaderMaterial({
      transparent: glass,
      depthWrite: !glass,
      uniforms: { albedo: { value: photo(glass ? 'quay' : 'interior') } },
      vertexShader: `varying vec2 st;varying vec3 pos;
     void main(){st=uv;pos=(instanceMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);}`,
      fragmentShader: `uniform sampler2D albedo;varying vec2 st;varying vec3 pos;
     void main(){${
       glass
         ? `
       vec3 ray=normalize(pos-cameraPosition);
       vec2 uv=fract(st*.91+vec2(ray.x+ray.z,ray.y)*.18);
       vec3 col=texture2D(albedo,uv*.486+vec2(.505,.504)).rgb;
       vec2 s=abs(st-.5);
       float ledge=step(min(s.x,abs(s.y-.24)),.011)+step(.474,max(s.x,s.y));
       float shine=.31+.16*abs(ray.y)+.16*smoothstep(.74,.88,fract(st.x*.77+st.y*.52));
       gl_FragColor=ledge>.5?vec4(.13,.157,.148,.95):vec4(col*.92+vec3(.13,.23,.297),shine);
     `
         : `
       vec3 col=texture2D(albedo,vec2(.505,.004)+.489*st).rgb;
       gl_FragColor=vec4(col*(1.34-.48*abs(st.y-.52)),1.);
     `
     }}`,
    });
    const m = new T.InstancedMesh(new T.BoxGeometry(), mat, parts.length);
    m.frustumCulled = false;
    scene.add(m);
    panels.push({ m, parts });
  }
  let previous;
  function sync(broken = []) {
    const key = broken.join(',');
    if (previous === key) return;
    previous = key;
    for (const { m, parts } of panels) {
      let n = 0;
      for (const p of parts) {
        if (broken.includes(p.breakId)) continue;
        pose.position.set(p.x, p.y + p.h * 0.5, p.z);
        pose.scale.set(p.w, p.h, p.d);
        pose.updateMatrix();
        m.setMatrixAt(n++, pose.matrix);
      }
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
    }
  }
  sync();
  const shards = new T.InstancedMesh(
    new T.TetrahedronGeometry(1),
    new T.MeshBasicMaterial({ toneMapped: false }),
    96,
  );
  shards.frustumCulled = false;
  shards.count = 0;
  scene.add(shards);
  const chips = [],
    color = new T.Color();
  function hit(e) {
    const p = BREAKABLES[e.breakId];
    if (!p) return;
    const glass = p.kind === 'glass';
    for (let j = 0; j < 25; j++) {
      const x = p.x + (Math.random() - 0.5) * p.w,
        z = p.z + (Math.random() - 0.5) * p.d;
      const floor = Math.round(p.y / LEVEL) * LEVEL;
      chips.push({
        x,
        y: p.y + Math.random() * p.h,
        z,
        floor,
        u: 4 * Math.random() - 2,
        v: 2.4 * Math.random(),
        w: 4 * Math.random() - 2,
        t: 0,
        span: glass ? 0.045 + 0.107 * Math.random() : 0.096 + 0.24 * Math.random(),
        c: glass ? (j % 2 ? 0x97bcc3 : 0xe1e6de) : j % 2 ? 0x28524e : 0x7b6141,
      });
    }
    if (chips.length > 96) chips.splice(0, chips.length - 96);
  }
  function frame(dt, reduced) {
    if (!chips.length && shards.count === 0) return;
    if (reduced) chips.length = 0;
    let n = 0;
    for (let i = chips.length - 1; i >= 0; i--) {
      const p = chips[i];
      p.t += dt;
      if (p.t > 1.8) {
        chips.splice(i, 1);
        continue;
      }
      if (p.y > p.floor + 0.018) {
        p.v -= dt * 12.2;
        p.x += p.u * dt;
        p.z += p.w * dt;
        p.y = Math.max(p.floor + 0.018, p.y + p.v * dt);
      }
      const a = p.y > p.floor + 0.018 ? p.t * 7 : 0;
      pose.rotation.set(a, p.u + a, a * 1.2);
      pose.position.set(p.x, p.y, p.z);
      const r = p.span * Math.min(1, 3 * (1.8 - p.t));
      pose.scale.set(r, 0.1 * r, 0.64 * r);
      pose.updateMatrix();
      shards.setMatrixAt(n, pose.matrix);
      shards.setColorAt(n++, color.setHex(p.c));
    }
    pose.rotation.set(0, 0, 0);
    shards.count = n;
    shards.instanceMatrix.needsUpdate = true;
    if (shards.instanceColor) shards.instanceColor.needsUpdate = true;
  }
  return { sync, hit, frame };
}
