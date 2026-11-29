// Consecutive takes in drum-kit.wav. Each slice includes its room decay.
// Sticks, pedal and kick: Virtuosity Drums. Wire-brush snare: Swirly Drums.
// Both sample libraries are CC0 and credited in the liner notes.
const slices = {
  ride:   { start: 0,     length: 2.10, count: 3, pan: .24 },
  accent: { start: 6.30,  length: 2.45, count: 2, pan: .24 },
  pedal:  { start: 11.20, length: .42,  count: 2, pan: -.24 },
  kick:   { start: 12.04, length: .70,  count: 2, pan: 0 },
  rim:    { start: 13.44, length: .42,  count: 2, pan: -.08 },
  snare:  { start: 14.28, length: .42,  count: 2, pan: -.08 },
  swirl:  { start: 15.12, length: 2.35, count: 2, pan: -.08 },
  tap:    { start: 19.82, length: .45,  count: 2, pan: -.08 },
};

export class Drummer {
  constructor(context) {
    this.context = context;
    this.takes = new Map();
  }

  load() {
    if (!this.loading) {
      this.loading = fetch(new URL('./drum-kit.wav', import.meta.url))
        .then(response => {
          if (!response.ok) throw new Error('Drum recordings unavailable');
          return response.arrayBuffer();
        })
        .then(bytes => this.context.decodeAudioData(bytes))
        .then(buffer => { this.buffer = buffer; })
        .catch(error => { this.loading = null; throw error; });
    }
    return this.loading;
  }

  hit(part, when, level, bus, duration) {
    const ctx = this.context, sample = slices[part];
    const take = this.takes.get(part) ?? 0;
    this.takes.set(part, (take + 1) % sample.count);
    const sound = ctx.createBufferSource(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
    sound.buffer = this.buffer;
    pan.pan.value = sample.pan;
    const length = Math.min(duration ?? sample.length, sample.length);
    gain.gain.setValueAtTime(level, when);
    if (part === 'swirl') {
      gain.gain.setValueAtTime(0, when);
      gain.gain.linearRampToValueAtTime(level, when + .045);
      gain.gain.setValueAtTime(level, when + length - .06);
      gain.gain.linearRampToValueAtTime(0, when + length);
    }
    sound.connect(gain).connect(pan).connect(bus);
    sound.onended = () => { sound.disconnect(); gain.disconnect(); pan.disconnect(); };
    sound.start(when, sample.start + take * sample.length, length);
  }

  play(kit, style, groove, bar, slot, time, beat, bus) {
    const at = name => groove[name][bar % groove[name].length][slot];
    const ride = at('ride'), foot = at('foot'), kick = at('kick'), snare = at('snare');
    if (kit === 'brushes') {
      if (slot === 0 || slot === 4) {
        const beats = slot === 0 ? 2 : groove.beats - 2;
        this.hit('swirl', time, .19, bus, beats * beat + .045);
      }
      if (snare !== '-' || foot === 'X') this.hit('tap', time + .009, snare === 'g' ? .12 : .29, bus);
    } else {
      if (ride !== '-') {
        const level = ride === 'X' ? .43 : ride === 'x' ? .33 : .21;
        this.hit(ride === 'X' ? 'accent' : 'ride', time + (ride === 'g' ? .004 : 0), level, bus);
      }
      if (snare !== '-') this.hit(style === 'bossa' ? 'rim' : 'snare', time + .009, snare === 'g' ? .12 : .25, bus);
    }
    if (foot !== '-') this.hit('pedal', time + .002, foot === 'X' ? .34 : .21, bus);
    if (kick !== '-') this.hit('kick', time, kick === 'x' ? .17 : .095, bus);
  }
}
