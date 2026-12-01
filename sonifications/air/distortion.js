class RadioInterference extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'staticRatio', defaultValue: 0, minValue: 0, maxValue: 5, automationRate: 'k-rate' }];
  }

  constructor() {
    super();
    this.voicePower = 0;
    this.hiss = 0;
    this.crackle = 0;
    this.hissAlpha = -Math.expm1(-2 * Math.PI * 4200 / sampleRate);
    // Unit RMS after filtering uniform white noise, at the device's sample rate.
    this.hissScale = Math.sqrt(3 * (2 - this.hissAlpha) / this.hissAlpha);
    this.crackleThreshold = 1 - 4 / sampleRate;
    this.crackleDecay = Math.exp(-1 / (.003 * sampleRate));
  }

  process([input], [output], { staticRatio }) {
    const ratio = staticRatio[0];
    if (!input.length || ratio < .00001) {
      for (let c = 0; c < output.length; c++) {
        if (input.length) output[c].set(input[c] ?? input[0]);
        else output[c].fill(0);
      }
      this.voicePower = this.hiss = this.crackle = 0;
      return true;
    }

    const frames = output[0].length;
    const drive = 4 * ratio;
    const makeup = 1 + .12 * drive;
    let power = 0;
    for (let c = 0; c < output.length; c++) {
      const channel = input[c] ?? input[0];
      for (let i = 0; i < frames; i++) {
        const sample = channel[i];
        const voice = sample * makeup / (1 + drive * Math.abs(sample));
        output[c][i] = voice;
        power += voice * voice;
      }
    }

    // Track the station over whole words so the hiss carries across short pauses.
    const blockPower = power / (frames * output.length);
    this.voicePower += (blockPower - this.voicePower) * -Math.expm1(-frames / (.7 * sampleRate));
    const voiceGain = 1 / Math.hypot(1, ratio);
    const hissGain = Math.sqrt(this.voicePower) * ratio * voiceGain * this.hissScale;
    const crackleDepth = ratio / (1 + ratio);
    for (let i = 0; i < frames; i++) {
      const white = 2 * Math.random() - 1;
      this.hiss += this.hissAlpha * (white - this.hiss);
      this.crackle = Math.abs(white) > this.crackleThreshold ? 1 : this.crackle * this.crackleDecay;
      const staticSample = this.hiss * hissGain * (1 + crackleDepth * this.crackle);
      for (const channel of output) {
        const mixed = channel[i] * voiceGain + staticSample;
        channel[i] = Math.max(-1, Math.min(1, mixed));
      }
    }
    return true;
  }
}

registerProcessor('signal-breakup', RadioInterference);
