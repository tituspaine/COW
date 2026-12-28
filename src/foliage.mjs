// Planting: arching blades and leafy shrubs, one instanced draw per kind.
import * as T from 'three';
function blades(random, count, tall, width, spread, droop) {
  const pos = [],
    tone = [],
    bend = [],
    ix = [];
  for (let i = 0; i < count; i++) {
    const a = random() * 6.283,
      r = Math.sqrt(random()) * spread,
      h = tall * (0.55 + random() * 0.45),
      lean = droop * (0.35 + random() * 0.8),
      w = width * (0.7 + random() * 0.5),
      twist = a + (random() - 0.5) * 1.4,
      shade = 0.72 + random() * 0.4;
    const cx = Math.cos(a),
      cz = Math.sin(a),
      sx = -Math.sin(twist),
      sz = Math.cos(twist),
      start = pos.length / 3,
      n = 4;
    for (let k = 0; k <= n; k++) {
      const t = k / n,
        out = r + lean * t * t,
        y = h * (t - 0.32 * lean * t * t * t),
        half = w * 0.5 * (k === n ? 0.04 : Math.sin((0.18 + 0.82 * (1 - t)) * 1.5708));
      for (const s of [-1, 1]) {
        pos.push(cx * out + sx * half * s, y, cz * out + sz * half * s);
        tone.push(shade * (0.42 + 0.58 * t));
        bend.push(t * t);
      }
      if (k) {
        const j = start + k * 2;
        ix.push(j - 2, j - 1, j, j - 1, j + 1, j);
      }
    }
  }
  return { pos, tone, bend, ix };
}
function leaves(random, count, radius) {
  const pos = [],
    tone = [],
    bend = [],
    ix = [];
  const e = new T.Euler(),
    q = new T.Quaternion(),
    v = new T.Vector3();
  for (let i = 0; i < count; i++) {
    const a = random() * 6.283,
      u = random() * 1.75 - 0.75,
      rr = Math.sqrt(1 - Math.min(1, u * u)),
      k = radius * (0.62 + random() * 0.38);
    const x = Math.cos(a) * rr * k,
      y = radius * 0.86 + u * k * 0.92,
      z = Math.sin(a) * rr * k;
    q.setFromEuler(e.set(-0.5 + random() * 0.9, -a + 1.57 + (random() - 0.5), (random() - 0.5) * 1.1, 'YXZ'));
    const l = 0.06 + random() * 0.05,
      w = l * 0.46,
      start = pos.length / 3,
      shade = (0.45 + 0.55 * Math.min(1, y / (radius * 1.7))) * (0.75 + random() * 0.4);
    for (const [px, py, pz] of [
      [0, 0, 0],
      [-w, l * 0.5, 0.006],
      [w, l * 0.5, 0.006],
      [0, l * 0.52, -0.004],
      [0, l * 1.12, 0.012],
    ]) {
      v.set(px, py, pz).applyQuaternion(q);
      pos.push(x + v.x, y + v.y, z + v.z);
      tone.push(shade);
      bend.push(Math.max(0, y / (radius * 2)) ** 2 * 0.6);
    }
    ix.push(start, start + 3, start + 1, start, start + 2, start + 3, start + 1, start + 3, start + 4, start + 3, start + 2, start + 4);
  }
  return { pos, tone, bend, ix };
}
export function foliage(scene, beds, hue, random) {
  if (!beds.length) return;
  const clock = { value: 0 };
  scene.userData.leafWind = clock;
  const material = (base, tip) =>
    new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { clock, mist: hue, base: { value: new T.Color(base) }, tip: { value: new T.Color(tip) } },
      vertexShader: `attribute float tone,bend;uniform float clock;varying float shade,lift;varying vec3 wp;
      void main(){vec4 p=instanceMatrix*vec4(position,1.);
        float phase=clock*1.7+p.x*.9+p.z*1.3;
        p.xz+=bend*(vec2(.05,.028)*sin(phase)+vec2(.016,-.02)*sin(phase*2.7+position.x*9.));
        wp=p.xyz;shade=tone;lift=bend;gl_Position=projectionMatrix*viewMatrix*p;}`,
      fragmentShader: `uniform vec3 mist,base,tip;varying float shade,lift;varying vec3 wp;
      vec3 fog(vec3 c,vec3 p){vec3 d=p-cameraPosition;return mix(c,mist,1.-exp(-dot(d,d)*.00019));}
      void main(){vec3 n=normalize(cross(dFdx(wp),dFdy(wp)));vec3 v=normalize(wp-cameraPosition),key=vec3(-.56,.69,-.46);
        float lit=abs(dot(n,key)),through=pow(max(dot(v,key),0.),3.);
        vec3 c=pow(mix(base,tip,lift),vec3(.4545))*shade*(.52+.5*lit);
        c+=vec3(.42,.46,.13)*through*lift*.7;
        gl_FragColor=vec4(fog(c,wp),1.);}`,
    });
  const kinds = [
    [blades(random, 26, 0.42, 0.017, 0.05, 0.24), material(0x33401c, 0x8f9a54), 1],
    [blades(random, 15, 0.27, 0.03, 0.04, 0.17), material(0x22371d, 0x5f7f3c), 1],
    [leaves(random, 120, 0.2), material(0x1f3218, 0x4c6a2e), 1],
  ];
  const shapes = kinds.map(([shape]) => {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(shape.pos, 3));
    g.setAttribute('tone', new T.Float32BufferAttribute(shape.tone, 1));
    g.setAttribute('bend', new T.Float32BufferAttribute(shape.bend, 1));
    g.setIndex(shape.ix);
    return g;
  });
  const pose = new T.Object3D(),
    rows = [];
  for (const { x, y, z, w, d } of beds) {
    const spots = kinds.map(() => []);
    for (let i = Math.min(60, Math.round(w * d * 8.5)); i > 0; i--) {
      const roll = random();
      spots[roll < 0.42 ? 0 : roll < 0.74 ? 1 : 2].push([
        x + (random() - 0.5) * (w - 0.42),
        z + (random() - 0.5) * (d - 0.42),
        0.62 + random() * 0.55,
        random() * 6.283,
      ]);
    }
    const row = new T.Group();
    row.userData.at = [x, z];
    kinds.forEach(([, mat], k) => {
      const mesh = new T.InstancedMesh(shapes[k], mat, spots[k].length);
      spots[k].forEach(([px, pz, s, r], i) => {
        pose.position.set(px, y - 0.01, pz);
        pose.rotation.set(0, r, 0);
        pose.scale.setScalar(s);
        pose.updateMatrix();
        mesh.setMatrixAt(i, pose.matrix);
      });
      mesh.computeBoundingSphere();
      row.add(mesh);
    });
    rows.push(row);
    scene.add(row);
  }
  // Beds past this range are a few pixels tall. Wet ground never shows them
  // clearly either, so the mirror pass skips them.
  scene.userData.plants = (view, mirror) => {
    for (const row of rows)
      row.visible = !mirror && Math.hypot(row.userData.at[0] - view.x, row.userData.at[1] - view.z) < 34;
  };
}
