// Optional inputs beside touch and mouse: phone tilt and a game controller.
const RAD = Math.PI / 180;
// Angular speed around the screen's own up and right axes, whichever way the
// phone is held. rate = { alpha: z, beta: x, gamma: y } in degrees per second.
export function tiltAxes(rate, screenAngle) {
  const a = screenAngle * RAD,
    x = rate.beta || 0,
    y = rate.gamma || 0;
  return {
    yaw: (x * Math.sin(a) + y * Math.cos(a)) * RAD,
    pitch: (x * Math.cos(a) - y * Math.sin(a)) * RAD,
  };
}
export async function askForTilt() {
  const D = globalThis.DeviceMotionEvent;
  if (!D) return false;
  if (typeof D.requestPermission !== 'function') return true;
  try {
    return (await D.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}
export function createTilt(turn) {
  let last = 0;
  const read = (e) => {
    const r = e.rotationRate,
      now = performance.now(),
      dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!r) return;
    const angle = screen.orientation?.angle ?? window.orientation ?? 0;
    const { yaw, pitch } = tiltAxes(r, angle);
    // A still hand is never perfectly still. Ease in above sensor noise.
    const speed = Math.hypot(yaw, pitch),
      ease = Math.min(1, Math.max(0, (speed - 0.012) / 0.05));
    if (ease) turn(yaw * dt * ease, pitch * dt * ease);
  };
  let on = false;
  return (enable) => {
    if (enable === on) return;
    on = enable;
    last = performance.now();
    (on ? addEventListener : removeEventListener)('devicemotion', read);
  };
}
const DEAD = 0.13;
export function stick(x, y) {
  const m = Math.hypot(x, y);
  if (m < DEAD) return [0, 0];
  const k = Math.min(1, (m - DEAD) / (0.97 - DEAD)) / m;
  return [x * k, y * k];
}
export function createPad() {
  let was = [];
  return () => {
    const pad = [...(navigator.getGamepads?.() || [])].find((g) => g?.connected && g.mapping === 'standard');
    if (!pad) {
      const lost = was.length > 0;
      was = [];
      return lost ? { lost } : null;
    }
    const down = pad.buttons.map((b) => b.pressed || b.value > 0.35);
    const hit = (i) => !!down[i] && !was[i];
    const move = stick(pad.axes[0], pad.axes[1]),
      aim = stick(pad.axes[2], pad.axes[3]);
    const bend = Math.hypot(...aim) ** 0.7;
    const state = {
      move: [move[0], -move[1]],
      look: [aim[0] * bend, aim[1] * bend],
      fire: !!down[7],
      firePressed: hit(7),
      aim: !!down[6],
      jump: hit(0),
      crouch: hit(1),
      reload: hit(2),
      tool: hit(3) ? 'swap' : hit(11) ? 'melee' : hit(4) ? 'throw' : hit(5) ? 'frag' : '',
      pause: hit(9),
    };
    was = down;
    return state;
  };
}
