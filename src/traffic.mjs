// Coastal freighter in the channel outside the freight apron. Fixed positions
// in hull space keep the bow wash, bridge windows and running lights together.
// No physics body, server state or per-frame allocations.
import * as T from 'three';

export function shipTraffic(scene) {
  const pos = [],
    tint = [],
    index = [];
  const steel = 0x495760,
    navy = 0x192f41,
    trim = 0xc6d3cc,
    white = 0xf5edd5,
    yellow = 0xf19d37,
    rust = 0xa03c29,
    glass = 0x1f3846,
    lit = 0xffcc79;
  function face(a, b, c, d, col, k = 1, mode = 0) {
    const i = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    const r = (k * (col >> 16)) / 255,
      g = (k * ((col >> 8) & 255)) / 255,
      bl = (k * (col & 255)) / 255;
    for (let j = 0; j < 4; j++) tint.push(r, g, bl, mode);
    index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  function panel(x, y, z, w, h, col, k = 1, mode = 0) {
    const a = x - w * 0.5,
      b = x + w * 0.5;
    face([a, y, z], [b, y, z], [b, y + h, z], [a, y + h, z], col, k, mode);
  }
  function box(x, y, z, w, h, d, col, k = 1, mode = 0) {
    const a = x - w * 0.5,
      b = x + w * 0.5,
      u = y + h,
      l = z - d * 0.5,
      r = z + d * 0.5;
    panel(x, y, r, w, h, col, k * 0.88, mode);
    panel(x, y, l, w, h, col, k, mode);
    face([a, u, r], [b, u, r], [b, u, l], [a, u, l], col, k * 1.17, mode);
    face([a, y, l], [a, y, r], [a, u, r], [a, u, l], col, k * 1.06, mode);
    face([b, y, l], [b, y, r], [b, u, r], [b, u, l], col, k * 0.76, mode);
    face([a, y, r], [b, y, r], [b, y, l], [a, y, l], col, k * 0.5, mode);
  }
  // The forecastle flares above the waterline, then narrows into a raked bow.
  const ribs = [
    [-41, 5, 7.2],
    [-38, 7.7, 7.2],
    [-32, 8.4, 7.2],
    [20, 8.4, 7.2],
    [28, 8.1, 7.8],
    [35, 6.4, 8.5],
    [40, 3, 9.5],
    [43, 0.2, 10],
  ];
  for (const s of [-1, 1]) {
    for (let j = 1; j < ribs.length; j++) {
      const ray = ([x, b, h], u) => [
        x - Math.max(0, x - 27) * 0.25 * (1 - u),
        -0.8 + (h + 0.8) * u,
        s * b * (0.88 + 0.12 * u),
      ];
      const a = ribs[j - 1],
        b = ribs[j];
      for (const [lo, hi, col] of [
        [0, 0.33, rust],
        [0.33, 0.95, navy],
        [0.95, 0.99, trim],
        [0.99, 1, steel],
      ]) {
        face(ray(a, lo), ray(b, lo), ray(b, hi), ray(a, hi), col, 0.8 + j * 0.029);
      }
      face(ray(a, 1), ray(b, 1), [b[0], b[2], 0], [a[0], a[2], 0], steel);
    }
    panel(-27, 5.65, s * 8.42, 9, 0.16, trim);
    for (let i = 0; i < 10; i++) panel(-31 + i * 1.1, 4.96, s * 8.42, 0.35, 0.29, steel);
  }
  box(-40.9, 0, 0, 0.22, 7.15, 10, navy);
  // The outer rows have corrugated sidewalls and edge castings. Interior
  // rows read as a single block from shore so omit the hidden faces.
  const palette = [0xba5133, 0x43728a, 0x748387, 0xca8932, 0x296564, 0x9a4633];
  for (let k = 0; k < 4; k++) {
    const x = -13.4 + k * 12;
    for (let j = 0; j < [2, 3, 3, 2][k]; j++) {
      const y = 7.21 + j * 2.68,
        col = palette[(k * 3 + j * 5) % 6];
      box(x, y, 0, 11.81, 2.61, 14.41, col);
      for (const s of [-1, 1]) {
        const z = 7.24 * s;
        panel(x, y, z, 11.81, 0.123, steel);
        for (let n = 0; n < 19; n++) panel(x - 5.57 + n * 0.612, y + 0.14, z, 0.146, 2.35, col, 0.584);
        for (const t of [-1, 1]) panel(x + 5.79 * t, y + 0.05, z, 0.166, 2.56, steel);
        if ((k + j) % 2) panel(x - 3.72, y + 1.67, z + s * 0.035, 2.58, 0.3, k === 1 ? yellow : white);
      }
    }
  }
  // Tiered house. Window rows, wing platforms, lifeboat davits, funnel,
  // foremast, radio whips and revolving signal radar stay in this batch.
  box(-29.5, 7.15, 0, 11, 11.22, 11.94, trim);
  for (let i = 0; i < 4; i++) {
    const y = 7.2 + i * 2.78;
    box(-29.5, y, 0, 11.56, 0.25, 13.1, steel);
    for (const s of [-1, 1])
      for (let j = 0; j < 6; j++)
        panel(-33.9 + j * 1.72, y + 1.06, s * 5.99, 0.9, 0.81, (i * 6 + j) % 5 === 2 ? lit : glass);
  }
  box(-28.5, 18.2, 0, 10, 0.35, 17.5, navy);
  box(-28.5, 18.55, 0, 8.86, 2.61, 16.67, white);
  box(-28.5, 21.16, 0, 9.64, 0.32, 17.44, steel);
  box(-28.5, 21.48, 0, 9.76, 0.21, 17.6, white);
  for (const s of [-1, 1]) {
    panel(-28.5, 19.37, s * 8.36, 8.55, 1.55, navy);
    for (let j = 0; j < 7; j++)
      panel(-32.13 + j * 1.21, 19.5, s * 8.39, 1.03, 1.29, j === 1 || j === 4 ? 0x4b6973 : lit, 1.14);
    box(-24.3, 18.8, s * 8.37, 0.46, 0.4, 0.36, s > 0 ? 0x6cf5b2 : 0xff4b35, 1.8);
    box(-29.5, 12.08, s * 7.2, 5.48, 1.32, 1.72, 0xf47524);
    box(-29.5, 13.4, s * 7.2, 3.5, 0.48, 1.62, trim);
    for (const a of [-1, 1]) box(-29.5 + a * 3.01, 10.11, s * 6.96, 0.24, 4.61, 0.3, white);
    box(-29.8, 21.62, s * 6.14, 0.087, 3.98, 0.087, steel);
  }
  for (let j = 0; j < 8; j++) box(-24.04, 19.41, -7.14 + 2.03 * j, 0.084, 1.38, 1.8, j % 3 ? lit : glass);
  box(-36.55, 7.27, 0, 3.91, 12.31, 4.82, navy);
  box(-36.55, 16.17, 0, 4, 2.33, 4.91, rust);
  box(-36.55, 18.5, 0, 4.02, 0.35, 4.93, white);
  for (const s of [-1, 1]) box(-36.48, 19.58, s * 1.02, 1.23, 1.64, 1.24, steel);
  for (const [x, y, h] of [
    [-28.5, 21.67, 7.05],
    [31.8, 8.15, 7.7],
  ]) {
    box(x, y, 0, 0.25, h, 0.25, steel);
    box(x, y + h * 0.61, 0, 2.4, 0.16, 3.14, trim);
    box(x, y + h, 0, 0.41, 0.44, 0.41, 0xff4125, 1.46, 1);
  }
  box(-28.5, 23.77, 0, 4.45, 0.29, 0.37, white, 1, 2);
  box(-28.5, 21.7, 0, 0.76, 2.08, 0.76, trim);
  box(32.8, 8.09, 0, 2.54, 0.62, 4.81, steel);
  // White water follows the hull rather than a clock in screen space.
  face([-92, -0.3, -14], [47, -0.3, -14], [47, -0.3, 14], [-92, -0.3, 14], 0x33536a);
  for (const s of [-1, 1])
    for (let i = 0; i < 46; i++) {
      const x = 40 - i * 2.7,
        z = s * (Math.min(8, (43 - x) * 0.41) + i * 0.12);
      const w = 0.42 + i * 0.038;
      face(
        [x, 0.11, z],
        [x - 4, 0.12, z + s * 0.44],
        [x - 6, 0.13, z + s * w],
        [x - 1, 0.08, z + s * w * 0.84],
        0xceecf3,
        1,
        3,
      );
    }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('paint', new T.Float32BufferAttribute(tint, 4));
  geo.setIndex(index);
  const clock = { value: 0 };
  const mat = new T.ShaderMaterial({
    uniforms: { clock },
    side: T.DoubleSide,
    vertexShader: `attribute vec4 paint; uniform float clock; varying vec3 pigment;
      void main(){
        vec3 p=position;
        vec3 c=paint.rgb;
        if(paint.a>.5&&paint.a<1.5)c*=.72+.85*smoothstep(.69,.99,sin(clock*3.2));
        if(paint.a>1.5&&paint.a<2.5){
          float s=sin(clock*2.1),a=cos(clock*2.1);
          p.xz=mat2(a,-s,s,a)*vec2(position.x+28.5,position.z)-vec2(28.5,0.);
        }
        if(paint.a>2.5){
          float w=sin(clock*4.5+p.x*1.4);
          p.z+=w*.33;p.y+=w*.15;c*=.77+w*.24;
        }
        vec4 view=modelViewMatrix*vec4(p,1.);
        float haze=smoothstep(10.,140.,length(view.xyz));
        pigment=mix(c,vec3(.62,.69,.74),.72*haze);
        gl_Position=projectionMatrix*view;
      }`,
    fragmentShader: `varying vec3 pigment;void main(){gl_FragColor=vec4(pigment,1.);}`,
  });
  const hull = new T.Mesh(geo, mat);
  hull.name = 'Outbound freighter';
  scene.add(hull);
  hull.position.set(20, -0.11, -68);
  // Wrap only outside the camera's far plane. Return traffic uses the other
  // channel beyond the opposite bank.
  let travel = 20,
    side = 1;
  return (dt) => {
    const t = (clock.value += dt);
    // Move at channel speed along the quay. Once behind the refinery,
    // advance through the obscured reach and reappear on the other side.
    const offscreen = T.MathUtils.smoothstep(Math.abs(travel), 121, 263);
    travel += dt * (3.42 + offscreen * 35);
    if (travel > 315) {
      travel -= 630;
      side *= -1;
    }
    hull.position.set(side * travel, -0.11 + 0.12 * Math.sin(t * 0.93), -side * 68);
    hull.rotation.set(0.005 * Math.sin(t * 0.61), side < 0 ? Math.PI : 0, 0.004 * Math.sin(t * 0.48), 'YXZ');
  };
}
