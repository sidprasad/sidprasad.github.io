export const KEYS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const sharps = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const pitchClass = note => ((note % 12) + 12) % 12;
const natural = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const quality = {
  '': [0, 4, 7], m: [0, 3, 7], '6': [0, 4, 7, 9], m6: [0, 3, 7, 9],
  '7': [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10],
  '9': [4, 7, 10, 14], maj9: [4, 7, 11, 14], m9: [3, 7, 10, 14],
  '13': [4, 10, 14, 21], '7b9': [4, 7, 10, 13],
  sus4: [0, 5, 7], dim: [0, 3, 6], dim7: [0, 3, 6, 9], m7b5: [0, 3, 6, 10],
};
const aliases = { M7: 'maj7', M9: 'maj9', min: 'm', min7: 'm7', '-7': 'm7', '°': 'dim', '°7': 'dim7', 'ø7': 'm7b5', sus: 'sus4' };
const pitch = (name, accidental) => natural[name.toUpperCase()] + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0);

// Store intervals from the chosen key so a user-written chart transposes like a preset.
export function parseChart(source, key) {
  const symbols = source.trim().split(/[\s,|]+/).filter(Boolean);
  if (!symbols.length || symbols.length > 32) throw new Error('Enter 1 to 32 chords, one per bar.');
  return symbols.map((symbol, index) => {
    const normalized = symbol.replaceAll('♭', 'b').replaceAll('♯', '#');
    const parts = /^([A-Ga-g])([b#]?)([^/]*)(?:\/([A-Ga-g])([b#]?))?$/.exec(normalized);
    const suffix = parts && (aliases[parts[3]] ?? parts[3]);
    if (!parts || !Object.hasOwn(quality, suffix)) throw new Error('Check “' + symbol + '” in bar ' + (index + 1) + '.');
    const root = pitchClass(pitch(parts[1], parts[2]) - key);
    const bass = parts[4] ? pitchClass(pitch(parts[4], parts[5]) - key) : root;
    return { root, bass, suffix };
  });
}

export function voiceChart(chart, key) {
  const names = [2, 4, 6, 7, 9, 11].includes(key) ? sharps : KEYS;
  return chart.map(({ root, bass, suffix }) => {
    const pc = pitchClass(root + key), bassPc = pitchClass(bass + key);
    const intervals = quality[suffix];
    const notes = intervals.map(n => 55 + pitchClass(pc + n - 55)).sort((a, b) => a - b);
    const chairs = [...notes];
    if (chairs.length === 3) chairs.push(chairs[0] + 12);
    const symbol = names[pc] + suffix.replace('b', '♭') + (root === bass ? '' : '/' + names[bassPc]);
    const third = intervals.includes(3) ? 3 : suffix === 'sus4' ? 5 : 4;
    const fifth = intervals.includes(6) ? 6 : 7;
    return { symbol, bass: 36 + bassPc, root: 36 + pc, third, fifth, notes, chairs };
  });
}

export const FORMS = {
  blues: { name: '12-bar blues', bars: parseChart('C9 F9 C9 C9 F9 F#dim7 C9 A7b9 Dm9 G13 C9 G13', 0) },
  turnaround: { name: '8-bar turnaround', bars: parseChart('Cmaj7 Am7 Dm7 G7 Em7 A7 Dm7 G7', 0) },
};

// One character per eighth note. X is an accent, x a stroke and g a ghost.
// Each part cycles through its own bars. The bass uses chord degrees and an approach note.
export const GROOVES = {
  swing: {
    name: 'Swing', beats: 4, offbeat: 2 / 3,
    ride: ['x-Xgx-Xg', 'x-Xgx-X-', 'x-X-x-Xg', 'x-Xgx-X-'], foot: ['--X---X-'],
    kick: ['x---g---', 'g---g---'], snare: ['-----g--', '---x----', '--g----g', '-----x--'],
    bass: ['1-3-5-a-', '1-5-3-a-'], comp: ['---x--X-', 'X----x--'],
  },
  bossa: {
    name: 'Bossa nova', beats: 4, offbeat: 0.5,
    ride: ['xgxgxgxg', 'xgxgxg-g'], foot: ['--x---x-'],
    kick: ['x--gx--g'], snare: ['x--x--x-', '--x--x--'],
    bass: ['1--15--5', '1--15--a'], comp: ['X--x--x-', '--X--x--'],
  },
  waltz: {
    name: 'Jazz waltz', beats: 3, offbeat: 0.61,
    ride: ['X-x-xg', 'X-xgx-'], foot: ['--X---', '--X-x-'],
    kick: ['x-----', 'x---g-'], snare: ['-----g', '---x--'],
    bass: ['1---5-', '1-3-a-'], comp: ['--X-x-', '---xX-'],
  },
};

const horns = { trumpet: 'Trumpet', alto: 'Alto sax', tenor: 'Tenor sax', trombone: 'Trombone', flugelhorn: 'Flugelhorn' };
export const PATCHES = {
  Red: { rhodes: 'Electric piano', piano: 'Acoustic piano', guitar: 'Jazz guitar' },
  Orange: { upright: 'Upright bass', electric: 'Electric bass' },
  'Green-B': horns, 'Green-C': horns, 'Green-D': horns, 'Green-E': horns,
  Blue: { vibes: 'Vibraphone', flute: 'Flute', marimba: 'Marimba' },
};
export const HORN_ROUTES = ['Green-B', 'Green-C', 'Green-D', 'Green-E'];
const palettes = {
  swing: ['rhodes', 'upright', 'trumpet', 'alto', 'tenor', 'trombone', 'vibes'],
  bossa: ['guitar', 'electric', 'flugelhorn', 'alto', 'tenor', 'trombone', 'flute'],
  waltz: ['piano', 'upright', 'trumpet', 'flugelhorn', 'tenor', 'trombone', 'marimba'],
};
function palette(style) {
  const parts = ['Red', 'Orange', ...HORN_ROUTES, 'Blue'];
  return Object.fromEntries(parts.map((part, i) => [part, palettes[style][i]]));
}
export function createArrangement() {
  return { style: 'swing', kit: 'ride', key: 5, form: 'blues', chart: FORMS.blues.bars, patches: palette('swing') };
}
export function nextSet(current) {
  const styles = Object.keys(GROOVES);
  const style = styles[(styles.indexOf(current.style) + 1) % styles.length];
  return { ...current, style, key: (current.key + 5) % 12, patches: palette(style) };
}
