// Roots are measured from the performances, in MIDI semitones (A4 = 69).
export const strokes = {
  white: [
    ['sitar-g3', 55.008], ['sitar-c4', 60.009], ['sitar-warm-ga', 64.768],
    ['sitar-soft-ga', 65.049], ['sitar-warm-pa', 68.169], ['sitar-warm-sa', 73.162],
  ],
  black: [
    ['sarod-low', 55.093], ['sarod-sa', 60.078], ['sarod-ga', 64.082],
    ['sarod-pa', 67.235], ['sarod-upper', 72.118],
  ],
};

// Note landings within uninterrupted takes. Matching these to the score keeps
// the player's own timing, string noise and movement between pitches.
const gestures = {
  white: [
    { name: 'sitar-turn', pitches: [60.076, 62.364, 60.157, 62.365, 64.243], times: [0, .268, .479, .755, 1.015], duration: 1.458 },
    { name: 'sitar-rise', pitches: [62.248, 64.305], times: [0, .394], duration: .880 },
    { name: 'sitar-fall', pitches: [64.141, 62.116], times: [0, .964], duration: 1.873 },
    { name: 'sitar-fall-quick', pitches: [64.189, 62.250], times: [0, .213], duration: .605 },
  ],
  black: [
    { name: 'sarod-fall', pitches: [64.089, 61.041], times: [0, .396], duration: 1.302, slide: true },
    { name: 'sarod-rise', pitches: [60.187, 64.073], times: [0, 1.102], duration: 2.035 },
    { name: 'sarod-cadence', pitches: [65.033, 61.034], times: [0, .345], duration: .916, slide: true },
    { name: 'sarod-step-down', pitches: [66.272, 64.305], times: [0, .355], duration: .645 },
    { name: 'sarod-low-fall', pitches: [60.042, 55.075], times: [0, .428], duration: 1.805 },
  ],
};

export const recordingNames = [
  'tanpura', ...Object.values(strokes).flat().map(([name]) => name),
  ...Object.values(gestures).flat().map(gesture => gesture.name),
];

export function fitPerformances(notes, side) {
  for (let i = 0; i < notes.length - 1; i++) {
    const first = notes[i];
    const fits = gestures[side].filter(take => {
      const shift = first.midi - take.pitches[0];
      return Math.abs(shift) <= 4.3 && i + take.pitches.length <= notes.length
        && take.pitches.every((pitch, j) => Math.abs(pitch + shift - notes[i + j].midi) < .43);
    });
    if (!fits.length) continue;
    const longest = Math.max(...fits.map(take => take.pitches.length));
    const options = fits.filter(take => take.pitches.length === longest);
    const take = options[first.take % options.length];
    const rate = 2 ** ((first.midi - take.pitches[0]) / 12);
    first.recording = { name: take.name, root: take.pitches[0] };
    for (const [j, timestamp] of take.times.entries()) {
      const note = notes[i + j];
      note.join = j > 0;
      note.bend = j > 0 && !!take.slide;
      const next = take.times[j + 1];
      if (next !== undefined) note.length = (next - timestamp) / rate;
      else {
        const ring = (take.duration - timestamp) / rate;
        note.length = Math.min(ring, Math.max(note.length, ring * .62));
      }
    }
    i += take.times.length - 1;
    if (notes[i + 1]) notes[i + 1].join = notes[i + 1].bend = false;
  }
}
