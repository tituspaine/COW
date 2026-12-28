// 12 kHz mono G.711 µ-law. The worklet produces only transferable byte frames,
// leaving its audio output silent so the player's microphone cannot loop back.
function encodeMuLaw(sample) {
  const pcm = Math.round(sample * 32767);
  const value = Math.min(Math.abs(pcm), 32635) + 132;
  const exponent = 24 - Math.clz32(value);
  return ((pcm < 0 ? 128 : 0) | (exponent << 4) | ((value >> (exponent + 3)) & 15)) ^ 255;
}
class RadioCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Uint8Array(720);
    this.index = 0;
    this.phase = 0;
    this.area = 0;
    this.lp = 0;
    this.blend = 1 - Math.exp((-2 * Math.PI * 5050) / sampleRate);
    this.active = true;
    this.port.onmessage = () => {
      this.active = false;
    };
  }
  process(inputs, outputs) {
    if (!this.active) return false;
    const channel = inputs[0]?.[0];
    if (outputs[0]?.[0]) outputs[0][0].fill(0);
    if (!channel) return true;
    // Integrate the part of each input sample that belongs to each output
    // period. Integer phase units keep both 44.1 and 48 kHz routes in sync.
    for (let i = 0; i < channel.length; i++) {
      this.lp += (channel[i] - this.lp) * this.blend;
      let units = 12000;
      while (units > 0) {
        const part = Math.min(units, sampleRate - this.phase);
        this.area += this.lp * part;
        this.phase += part;
        units -= part;
        if (this.phase === sampleRate) {
          this.frame[this.index++] = encodeMuLaw(this.area / sampleRate);
          this.phase = this.area = 0;
          if (this.index === 720) {
            this.port.postMessage(this.frame.buffer, [this.frame.buffer]);
            this.frame = new Uint8Array(720);
            this.index = 0;
          }
        }
      }
    }
    return true;
  }
}
registerProcessor('cow-radio-capture', RadioCapture);
