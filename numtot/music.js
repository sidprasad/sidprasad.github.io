import { createArrangement, GROOVES, HORN_ROUTES, KEYS, nextSet, voiceChart } from './arrangement.js?v=5';
import { Drummer } from './drummer.js?v=5';
import { PlaybackSession, startAudioClock } from './audio-output.js?v=5';

export const LINES = {
  Red:    { ink: '#b33d31', pan: -0.24 },
  Orange: { ink: '#a45109', pan: -0.07 },
  Green:  { ink: '#256748', pan:  0.12 },
  Blue:   { ink: '#286799', pan:  0.34 },
};

export function family(route) {
  if (route === 'Mattapan') return 'Red';
  if (HORN_ROUTES.includes(route)) return 'Green';
  return Object.hasOwn(LINES, route) ? route : null;
}

export function routeName(route) {
  if (route === 'Mattapan') return route;
  if (route.startsWith('Green-')) return 'Green ' + route.slice(-1);
  return route + ' Line';
}

const frequency = midi => 440 * 2 ** ((midi - 69) / 12);
export const noteName = midi => KEYS[midi % 12] + (Math.floor(midi / 12) - 1);
const secondsPerBeat = bpm => 60 / bpm;
const stationMotifs = [
  { slots: [0, 2, 3], contour: [0, 1, 2] },
  { slots: [0, 1, 3], contour: [0, -1, 1] },
  { slots: [0, 2, 4], contour: [0, 2, 1] },
  { slots: [0, 3, 5], contour: [0, 1, -1] },
];
function stationSeed(station) {
  let value = 0;
  for (const char of station) value = (31 * value + char.charCodeAt(0)) >>> 0;
  return value;
}
function chordTone(notes, index) {
  const n = notes.length;
  return notes[((index % n) + n) % n] + 12 * Math.floor(index / n);
}

// A branch has a chair in the voicing. Simultaneous branches start on different chord tones.
export function phraseNote(part, chord, seed, noteIndex) {
  const contour = stationMotifs[seed % stationMotifs.length].contour[noteIndex];
  if (part === 'Orange') {
    const bassNotes = [chord.bass, chord.root + chord.third, chord.root + chord.fifth, chord.root + 12];
    return bassNotes[noteIndex === 0 ? 0 : (seed % 3 + contour + 4) % 4];
  }
  if (HORN_ROUTES.includes(part)) {
    const chair = 3 - HORN_ROUTES.indexOf(part);
    return chordTone(chord.chairs, chair + contour) - (part === 'Green-E' ? 12 : 0);
  }
  return chordTone(chord.notes, seed % chord.notes.length + contour) + (part === 'Blue' ? 12 : 0);
}

const hornTones = {
  trumpet:    { levels: [1, .54, .40, .22, .12], attack: .026 },
  alto:       { levels: [1, .53, .16, .30, .08], attack: .047 },
  tenor:      { levels: [1, .36, .47, .12, .20], attack: .057 },
  trombone:   { levels: [1, .67, .23, .12, .05], attack: .066 },
  flugelhorn: { levels: [1, .32, .18, .08, .03], attack: .041 },
};

export class Band {
  constructor() {
    this.volume = .65;
    this.output = new PlaybackSession();
    this.tempo = 108;
    this.comp = false;
    this.rotate = false;
    this.enabled = new Set(Object.keys(LINES));
    this.buses = new Map();
    this.calls = new Map();
    this.fills = new Map();
    this.visualTimers = new Set();
    this.active = createArrangement();
    this.chords = voiceChart(this.active.chart, this.active.key);
  }

  get requested() { return this.pending ?? this.active; }

  change(settings) {
    const arrangement = { ...this.requested, ...settings };
    if (this.running) this.pending = arrangement;
    else this.apply(arrangement);
    this.onSettings?.();
  }

  apply(arrangement) {
    this.active = arrangement;
    this.chords = voiceChart(arrangement.chart, arrangement.key);
    this.pending = null;
  }

  async start() {
    clearTimeout(this.auditionEnd);
    if (this.running && this.context?.state === 'running') return;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) throw new Error('This browser needs Web Audio.');
    const attempt = this.startAttempt = Symbol();
    // Both media.play() and resume() need to be called before the tap handler yields.
    const route = this.output.request();
    if (!this.context || this.context.state === 'closed') {
      this.connectAudio(new Audio());
    }
    const ctx = this.context;
    const clock = startAudioClock(ctx).catch(error => {
      if (attempt === this.startAttempt && !this.running) ctx.close().catch(() => {});
      throw error;
    });
    await Promise.all([route, clock, this.drummer.load()]);
    if (this.context.state !== 'running') throw new Error('Audio is waiting for a user gesture.');
  }

  connectAudio(ctx) {
    this.context = ctx;
    ctx.addEventListener('statechange', () => {
      if (ctx === this.context && this.running && ctx.state !== 'running') this.onInterruption?.();
    });
    this.master = ctx.createGain();
    this.master.gain.value = this.volume ** 1.6;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -13;
    limiter.ratio.value = 5;
    this.master.connect(limiter).connect(ctx.destination);
    this.drummer = new Drummer(ctx);
    this.resetBuses();
  }

  resetBuses() {
    const ctx = this.context;
    if (!ctx) return;
    for (const { input, pan } of this.buses.values()) {
      input.gain.cancelScheduledValues(ctx.currentTime);
      input.gain.setTargetAtTime(0, ctx.currentTime, .006);
      setTimeout(() => { input.disconnect(); pan.disconnect(); }, 60);
    }
    this.buses.clear();
    for (const part of ['Drums', ...Object.keys(LINES)]) {
      const input = ctx.createGain(), pan = ctx.createStereoPanner();
      pan.pan.value = LINES[part]?.pan ?? 0;
      input.gain.value = Number(part === 'Drums' || this.enabled.has(part));
      input.connect(pan).connect(this.master);
      this.buses.set(part, { input, pan });
    }
  }

  setVolume(value) {
    this.volume = value;
    if (this.master) this.master.gain.setTargetAtTime(value ** 1.6, this.context.currentTime, .015);
  }

  setLine(line, enabled) {
    if (enabled) this.enabled.add(line);
    else this.enabled.delete(line);
    const bus = this.buses.get(line);
    if (bus) bus.input.gain.setTargetAtTime(Number(enabled), this.context.currentTime, .01);
  }

  begin() {
    this.stop({ releaseAudio: false });
    this.running = true;
    this.bar = 0;
    this.slot = 0;
    this.nextTime = this.context.currentTime + .04;
    this.schedule();
    this.timer = setInterval(() => this.schedule(), 35);
  }

  stop({ releaseAudio = true } = {}) {
    this.running = false;
    clearTimeout(this.auditionEnd);
    clearInterval(this.timer);
    for (const timer of this.visualTimers) clearTimeout(timer);
    this.visualTimers.clear();
    this.calls.clear();
    this.fills.clear();
    this.resetBuses();
    if (this.pending) this.apply(this.pending);
    if (releaseAudio) this.output.release();
    this.onSettings?.();
  }

  call(part, station, onNote) {
    if (!this.running || !this.enabled.has(family(part))) return;
    if (part === 'Mattapan') part = 'Red';
    const sameSlot = this.calls.get(part);
    if (sameSlot) sameSlot.listeners.push(onNote);
    else this.calls.set(part, { seed: stationSeed(station), age: 0, listeners: [onNote] });
  }

  downbeat() {
    const wrapped = this.bar >= this.chords.length;
    if (wrapped) {
      this.bar = 0;
      if (this.rotate && !this.pending) this.pending = nextSet(this.active);
    }
    if (this.pending) {
      if (this.pending.chart !== this.active.chart) this.bar = 0;
      this.apply(this.pending);
      this.onSettings?.();
    }
  }

  schedule() {
    if (!this.running || this.context.state !== 'running') return;
    const now = this.context.currentTime;
    if (this.nextTime < now - .09) {
      // Resume cleanly after device sleep without playing a burst of missed beats.
      this.nextTime = now + .015;
      this.fills.clear();
      this.calls.clear();
    }
    const horizon = document.hidden ? 1.2 : .12;
    while (this.nextTime < now + horizon) {
      if (this.slot === 0) this.downbeat();
      const groove = GROOVES[this.active.style];
      const beat = secondsPerBeat(this.tempo);
      this.step(groove, beat, this.nextTime);
      if (this.slot % 2 === 0 && this.onBeat) {
        const cursor = { bar: this.bar, beat: this.slot / 2, meter: groove.beats };
        const timer = setTimeout(() => {
          this.visualTimers.delete(timer);
          this.onBeat(cursor);
        }, Math.max(0, (this.nextTime - now) * 1000));
        this.visualTimers.add(timer);
      }
      this.nextTime += beat * (this.slot % 2 === 0 ? groove.offbeat : 1 - groove.offbeat);
      if (++this.slot === groove.beats * 2) { this.slot = 0; this.bar++; }
    }
  }

  step(groove, beat, time) {
    const phraseBar = this.bar % 2;
    const chord = this.chords[this.bar];
    const at = field => groove[field][phraseBar][this.slot];
    // The drummer has a dedicated channel, independent of every train and line switch.
    this.drummer.play(this.active.kit, this.active.style, groove, this.bar, this.slot, time, beat, this.buses.get('Drums').input);
    for (const [part, fill] of this.calls) this.fills.set(part, fill);
    this.calls.clear();
    const accented = new Set();
    for (const [part, fill] of this.fills) {
      const slots = stationMotifs[fill.seed % stationMotifs.length].slots;
      const index = slots.indexOf(fill.age);
      if (index >= 0 && this.enabled.has(family(part))) {
        const notes = this.fillNote(part, chord, fill.seed, index, time, beat, this.active.patches);
        for (const listener of fill.listeners) listener?.(chord.symbol, notes);
        accented.add(part);
      }
      if (++fill.age > slots.at(-1)) this.fills.delete(part);
    }
    if (!this.comp) return;
    const bassStep = at('bass');
    if (bassStep !== '-' && this.enabled.has('Orange') && !accented.has('Orange')) {
      const next = this.chords[(this.bar + 1) % this.chords.length];
      const pitches = { 1: chord.bass, 3: chord.root + chord.third, 5: chord.root + chord.fifth, a: next.bass - 1 };
      this.bass(pitches[bassStep], time, beat * .94, .58, this.active.patches.Orange);
    }
    if (at('comp') !== '-' && this.enabled.has('Red') && !accented.has('Red')) {
      this.keys(chord.notes, time, beat * (at('comp') === 'X' ? 1.25 : .7), .47, this.active.patches.Red);
    }
  }

  tone(line, note, time, length, gain, type = 'sine', ratio = 1, attack = .009, scoop = 0) {
    const ctx = this.context;
    const osc = ctx.createOscillator(), env = ctx.createGain();
    const hz = frequency(note) * ratio;
    osc.type = type;
    osc.frequency.setValueAtTime(hz * 2 ** (-scoop / 1200), time);
    if (scoop) osc.frequency.exponentialRampToValueAtTime(hz, time + attack);
    env.gain.setValueAtTime(.0001, time);
    env.gain.exponentialRampToValueAtTime(gain, time + Math.min(attack, length * .25));
    env.gain.exponentialRampToValueAtTime(gain * .40, time + length * .50);
    env.gain.exponentialRampToValueAtTime(.0001, time + length);
    osc.connect(env).connect(this.buses.get(line).input);
    osc.onended = () => { osc.disconnect(); env.disconnect(); };
    osc.start(time);
    osc.stop(time + length + .01);
  }

  bass(note, time, length, level, patch) {
    const electric = patch === 'electric';
    this.tone('Orange', note, time, length, .44 * level, electric ? 'triangle' : 'sine');
    this.tone('Orange', note, time, length * .55, .16 * level, 'triangle', 2);
    this.tone('Orange', note, time, .09, (electric ? .1 : .055) * level, 'sine', 4);
  }

  keys(notes, time, length, level, patch) {
    notes.forEach((note, i) => {
      const t = time + i * (patch === 'guitar' ? .016 : .007);
      this.tone('Red', note, t, length, .134 * level, patch === 'guitar' ? 'triangle' : 'sine');
      this.tone('Red', note, t, length * .42, .055 * level, 'sine', patch === 'rhodes' ? 2.01 : 2);
      if (patch === 'piano') this.tone('Red', note, t, length * .34, .05 * level, 'triangle', 3.006);
    });
  }

  fillNote(part, chord, seed, index, time, beat, patches) {
    const note = phraseNote(part, chord, seed, index);
    const level = index === 0 ? 1 : .81;
    const patch = patches[part];
    if (part === 'Orange') this.bass(note, time, beat * 1.15, level, patch);
    else if (part === 'Red') {
      const notes = index === 0 ? chord.notes : [note + 12];
      this.keys(notes, time, beat * 1.65, level * (index === 0 ? 1 : 1.45), patch);
      return notes;
    } else if (part === 'Blue') {
      if (patch === 'flute') {
        this.tone('Blue', note, time, beat * 1.2, .21 * level, 'sine', 1, .055);
        this.tone('Blue', note, time, beat * .9, .052 * level, 'sine', 2, .065);
      } else {
        const decay = patch === 'vibes' ? 1.5 : .54;
        this.tone('Blue', note, time, decay, .20 * level);
        this.tone('Blue', note, time, decay * .23, .062 * level, 'sine', patch === 'vibes' ? 3.99 : 4.12);
        if (patch === 'vibes') this.tone('Blue', note, time, 1.22, .045 * level, 'sine', 1.004);
      }
    } else {
      const horn = hornTones[patch];
      horn.levels.forEach((amp, i) => {
        this.tone('Green', note, time, beat * (index === 0 ? 1.46 : 1.05),
          .153 * level * amp, 'sine', i + 1, horn.attack, index === 0 ? 20 : 8);
      });
    }
    return [note];
  }

  audition(part) {
    if (this.context?.state !== 'running') return;
    const arrangement = this.requested;
    if (part === 'Drums') {
      if (this.running) return;
      this.resetBuses();
      const groove = GROOVES[arrangement.style], beat = secondsPerBeat(this.tempo);
      let time = this.context.currentTime + .02;
      for (let bar = 0; bar < 2; bar++) {
        for (let slot = 0; slot < groove.beats * 2; slot++) {
          this.drummer.play(arrangement.kit, arrangement.style, groove, bar, slot, time, beat, this.buses.get('Drums').input);
          time += beat * (slot % 2 === 0 ? groove.offbeat : 1 - groove.offbeat);
        }
      }
      this.releaseAfterAudition(time - this.context.currentTime + 2.45);
      return;
    }
    if (!this.enabled.has(family(part))) {
      this.releaseAfterAudition(0);
      return;
    }
    const chord = voiceChart(arrangement.chart, arrangement.key)[0];
    const beat = secondsPerBeat(this.tempo), split = GROOVES[arrangement.style].offbeat;
    const parts = part === 'Green' ? HORN_ROUTES : [part];
    for (const voice of parts) {
      const seed = stationSeed(voice + ' audition');
      const slots = part === 'Green' ? [0] : stationMotifs[seed % stationMotifs.length].slots;
      slots.forEach((slot, i) => {
        const offset = (Math.floor(slot / 2) + (slot % 2) * split) * beat;
        this.fillNote(voice, chord, seed, i, this.context.currentTime + .02 + offset, beat, arrangement.patches);
      });
    }
    this.releaseAfterAudition(3 * beat + Math.max(1.5, 1.65 * beat) + .05);
  }

  releaseAfterAudition(seconds) {
    if (this.running) return;
    clearTimeout(this.auditionEnd);
    this.auditionEnd = setTimeout(() => this.output.release(), seconds * 1000);
  }
}
