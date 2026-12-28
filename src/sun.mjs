import * as T from 'three';

// Capture only immutable geometry, once per map load. A shadow sampler
// filters four hardware depth comparisons at the cost of one texture lookup.
// Keep moving shutters, glass, doors, actors, foam and the ferry out of the bake.
export function bakeSun(renderer, scene, floor, map) {
  const city = map === 'crossing',
    half = city ? 99 : 64,
    size = city ? 1536 : 1024;
  const focus = new T.Vector3(city ? -21 : 0, 2, 0);
  const sun = new T.OrthographicCamera(-half, half, half, -half, 1, 390);
  sun.position.copy(focus).add(new T.Vector3(-112, 138, -92));
  sun.lookAt(focus);
  sun.updateMatrixWorld();
  const sunMatrix = new T.Matrix4().multiplyMatrices(sun.projectionMatrix, sun.matrixWorldInverse);
  const depth = new T.DepthTexture(size, size, T.UnsignedIntType);
  depth.compareFunction = T.LessEqualCompare;
  depth.minFilter = depth.magFilter = T.LinearFilter;
  const target = new T.WebGLRenderTarget(size, size, { depthTexture: depth, stencilBuffer: false });
  const old = renderer.getRenderTarget();
  const sources = new T.Scene();
  const mat = new T.MeshBasicMaterial({ side: T.DoubleSide, colorWrite: false });
  const receivers = new Set([floor.material]);
  for (const item of scene.children) {
    if (!item.isMesh || item === floor || item.material?.transparent) continue;
    const m = item.material;
    if (
      !m?.isShaderMaterial ||
      !(
        (m.uniforms.voltage && m.uniforms.aidReady) ||
        m.fragmentShader.includes('fog(c,wp)') ||
        m.userData.street
      )
    )
      continue;
    receivers.add(m);
    // Reuse the original vertex buffers without moving meshes between parents.
    const solid = item.isInstancedMesh
      ? new T.InstancedMesh(item.geometry, mat, item.count)
      : new T.Mesh(item.geometry, mat);
    if (item.isInstancedMesh) solid.instanceMatrix = item.instanceMatrix;
    item.updateMatrixWorld();
    solid.matrixAutoUpdate = false;
    solid.matrix.copy(item.matrixWorld);
    sources.add(solid);
  }
  try {
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(sources, sun);
  } finally {
    renderer.setRenderTarget(old);
    mat.dispose();
    sources.clear();
  }
  for (const m of receivers) {
    const indoor = !!m.uniforms.voltage;
    m.uniforms.sunShadow = { value: depth };
    m.uniforms.sunProjection = { value: sunMatrix };
    m.fragmentShader =
      `
      uniform highp sampler2DShadow sunShadow;
      uniform mat4 sunProjection;
      float sunlight(vec3 p) {
        vec3 q=(sunProjection*vec4(p,1.)).xyz*.5+.5;
        float inside=step(max(abs(q.x-.5),abs(q.y-.5)),.498);
        return mix(1.,texture(sunShadow,vec3(q.xy,q.z-.00056)),inside);
      }
    ` + m.fragmentShader;
    if (indoor) {
      m.fragmentShader = m.fragmentShader.replace(
        'vec3 lit=c*light;',
        `
        vec3 lit=c*light;
        if(abs(kind-10.)>.45 && abs(kind-16.)>.45){
          float sun=sunlight(pos);
          lit*=mix(vec3(.89,.928,.965),vec3(1.18,1.108,1.022),sun);
        }
      `,
      );
    } else {
      m.fragmentShader = m.fragmentShader.replace(
        'fog(c,wp)',
        'fog(c*mix(vec3(.696,.767,.834),vec3(1.),sunlight(wp)),wp)',
      );
    }
    m.needsUpdate = true;
  }
  return target;
}
