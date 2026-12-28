import * as T from 'three';
import { skies } from './surface.mjs';
import { bakedFragment, bakedVertex } from './operator.mjs';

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
        m.fragmentShader.includes('fog(respond(') ||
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
  const moving = makeShadows();
  moving.render(renderer, null, null, false);
  const [shift, lift, flip] = skies[map];
  target.lightRig = {
    depth,
    sunMatrix,
    moving,
    sky: floor.material.uniforms.skyMap.value,
    skyShift: new T.Vector3(+shift, +lift, +flip),
  };
  target.addEventListener('dispose', moving.dispose);
  for (const m of receivers) {
    const indoor = !!m.uniforms.voltage;
    m.uniforms.sunShadow = { value: depth };
    m.uniforms.sunProjection = { value: sunMatrix };
    Object.assign(m.uniforms, moving.uniforms);
    m.fragmentShader =
      `
      uniform highp sampler2DShadow sunShadow;
      uniform mat4 sunProjection;
      uniform highp sampler2DShadow actorDepth;
      uniform mat4 actorProjection;
      uniform float actorStrength;
      float silhouettes(vec3 p) {
        if(actorStrength<.001)return 1.;
        vec3 s=(actorProjection*vec4(p,1.)).xyz*.5+.5;
        float edge=max(abs(s.x-.5),abs(s.y-.5));
        if(edge>=.5)return 1.;
        float attenuation=(1.-smoothstep(.39,.50,edge))*actorStrength;
        return mix(1.,texture(actorDepth,vec3(s.xy,s.z-.00034)),attenuation);
      }
      float sunlight(vec3 p) {
        vec3 q=(sunProjection*vec4(p,1.)).xyz*.5+.5;
        float inside=step(max(abs(q.x-.5),abs(q.y-.5)),.498);
        float light=mix(1.,texture(sunShadow,vec3(q.xy,q.z-.00056)),inside);
        if(light > .01)light*=silhouettes(p);
        return light;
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
    } else if (m.fragmentShader.includes('fog(respond(')) {
      m.fragmentShader = m.fragmentShader
        .replace('fog(respond(', 'float lightHere=sunlight(wp);gl_FragColor=vec4(fog(mix(vec3(.72,.79,.86),vec3(1.),lightHere)*respond(')
        .replace('gl_FragColor=vec4(float lightHere', 'float lightHere')
        .replace(/,1\.\),wp\),1\.\);/, ',lightHere),wp),1.);');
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

// Reuse the static light field on skinned uniforms and the first-person rig.
// The two materials can outlive an arena, so swap the bindings on every map
// change without retaining references to the previous depth target.
const surfaces = new WeakMap();
const sunCode = `
  uniform highp sampler2DShadow lightField;
  uniform mat4 lightProjection;
  float exposureAt(vec3 p){
    vec3 q=(lightProjection*vec4(p,1.)).xyz*.5+.5;
    return texture(lightField,vec3(q.xy,q.z-.0004));
  }`;
export function receiveSun(material, rig) {
  if (!material?.isMeshPhongMaterial) return;
  let fields = surfaces.get(material);
  if (!fields) {
    fields = {
      lightField: { value: rig.depth },
      lightProjection: { value: rig.sunMatrix },
      skyMap: { value: rig.sky },
      skyShift: { value: rig.skyShift },
    };
    surfaces.set(material, fields);
    const baked = material.userData.baked;
    material.customProgramCacheKey = () => (baked ? 'operator' : 'field');
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, fields);
      if (baked) {
        shader.vertexShader = bakedVertex(shader.vertexShader);
        shader.fragmentShader = 'varying float vGloss;\n' + bakedFragment(shader.fragmentShader);
      }
      shader.vertexShader =
        'varying vec3 clothPosition,restPosition;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nrestPosition=position;').replace(
          '#include <project_vertex>',
          `
        #include <project_vertex>
        clothPosition=(modelMatrix*vec4(transformed,1.)).xyz;
      `,
        );
      shader.fragmentShader =
        sunCode +
        `
        varying vec3 clothPosition,restPosition;
        uniform sampler2D skyMap;uniform vec3 skyShift;
        float cell(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
        float mass(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
          return mix(mix(mix(cell(i),cell(i+vec3(1.,0.,0.)),f.x),mix(cell(i+vec3(0.,1.,0.)),cell(i+vec3(1.,1.,0.)),f.x),f.y),
            mix(mix(cell(i+vec3(0.,0.,1.)),cell(i+vec3(1.,0.,1.)),f.x),mix(cell(i+vec3(0.,1.,1.)),cell(i+vec3(1.)),f.x),f.y),f.z);}
        // Folds gather across a limb, so they are stretched around it.
        float folds(vec3 p){
          vec3 q=p*vec3(9.,21.,9.);q+=1.7*mass(p*7.);
          float a=1.-abs(2.*mass(q)-1.),b=1.-abs(2.*mass(q*2.1+7.3)-1.);
          return a*a*.72+b*b*.28;
        }
        vec3 skyLight(vec3 d){
          vec2 uv=vec2(atan(d.z,-d.x)*.15915494,.5+asin(clamp(d.y,-1.,1.))*.31830989);
          uv.x=skyShift.z>.5?skyShift.x-uv.x:uv.x+skyShift.x;uv.y-=skyShift.y;
          vec3 c=textureLod(skyMap,fract(uv),7.).rgb;
          return mix(vec3(.05,.052,.056),c*c,smoothstep(-.5,.45,d.y));
        }
        ` +
        shader.fragmentShader
        .replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        float cloth=step(vMapUv.x,.5)*step(vMapUv.y,.49),farther=length(vViewPosition);
        float crease=.55;
        if(farther<16.){
          float fadeIn=1.-smoothstep(9.,16.,farther);
          crease=folds(restPosition);
          float lift=crease*.0085*cloth+dot(diffuseColor.rgb,vec3(.33))*.0022;
          vec3 px=dFdx(vViewPosition),py=dFdy(vViewPosition);
          vec3 rx=cross(py,normal),ry=cross(normal,px);
          float det=dot(px,rx);
          vec3 slope=sign(det)*(dFdx(lift)*rx+dFdy(lift)*ry);
          normal=normalize(mix(normal,normalize(abs(det)*normal+slope),fadeIn));
          diffuseColor.rgb*=mix(1.,.74+.5*crease,cloth*fadeIn);
        }`)
        .replace(
          '#include <aomap_fragment>',
          `
        #include <aomap_fragment>
        float daylight=exposureAt(clothPosition);
        reflectedLight.directDiffuse*=mix(vec3(.16,.22,.32),vec3(1.),daylight);
        reflectedLight.directSpecular*=mix(.125,1.,daylight);
        reflectedLight.indirectDiffuse*=mix(vec3(.75,.844,.935),vec3(1.),daylight);
        vec3 worldNormal=inverseTransformDirection(normal,viewMatrix);
        reflectedLight.indirectDiffuse*=.62;
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*skyLight(worldNormal)*.62;
        // Wet cloth and plates catch the sky at a grazing angle.
        float graze=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),4.);
        ${baked ? `{
          vec3 rd=reflect(-inverseTransformDirection(normalize(vViewPosition),viewMatrix),worldNormal);
          vec2 ruv=vec2(atan(rd.z,-rd.x)*.15915494,.5+asin(clamp(rd.y,-1.,1.))*.31830989);
          ruv.x=skyShift.z>.5?skyShift.x-ruv.x:ruv.x+skyShift.x;ruv.y-=skyShift.y;
          vec3 mirror=textureLod(skyMap,fract(ruv),mix(7.,2.,vGloss)).rgb;
          reflectedLight.indirectSpecular+=mix(vec3(.03),mirror*mirror,smoothstep(-.25,.12,rd.y))*vGloss*vGloss*(.1+.6*graze)*mix(.4,1.,daylight);
        }` : ''}
        reflectedLight.indirectSpecular+=skyLight(reflect(-inverseTransformDirection(normalize(vViewPosition),viewMatrix),worldNormal))*graze*.3;
      `,
        );
    };
    material.needsUpdate = true;
  } else if (fields.lightField.value !== rig.depth) {
    fields.lightField.value = rig.depth;
    fields.lightProjection.value = rig.sunMatrix;
    fields.skyMap.value = rig.sky;
    fields.skyShift.value = rig.skyShift;
  }
}

export function shadeWeapon(root, camera, rig) {
  if (!root || rig.armed === root) return;
  rig.armed = root;
  root.traverse((item) => {
    const m = item.material,
      u = m?.uniforms;
    if (!u?.blackout || !u.heading) return;
    if (!u.lightField) {
      u.lightField = { value: rig.depth };
      u.lightProjection = { value: rig.sunMatrix };
      u.viewToWorld = { value: camera.matrixWorld };
      m.fragmentShader =
        sunCode +
        '\nuniform mat4 viewToWorld;\n' +
        m.fragmentShader.replace(
          'result+=vec3(1.,.47,.12)*glow',
          `
        float daylight=exposureAt((viewToWorld*vec4(-V,1.)).xyz);
        result*=mix(vec3(.585,.68,.825),vec3(1.),daylight);
        result+=vec3(1.,.47,.12)*glow`,
        );
      m.needsUpdate = true;
    }
    u.skyMap.value = rig.sky;
    u.skyShift.value.copy(rig.skyShift);
    u.toWorld.value = camera.matrixWorld;
    u.lightField.value = rig.depth;
    u.lightProjection.value = rig.sunMatrix;
    u.viewToWorld.value = camera.matrixWorld;
  });
}

// One instanced draw for the entire nearby squad. Ellipsoids follow the final
// bone transforms, including gait, stance, aim, recoil, gear and falls. The
// depth test lets the shadow wrap across kerbs, stairs and cover. Sheltered
// surfaces keep their existing contact lighting and skip this pass.
const limbShapes = [
  // joint, local center, three radii
  [0, 0, -0.02, 0, 0.215, 0.17, 0.15],
  [1, 0, 0.22, 0, 0.25, 0.37, 0.187],
  [1, 0, 0.3, 0.144, 0.21, 0.25, 0.125],
  [2, 0, 0.139, -0.022, 0.148, 0.187, 0.162],
  [3, 0.1, 0, -0.4, 0.056, 0.088, 0.485],
  [4, 0, -0.21, 0, 0.116, 0.29, 0.134],
  [7, 0, -0.21, 0, 0.116, 0.29, 0.134],
  [5, 0, -0.217, 0, 0.097, 0.288, 0.1],
  [8, 0, -0.217, 0, 0.097, 0.288, 0.1],
  [6, 0, -0.03, -0.067, 0.085, 0.076, 0.168],
  [9, 0, -0.03, -0.067, 0.085, 0.076, 0.168],
  [10, 0.02, -0.083, -0.13, 0.096, 0.138, 0.2],
  [13, 0.033, -0.122, -0.06, 0.1, 0.19, 0.128],
  [11, 0.108, 0.058, -0.141, 0.165, 0.1, 0.173],
  [14, -0.089, 0.077, -0.094, 0.145, 0.131, 0.139],
].map(([index, x, y, z, w, h, d]) => ({
  index,
  bind: new T.Matrix4().makeScale(w, h, d).setPosition(x, y, z),
}));
function makeShadows() {
  const size = 320,
    extent = 10;
  const camera = new T.OrthographicCamera(-extent, extent, extent, -extent, 1, 72);
  const scene = new T.Scene(),
    mesh = new T.InstancedMesh(
      new T.SphereGeometry(1, 6, 4),
      new T.MeshBasicMaterial({ colorWrite: false }),
      limbShapes.length * 24,
    );
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const depth = new T.DepthTexture(size, size, T.UnsignedIntType);
  depth.compareFunction = T.LessEqualCompare;
  depth.minFilter = depth.magFilter = T.LinearFilter;
  const target = new T.WebGLRenderTarget(size, size, { depthTexture: depth, stencilBuffer: false });
  const pose = new T.Matrix4(),
    focus = new T.Vector3(),
    forward = new T.Vector3(),
    ray = new T.Vector3(-112, 138, -92).setLength(36);
  const uniforms = {
    actorProjection: { value: new T.Matrix4() },
    actorDepth: { value: depth },
    actorStrength: { value: 0 },
  };
  let initialized = false;
  return {
    uniforms,
    render(renderer, view, actors, enabled) {
      mesh.count = 0;
      uniforms.actorStrength.value = 0;
      if (enabled) {
        view.getWorldDirection(forward);
        focus.copy(view.position).addScaledVector(forward, 3.5);
        for (const a of actors.values()) {
          if ((!a.visible && !a.userData.shadowOnly) || a.position.distanceToSquared(focus) > 15 * 15)
            continue;
          if (mesh.count + limbShapes.length > mesh.instanceMatrix.count) break;
          const bones = a.userData.bones;
          a.updateMatrixWorld(true);
          for (const limb of limbShapes) {
            pose.multiplyMatrices(bones[limb.index].matrixWorld, limb.bind);
            mesh.setMatrixAt(mesh.count++, pose);
          }
        }
      }
      if (!mesh.count && initialized) return;
      initialized = true;
      mesh.instanceMatrix.needsUpdate = true;
      camera.position.copy(focus).add(ray);
      camera.lookAt(focus);
      camera.updateMatrixWorld();
      // Snap the light-space origin to full texels as the viewer turns.
      const m = camera.matrixWorldInverse.elements,
        scale = size / (2 * extent);
      m[12] = Math.round(m[12] * scale) / scale;
      m[13] = Math.round(m[13] * scale) / scale;
      camera.matrixWorld.copy(camera.matrixWorldInverse).invert();
      camera.position.setFromMatrixPosition(camera.matrixWorld);
      camera.updateMatrixWorld();
      uniforms.actorProjection.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      uniforms.actorStrength.value = mesh.count ? 1 : 0;
      const old = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      if (!renderer.autoClear) renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(old);
    },
    dispose() {
      target.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    },
  };
}
