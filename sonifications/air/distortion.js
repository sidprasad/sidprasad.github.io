// Repeats an excerpt of the actual broadcast. The ramp at each edge softens clicks.
class SignalBreakup extends AudioWorkletProcessor {
  constructor() {
    super();
    this.severity = 0;
    this.sample = 0;
    this.nextRepeat = 0;
    this.repeatStart = 0;
    this.repeatLength = 0;
    this.repeatOffset = 0;
    this.ringSize = Math.ceil(sampleRate / 2);
    this.buffers = [];
    this.port.onmessage = ({ data }) => { this.severity = data; };
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input?.length) return true;
    while (this.buffers.length < output.length) {
      this.buffers.push(new Float32Array(this.ringSize));
    }
    const rate = sampleRate;
    const fade = Math.ceil(rate * .006);
    const strength = Math.max(0, (this.severity - .5) * 2);
    for (let i = 0; i < output[0].length; i++, this.sample++) {
      if (this.sample >= this.nextRepeat) {
        this.nextRepeat = this.sample + Math.round(rate * (1.3 + (1 - strength) * 2.6));
        this.repeatLength = strength > 0 && this.sample > this.ringSize
          ? Math.round(rate * (.055 + strength * .22)) : 0;
        this.repeatStart = this.sample;
        this.repeatOffset = this.sample - Math.ceil(rate * .14);
      }
      const elapsed = this.sample - this.repeatStart;
      const mix = elapsed < this.repeatLength
        ? Math.min(1, elapsed / fade, (this.repeatLength - elapsed) / fade) * Math.min(1, strength * 2.3)
        : 0;
      const write = this.sample % this.ringSize;
      for (let c = 0; c < output.length; c++) {
        const original = (input[c] ?? input[0])[i];
        const buffer = this.buffers[c];
        buffer[write] = original;
        const replay = mix > 0 ? buffer[(this.repeatOffset + elapsed % Math.round(rate * .058)) % this.ringSize] : 0;
        output[c][i] = original * (1 - mix) + replay * mix;
      }
    }
    return true;
  }
}
registerProcessor('signal-breakup', SignalBreakup);
