import * as T from 'three';
import data from './street-data.json';
import { BUILDINGS } from './interiors.mjs';

// One draw per type. Source mesh positions and UVs were quantized to 1/1000.
export function dressStreet(scene, map, city, photo, hue) {
  const poses = [[], [], []];
  for (const [x, z, w, d, h, kind] of map.blocks) {
    if (kind !== 'barrier' || Math.min(w, d) > 1.4 || (city && x >= -18)) continue;
    const alongX = w >= d,
      len = Math.max(w, d),
      thick = Math.min(w, d);
    const n = Math.max(1, Math.round(len / 1.78));
    const rows = thick > 1 ? 2 : 1;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < rows; i++) {
        const a = ((j + 0.5 - n / 2) * len) / n,
          b = ((i + 0.5 - rows / 2) * thick) / rows;
        poses[0].push([
          x + (alongX ? a : b),
          z + (alongX ? b : a),
          len / n,
          h,
          thick / rows,
          (alongX ? 0 : Math.PI / 2) + Math.PI * ((j + i) % 2),
        ]);
      }
  }
  if (city)
    for (const b of BUILDINGS)
      for (const p of b.pieces) {
        if (p.street) poses[p.street].push([p.x, p.z, p.w, p.h, p.d, b.id * 1.3 + p.z * 0.1]);
      }
  poses.forEach((places, index) => {
    if (!places.length) return;
    const [v, tri] = data[index],
      g = new T.BufferGeometry();
    const pos = [],
      uv = [],
      norm = [];
    for (let i = 0; i < v.length; i += 8) {
      pos.push(v[i] * 0.001, v[i + 1] * 0.001, v[i + 2] * 0.001);
      uv.push(v[i + 3] * 0.001, v[i + 4] * 0.001);
      norm.push(v[i + 5] * 0.001, v[i + 6] * 0.001, v[i + 7] * 0.001);
    }
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(norm, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(tri);
    g.center();
    g.computeBoundingBox();
    const size = g.boundingBox.getSize(new T.Vector3());
    g.translate(0, size.y * 0.5, 0);
    const m = new T.ShaderMaterial({
      side: index === 2 ? T.DoubleSide : T.FrontSide,
      uniforms: {
        albedo: { value: photo(['concrete_road_barrier_02', 'trashbag', 'metal_trash_can'][index]) },
        mist: hue,
      },
      vertexShader: `varying vec2 st;varying vec3 wp,n;varying float base;
      void main(){st=uv;wp=(instanceMatrix*vec4(position,1.)).xyz;
        mat3 a=mat3(instanceMatrix);n=normalize(a*(normal/vec3(dot(a[0],a[0]),dot(a[1],a[1]),dot(a[2],a[2]))));
        base=smoothstep(0.,.145,wp.y);gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);}`,
      fragmentShader: `uniform sampler2D albedo;uniform vec3 mist; varying vec2 st;varying vec3 wp,n;varying float base;
      vec3 fog(vec3 c,vec3 p){vec3 d=p-cameraPosition;return mix(c,mist,1.-exp(-dot(d,d)*.00019));}
      void main(){vec3 normal=normalize(n);vec3 light=normalize(vec3(-.56,.69,-.46));
        float f=max(dot(normal,light),0.);vec3 v=normalize(cameraPosition-wp);
        vec3 c=texture2D(albedo,st).rgb*(vec3(.67,.704,.75)+.18*normal.y+f*vec3(.58,.52,.44));
        c+=${index === 0 ? '.032' : '.145'}*pow(max(0.,dot(normal,normalize(v+light))),22.);
        c*=.49+.51*base;gl_FragColor=vec4(fog(c,wp),1.);}`,
    });
    m.userData.street = true;
    const mesh = new T.InstancedMesh(g, m, places.length),
      pose = new T.Object3D();
    places.forEach(([x, z, w, h, d, r], i) => {
      pose.position.set(x, 0, z);
      pose.rotation.y = r;
      pose.scale.set(w / size.x, h / size.y, d / size.z);
      pose.updateMatrix();
      mesh.setMatrixAt(i, pose.matrix);
    });
    scene.add(mesh);
  });
}
