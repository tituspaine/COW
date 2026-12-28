// Each weapon climbs along a fixed path, so control is learned instead of
// rolled. The server and the client run the same functions. The camera shows
// exactly the offset the server fires with.
const paths = {
  VELA: (n) => [n < 1 ? 0.0074 : n < 9 ? 0.0096 : 0.0051, n < 4 ? 0.0009 : 0.0046 * Math.sin((n - 4) * 0.42)],
  ARK: (n) => [n < 8 ? 0.0067 : 0.0033, 0.0052 * Math.sin(n * 0.55 + 0.4)],
  TERN: (n) => [0.0255, n % 2 ? 0.0042 : -0.0031],
  WASP: (n) => [n < 10 ? 0.0052 : 0.0027, 0.0046 * Math.sin(n * 0.38 - 0.5)],
  MAKO: (n) => [0.034, n % 2 ? -0.0062 : 0.005],
  HERON: () => [0.052, 0.004],
  ROOK: (n) => [0.0148, 0.0031 * Math.sin(n * 1.7)],
};
const HOLD = 1.1,
  RETURN = 9,
  RESET = 0.3;
export function restRecoil(p) {
  p.punchPitch = p.punchYaw = p.burstShots = 0;
  p.sinceShot = 1;
}
export function kickRecoil(p, weapon, scale = 1) {
  const n = p.sinceShot > RESET ? 0 : p.burstShots || 0;
  const [up, side] = (paths[weapon] || paths.VELA)(n);
  p.punchPitch = (p.punchPitch || 0) + up * scale;
  p.punchYaw = (p.punchYaw || 0) + side * scale;
  p.burstShots = n + 1;
  p.sinceShot = 0;
}
// Integrated in two exact pieces, so 30 Hz and 120 Hz give the same result.
export function settleRecoil(p, dt, delay) {
  if (!p.punchPitch && !p.punchYaw) {
    p.sinceShot = (p.sinceShot ?? 1) + dt;
    return;
  }
  const held = Math.min(dt, Math.max(0, delay * 1.6 - p.sinceShot));
  const k = Math.exp(-HOLD * held - RETURN * (dt - held));
  p.sinceShot += dt;
  p.punchPitch = p.punchPitch * k < 1e-5 ? 0 : p.punchPitch * k;
  p.punchYaw = Math.abs(p.punchYaw * k) < 1e-5 ? 0 : p.punchYaw * k;
}
