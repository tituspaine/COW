import { receiveSun } from './sun.mjs';

// A pre-join vignette, with no live opponents, names or spawn locations.
// The match clock and the local avatar only start after this scene releases.
export async function walkout(world, current, audio, map, primary) {
  const el = document.getElementById('deployScreen');
  const target = document.getElementById('target');
  const copy = target.textContent;
  const progress = document.getElementById('progress');
  const { camera, renderer, scene, actors } = world;
  const { lightRig } = world.sunTarget;
  const fov = camera.fov, clear = renderer.autoClear;
  let skip = false;
  const skipScene = () => { skip = true; };
  const key = e => { if (e.code === 'Space' || e.key === 'Enter') skipScene(); };
  el.addEventListener('click', skipScene);
  window.addEventListener('keydown', key);
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  try {
    world.clearActors();
    renderer.autoClear = true;
    for (const team of [0, 1]) {
      if (!current() || skip) break;
      const dir = team ? -1 : 1;
      const cast = [0, 1, 2].map(i => {
        const p = {
          id: 'entry'+team+i, x: [0, -1.29, 1.45][i]*dir, y: 0, z: dir*(35 + [0, 1.08, 1.8][i]),
          vx: 0, vz: -dir * [1.54, 1.63, 1.76][i], team, weapon: [primary, 'ARK', 'TERN'][i],
          hp: 100, grounded: true, build: '0000000', yaw: team ? Math.PI : 0, pitch: 0,
          reloading: 0, firing: 0, slide: 0, melee: 0, swapping: 0,
        };
        const a = world.makeActor(p);
        for (let n = 0; n < 9 + 4*i; n++) world.updateActor(0.033, a, p, n*0.033);
        return {a,p,start:p.z};
      });
      camera.fov = camera.aspect < 1 ? 56 : team ? 34 : 38;
      camera.updateProjectionMatrix();
      let start = await frame(), last = start, now = start;
      while (current() && !skip && now - start < 2180) {
        const dt = Math.max(.001, Math.min(.1,(now-last)/1000));
        last = now;
        const t = (now - start)/1000, k = t/2.18;
        const z = cast[0].start + cast[0].p.vz*t;
        camera.position.set(dir*(team ? 2.9 - 2.15*k : -1.7 + 2.25*k),team ? 1.5 - .33*k : .69+.57*k,z-dir*(team ? 3.45 : 4.1-1.1*k));
        camera.lookAt(dir*(team ? -.38 : .48), 1.06+.12*k, z + .34*dir);
        for (const {a,p,start:z0} of cast) {
          p.z = z0 + p.vz*t;
          a.position.set(p.x,0,p.z);
          a.rotation.y = p.yaw + (.035 + .032*Math.abs(p.x)) * Math.sin(t*2+p.x);
          world.updateActor(dt,a,p,t);
          receiveSun(a.userData.model.material, lightRig);
        }
        audio.update(dt, cast[0].p, {}, map, true, cast[0].a.userData.walk);
        world.weather.material.uniforms.time.value = now/1000;
        lightRig.moving.render(renderer,camera,actors,world.quality !== 'low');
        camera.updateMatrixWorld();
        scene.userData.cullKit?.(camera);
        renderer.render(scene,camera);
        if (now === start) {
          el.classList.add('arrival');
          el.classList.toggle('ember', !!team);
          target.textContent = team ? 'Ember' : 'Cobalt';
          progress.textContent = 'Tap to skip';
        }
        now = await frame();
      }
      if (current()) world.clearActors();
    }
  } finally {
    el.removeEventListener('click',skipScene);
    window.removeEventListener('keydown',key);
    if (current()) {
      world.clearActors();
      camera.fov = fov;
      camera.updateProjectionMatrix();
      renderer.autoClear = clear;
      el.classList.remove('arrival','ember');
      target.textContent = copy;
    }
  }
}
