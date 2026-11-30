import { Chess } from './vendor/chess.js';

const files = 'abcdefgh';
const fileNames = ['ए', 'बी', 'सी', 'डी', 'ई', 'एफ़', 'जी', 'एच'];
const pieceNames = { k: 'राजा', q: 'वज़ीर', r: 'हाथी', b: 'ऊँट', n: 'घोड़ा', p: 'प्यादा' };
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

export function devanagariDigits(value) {
  return String(value).replace(/[0-9]/g, digit => '०१२३४५६७८९'[digit]);
}

function squareName(square) {
  return fileNames[files.indexOf(square[0])] + devanagariDigits(square[1]);
}

export function moveName({ lm, san }) {
  const check = san?.match(/[+#]$/)?.[0] || '';
  if (san?.startsWith('O-O')) return (san.startsWith('O-O-O') ? 'लंबी किलेबंदी' : 'छोटी किलेबंदी') + check;
  const separator = san?.includes('x') ? '×' : '–';
  const promotion = lm[4] ? '=' + pieceNames[lm[4]] : '';
  return squareName(lm.slice(0, 2)) + separator + squareName(lm.slice(2, 4)) + promotion + check;
}

export class BoardView {
  constructor(element) {
    this.element = element;
    this.cells = new Map();
    for (let rank = 8; rank >= 1; rank--) {
      for (const file of files) {
        const name = file + rank;
        const cell = document.createElement('div');
        cell.className = 'square' + ((files.indexOf(file) + rank) % 2 ? ' dark' : '');
        cell.dataset.square = name;
        const labels = [[file === 'a', devanagariDigits(rank), 'rank'], [rank === 1, fileNames[files.indexOf(file)], 'file']];
        for (const [show, label, position] of labels) {
          if (!show) continue;
          const coordinate = document.createElement('span');
          coordinate.className = 'coord ' + position;
          coordinate.textContent = label;
          cell.append(coordinate);
        }
        element.append(cell);
        this.cells.set(name, cell);
      }
    }
  }

  show(frame, animate) {
    const board = new Chess(frame.fen);
    const pieces = new Map(board.board().flat().filter(Boolean).map(p => [p.square, p]));
    const from = frame.lm?.slice(0, 2), to = frame.lm?.slice(2, 4);
    for (const [square, cell] of this.cells) {
      const piece = pieces.get(square);
      const id = piece ? piece.color + piece.type.toUpperCase() : '';
      cell.classList.toggle('from', square === from);
      cell.classList.toggle('to', square === to);
      if ((cell.dataset.piece || '') === id) continue;
      cell.dataset.piece = id;
      cell.querySelector('img')?.remove();
      if (!piece) continue;
      const image = document.createElement('img');
      image.src = new URL('./pieces/' + id + '.svg', import.meta.url).href;
      image.alt = '';
      image.draggable = false;
      cell.append(image);
      if (animate && square === to && !reduceMotion.matches) {
        const size = this.element.clientWidth / 8;
        const x = (files.indexOf(from[0]) - files.indexOf(to[0])) * size;
        const y = (Number(to[1]) - Number(from[1])) * size;
        image.animate([{ transform: 'translate(' + x + 'px,' + y + 'px)' }, { transform: 'none' }],
          { duration: 210, easing: 'ease-out' });
      }
    }
    const description = Array.from(pieces, ([square, piece]) =>
      (piece.color === 'w' ? 'सफ़ेद ' : 'काला ') + pieceNames[piece.type] + ' ' + squareName(square));
    this.element.setAttribute('aria-label', 'शतरंज की बिसात, नीचे सफ़ेद मोहरे। ' + description.join(', '));
  }
}

function svg(tag, attrs, content) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  if (content) node.textContent = content;
  return node;
}

export function drawPhrase(element, phrase) {
  const px = t => 15 + t / phrase.duration * 409;
  const py = d => 62 - d * 9;
  const fragment = document.createDocumentFragment();
  for (const degree of [-1, 1, 3, 5]) {
    fragment.append(svg('line', { class: 'guide', x1: 0, x2: 440, y1: py(degree), y2: py(degree) }));
  }
  const heads = [];
  let path = '';
  let lastY;
  for (const [i, note] of phrase.notes.entries()) {
    const x = px(note.at), y = py(note.degree), end = px(note.at + note.length);
    const settle = note.bend ? px(note.at + Math.min(.13, note.length * .44)) : x;
    if (i === 0) path += 'M ' + x + ' ' + y;
    else if (note.bend) path += ' Q ' + (x + (settle - x) * .52) + ' ' + lastY + ' ' + settle + ' ' + y;
    else path += ' L ' + x + ' ' + y;
    path += ' H ' + end;
    lastY = y;
    const dot = svg('circle', { class: 'note-head', cx: settle, cy: y, r: 3.7 });
    heads.push(dot);
    fragment.append(svg('text', { class: 'syllable', x, y: 96, 'text-anchor': 'middle' }, note.name));
  }
  fragment.append(svg('path', { class: 'melody', d: path }), ...heads);
  element.replaceChildren(fragment);
  element.setAttribute('aria-label', 'तान के स्वर — ' + phrase.notes.map(n => n.name).join(', '));
  return heads;
}

export function tracePhrase(heads, phrase) {
  if (reduceMotion.matches) return;
  for (const [i, head] of heads.entries()) {
    head.getAnimations().forEach(animation => animation.cancel());
    head.animate([{ stroke: '#b68438', strokeWidth: 6 }, { stroke: 'transparent', strokeWidth: 0 }],
      { delay: 18 + phrase.notes[i].at * 1000, duration: phrase.notes[i].length * 1000, easing: 'ease-out' });
  }
}
