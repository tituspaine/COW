import { shipTraffic } from './traffic.mjs';
import { bakeSun, receiveSun, shadeWeapon } from './sun.mjs';
import { waterfront } from './waterfront.mjs';
import { BUILDINGS, nearBuilding } from './interiors.mjs';
import * as T from 'three';
import { stats } from './armory.mjs';
import { angle, clamp, MAPS, WEAPONS } from './sim.mjs';
import { createFinish, WEAPON_DEPTH } from './finish.mjs';
import { terrain, preload } from './terrain.mjs';
import { installEquipment, throwableGeometry } from './equipment.mjs';
const V = T.Vector3;
const damp = (a, b, s, t) => a + (b - a) * (1 - Math.exp(-s * t));
const shotColor = new T.Color();
function release(root) {
  root?.traverse((o) => {
    if (o.isInstancedMesh) o.dispose();
    if (!o.geometry?.userData?.equipmentShared) o.geometry?.dispose();
    o.userData?.model?.skeleton?.dispose();
    if (o.material && !o.material.userData.equipmentShared) {
      const u = o.material.uniforms;
      for (const k of ['lightmap', 'albedo'])
        if (u?.[k]?.value && !u[k].value.userData.keep) u[k].value.dispose();
      if (o.material.userData.disposableTexture) o.material.map?.dispose();
      o.material.dispose();
    }
  });
}
// Tileable turbulence for smoke. The camera can enter the volume, so use the
// ray's front surface as its depth, not the face of a billboard. The server's
// changing radius remains the occlusion boundary on every quality setting.
function smokeField(scene) {
  const n = 128,
    samples = new Uint8Array(n * n);
  let seed = 93772;
  for (const pitch of [4, 8, 16, 32, 64]) {
    const noise = Float32Array.from(
      { length: pitch * pitch },
      () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296,
    );
    const value = (x, y) => noise[(x % pitch) + (y % pitch) * pitch];
    const weight = 112 * Math.pow(4 / pitch, 0.74);
    for (let j = 0; j < n * n; j++) {
      const x = ((j % n) * pitch) / n,
        y = (Math.floor(j / n) * pitch) / n,
        i = Math.floor(x),
        k = Math.floor(y);
      const a = (x - i) ** 2 * (3 - 2 * (x - i)),
        b = (y - k) ** 2 * (3 - 2 * (y - k));
      samples[j] += Math.round(
        weight *
          ((value(i, k) * (1 - a) + value(i + 1, k) * a) * (1 - b) +
            (value(i, k + 1) * (1 - a) + value(i + 1, k + 1) * a) * b),
      );
    }
  }
  const noise = new T.DataTexture(samples, n, n, T.RedFormat);
  noise.wrapS = noise.wrapT = T.RepeatWrapping;
  noise.magFilter = noise.minFilter = T.LinearFilter;
  noise.needsUpdate = true;
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.BackSide,
    uniforms: { albedo: { value: noise }, clock: { value: 0 } },
    vertexShader: `
    varying vec3 point,center; varying float radius;
    void main(){
      center=instanceMatrix[3].xyz;
      radius=instanceMatrix[0][0];
      point=center+position*(radius*1.22);
      gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
    }`,
    fragmentShader: `
    varying vec3 point,center; varying float radius;
    uniform mat4 projectionMatrix;
    uniform sampler2D albedo;
    uniform float clock;
    void main(){
      vec3 v=normalize(point-cameraPosition),to=center-cameraPosition;
      float d=dot(to,v),r2=radius*radius;
      // Thin, turbulent wisps around a dense server-authoritative core.
      float miss2=max(0.,dot(to,to)-d*d);
      float h2=r2*1.3456-miss2;
      if(h2<=0.)discard;
      float h=sqrt(h2),nearT=max(0.,d-h),len=d+h-nearT;
      if(len<=0.)discard;
      vec3 entry=cameraPosition+nearT*v;
      vec4 clip=projectionMatrix*viewMatrix*vec4(entry,1.);
      gl_FragDepth=clip.w>.055?max(0.,clip.z/clip.w*.5+.5):0.;
      vec3 local=(entry-center+v*min(.75,len*.31))/radius;
      vec2 p=vec2(local.x+local.z*.81,local.y-.22*local.x+.3*local.z)+center.xz*.15;
      float t=clock*.037;
      float a=texture2D(albedo,p*.31-vec2(t*.6,t)).r;
      float b=texture2D(albedo,p*.85+vec2(a*.18+t*.26,-t*1.51)).r;
      float c=texture2D(albedo,p*1.8-vec2(t*.18,2.31*t+b*.28)).r;
      float f=.54*a+.31*b+.15*c;
      float light=clamp(.48+.27*local.y-.1*local.x+1.26*(f-.45),0.,1.);
      vec3 color=mix(vec3(.197,.216,.224),vec3(.765,.786,.79),light);
      float edge=1.-smoothstep(.81,1.16,sqrt(miss2)/radius-(f-.475)*.72);
      edge*=smoothstep(0.,.42,len/radius);
      edge=max(edge,1.-smoothstep(.7,1.,dot(to,to)/r2));
      float density=1.-exp(-len*(2.9+f*1.4));
      gl_FragColor=vec4(color,density*edge);
    }`,
  });
  const mesh = new T.InstancedMesh(new T.SphereGeometry(1, 15, 12), mat, 24);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.visible = false;
  mesh.renderOrder = 2;
  scene.add(mesh);
  return mesh;
}

export class World {
  constructor(canvas, quality = 'auto') {
    const r = (this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    }));
    r.outputColorSpace = T.SRGBColorSpace;
    r.toneMapping = T.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.19;
    this.finish = createFinish(r);
    this.camera = new T.PerspectiveCamera(70, innerWidth / innerHeight, 0.055, 178);
    this.camera.rotation.order = 'YXZ';
    this.weaponScene = new T.Scene();
    this.weaponCamera = new T.PerspectiveCamera(62, innerWidth / innerHeight, 0.02, 10);
    this.weaponScene.add(new T.HemisphereLight(0xd8efff, 0x645c52, 2.5));
    let wl = new T.DirectionalLight(0xffe3bc, 2.4);
    wl.position.set(-4, 4, -2);
    this.weaponScene.add(wl);
    this.actors = new Map();
    this.kick = this.flash = this.bob = this.aimBlend = this.duck = this.roll = this.death = 0;
    this.cap = 1.48;
    this.frame = 0;
    this.slow = 0;
    this.good = 0;
    this.setQuality(quality);
    this.reflectCam = new T.PerspectiveCamera();
    this.reflectPt = new V();
    this.poseVolume = new T.Frustum();
    this.viewProj = new T.Matrix4();
    this.poseBounds = new T.Sphere(new V(), 1.85);
    this.axis = new V(0, -1, 0);
    this.rt = new T.WebGLRenderTarget(320, 160, { depthBuffer: true, stencilBuffer: false });
    this.markV = new V();
    this.projected = new V();
    this.speedRatio = 0;
    this.resizeListener = () => this.resize();
    addEventListener('resize', this.resizeListener);
  }
  resize() {
    this.camera.aspect = this.weaponCamera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.weaponCamera.updateProjectionMatrix();
    this.renderer.setDrawingBufferSize(
      innerWidth,
      innerHeight,
      Math.min(
        this.scale,
        Math.sqrt((this.quality === 'high' ? 2750000 : 1580000) / (innerWidth * innerHeight)),
      ),
    );
  }
  setQuality(q) {
    this.quality = q;
    this.scale =
      q === 'low' ? 0.84 : q === 'high' ? Math.min(devicePixelRatio, 1.9) : Math.min(devicePixelRatio, 1.36);
    this.mirror = q !== 'low';
    this.good = this.slow = 0;
    this.resize();
  }
  adapt(fps) {
    if (this.quality !== 'auto' || document.hidden) return;
    let previous = this.scale;
    if (fps < 49) {
      this.good = 0;
      this.slow++;
      if (fps < 38 || this.slow >= 2) this.mirror = false;
      this.scale = Math.max(0.72, this.scale * (fps < 20 ? 0.65 : fps < 35 ? 0.79 : 0.92));
    } else if (fps >= 57) {
      this.slow = 0;
      if (++this.good >= 4) {
        this.good = 0;
        this.scale = Math.min(this.cap, devicePixelRatio, this.scale + 0.07);
        if (this.scale >= Math.min(1.18, devicePixelRatio)) this.mirror = true;
      }
    }
    if (previous !== this.scale) this.resize();
  }
  build(name) {
    this.kick = this.flash = this.bob = this.aimBlend = this.duck = this.roll = this.death = 0;
    if (this.mapName === name) {
      this.clearActors();
      this.ordnance({});
      this.detonationAge = 1;
      this.fireball.visible = false;
      if (this.glove) this.glove.root.visible = false;
      for (const item of this.payloads) item.visible = false;
      this.drops([]);
      this.scars.count = 0;
      this.scar = 0;
      this.particles.fill(0);
      this.tracers.fill(0);
      return;
    }
    this.sunTarget?.dispose();
    release(this.scene);
    this.actors.clear();
    this.zone = null;
    this.tags = null;
    this.dropList = [];
    this.mapName = name;
    this.levelTextures = preload(name);
    const snow = name === 'meridian',
      scene = (this.scene = new T.Scene());
    scene.background = new T.Color(0xb5c0ca);
    scene.fog = new T.FogExp2(snow ? 0xc3cedb : 0x9cabb4, 0.012);
    scene.add(new T.HemisphereLight(0xe2efff, 0x73665a, 2.26));
    let sun = new T.DirectionalLight(0xffe4bd, 2.8);
    sun.position.set(-112, 138, -92);
    scene.add(sun);
    this.floor = terrain(scene, name);
    this.harbor = name === 'crossing' ? waterfront(scene) : null;
    this.floor.material.uniforms.mirror.value = this.rt.texture;
    this.sunTarget = bakeSun(this.renderer, scene, this.floor, name);
    this.traffic = name === 'harbor' ? shipTraffic(scene) : null;
    this.newEffects();
    this.weatherGeo = new T.BufferGeometry();
    let pts = new Float32Array(380 * 6);
    for (let j = 0; j < pts.length; j += 6) {
      let x = Math.random() * 34,
        z = Math.random() * 34,
        y = Math.random() * 11;
      pts.set([x, y, z, x, y, z], j);
    }
    this.weatherGeo.setAttribute('position', new T.BufferAttribute(pts, 3));
    this.weather = new T.LineSegments(
      this.weatherGeo,
      new T.ShaderMaterial({
        uniforms: { time: { value: 0 } },
        transparent: true,
        depthWrite: false,
        vertexShader: `uniform float time;void main(){
    vec3 p=position;
    p.xz=mod(p.xz-cameraPosition.xz-vec2(time*.64,0.),34.)+cameraPosition.xz-17.;
    p.y=mod(p.y-time*${snow ? '1.65' : '9.'},11.);
    p+=float(gl_VertexID%2)*vec3(.019,${snow ? '.05' : '.28'},.012);gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
   }`,
        fragmentShader: `void main(){gl_FragColor=vec4(.86,.92,1.,${snow ? '.53' : '.21'});}`,
      }),
    );
    this.weather.frustumCulled = false;
    scene.add(this.weather);
  }
  async warmup(current) {
    // Keep shader compilation and the first material upload off the match clock.
    const r = this.renderer;
    const ghost = this.makeActor({
      id: 'preview',
      x: 0,
      z: 31,
      team: 0,
      weapon: this.gear.id,
      yaw: 0,
      hp: 100,
    });
    receiveSun(ghost.userData.model.material, this.sunTarget.lightRig);
    shadeWeapon(this.weaponRig, this.camera, this.sunTarget.lightRig);
    this.camera.position.set(0, 1.63, 34);
    this.camera.rotation.set(0, 0, 0);
    this.weaponRig.position.set(0.2, -0.2, -0.28);
    this.weaponRig.rotation.set(0, 0, 0);
    if (r.extensions.has('KHR_parallel_shader_compile'))
      await Promise.all([
        r.compileAsync(this.scene, this.camera),
        r.compileAsync(this.weaponScene, this.weaponCamera),
      ]);
    // On a cold map switch, WebGL compilation may finish before the new
    // photo layers decode. Keep the loading screen up briefly to avoid
    // rendering an untextured black sky or street on the first frame.
    const until = performance.now() + 1750;
    while (current() && performance.now() < until && this.levelTextures.some((tex) => !tex.image)) {
      await new Promise((done) => setTimeout(done, 20));
    }
    if (!current()) return;
    r.autoClear = true;
    r.render(this.scene, this.camera);
    r.autoClear = false;
    r.clearDepth();
    r.render(this.weaponScene, this.weaponCamera);
    release(ghost);
    this.scene.remove(ghost);
    this.actors.delete('preview');
  }
  clearActors() {
    for (let a of this.actors.values()) {
      this.scene.remove(a);
      release(a);
    }
    this.actors.clear();
  }
  setRule(rule) {
    this.rule = rule;
    if (this.zone) {
      this.scene.remove(this.zone);
      release(this.zone);
      this.zone = null;
    }
    if (rule === 'sabotage') {
      this.zone = new T.Group();
      for (let i = 0; i < 2; i++) {
        const site = new T.Mesh(
          new T.RingGeometry(0.955, 1, 64),
          new T.MeshBasicMaterial({
            transparent: true,
            opacity: 0.77,
            side: T.DoubleSide,
            depthWrite: false,
            color: 0xffce62,
          }),
        );
        site.rotation.x = -Math.PI / 2;
        site.visible = false;
        this.zone.add(site);
      }
      this.scene.add(this.zone);
    }
    if (rule === 'control' || rule === 'crossing' || rule === 'district' || rule === 'patrol') {
      this.zone = new T.Mesh(
        new T.RingGeometry(5.31, 5.5, 80),
        new T.MeshBasicMaterial({
          color: 0xf3cc63,
          transparent: true,
          opacity: 0.78,
          side: T.DoubleSide,
          depthWrite: false,
        }),
      );
      this.zone.rotation.x = -Math.PI / 2;
      this.zone.position.y = 0.039;
      this.scene.add(this.zone);
    }
  }
  ordnance(s) {
    this.smokeState = s.smokes || [];
    this.thrownState = s.projectiles || [];
    if (this.clouds) this.clouds.visible = !!this.smokeState.length;
    if (!this.thrownState.length) this.itemTracks.clear();
    for (const id of this.itemTracks.keys()) {
      if (!this.thrownState.some((p) => p.id === id)) this.itemTracks.delete(id);
    }
    // Interpolate the authoritative ballistic samples, preserving wall bounces.
    for (const p of this.thrownState) {
      if (!this.itemTracks.has(p.id)) this.itemTracks.set(p.id, new T.Vector3(p.x, p.y, p.z));
    }
  }
  moveOrdnance(dt, t, reduced) {
    const clouds = this.clouds;
    clouds.count = Math.min(24, this.smokeState.length);
    clouds.visible = clouds.count > 0;
    if (clouds.visible) {
      clouds.material.uniforms.clock.value = reduced ? 0 : t % 1000;
      for (let i = 0; i < clouds.count; i++) {
        const c = this.smokeState[i];
        const r = Math.max(0.01, c.radius);
        this.orbit.makeScale(r, r, r).setPosition(c.x, c.y, c.z);
        clouds.setMatrixAt(i, this.orbit);
      }
      clouds.instanceMatrix.needsUpdate = true;
    }
    for (const m of this.payloads) m.count = 0;
    for (const p of this.thrownState) {
      const pos = this.itemTracks.get(p.id);
      if (!pos) continue;
      const m = this.payloads[p.kind === 'frag' ? 1 : 0];
      if (m.count >= 24) continue;
      const r = this.itemPose;
      pos.x = damp(pos.x, p.x, 38, dt);
      pos.y = damp(pos.y, p.y, 38, dt);
      pos.z = damp(pos.z, p.z, 38, dt);
      r.position.copy(pos);
      r.rotation.set(p.ttl * 11.72, p.id * 0.4, p.ttl * 5.77);
      const size = clamp(pos.distanceTo(this.camera.position) * 0.118, 1.07, 1.85);
      r.scale.setScalar(size);
      r.updateMatrix();
      m.setMatrixAt(m.count++, r.matrix);
    }
    for (const m of this.payloads) {
      m.visible = m.count > 0;
      if (m.visible) m.instanceMatrix.needsUpdate = true;
    }
    this.detonationAge += dt;
    this.fireball.visible = this.detonationAge < 0.36;
    if (this.fireball.visible) {
      const age = this.detonationAge;
      this.fireball.position.y += dt * 1.35;
      this.fireball.scale.setScalar(0.87 + 4.7 * age);
      this.fireball.material.opacity = (1 - age / 0.36) ** 2 * 0.92;
    }
  }
  detonate(e, reduced) {
    if (!Number.isFinite(e.x + e.y + e.z)) return;
    const flash = this.floor.userData.interior?.flash;
    if (!reduced && flash) flash.set(e.x, e.y + 0.22, e.z, 1);
    this.detonationAge = reduced ? 1 : 0;
    this.fireball.position.set(e.x, e.y + 0.21, e.z);
    const pieces = reduced ? 8 : 52;
    for (let j = 0; j < pieces; j++) {
      const k = (this.pi++ % 112) * 10,
        angle = j * 2.4;
      const glint = j % 3 === 0 && !reduced,
        speed = (glint ? 11 : 5) * (0.5 + Math.random());
      this.particles.set(
        [
          e.x,
          e.y + 0.09,
          e.z,
          Math.sin(angle) * speed,
          Math.random() * (glint ? 8 : 4) + 1,
          Math.cos(angle) * speed,
          glint ? 1 : 0.33,
          glint ? 0.68 : 0.29,
          glint ? 0.23 : 0.26,
          0.26 + Math.random() * 0.46,
        ],
        k,
      );
    }
  }

  drops(list = []) {
    this.dropList = list;
    if (!this.tags && list.length) {
      const shape = new T.BoxGeometry(0.27, 0.39, 0.059);
      this.tags = new T.InstancedMesh(shape, new T.MeshBasicMaterial({ toneMapped: false }), 64);
      this.tags.frustumCulled = false;
      this.tagPose = new T.Object3D();
      this.tagColor = new T.Color();
      this.scene.add(this.tags);
    }
    if (this.tags) {
      this.tags.count = Math.min(64, list.length);
      for (let i = 0; i < this.tags.count; i++)
        this.tags.setColorAt(i, this.tagColor.setHex(list[i].team ? 0xff7534 : 0x4bd2ff));
      if (this.tags.instanceColor) this.tags.instanceColor.needsUpdate = true;
    }
  }
  zoneState(zone) {
    if (!zone) return;
    if (zone.shutters && this.mapName === 'crossing') {
      if (this.previousStage > (zone.phase ?? zone.leg)) this.scar = this.scars.count = 0;
      this.previousStage = zone.phase ?? zone.leg;
      this.powerOff = zone.powerOff || 0;
      this.floor.userData.crossing.sync(zone, this.rule === 'district');
      this.floor.userData.interior.sync(zone.broken, zone.powerOff, zone.aidMask);
    }
    if (!this.zone) return;
    if (this.rule === 'sabotage') {
      this.zone.children.forEach((ring, i) => {
        const site = zone.sites?.[i];
        ring.visible = !!site && (zone.planted < 0 || zone.planted === i);
        if (!ring.visible) return;
        ring.position.set(site.x, 0.04, site.z);
        ring.scale.setScalar(site.radius);
        ring.material.color.setHex(zone.planted === i ? 0xff5733 : zone.site === i ? 0x87e7cf : 0xffce62);
      });
      return;
    }
    this.zone.position.set(zone.x || 0, 0.039, zone.z || 0);
    if (zone.radius) this.zone.scale.setScalar(zone.radius / 5.5);
    this.zone.material.color.setHex(
      zone.contested ? 0xf3cc63 : zone.owner === 0 ? 0x54c3ff : zone.owner === 1 ? 0xff7245 : 0xf3cc63,
    );
  }
  newEffects() {
    this.clouds = smokeField(this.scene);
    this.orbit = new T.Matrix4();
    this.itemPose = new T.Object3D();
    this.itemTracks = new Map();
    this.smokeState = [];
    this.thrownState = [];
    this.payloads = [true, false].map((smoke) => {
      const geo = throwableGeometry(smoke);
      delete geo.userData.equipmentShared;
      const mesh = new T.InstancedMesh(
        geo,
        new T.MeshPhongMaterial({ vertexColors: true, shininess: 8 }),
        24,
      );
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.count = 0;
      this.scene.add(mesh);
      return mesh;
    });
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d'),
      glow = ctx.createRadialGradient(64, 64, 1, 64, 64, 64);
    glow.addColorStop(0, '#ffffee');
    glow.addColorStop(0.17, '#ffe394f0');
    glow.addColorStop(0.53, '#ff7736a6');
    glow.addColorStop(1, '#b7360000');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 128, 128);
    const material = new T.SpriteMaterial({
      map: new T.CanvasTexture(canvas),
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    material.userData.disposableTexture = true;
    this.fireball = new T.Sprite(material);
    this.fireball.visible = false;
    this.detonationAge = 1;
    this.scene.add(this.fireball);

    // Static impact marks use a single bounded instanced draw per level.
    this.scar = 0;
    this.scars = new T.InstancedMesh(
      new T.IcosahedronGeometry(0.043, 0),
      new T.MeshBasicMaterial({ color: 0x241f1b, toneMapped: false }),
      88,
    );
    this.scars.count = 0;
    this.scars.frustumCulled = false;
    this.scene.add(this.scars);
    this.scarPose = new T.Object3D();
    this.particles = new Float32Array(112 * 10);
    this.tracers = new Float32Array(14 * 7);
    this.pi = this.ti = 0;
    let geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(112 * 3), 3));
    geo.setAttribute('color', new T.BufferAttribute(new Float32Array(112 * 4), 4));
    this.sparks = new T.Points(
      geo,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: `attribute vec4 color;varying vec4 c;void main(){c=color;vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;gl_PointSize=clamp(42./-p.z,1.5,20.);}`,
        fragmentShader: `varying vec4 c;void main(){gl_FragColor=vec4(c.rgb,c.a*max(0.,1.-length(gl_PointCoord-.5)*2.));}`,
      }),
    );
    this.sparks.frustumCulled = false;
    this.scene.add(this.sparks);
    geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(14 * 6), 3));
    this.trails = new T.LineSegments(
      geo,
      new T.LineBasicMaterial({ color: 0xffd38b, transparent: true, opacity: 0.61, depthWrite: false }),
    );
    this.trails.frustumCulled = false;
    this.scene.add(this.trails);
  }
  pop(id, reduced) {
    this.kick = Math.min(
      0.094,
      this.kick + (id === 'ROOK' ? 0.058 : id === 'ARK' ? 0.038 : id === 'TERN' ? 0.068 : 0.048),
    );
    this.flash = reduced ? 0 : 0.041;
  }
  applyEvent(e, me, reduced, feedback = true) {
    if (e.type === 'blast') return this.detonate(e, reduced);
    if (e.type === 'throw' && e.id === me) this.throwKind = e.kind;
    if (e.type === 'break' && !reduced) this.floor.userData.interior?.hit(e);
    if (e.type !== 'shot') return;
    if (e.id === me && feedback) this.pop(e.weapon, reduced);
    let dx = -Math.sin(e.yaw),
      dz = -Math.cos(e.yaw),
      dy = Math.tan(e.pitch),
      h = e.y ?? 1.52;
    let x = e.x + dx * e.distance,
      y = h + dy * e.distance,
      z = e.z + dz * e.distance;
    if (e.id !== me && !reduced) {
      let d = Math.max(0.6, e.distance - Math.min(9, e.distance * 0.79));
      this.tracers.set([e.x + d * dx, h + dy * d - 0.05, e.z + d * dz, x, y, z, 0.072], (this.ti++ % 14) * 7);
    }
    if (this.harbor && !reduced && e.id !== me) {
      // Propagate short pulses from nearby discharges through the room
      // material. A nearby shot takes precedence over more distant fire.
      const glow = this.floor.userData.interior.flash;
      const distance = Math.hypot(e.x - this.camera.position.x, e.z - this.camera.position.z);
      if (distance < 16 && glow && glow.w < 0.81)
        glow.set(e.x + dx * 0.5, h + dy * 0.5, e.z + dz * 0.5, 0.77);
    }
    if (e.surface === 'air') return;
    if (!e.hit && (e.surface === 'wall' || e.surface === 'ground') && Number.isFinite(x + y + z)) {
      const m = this.scarPose;
      m.position.set(x - dx * 0.012, y - dy * 0.012, z - dz * 0.012);
      m.scale.set(1, e.surface === 'ground' ? 0.24 : 0.88, 1);
      m.rotation.y = Math.random() * 6;
      m.updateMatrix();
      this.scars.setMatrixAt(this.scar++ % 88, m.matrix);
      this.scars.count = Math.min(this.scar, 88);
      this.scars.instanceMatrix.needsUpdate = true;
    }
    for (let i = 0; i < (reduced ? 2 : e.surface === 'cabinet' ? 18 : e.hit ? 10 : 7); i++) {
      const c =
        e.hit && !reduced
          ? 0x93211b
          : e.surface === 'cabinet' && !reduced
            ? i % 2
              ? 0x8aeaff
              : 0xffd75e
            : i < 3 && !reduced
              ? 0xffc86f
              : 0xbfb6a3;
      const k = (this.pi++ % 112) * 10;
      this.particles.set(
        [
          x - dx * 0.12,
          y,
          z - dz * 0.12,
          (Math.random() - 0.5) * 2.8 - dx * 0.5,
          Math.random() * 2.4,
          (Math.random() - 0.5) * 2.8 - dz * 0.5,
          (c >> 16) / 255,
          ((c >> 8) & 255) / 255,
          (c & 255) / 255,
          0.3 + Math.random() * 0.15,
        ],
        k,
      );
    }
  }
  stepEffects(dt) {
    const a = this.sparks.geometry.attributes,
      ps = this.particles;
    let n = 0;
    for (let k = 0; k < ps.length; k += 10)
      if (ps[k + 9] > 0) {
        ps[k + 4] -= dt * 7;
        ps[k + 9] -= dt;
        for (let i = 0; i < 3; i++) ps[k + i] += dt * ps[k + i + 3];
        a.position.setXYZ(n, ps[k], ps[k + 1], ps[k + 2]);
        a.color.setXYZW(n++, ps[k + 6], ps[k + 7], ps[k + 8], Math.min(1, ps[k + 9] * 4));
      }
    this.sparks.visible = n > 0;
    if (n) {
      a.position.needsUpdate = a.color.needsUpdate = true;
      this.sparks.geometry.setDrawRange(0, n);
    }
    let b = this.trails.geometry.attributes.position,
      p = this.tracers;
    n = 0;
    for (let k = 0; k < p.length; k += 7)
      if (p[k + 6] > 0) {
        b.setXYZ(n++, p[k], p[k + 1], p[k + 2]);
        b.setXYZ(n++, p[k + 3], p[k + 4], p[k + 5]);
        p[k + 6] -= dt;
      }
    this.trails.visible = n > 0;
    if (n) {
      b.needsUpdate = true;
      this.trails.geometry.setDrawRange(0, n);
    }
  }
  reflection() {
    const u = this.floor.material.uniforms;
    if (!this.mirror || this.indoors || this.mapName === 'meridian') {
      u.mirrorPower.value = 0;
      return;
    }
    if (u.mirrorPower.value && this.frame % (this.quality === 'high' ? 2 : 3)) return;
    const c = this.camera,
      r = this.reflectCam;
    r.position.copy(c.position);
    r.position.y *= -1;
    c.getWorldDirection(this.reflectPt);
    this.reflectPt.y *= -1;
    this.reflectPt.add(r.position);
    r.up.set(0, 1, 0);
    r.lookAt(this.reflectPt);
    r.fov = c.fov + 11;
    r.aspect = c.aspect;
    r.far = c.far;
    r.updateProjectionMatrix();
    r.updateMatrixWorld();
    u.proj.value.multiplyMatrices(r.projectionMatrix, r.matrixWorldInverse);
    this.floor.visible = false;
    this.scene.userData.plants?.(c.position, true);
    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(this.scene, r);
    this.renderer.setRenderTarget(null);
    this.floor.visible = true;
    u.mirrorPower.value = 1;
  }
  inBlackout(p) {
    if (!this.harbor || !this.powerOff || p.y >= 6.36) return false;
    const b = nearBuilding(p.x, p.z);
    return !!(
      b &&
      this.powerOff & (1 << b.id) &&
      Math.abs(b.x - p.x) < b.w * 0.5 &&
      Math.abs(b.z - p.z) < b.d * 0.5
    );
  }
  draw(dt, me, players, inp, running, reduced) {
    if (!running || !me) return;
    ++this.frame;
    const t = performance.now() * 0.001,
      cam = this.camera;
    let movement = clamp(Math.hypot(me.vx || 0, me.vz || 0) / 4.55, 0, 1);
    // Use the last sampled pelvis offset, keeping the view free of high-frequency head shake.
    const stride = this.motion?.sample;
    const bounce = clamp((stride?.[1] || 0) * 0.435, -0.021, 0.021);
    const balance = clamp((stride?.[0] || 0) * 0.15, -0.005, 0.005);
    this.death = damp(this.death, me.hp <= 0 ? 1 : 0, 7.5, dt);
    this.duck = damp(this.duck, me.crouch || me.slide > 0 ? 0.38 : 0, 17, dt);
    const gun = stats(WEAPONS[me.weapon], me.build);
    this.aimBlend = damp(
      this.aimBlend,
      +(inp.aim && me.hp > 0 && !me.reloading && !me.throwing && !me.melee && !me.swapping),
      16 * gun.ads,
      dt,
    );
    let bob = reduced ? 0 : (bounce * movement + 0.002 * Math.sin(t * 2)) * (1 - this.aimBlend);
    const feet = me.y || 0;
    const canSmooth = me.grounded && me.id === this.lastView && Math.abs(this.lastY - feet) < 0.46;
    this.lastY = canSmooth ? damp(this.lastY, feet, 21, dt) : feet;
    this.lastView = me.id;
    cam.position.set(me.x, this.lastY + Math.max(0.28, 1.63 - this.duck + bob - 1.16 * this.death), me.z);
    this.roll = damp(
      this.roll,
      reduced
        ? 0
        : -(inp.x || 0) * 0.016 - movement * balance * (1 - this.aimBlend) - (me.slide > 0 ? 0.09 : 0),
      12,
      dt,
    );
    cam.rotation.set(
      inp.pitch - this.death * 0.13,
      inp.yaw,
      this.roll + this.death * (reduced ? 0 : 0.43),
      'YXZ',
    );
    let fov = damp(
      cam.fov,
      70 -
        this.aimBlend *
          gun.zoom *
          (me.weapon === 'TERN' ? 39 : me.weapon === 'ROOK' ? 11 : me.weapon === 'ARK' ? 16 : 23) +
        (me.sprint && !reduced ? 5 : 0),
      15,
      dt,
    );
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    if (this.harbor) {
      const glow = this.floor.userData.interior.flash;
      if (glow) {
        glow.w = reduced || glow.w < 0.01 ? 0 : glow.w * Math.exp(-dt * 19);
        if (!reduced && this.flash > 0) {
          const d = 0.69 * Math.cos(inp.pitch);
          glow.set(
            me.x - Math.sin(inp.yaw) * d,
            cam.position.y - 0.11 + 0.69 * Math.sin(inp.pitch),
            me.z - Math.cos(inp.yaw) * d,
            Math.min(1, this.flash * 28) * (me.build?.[3] === '2' ? 0.18 : 1),
          );
          this.harbor.disturb();
        }
      }
      this.harbor.tick(dt, reduced);
    }
    this.updateWeapon(dt, me, inp, reduced, t, movement);
    this.kick *= Math.exp(-17 * dt);
    this.flash = Math.max(0, this.flash - dt);
    this.weather.material.uniforms.time.value = t % 32768;
    this.weather.visible = !reduced;
    if (this.mapName === 'crossing') {
      this.indoors =
        feet < 6.36 &&
        BUILDINGS.some((b) => Math.abs(me.x - b.x) < b.w / 2 && Math.abs(me.z - b.z) < b.d / 2);
      this.weather.visible &&= !this.indoors;
      this.floor.userData.interior.frame(dt, reduced);
      this.floor.userData.crossing.frame(t, dt, reduced);
      this.weather.visible &&= Math.abs(me.x) > 10.4 || Math.abs(me.z) > 9.5;
    }
    if (this.mapName !== 'crossing') this.indoors = false;
    if (this.tags?.count) {
      for (let i = 0; i < this.tags.count; i++) {
        const d = this.dropList[i],
          p = this.tagPose;
        p.position.set(d.x, (d.y || 0) + 0.755 + 0.088 * Math.sin(3 * t + i), d.z);
        p.rotation.set(0.14, t * 2.2 + i, 0.41);
        p.scale.setScalar(d.ttl < 3 ? 0.73 + 0.25 * Math.sin(t * 8) : 1);
        p.updateMatrix();
        this.tags.setMatrixAt(i, p.matrix);
      }
      this.tags.instanceMatrix.needsUpdate = true;
    }
    if (!reduced) {
      this.traffic?.(dt);
      if (this.scene.userData.leafWind) this.scene.userData.leafWind.value += dt;
      if (this.scene.userData.pineWind) this.scene.userData.pineWind.value += dt;
    }
    this.moveOrdnance(dt, t, reduced);
    this.stepEffects(dt);
    cam.updateMatrixWorld();
    this.poseVolume.setFromProjectionMatrix(
      this.viewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
    );
    const castNearby = this.quality !== 'low' && this.scale > 0.84;
    for (const state of players) {
      // The local body only contributes its silhouette. Position it from
      // predicted coordinates instead of making the shadow trail the camera.
      const self = state.id === me.id;
      if (self && !castNearby) continue;
      const p = self ? me : state;
      let actor = this.actors.get(p.id);
      if (actor && (actor.userData.team !== p.team || actor.userData.weapon !== p.weapon)) {
        release(actor);
        this.scene.remove(actor);
        actor = null;
      }
      actor ??= this.makeActor(p);
      let u = actor.userData,
        pos = actor.position;
      if (self || u.life !== p.life || Math.hypot(p.x - pos.x, p.z - pos.z) > 5) {
        pos.x = p.x;
        pos.z = p.z;
        actor.rotation.y = self ? inp.yaw : p.yaw;
        u.life = p.life;
      }
      // Remote poses already sit between two server snapshots.
      pos.x = p.x;
      pos.z = p.z;
      if (!self) actor.rotation.y = p.yaw;
      // Keep tracking every body, but skin only visible poses. At long range
      // interpolate the world transform every frame and amortize bone updates.
      const probe = this.poseBounds;
      probe.center.set(pos.x, (p.y || 0) + 0.9, pos.z);
      const inView = self || this.poseVolume.intersectsSphere(probe);
      const distant = probe.center.distanceToSquared(cam.position) > 38 * 38 && this.aimBlend < 0.5;
      u.deferred = Math.min(0.15, (u.deferred || 0) + dt);
      if (inView && (!actor.visible || !distant || u.deferred >= 0.032 || u.hp !== p.hp)) {
        this.updateActor(u.deferred, actor, p, t);
        u.deferred = 0;
      }
      if (inView) receiveSun(u.model.material, this.sunTarget.lightRig);
      actor.visible = inView && !self;
      u.shadowOnly = self;
      u.seen = this.frame;
    }
    for (const [id, a] of this.actors)
      if (a.userData.seen !== this.frame) {
        this.scene.remove(a);
        release(a);
        this.actors.delete(id);
      }
    let renderer = this.renderer;
    renderer.autoClear = true;
    shadeWeapon(this.weaponRig, cam, this.sunTarget.lightRig);
    this.sunTarget.lightRig.moving.render(renderer, cam, this.actors, castNearby);
    this.reflection();
    this.scene.userData.plants?.(cam.position, false);
    // Low quality draws straight to the screen. Everything else is finished.
    const finished = this.quality !== 'low';
    if (finished) this.finish.begin();
    renderer.render(this.scene, cam);
    if (me.hp > 0) {
      // The weapon owns the nearest slice of depth, so it never sinks into a
      // wall and the world behind it keeps its depth for contact shading.
      const gl = renderer.getContext();
      renderer.autoClear = false;
      gl.depthRange(0, WEAPON_DEPTH);
      renderer.render(this.weaponScene, this.weaponCamera);
      gl.depthRange(0, 1);
    }
    if (finished) this.finish.end(cam, t, this.quality === 'high' || this.scale >= 1.15, reduced);
    renderer.setRenderTarget(null);
  }
  project(x, y, z) {
    const v = this.projected.set(x, y, z).project(this.camera);
    if (v.z > 1 || v.z < 0 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return null;
    return v;
  }
}
installEquipment(World);
