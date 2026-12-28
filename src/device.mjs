// Foreground timing for the real game loop. Nothing is uploaded. Frame
// intervals measure browser frame pacing, not panel scanout or thermals.
export function summarize(frames, touches) {
  if (!frames.length) return null;
  const total = (xs) => xs.reduce((a, b) => a + b, 0);
  const percentile = (series, p) =>
    series.length ? [...series].sort((a, b) => a - b)[Math.ceil(series.length * p) - 1] : null;
  const average = (xs) => Math.round((1000 * xs.length) / total(xs));
  function segment(reverse) {
    let time = 0,
      n = 0;
    for (let j = 0; j < frames.length && time < 10000; j++) {
      time += frames[reverse ? frames.length - 1 - j : j];
      n++;
    }
    return Math.round((1000 * n) / time);
  }
  return {
    fps: average(frames),
    seconds: Math.round(total(frames) / 1000),
    first: segment(false),
    last: segment(true),
    p95: Math.round(percentile(frames, 0.95)),
    long: frames.filter((x) => x > 50).length,
    input: touches.length ? Math.round(percentile(touches, 0.95)) : null,
    samples: touches.length,
  };
}

export function installTest({ start, finish, quality, version }) {
  const $ = (id) => document.getElementById(id);
  const panel = $('deviceTest');
  const ask = () => {
    if (!$('settingsPanel').classList.contains('hidden')) $('closeSettings').click();
    $('testIntro').hidden = false;
    $('testReport').hidden = true;
    panel.showModal();
  };
  $('phoneCheck').onclick = ask;
  $('testCancel').onclick = $('reportDone').onclick = () => panel.close();
  let run = null,
    waiting = null;
  function begin(ms) {
    panel.close();
    run = { ms, elapsed: 0, frames: [], touches: [], last: null, quality: quality(), previous: -1 };
    $('testClock').hidden = false;
    $('testClock').textContent = '12 V 12  /  READY';
    start();
  }
  $('shortTest').onclick = () => begin(60000);
  $('longTest').onclick = () => begin(480000);
  function reset() {
    $('testClock').hidden = true;
    run = null;
    waiting = null;
  }
  function end() {
    const report = summarize(run.frames, run.touches);
    const setting = run.quality === quality() ? quality() : 'mixed';
    const size = $('world').width + '×' + $('world').height;
    reset();
    finish();
    if (!report) return;
    const advice =
      report.fps < 48 || report.p95 > 33
        ? 'Try Performance in Settings. Repeat the same route to compare.'
        : report.last < report.first * 0.8
          ? 'The last ten seconds ran slower. Try a longer session on Performance.'
          : 'Repeat with the full round to check sustained play.';
    $('reportSummary').textContent = report.fps + ' FPS';
    $('reportDetail').textContent = [
      'COW ' + version + ' · District · 12v12 practice',
      report.seconds + ' s · ' + setting + ' · final resolution ' + size,
      'First 10 s ' + report.first + ' FPS   /   last 10 s ' + report.last + ' FPS',
      '95th percentile frame ' + report.p95 + ' ms · ' + report.long + ' frames over 50 ms',
      report.input == null
        ? 'No touch samples'
        : 'Touch to draw submission, 95th percentile ' +
          report.input +
          ' ms (' +
          report.samples +
          ' samples)',
    ].join('\n');
    $('reportAdvice').textContent =
      report.seconds >= 440 && report.fps >= 48 && report.p95 <= 33
        ? 'Full round measured. Compare the first and last ten seconds for signs of slowdown.'
        : advice;
    $('testIntro').hidden = true;
    $('testReport').hidden = false;
    $('copyTest').textContent = 'Copy results';
    panel.showModal();
  }
  $('copyTest').onclick = async () => {
    try {
      await navigator.clipboard.writeText(
        $('reportDetail').textContent + '\nAverage ' + $('reportSummary').textContent,
      );
      $('copyTest').textContent = 'Copied';
    } catch {
      $('copyTest').textContent = 'Select the text above to copy';
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (run) {
      run.last = null;
      waiting = null;
    }
  });
  return {
    ask,
    reset,
    active: () => !!run,
    pause: () => {
      if (run) {
        run.last = null;
        waiting = null;
      }
    },
    touch: () => {
      if (run && waiting === null && run.last !== null) waiting = performance.now();
    },
    sample(now, complete = false) {
      if (!run || document.hidden) return;
      if (run.last !== null && now > run.last) {
        const dt = now - run.last;
        run.elapsed += dt;
        run.frames.push(dt);
      }
      run.last = now;
      if (waiting !== null) {
        run.touches.push(performance.now() - waiting);
        waiting = null;
      }
      const left = Math.max(0, Math.ceil((run.ms - run.elapsed) / 1000));
      if (run.previous !== left) {
        run.previous = left;
        $('testClock').textContent = 'TEST  /  ' + left + ' s';
      }
      if ((run.ms === 60000 && run.elapsed >= run.ms) || complete) end();
    },
  };
}
