// Explosions, fire, smoke, dust, debris, scorch marks, bullet marks and mines.
// Particles share one premultiplied draw, so flame adds light and smoke covers.
import * as T from 'three';
import { sightDistance } from './sim.mjs';
import { burstLight } from './surface.mjs';
const COUNT = 220,
  CHUNKS = 72,
  MARKS = 120,
  SCORCH = 24;
const rand = (a, b) => a + (b - a) * Math.random();
function turbulence() {
  const n = 128,
    out = new Uint8Array(n * n);
  let seed = 7719;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (const pitch of [4, 8, 16, 32]) {
    const grid = Float32Array.from({ length: pitch * pitch }, next),
      at = (x, y) => grid[(x % pitch) + (y % pitch) * pitch],
      gain = 136 * Math.pow(4 / pitch, 0.85);
    for (let j = 0; j < n * n; j++) {
      const x = ((j % n) * pitch) / n,
        y = (Math.floor(j / n) * pitch) / n,
        i = Math.floor(x),
        k = Math.floor(y),
        a = (x - i) ** 2 * (3 - 2 * (x - i)),
        b = (y - k) ** 2 * (3 - 2 * (y - k));
      out[j] = Math.min(255, out[j] + gain * ((at(i, k) * (1 - a) + at(i + 1, k) * a) * (1 - b) + (at(i, k + 1) * (1 - a) + at(i + 1, k + 1) * a) * b) * 0.72);
    }
  }
  const t = new T.DataTexture(out, n, n, T.RedFormat);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.minFilter = t.magFilter = T.LinearFilter;
  t.needsUpdate = true;
  return t;
}
// Four marks: masonry crater, punched metal, splintered timber, scorch.
function markAtlas() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const spot = (x, y, r, stops) => {
    const s = g.createRadialGradient(x, y, 0, x, y, r);
    for (const [at, color] of stops) s.addColorStop(at, color);
    g.fillStyle = s;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  const jag = (x, y, r, wobble, color, sides = 17) => {
    g.fillStyle = color;
    g.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * 6.283,
        q = r * (1 - wobble * Math.random());
      g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
    }
    g.fill();
  };
  spot(128, 128, 120, [[0, '#0b0a09c0'], [0.3, '#1c191680'], [1, '#2a251f00']]);
  jag(128, 128, 62, 0.42, '#a39a8bd8');
  jag(131, 132, 47, 0.4, '#6f675bf0');
  jag(130, 130, 25, 0.3, '#17130ffa');
  spot(384, 128, 96, [[0, '#050607ff'], [0.2, '#0a0c0eff'], [0.3, '#8d9294f0'], [0.42, '#3a3d3fa0'], [1, '#22201c00']]);
  jag(384, 128, 19, 0.18, '#020303ff');
  for (let i = 0; i < 22; i++) {
    g.strokeStyle = i % 3 ? '#c39a63cc' : '#3a2413dd';
    g.lineWidth = rand(2, 7);
    g.beginPath();
    const y = 384 + rand(-44, 44);
    g.moveTo(128 + rand(-22, 22), y);
    g.lineTo(128 + rand(-86, 86), y + rand(-9, 9));
    g.stroke();
  }
  jag(128, 384, 20, 0.4, '#120a05ff');
  spot(384, 384, 126, [[0, '#080706f4'], [0.35, '#0e0c0ad8'], [0.7, '#17130f70'], [1, '#1a151000']]);
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 90; i++) {
    const a = rand(0, 6.283),
      r = rand(60, 126);
    spot(384 + Math.cos(a) * r, 384 + Math.sin(a) * r, rand(8, 30), [[0, '#000000a0'], [1, '#00000000']]);
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.NoColorSpace;
  t.anisotropy = 4;
  return t;
}
export function createEffects(scene, theme) {
  const snow = theme === 'snow',
    noise = turbulence(),
    quad = new T.PlaneGeometry(1, 1);
  // position.xyz size | life ratio, kind, seed, spin | tint, alpha
  const a = new T.InstancedBufferAttribute(new Float32Array(COUNT * 4), 4),
    b = new T.InstancedBufferAttribute(new Float32Array(COUNT * 4), 4),
    c = new T.InstancedBufferAttribute(new Float32Array(COUNT * 4), 4);
  const geo = new T.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  geo.setAttribute('uv', quad.attributes.uv);
  for (const [name, attr] of [['place', a], ['state', b], ['tint', c]]) {
    attr.setUsage(T.DynamicDrawUsage);
    geo.setAttribute(name, attr);
  }
  const cloud = new T.Mesh(
    geo,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.CustomBlending,
      blendSrc: T.OneFactor,
      blendDst: T.OneMinusSrcAlphaFactor,
      uniforms: { noise: { value: noise } },
      vertexShader: `attribute vec4 place,state,tint;varying vec2 st;varying vec4 s,c;
      void main(){st=uv;s=state;c=tint;
        vec4 p=viewMatrix*vec4(place.xyz,1.);
        float a=state.w,co=cos(a),si=sin(a);
        p.xy+=mat2(co,si,-si,co)*position.xy*place.w;
        p.z+=min(place.w*.32,max(0.,-p.z-.12)*.5);
        gl_Position=projectionMatrix*p;}`,
      fragmentShader: `uniform sampler2D noise;varying vec2 st;varying vec4 s,c;
      void main(){vec2 q=st*2.-1.;float r=length(q);if(r>1.)discard;
        float t=s.x,seed=s.z;
        vec2 uv=st*.42+vec2(seed*.37,seed*.73);
        float n=texture2D(noise,uv+vec2(0.,-t*.1)).r;
        n=.62*n+.38*texture2D(noise,uv*2.3+n*.12-vec2(0.,t*.22)).r;
        if(s.y<.5){
          // Hot gas: a white core cools through orange to soot, eaten by noise.
          float heat=(1.-t)*(1.18-r*.62)+(n-.5)*1.15-t*.32;
          float body=smoothstep(.06,.34,heat);
          vec3 fire=mix(vec3(.10,.035,.012),vec3(1.,.27,.035),smoothstep(.12,.42,heat));
          fire=mix(fire,vec3(1.,.74,.27),smoothstep(.42,.7,heat));
          fire=mix(fire,vec3(1.,.97,.82),smoothstep(.7,1.02,heat));
          float al=body*(1.-smoothstep(.72,1.,r))*c.a;
          gl_FragColor=vec4(fire*al*1.25,al*mix(.85,.12,smoothstep(.2,.7,heat)));
        }else if(s.y<1.5){
          // Smoke and dust: lit from the sky side, thinning at torn edges.
          float edge=1.-smoothstep(.3,1.,r+(n-.5)*.9+t*.16);
          float al=edge*c.a*(1.-t)*smoothstep(0.,.08,t);
          float lit=.62+.36*q.y*.6-.2*q.x+(n-.5)*.95;
          gl_FragColor=vec4(c.rgb*lit*al,al);
        }else{
          float al=(1.-smoothstep(.1,1.,r))*c.a*(1.-t);
          gl_FragColor=vec4(c.rgb*al,al*.1);
        }
      }`,
    }),
  );
  cloud.frustumCulled = false;
  cloud.renderOrder = 6;
  scene.add(cloud);
  const parts = Array.from({ length: COUNT }, () => ({ life: 0, age: 1 }));
  let next = 0;
  function emit(kind, x, y, z, o) {
    const p = parts[next++ % COUNT];
    Object.assign(
      p,
      { kind, x, y, z, vx: 0, vy: 0, vz: 0, from: 0.2, to: 1, drag: 2, lift: 0, life: 1, age: 0, r: 0.5, g: 0.5, b: 0.5, a: 1, seed: Math.random() * 9, spin: rand(0, 6.28), turn: rand(-0.5, 0.5) },
      o,
    );
  }
  const chunkGeo = new T.IcosahedronGeometry(1, 0),
    chunks = new T.InstancedMesh(chunkGeo, new T.MeshLambertMaterial({ color: 0xffffff }), CHUNKS);
  chunks.frustumCulled = false;
  chunks.count = 0;
  scene.add(chunks);
  const bits = Array.from({ length: CHUNKS }, () => ({ life: 0 }));
  let nextBit = 0;
  const atlas = markAtlas();
  function decals(count, order) {
    const g = new T.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.attributes.position);
    g.setAttribute('uv', quad.attributes.uv);
    const cell = new T.InstancedBufferAttribute(new Float32Array(count * 2), 2);
    g.setAttribute('cell', cell);
    const m = new T.InstancedMesh(
      g,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -4,
        uniforms: { atlas: { value: atlas } },
        vertexShader: `attribute vec2 cell;varying vec2 st;varying float far;void main(){st=(uv*.98+.01+cell)*.5;vec4 p=viewMatrix*instanceMatrix*vec4(position,1.);far=-p.z;gl_Position=projectionMatrix*p;}`,
        fragmentShader: `uniform sampler2D atlas;varying vec2 st;varying float far;void main(){vec4 c=texture2D(atlas,st);if(c.a<.01)discard;gl_FragColor=vec4(c.rgb,c.a*(1.-smoothstep(38.,58.,far)));}`,
      }),
      count,
    );
    m.count = 0;
    m.frustumCulled = false;
    m.renderOrder = order;
    m.userData = { cell, n: 0, size: count };
    scene.add(m);
    return m;
  }
  const marks = decals(MARKS, 3),
    scorch = decals(SCORCH, 3);
  const pose = new T.Object3D(),
    face = new T.Vector3(),
    tint = new T.Color();
  function stamp(mesh, x, y, z, nx, ny, nz, size, cx, cy) {
    pose.position.set(x + nx * 0.006, y + ny * 0.006, z + nz * 0.006);
    pose.up.set(0, 1, 0);
    if (Math.abs(ny) > 0.9) pose.up.set(0, 0, 1);
    pose.lookAt(face.set(x + nx, y + ny, z + nz));
    pose.rotateZ(Math.random() * 6.283);
    pose.scale.setScalar(size);
    pose.updateMatrix();
    const u = mesh.userData,
      i = u.n++ % u.size;
    mesh.setMatrixAt(i, pose.matrix);
    u.cell.setXY(i, cx, cy);
    u.cell.needsUpdate = mesh.instanceMatrix.needsUpdate = true;
    mesh.count = Math.min(u.n, u.size);
  }
  // All solids are axis-aligned: the touched face is the nearest of six probes.
  function facing(x, y, z, layout) {
    let best = 0.2,
      normal = null;
    for (const [nx, ny, nz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]]) {
      const d = sightDistance(x, y, z, -nx * 0.2, -ny * 0.2, -nz * 0.2, layout, 1) * 0.2;
      if (d < best) {
        best = d;
        normal = [nx, ny, nz];
      }
    }
    return normal;
  }
  function chunk(x, y, z, speed, size, color, up = 0.5) {
    const t = Math.random() * 6.283,
      v = speed * rand(0.35, 1);
    Object.assign(bits[nextBit++ % CHUNKS], {
      x, y, z,
      vx: Math.cos(t) * v,
      vy: rand(up, 1) * speed * 0.85,
      vz: Math.sin(t) * v,
      size: size * rand(0.5, 1.3),
      life: rand(0.8, 1.7),
      spin: rand(4, 17),
      angle: rand(0, 6),
      color,
    });
  }
  const dusty = snow ? [0.86, 0.9, 0.96] : [0.47, 0.43, 0.38];
  let lamp = 0,
    lampFade = 9,
    shake = 0;
  function light(x, y, z, power, fade = 9) {
    if (power < burstLight.value.w) return;
    burstLight.value.set(x, y, z, power);
    lamp = power;
    lampFade = fade;
  }
  function explode(x, y, z, view, layout, mine, reduced) {
    const d = Math.hypot(x - view.x, y - view.y, z - view.z),
      k = reduced ? 0.4 : 1;
    if (!reduced) {
      light(x, y + 0.4, z, 1.5, 7.5);
      shake = Math.min(1, shake + 1.15 / (1 + d * 0.2));
    }
    emit(2, x, y + 0.2, z, { from: 1.5, to: 5.4, life: 0.13, r: 1, g: 0.8, b: 0.5, a: reduced ? 0.25 : 1 });
    for (let i = 0; i < 13 * k; i++) {
      const t = i * 2.4,
        v = rand(1.4, 5.4);
      emit(0, x + Math.cos(t) * 0.12, y + 0.16, z + Math.sin(t) * 0.12, {
        vx: Math.cos(t) * v, vy: rand(0.6, 4.2), vz: Math.sin(t) * v,
        from: rand(0.35, 0.7), to: rand(1.3, 2.3), life: rand(0.32, 0.62), drag: 4.2,
      });
    }
    // A dark column climbs out of the flash and drifts for several seconds.
    for (let i = 0; i < 15 * k; i++) {
      const t = i * 2.4,
        v = rand(0.4, 2.6),
        soot = rand(0.13, 0.3);
      emit(1, x + Math.cos(t) * 0.3, y + rand(0.2, 0.7), z + Math.sin(t) * 0.3, {
        vx: Math.cos(t) * v, vy: rand(0.8, 3.1), vz: Math.sin(t) * v,
        from: rand(0.5, 0.9), to: rand(1.9, 3.5), life: rand(1.7, 3.9), drag: 2.1, lift: 0.34,
        r: soot, g: soot * 0.97, b: soot * 0.94, a: 0.82,
      });
    }
    // Ground dust races outward under the blast.
    if (y < 1.1 || !mine)
      for (let i = 0; i < 16 * k; i++) {
        const t = (i / 16) * 6.283 + rand(-0.15, 0.15),
          v = rand(5, 9.5);
        emit(1, x + Math.cos(t) * 0.4, y + 0.1, z + Math.sin(t) * 0.4, {
          vx: Math.cos(t) * v, vy: rand(0.1, 0.7), vz: Math.sin(t) * v,
          from: 0.4, to: rand(1.4, 2.3), life: rand(0.7, 1.5), drag: 4.6,
          r: dusty[0], g: dusty[1], b: dusty[2], a: 0.5,
        });
      }
    for (let i = 0; i < 24 * k; i++)
      chunk(x, y + 0.12, z, 9.5, 0.042, i % 4 ? (snow ? 0xd8dfe8 : 0x575048) : 0x1e1b18);
    for (let i = 0; i < 20 * k; i++) {
      const t = rand(0, 6.283),
        v = rand(6, 16);
      emit(2, x, y + 0.2, z, {
        vx: Math.cos(t) * v, vy: rand(1, 10), vz: Math.sin(t) * v, from: 0.07, to: 0.02,
        life: rand(0.25, 0.75), drag: 1.4, lift: -11, r: 1, g: 0.62, b: 0.2, a: 1,
      });
    }
    const floor = sightDistance(x, y + 0.15, z, 0, -1, 0, layout, 1.6);
    if (floor < 1.6) stamp(scorch, x, y + 0.15 - floor, z, 0, 1, 0, rand(2.5, 3.3), 1, 0);
    const side = facing(x, y, z, layout);
    if (side && !side[1]) stamp(scorch, x - side[0] * 0.05, y, z - side[2] * 0.05, ...side, rand(1.4, 2), 1, 0);
  }
  function impact(x, y, z, dx, dy, dz, surface, layout, reduced, small) {
    const n = facing(x - dx * 0.05, y - dy * 0.05, z - dz * 0.05, layout) || (surface === 'ground' ? [0, 1, 0] : null);
    if (!n) return;
    let kind = surface;
    if (surface === 'wall')
      for (const [bx, bz, w, h, , k] of layout.blocks)
        if (Math.abs(x - bx) <= w / 2 + 0.05 && Math.abs(z - bz) <= h / 2 + 0.05) {
          kind = k;
          break;
        }
    const metal = kind === 'container' || kind === 'shutter' || kind === 'cabinet',
      timber = kind === 'crate' || kind === 'door';
    if (surface !== 'glass')
      stamp(marks, x, y, z, ...n, (metal ? 0.1 : 0.16) * rand(0.75, 1.2) * (small ? 0.7 : 1), metal ? 1 : 0, timber ? 0 : 1);
    if (reduced) return;
    const spray = (v) => [n[0] * v + rand(-1, 1) * v * 0.5, n[1] * v + rand(0, 0.8) * v * 0.5, n[2] * v + rand(-1, 1) * v * 0.5];
    if (metal)
      for (let i = 0; i < (small ? 2 : 7); i++) {
        const [vx, vy, vz] = spray(rand(3, 8));
        emit(2, x, y, z, { vx, vy, vz, from: 0.045, to: 0.012, life: rand(0.12, 0.4), drag: 1, lift: -10, r: 1, g: 0.75, b: 0.36 });
      }
    const tone = timber ? [0.5, 0.38, 0.25] : metal ? [0.34, 0.34, 0.34] : surface === 'ground' ? dusty : [0.6, 0.57, 0.52];
    for (let i = 0; i < (small ? 1 : 3); i++) {
      const [vx, vy, vz] = spray(rand(0.6, 2.1));
      emit(1, x + n[0] * 0.03, y + n[1] * 0.03, z + n[2] * 0.03, {
        vx, vy, vz, from: 0.05, to: rand(0.24, 0.52), life: rand(0.35, 0.95), drag: 3.6, lift: 0.1,
        r: tone[0], g: tone[1], b: tone[2], a: metal ? 0.24 : 0.55,
      });
    }
    if (!metal && !small)
      for (let i = 0; i < 3; i++) chunk(x + n[0] * 0.04, y + n[1] * 0.04, z + n[2] * 0.04, 2.6, 0.012, timber ? 0x7a5a38 : 0x8d877c, 0.1);
  }
  function wound(x, y, z, dx, dz, reduced) {
    for (let i = 0; i < (reduced ? 1 : 4); i++)
      emit(1, x, y, z, {
        vx: dx * rand(0.4, 1.8) + rand(-0.5, 0.5), vy: rand(-0.1, 0.9), vz: dz * rand(0.4, 1.8) + rand(-0.5, 0.5),
        from: 0.05, to: rand(0.2, 0.42), life: rand(0.25, 0.55), drag: 4, lift: -1.4,
        ...(reduced ? { r: 0.6, g: 0.57, b: 0.52, a: 0.4 } : { r: 0.3, g: 0.028, b: 0.022, a: 0.75 }),
      });
  }
  // Fires: tongues of flame, embers and heat-darkened ground.
  let fires = [];
  const burned = new Set();
  const mineGeo = new T.BoxGeometry(0.075, 0.13, 0.05),
    mineBody = new T.InstancedMesh(mineGeo, new T.MeshLambertMaterial({ color: 0x4d5240 }), 30),
    beamGeo = new T.BoxGeometry(1, 1, 1),
    beams = new T.InstancedMesh(
      beamGeo,
      new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false }),
      30,
    );
  for (const m of [mineBody, beams]) {
    m.count = 0;
    m.frustumCulled = false;
    scene.add(m);
  }
  let mines = [];
  function hazards(state) {
    fires = state.fires || [];
    mines = state.mines || [];
    for (const f of fires)
      if (!burned.has(f.id)) {
        burned.add(f.id);
        stamp(scorch, f.x, f.y - 0.03, f.z, 0, 1, 0, f.radius * 1.9, 1, 0);
      }
    if (burned.size > 60) burned.clear();
  }
  let owe = 0;
  function step(dt, t, view, reduced) {
    owe += dt * (reduced ? 12 : 34);
    while (owe > 1) {
      owe--;
      for (const f of fires) {
        const a1 = rand(0, 6.283),
          r = Math.sqrt(Math.random()) * f.radius * 0.9,
          x = f.x + Math.cos(a1) * r,
          z = f.z + Math.sin(a1) * r;
        emit(0, x, f.y + 0.12, z, {
          vx: rand(-0.2, 0.2), vy: rand(1, 2.3), vz: rand(-0.2, 0.2), from: rand(0.45, 0.75), to: rand(0.2, 0.4),
          life: rand(0.3, 0.62), drag: 0.7, lift: 1.2, a: 0.95,
        });
        if (Math.random() < 0.13)
          emit(1, x, f.y + 1, z, { vy: rand(0.9, 1.5), from: 0.4, to: 1.5, life: 1.6, drag: 0.4, r: 0.12, g: 0.115, b: 0.11, a: 0.42 });
        if (Math.random() < 0.16)
          emit(2, x, f.y + 0.3, z, { vx: rand(-0.6, 0.6), vy: rand(1.4, 3), vz: rand(-0.6, 0.6), from: 0.04, to: 0.02, life: 1, drag: 0.5, r: 1, g: 0.5, b: 0.14 });
      }
    }
    if (fires.length && !reduced) {
      const near = fires.reduce((m, f) => (Math.hypot(f.x - view.x, f.z - view.z) < Math.hypot(m.x - view.x, m.z - view.z) ? f : m));
      light(near.x, near.y + 0.7, near.z, 0.52 + 0.1 * Math.sin(t * 23) + 0.07 * Math.sin(t * 37), 5);
    }
    burstLight.value.w = lamp *= Math.exp(-dt * lampFade);
    if (lamp < 0.005) burstLight.value.w = lamp = 0;
    shake *= Math.exp(-dt * 5.2);
    let n = 0;
    for (const p of parts) {
      if (p.age >= p.life) continue;
      p.age += dt;
      if (p.age >= p.life) continue;
      const drag = Math.exp(-p.drag * dt);
      p.vx *= drag;
      p.vz *= drag;
      p.vy = p.vy * drag + p.lift * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.spin += p.turn * dt;
      const k = p.age / p.life,
        grow = 1 - (1 - k) ** 2.4;
      a.setXYZW(n, p.x, p.y, p.z, p.from + (p.to - p.from) * grow);
      b.setXYZW(n, k, p.kind, p.seed, p.spin);
      c.setXYZW(n++, p.r, p.g, p.b, p.a);
    }
    geo.instanceCount = n;
    cloud.visible = n > 0;
    if (n) a.needsUpdate = b.needsUpdate = c.needsUpdate = true;
    n = 0;
    for (const p of bits) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vy -= 12 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.angle += p.spin * dt;
      if (p.y < 0.02 && p.vy < 0 && p.y > -0.5) {
        p.y = 0.02;
        p.vy *= -0.3;
        p.vx *= 0.55;
        p.vz *= 0.55;
        p.spin *= 0.5;
      }
      pose.position.set(p.x, p.y, p.z);
      pose.rotation.set(p.angle, p.angle * 0.7, 0);
      pose.scale.set(p.size, p.size * 0.6, p.size * 0.8).multiplyScalar(Math.min(1, p.life * 4));
      pose.updateMatrix();
      chunks.setMatrixAt(n, pose.matrix);
      chunks.setColorAt(n++, tint.setHex(p.color));
    }
    chunks.count = n;
    chunks.visible = n > 0;
    if (n) {
      chunks.instanceMatrix.needsUpdate = true;
      chunks.instanceColor.needsUpdate = true;
    }
    mineBody.count = Math.min(30, mines.length);
    beams.count = 0;
    mineBody.visible = beams.visible = mines.length > 0;
    for (let i = 0; i < mineBody.count; i++) {
      const m = mines[i];
      pose.position.set(m.x + m.nx * 0.025, m.y, m.z + m.nz * 0.025);
      pose.rotation.set(0, Math.atan2(m.nx, m.nz), 0);
      pose.scale.setScalar(1);
      pose.updateMatrix();
      mineBody.setMatrixAt(i, pose.matrix);
      if (!m.live && Math.sin(t * 26) < 0) continue;
      pose.position.set(m.x + m.nx * (0.05 + m.len / 2), m.y + 0.03, m.z + m.nz * (0.05 + m.len / 2));
      const w = 0.0055 + 0.002 * Math.sin(t * 9 + m.id);
      pose.scale.set(w, w, m.live ? m.len : 0.2);
      pose.updateMatrix();
      beams.setMatrixAt(beams.count, pose.matrix);
      beams.setColorAt(beams.count++, tint.setHex(m.team ? 0xff5a2a : 0x39b8ff));
    }
    if (mines.length) {
      mineBody.instanceMatrix.needsUpdate = beams.instanceMatrix.needsUpdate = true;
      if (beams.instanceColor) beams.instanceColor.needsUpdate = true;
    }
  }
  function clear() {
    for (const p of parts) p.age = p.life;
    for (const p of bits) p.life = 0;
    marks.count = scorch.count = marks.userData.n = scorch.userData.n = 0;
    fires = [];
    mines = [];
    burned.clear();
    lamp = shake = burstLight.value.w = 0;
  }
  return {
    explode,
    impact,
    wound,
    hazards,
    step,
    clear,
    light,
    emit,
    shake: () => shake,
    spark(x, y, z) {
      for (let i = 0; i < 12; i++) {
        const t = rand(0, 6.283);
        emit(2, x, y, z, { vx: Math.cos(t) * rand(1, 4), vy: rand(0, 4), vz: Math.sin(t) * rand(1, 4), from: 0.05, to: 0.01, life: rand(0.15, 0.5), drag: 1, lift: -9, r: 0.7, g: 0.9, b: 1 });
      }
    },
    steam(x, y, z) {
      for (let i = 0; i < 9; i++)
        emit(1, x + rand(-1, 1), y + 0.2, z + rand(-1, 1), { vy: rand(0.8, 1.8), from: 0.4, to: 1.8, life: rand(0.9, 1.8), drag: 0.8, r: 0.75, g: 0.77, b: 0.78, a: 0.42 });
    },
  };
}
