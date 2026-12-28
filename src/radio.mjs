// Room radio carries 60 ms mono packets. It only consumes the existing,
// explicitly authorized microphone stream. The voice controller owns its tracks.
const rate = 12000,
  samples = 720,
  period = samples / rate;
const decode = Float32Array.from({ length: 256 }, (_, code) => {
  const bits = code ^ 255;
  const value = (((bits & 15) * 8 + 132) << ((bits >> 4) & 7)) - 132;
  return (bits & 128 ? -value : value) / 32768;
});
export function createRadio(onFrame,pairTest) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  let context = null,
    starting = null,
    closed = false,
    source = null,
    worker = null,
    silent = null,
    master = null,
    lastCapture = -Infinity,
    talkingUntil = 0;
  const speakers = new Map();
  function resume() {
    if (closed) return;
    try {
      if (!context) {
        context = new Audio({ latencyHint: 'interactive' });
        master = context.createDynamicsCompressor();
        master.threshold.value = -13;
        master.ratio.value = 6;
        master.attack.value = 0.005;
        master.release.value = 0.13;
        master.connect(context.destination);
      }
      if (context.state !== 'running') return context.resume().catch(() => {});
    } catch {}
  }
  // Enter the audio session within the original button gesture, including iOS.
  resume();
  function clearCapture() {
    if (worker) {
      worker.port.onmessage = null;
      try {
        worker.port.postMessage('close');
        worker.port.close();
      } catch {}
    }
    for (const node of [worker, source, silent])
      try {
        node?.disconnect();
      } catch {}
    worker = source = silent = null;
  }
  async function capture(stream) {
    const track = stream?.getAudioTracks?.()[0];
    if (closed || !track || track.readyState === 'ended') throw Error('Microphone unavailable');
    resume();
    if (!context?.audioWorklet || !window.AudioWorkletNode) throw Error('AudioWorklet unavailable');
    await context.audioWorklet.addModule('/radio-capture.js');
    if (closed || track.readyState === 'ended') return;
    source = context.createMediaStreamSource(stream);
    worker = new AudioWorkletNode(context, 'cow-radio-capture', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    worker.port.onmessage = (event) => {
      if (
        closed ||
        !track.enabled ||
        track.muted ||
        track.readyState !== 'live' ||
        event.data.byteLength !== samples
      )
        return;
      const now = performance.now();
      const at = event.timeStamp > 0 && event.timeStamp <= now ? event.timeStamp : now;
      if (now - at > 180 || now - lastCapture < 24) return;
      const data = new Uint8Array(event.data);
      // Hangover preserves word endings. Keep sending occasional silence to
      // distinguish an idle channel from a failed one without streaming silence.
      let energy = 0;
      for (const byte of data) energy += decode[byte] ** 2;
      if (energy > samples * 0.000002) talkingUntil = now + 420;
      if (now > talkingUntil && now - lastCapture < 600) return;
      lastCapture = now;
      onFrame(btoa(String.fromCharCode(...data)), Math.round(at));
    };
    silent = context.createGain();
    silent.gain.value = 0;
    source.connect(worker).connect(silent).connect(context.destination);
  }
  function start(stream) {
    if (closed) return Promise.reject(Error('Radio closed'));
    if (!starting)
      starting = capture(stream).catch((error) => {
        clearCapture();
        starting = null;
        throw error;
      });
    return starting;
  }
  function drop(pid) {
    const queue = speakers.get(pid);
    if (!queue) return;
    speakers.delete(pid);
    for (const voice of queue.voices) {
      voice.onended = null;
      try {
        voice.stop();
        voice.disconnect();
      } catch {}
    }
    queue.voices.clear();
    queue.gain.disconnect();
  }
  function receive(pid, data, onPlayed) {
    if (closed || context?.state !== 'running' || !master || typeof data !== 'string' || data.length !== 960)
      return;
    let bytes;
    try {
      bytes = atob(data);
    } catch {
      return;
    }
    if (bytes.length !== samples) return;
    let queue = speakers.get(pid);
    if (!queue) {
      if (speakers.size >= 10) return;
      const gain = context.createGain();
      gain.gain.value = pairTest ? 0 : 0.79;
      gain.connect(master);
      queue = { voices: new Set(), gain, next: 0 };
      speakers.set(pid, queue);
    }
    const now = context.currentTime;
    // Schedule on the audio clock. Cap stale packets after a socket burst or
    // an iOS interruption rather than letting a long backlog delay new speech.
    if (queue.next > now + 0.24 || queue.voices.size >= 6) return;
    const discontinuity = queue.next < now + 0.003;
    const at = discontinuity ? now + 0.096 : queue.next;
    const buffer = context.createBuffer(1, samples, rate),
      out = buffer.getChannelData(0);
    for (let i = 0; i < samples; i++) out[i] = decode[bytes.charCodeAt(i)];
    if (discontinuity) for (let i = 0; i < 36; i++) out[i] *= i / 36;
    // Compute before scheduling as the browser can detach the channel array.
    const testSignal = pairTest && out.some((sample) => Math.abs(sample)>0.002);
    const voice = context.createBufferSource();
    voice.buffer = buffer;
    voice.connect(queue.gain);
    voice.onended = () => {
      queue.voices.delete(voice);
      voice.disconnect();
      if (context?.state === 'running' && speakers.get(pid) === queue) {
        onPlayed?.();
        if(testSignal) pairTest.received('Radio');
      }
    };
    queue.voices.add(voice);
    voice.start(at);
    queue.next = at + period;
  }
  function close() {
    if (closed) return;
    closed = true;
    clearCapture();
    for (const pid of speakers.keys()) drop(pid);
    master?.disconnect();
    try {
      context?.close().catch(() => {});
    } catch {}
    context = master = starting = null;
  }
  return { start, receive, drop, close, resume, running: () => context?.state === 'running' };
}
