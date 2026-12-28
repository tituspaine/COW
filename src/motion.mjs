// At runtime one shared, pose-space cache serves everyone. Real-world metres
// and radians were quantized to mm and milliradians in scripts/retarget.py.
import raw from './capture-data.mjs';
const clamp = (x) => Math.max(0, Math.min(1, x));
const traces = {};
for (const [name, values] of Object.entries(raw)) {
  const clip = (traces[name] = Float32Array.from(values, (x) => x * 0.001));
  if (name === 'jump') continue;
  let center = 0;
  for (let i = 0; i < clip.length; i += 15) center += clip[i] / 32;
  for (let i = 0; i < clip.length; i += 15) clip[i] -= center;
}
export const cadence = (speed) => Math.min(4.05, 1.38 + 0.415 * speed) * Math.min(1, speed * 1.42);
function add(dst, clip, phase, weight, jump = false) {
  if (weight < 0.0001) return;
  const v = phase * (jump ? 31 : 32),
    frame = Math.floor(v),
    b = v - frame;
  const i = frame * 15,
    j = (jump ? Math.min(31, frame + 1) : (frame + 1) & 31) * 15;
  for (let n = 0; n < 15; n++) dst[n] += (clip[i + n] + b * (clip[j + n] - clip[i + n])) * weight;
}
// All locomotion clips start on the same left-foot contact. A change of
// direction, crouch, or speed crossfades the pose without restarting time.
export function samplePose(out, phase, speed, forward, crouch, air = 0, vy = 0) {
  out.fill(0);
  phase -= Math.floor(phase);
  const back = clamp((-forward - 0.12) * 1.6) * (1 - air),
    low = crouch * (1 - air - back);
  const jog = clamp((speed - 1.45) / 1.65),
    sprint = clamp((speed - 3.35) / 2.12);
  const normal = 1 - air - back - low;
  add(out, traces.walk, phase, normal * (1 - jog));
  add(out, traces.jog, phase, normal * (jog - sprint));
  add(out, traces.sprint, phase, normal * sprint);
  add(out, traces.back, phase, back);
  add(out, traces.low, phase, low);
  add(out, traces.jump, clamp(0.5 - vy / 8.5), air, true);
  return out;
}
