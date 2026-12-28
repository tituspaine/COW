// Light, wind and tide. Motion stays in two shared meshes independent of
// render resolution. Flags sit on the outside faces of existing parapets.
import * as T from 'three';
import { BUILDINGS } from './interiors.mjs';
function fabric(scene) {
  const coords = [],
    params = [],
    index = [];
  const strips = 16;
  for (const b of BUILDINGS) {
    if (b.id % 3 !== 1 && b.id !== 6 && b.id !== 14) continue;
    const x = b.x - b.w / 2 + 0.16,
      z = b.z - Math.sign(b.z) * (b.d / 2 + 0.08),
      y = b.h + 0.12;
    const side = b.z > 0 ? 1 : 0;
    const start = coords.length / 3;
    // Two strips of triangles make a narrow mast in the same batch.
    for (const v of [
      [-0.032, 0, 0],
      [0.032, 0, 0],
      [-0.032, 2.88, 0],
      [0.032, 2.88, 0],
      [0, 0, -0.032],
      [0, 0, 0.032],
      [0, 2.88, -0.032],
      [0, 2.88, 0.032],
    ]) {
      coords.push(x + v[0], y + v[1], z + v[2]);
      params.push(-1, 0, 0);
    }
    for (const j of [start, start + 4]) index.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
    for (let i = 0; i <= strips; i++) {
      const u = i / strips;
      for (let j = 0; j < 3; j++) {
        coords.push(x, y + 2.72 - 0.41 * j, z);
        params.push(u, j * 0.5, side);
        if (i < strips && j < 2) {
          const a = start + 8 + i * 3 + j;
          index.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
        }
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(coords, 3));
  g.setAttribute('param', new T.Float32BufferAttribute(params, 3));
  g.setIndex(index);
  const mat = new T.ShaderMaterial({
    uniforms: { clock: { value: 0 } },
    side: T.DoubleSide,
    vertexShader: `attribute vec3 param; uniform float clock; varying vec3 cloth;varying vec2 shade;
    void main(){
      vec3 p=position;float u=max(param.x,0.);
      float phase=position.z*.32+clock*5.3-u*7.+param.y*.53;
      float wind=sin(clock*.84+position.z*.16+position.x*.25);
      p.x+=u*(1.94+.13*wind);
      p.y+=u*(-.39+.15*sin(phase-.65)+.18*wind);
      p.z+=u*(.33*sin(phase)+.13*sin(phase*1.72)+.54*wind);
      cloth=param;shade=vec2(.79+.14*cos(phase)+.12*cos(phase*1.72),smoothstep(18.,99.,distance(p,cameraPosition)));
      gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
    }`,
    fragmentShader: `varying vec3 cloth;varying vec2 shade;
    void main(){
      float stripe=step(.48,cloth.x)*step(cloth.x,.59);
      vec3 fabric=mix(cloth.z<.5?vec3(.086,.39,.42):vec3(.83,.22,.055),vec3(.96,.86,.68),stripe);
      vec3 c=cloth.x<0.?vec3(.16,.19,.2):fabric*shade.x;
      gl_FragColor=vec4(mix(c,vec3(.415,.501,.55),shade.y),1.);
    }`,
  });
  scene.add(new T.Mesh(g, mat));
  return mat.uniforms.clock;
}
function flock(scene) {
  const v = [],
    spec = [];
  // Local x runs along the wing span, z faces toward the tail.
  for (let id = 0; id < 17; id++) {
    const tri = (a, b, c, shade) => {
      for (const p of [a, b, c]) {
        v.push(...p);
        spec.push(id, shade);
      }
    };
    tri([-0.06, 0, 0.26], [0.06, 0, 0.26], [0, 0.026, -0.26], 0.91);
    tri([-0.056, 0, 0.08], [0.056, 0, 0.08], [0, -0.052, -0.22], 0.7);
    for (const side of [-1, 1]) {
      const a = [0, 0, -0.088],
        b = [0.39 * side, 0.025, -0.106],
        c = [0.42 * side, 0.027, 0.044],
        d = [0, 0, 0.148];
      tri(a, b, c, 0.91);
      tri(c, d, a, 0.88);
      tri(b, [0.78 * side, -0.042, 0.15], c, 0.27);
      tri([0, 0, 0.18], [side * 0.118, 0.02, 0.31], [0, 0, 0.31], 0.52);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(v, 3));
  geo.setAttribute('spec', new T.Float32BufferAttribute(spec, 2));
  const material = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { clock: { value: 0 }, alarm: { value: 0 } },
    vertexShader: `attribute vec2 spec;uniform float clock,alarm; varying vec3 shade;
    void main(){
      float id=spec.x;
      float phase=clock*.161+id*.193+step(7.5,id)*1.54;
      float r=32.+sin(id*15.)*5.;
      vec3 p=position;
      float wave=clock*(10.3+.19*id)+id;
      float flap=max(alarm,smoothstep(.04,.55,sin(clock*.57+id)));
      float up=flap*sin(wave)*.61;
      float tip=max(abs(p.x)-.37,0.);
      p.y+=abs(p.x)*(.12+up)+tip*(sin(wave-1.4)*.5*flap-.28)+p.x*(.28+.24*sin(clock*.92+id));
      p.x*=1.-.41*up*up;
      vec2 radial=vec2(cos(phase),sin(phase));
      p.xz=vec2(1.,0.)+radial*(r+p.x)+vec2(radial.y,-radial.x)*p.z;
      p.y+=14.+2.9*sin(id*16.)+1.18*sin(phase*3.)+alarm*1.4;
      float haze=smoothstep(12.,82.,distance(cameraPosition,p));
      shade=mix(vec3(.63,.68,.74)*spec.y,vec3(.415,.501,.55),haze);
      gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
    }`,
    fragmentShader: `varying vec3 shade;void main(){gl_FragColor=vec4(shade,1.);}`,
  });
  const birds = new T.Mesh(geo, material);
  birds.frustumCulled = false;
  scene.add(birds);
  return material.uniforms;
}
export function waterfront(scene) {
  const flags = fabric(scene),
    birds = flock(scene);
  let t = 0,
    alarm = 0;
  return {
    disturb() {
      alarm = 1;
    },
    tick(dt, reduced) {
      t += dt * (reduced ? 0.24 : 1);
      flags.value = birds.clock.value = t;
      alarm *= Math.exp(-dt * 1.6);
      birds.alarm.value += (Math.min(1, alarm * 2) - birds.alarm.value) * (1 - Math.exp(-dt * 3));
    },
  };
}
