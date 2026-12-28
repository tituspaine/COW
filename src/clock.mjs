// A late interval must not permanently slow the match. Each call to step
// still advances and publishes one authoritative tick, preserving its events.
// Drop excess debt after a long pause so a busy room cannot spiral.
export function matchClock(start, milliseconds, step) {
  let next = start + milliseconds;
  return (now) => {
    if (now < next - 2) return;
    const due = Math.floor((now + 2 - next) / milliseconds) + 1;
    next += due * milliseconds;
    for (let i = 0; i < Math.min(due, 3); i++) step();
  };
}
