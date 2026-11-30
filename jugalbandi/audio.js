import { PlaybackSession, startAudioClock } from '../numtot/audio-output.js';
import { strokes, recordingNames } from './recordings.js';

// A short stereo room around the close-miked strings. The drone retains its own room.
function roomImpulse(ctx) {
  const buffer = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * .92), ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let seed = 1819 + ch, smooth = 0;
    for (let i = Math.floor(ctx.sampleRate * .025); i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      smooth = .66 * smooth + .34 * (2 * seed / 4294967296 - 1);
      data[i] = smooth * .038 * Math.exp(-6.7 * i / ctx.sampleRate);
    }
    for (const [time, gain] of [[.018, .34], [.035, .21], [.063, .16]]) {
      data[Math.floor((time + ch * .006) * ctx.sampleRate)] += gain;
    }
  }
  return buffer;
}

function notesPerTake(notes) {
  const groups = [];
  for (const note of notes) {
    if (note.join) groups[groups.length - 1].push(note);
    else groups.push([note]);
  }
  return groups;
}

function sampleFor(side, notes) {
  if (notes[0].recording) return [notes[0].recording.name, notes[0].recording.root];
  const center = (notes[0].midi + notes[notes.length - 1].midi) / 2;
  const distance = sample => Math.abs(sample[1] - center);
  const closest = Math.min(...strokes[side].map(distance));
  const candidates = strokes[side].filter(sample => distance(sample) <= closest + .8);
  return candidates[notes[0].take % candidates.length];
}

// Move the pitch of a string that is already ringing. A connected swara never
// retriggers the recording's attack. The curve eases into the landing pitch.
function glide(param, from, to, start, duration) {
  const points = new Float32Array(17);
  for (let i = 0; i < points.length; i++) {
    const u = i / (points.length - 1);
    const t = u * u * (3 - 2 * u);
    points[i] = from * (to / from) ** t;
  }
  param.setValueCurveAtTime(points, start, duration);
}

export class Duet {
  constructor() {
    this.output = new PlaybackSession();
    this.generation = 0;
    this.playing = false;
  }

  prepare(ctx) {
    if (this.loading) return this.loading;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 22000);
    const load = async name => {
      const response = await fetch(new URL('./audio/' + name + '.wav', import.meta.url), { signal: controller.signal });
      if (!response.ok) throw new Error('Could not load the recording of ' + name);
      return [name, await ctx.decodeAudioData(await response.arrayBuffer())];
    };
    this.loading = Promise.all([
      ...recordingNames.map(load), load('vaah').catch(() => ['vaah', null]),
    ]).then(entries => new Map(entries)).catch(error => {
      this.loading = null;
      controller.abort();
      throw error;
    }).finally(() => clearTimeout(timer));
    return this.loading;
  }

  async start() {
    const token = ++this.generation;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) throw new Error('Web Audio is unavailable.');
    // Request the media route and the audio clock in the original tap, including on iOS.
    const route = this.output.request();
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new Audio();
      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -10;
      this.limiter.ratio.value = 4;
      this.limiter.attack.value = .006;
      this.limiter.release.value = .16;
      this.limiter.connect(this.ctx.destination);
      this.impulse = roomImpulse(this.ctx);
      this.ctx.onstatechange = () => {
        if (this.playing && this.ctx.state !== 'running') this.onInterruption?.();
      };
    }
    const ctx = this.ctx;
    const [, , samples] = await Promise.all([route, startAudioClock(ctx), this.prepare(ctx)]);
    if (token !== this.generation) return false;
    if (ctx.state !== 'running') throw new Error('Audio was interrupted.');
    this.samples = samples;
    this.bus = ctx.createGain();
    this.bus.gain.setValueAtTime(0, ctx.currentTime);
    this.bus.gain.linearRampToValueAtTime(.96, ctx.currentTime + .05);
    this.bus.connect(this.limiter);
    this.room = ctx.createConvolver();
    this.room.normalize = false;
    this.room.buffer = this.impulse;
    const wet = ctx.createGain();
    wet.gain.value = .23;
    this.room.connect(wet).connect(this.bus);
    this.drone = ctx.createBufferSource();
    this.drone.buffer = samples.get('tanpura');
    this.drone.loop = true;
    const level = ctx.createGain();
    level.gain.value = .48;
    this.drone.connect(level).connect(this.bus);
    this.drone.start();
    this.playing = true;
    return true;
  }

  releasePhrase(fast = false) {
    const phrase = this.current;
    if (!phrase) return;
    this.current = null;
    const t = this.ctx.currentTime;
    phrase.level.gain.setTargetAtTime(0, t, fast ? .018 : .17);
    for (const [source, onset] of phrase.sounding) {
      source.stop(onset > t ? t : t + (fast ? .08 : .73));
    }
  }

  play(phrase, side) {
    if (!this.playing || this.ctx.state !== 'running') return;
    this.releasePhrase();
    const ctx = this.ctx;
    const level = ctx.createGain();
    const pan = ctx.createStereoPanner();
    pan.pan.value = side === 'white' ? -.17 : .17;
    level.connect(pan).connect(this.bus);
    pan.connect(this.room);
    const sounding = new Map();
    this.current = { level, sounding };
    const begin = ctx.currentTime + .018;
    for (const group of notesPerTake(phrase.notes)) {
      const first = group[0], last = group[group.length - 1];
      const [sample, root] = sampleFor(side, group);
      const rate = note => 2 ** ((note.midi - root) / 12);
      const source = ctx.createBufferSource();
      source.buffer = this.samples.get(sample);
      const at = begin + first.at;
      source.playbackRate.setValueAtTime(rate(first), at);
      for (let i = 1; !first.recording && i < group.length; i++) {
        const prev = group[i - 1], note = group[i];
        const lead = Math.min(prev.length * .48, side === 'black' ? .16 : .115);
        const land = Math.min(note.length * .22, side === 'black' ? .066 : .043);
        glide(source.playbackRate, rate(prev), rate(note), begin + note.at - lead, lead + land);
      }
      const envelope = ctx.createGain();
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(first.strength, at + .002);
      const ends = begin + last.at + last.length;
      const final = last === phrase.notes[phrase.notes.length - 1];
      envelope.gain.setTargetAtTime(0, ends, final ? .44 : .17);
      source.connect(envelope).connect(level);
      sounding.set(source, at);
      source.onended = () => {
        source.disconnect();
        envelope.disconnect();
        sounding.delete(source);
        if (!sounding.size) {
          level.disconnect();
          pan.disconnect();
          if (this.current?.level === level) this.current = null;
        }
      };
      source.start(at);
      source.stop(ends + (final ? 1.65 : .72));
    }
    return begin;
  }

  cheer() {
    const clip = this.samples?.get('vaah');
    if (!this.playing || !clip || this.ctx.state !== 'running') return;
    this.stopCheer();
    const voice = this.ctx.createBufferSource();
    voice.buffer = clip;
    voice.connect(this.bus);
    voice.onended = () => {
      voice.disconnect();
      if (this.voice === voice) this.voice = null;
    };
    this.voice = voice;
    voice.start(this.ctx.currentTime + .55);
  }

  stopCheer() {
    this.voice?.stop();
    this.voice = null;
  }

  stop() {
    this.generation++;
    this.playing = false;
    this.stopCheer();
    this.releasePhrase(true);
    if (this.drone) {
      const drone = this.drone, bus = this.bus, room = this.room, t = this.ctx.currentTime;
      bus.gain.cancelScheduledValues(t);
      bus.gain.setTargetAtTime(0, t, .012);
      drone.onended = () => { drone.disconnect(); room.disconnect(); bus.disconnect(); };
      drone.stop(t + .06);
      this.drone = null;
    }
    this.output.release();
  }
}
