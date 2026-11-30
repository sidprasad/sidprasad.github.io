import { Chess } from './vendor/chess.js';
import { fitPerformances } from './recordings.js';

export const SA = 61; // C sharp, above middle C
const swaras = ['Sa', 'Re', 'Ga', 'Pa', 'Dha'];
// Tune the sustained swaras to the drone.
const intervals = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3].map(ratio => 12 * Math.log2(ratio));

// Each entry has a shared opening and three ways to finish it in Bhupali.
// Degrees wrap at five, so -1 is the Dha below Sa and 5 is the upper Sa.
const motifs = [
  [[0, 1, 2], [[3, 2], [1, 0], [2, 1, 0]]],
  [[2, 1, 0], [[-1, 0], [1, 2], [0, 1, 0]]],
  [[3, 2, 4], [[3, 2], [5, 4, 3], [3, 2, 1]]],
  [[-1, 0, 1], [[2, 1, 0], [2, 3], [2, 2]]],
  [[2, 3, 2], [[1, 0], [4, 3, 2], [1, 2]]],
  [[3, 4, 5], [[4, 3], [4, 3, 2], [5, 4]]],
  [[2, 1, 2], [[3, 2], [1, 0], [3, 4, 3]]],
  [[4, 3, 2], [[1, 0], [3, 2], [1, 2, 1]]],
  [[0, -1, 0], [[1, 2], [2, 1, 0], [1, 0]]],
  [[5, 4, 3], [[2, 1, 0], [2, 3], [4, 3, 2]]],
  [[0, 1, 0, 1, 2], [[1, 0], [3, 2], [1]]],
  [[0, 2, 1], [[0, -1, 0], [2, 3], [2, 1, 0]]],
  [[3, 2, 1], [[0, 2], [0, -1, 0], [2, 3, 2]]],
  [[2, 0, -2], [[-1, 0], [0, 1, 2], [-1, 0, 1]]],
];
const rhythms = [
  [1.45, .75, 1.4, .75, 1.05, 1],
  [.85, .75, 1.9, 1.15, .75, 1],
  [1.8, .7, .85, 1.35, .7, 1],
  [1, 1.35, .85, .8, 1.5, 1],
];
const encoder = new TextEncoder();

async function digest(value) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}

export async function phraseFor(fen) {
  const board = new Chess(fen);
  // chess.js emits an en passant square only when the capture is legal.
  const position = board.fen().split(' ').slice(0, 4).join(' ');
  const pawns = board.board().flat()
    .filter(piece => piece?.type === 'p')
    .map(piece => piece.color + piece.square).join(',');
  const [family, variation] = await Promise.all([digest(pawns), digest(position)]);
  const [opening, endings] = motifs[family[0] % motifs.length];
  const degrees = opening.concat(endings[variation[0] % endings.length]);
  const rhythm = rhythms[variation[1] % rhythms.length];
  const beat = .25 + variation[2] / 255 * .105;
  const neighbors = degrees.map((degree, i) =>
    i > 0 && Math.abs(degrees[i - 1] - degree) === 1 ? i : -1).filter(i => i >= 0);
  const connected = neighbors[variation[19] % neighbors.length];
  let joined = 0;
  const notes = degrees.map((degree, i) => {
    const step = (degree % 5 + 5) % 5;
    const octave = Math.floor(degree / 5);
    const midi = SA + intervals[step] + 12 * octave;
    const final = i === degrees.length - 1;
    const length = beat * (final ? 2.6 : rhythm[i]) * (.90 + variation[23 + i] / 255 * .22);
    const bend = neighbors.includes(i) && joined < 2 && (i === connected || variation[3 + i] % 2 === 0);
    joined = bend ? joined + 1 : 0;
    const note = {
      degree, midi, name: swaras[step], length, bend, join: bend, take: variation[16 + i],
      strength: (i === 0 ? .89 : .69) + .23 * variation[10 + i] / 255,
    };
    return note;
  });
  fitPerformances(notes, board.turn() === 'b' ? 'white' : 'black');
  let at = 0;
  for (const note of notes) {
    note.at = at;
    at += note.length;
  }
  return { position, notes, duration: at };
}
