import { DEFAULT_POSITION } from './vendor/chess.js';
import { BlitzRelay } from './lichess.js';
import { Duet } from './audio.js?v=2';
import { phraseFor } from './score.js?v=3';
import { BoardView, drawPhrase, tracePhrase } from './view.js?v=3';

const $ = id => document.getElementById(id);
const board = new BoardView($('board'));
const duet = new Duet();
const opening = { fen: DEFAULT_POSITION, ply: 0 };
let game = null, current = null, generation = 0, starting = false;
let lastMate = null;

function clock(seconds) {
  if (!Number.isFinite(seconds)) return '−:−−';
  const time = Math.max(0, Math.floor(seconds));
  return Math.floor(time / 60) + ':' + String(time % 60).padStart(2, '0');
}

function playCurrent() {
  if (!duet.playing || !current?.phrase || !current.frame.lm) return;
  const { phrase, frame, heads } = current;
  duet.play(phrase, frame.mover);
  tracePhrase(heads, phrase);
}

function showPosition(frame, fresh = false) {
  const token = ++generation;
  current = { frame };
  board.show(frame, fresh);
  $('white-clock').textContent = clock(frame.wc);
  $('black-clock').textContent = clock(frame.bc);
  const instrument = frame.mover === 'white' ? 'Sitar' : 'Sarod';
  $('move').textContent = frame.lm
    ? instrument + ' / ' + Math.ceil(frame.ply / 2) + (frame.mover === 'white' ? '. ' : '… ') + frame.san
    : 'Starting position';
  phraseFor(frame.fen).then(phrase => {
    if (token !== generation) return;
    current.phrase = phrase;
    current.heads = drawPhrase($('notation'), phrase);
    if (fresh) playCurrent();
  }).catch(() => {
    if (token === generation) showAudioMessage('This browser could not read the position’s musical seed.');
  });
}

function showGame(selected) {
  game = selected;
  duet.releasePhrase();
  duet.stopCheer();
  for (const side of ['white', 'black']) {
    const player = game.players?.[side];
    const name = player?.user?.name || player?.name || (side === 'white' ? 'White' : 'Black');
    $(side + '-name').textContent = name;
  }
  $('game-link').href = 'https://lichess.org/' + game.id;
  $('game-link').textContent = 'Game on Lichess';
  showPosition(opening);
}

function showStatus(status, result) {
  const format = game?.clock ? ' ' + (game.clock.initial / 60) + '+' + game.clock.increment : '';
  const names = {
    finding: 'Finding a blitz game…', joining: 'Joining the game…', live: 'Live blitz' + format,
    retry: 'Reconnecting to Lichess…', rate: 'Lichess is busy. Retrying in a minute…',
    finished: 'Game finished',
  };
  if (status === 'finished') {
    const winner = result?.winner;
    if (winner === 'white' || winner === 'black') names.finished = winner === 'white' ? 'White wins' : 'Black wins';
    else if (['draw', 'stalemate'].includes(result?.status?.name)) names.finished = 'Draw';
    if (result?.status?.name === 'mate') {
      names.finished += ' by checkmate. Vah vah vah!';
      if (game && lastMate !== game.id) {
        lastMate = game.id;
        duet.cheer();
      }
    }
  }
  $('game-status').textContent = names[status];
  $('new-game').disabled = status === 'rate' || status === 'finding';
}

const relay = new BlitzRelay({ game: showGame, position: showPosition, status: showStatus });

function showAudioMessage(message) {
  $('audio-error').textContent = message;
  $('audio-error').hidden = !message;
}

function transport() {
  $('listen-label').textContent = starting ? 'Loading…' : duet.playing ? 'Pause' : 'Listen';
  $('listen').setAttribute('aria-pressed', String(duet.playing));
  $('listen').disabled = starting;
}

function stopSound() {
  duet.stop();
  starting = false;
  current?.heads?.forEach(head => head.getAnimations().forEach(animation => animation.cancel()));
  transport();
}

$('listen').onclick = async () => {
  showAudioMessage('');
  if (duet.playing) return stopSound();
  if (starting) return;
  starting = true;
  transport();
  try {
    if (await duet.start()) playCurrent();
  } catch {
    duet.stop();
    showAudioMessage('Audio could not start. Tap Listen to try again.');
  } finally {
    starting = false;
    transport();
  }
};
duet.onInterruption = () => {
  stopSound();
  showAudioMessage('Playback was interrupted. Tap Listen to resume.');
};
$('new-game').onclick = () => { duet.stopCheer(); duet.releasePhrase(); relay.next(); };
$('flip').onclick = () => {
  const reverse = $('jacket').classList.toggle('reverse');
  $('front').inert = reverse;
  $('back').inert = !reverse;
  $('front').setAttribute('aria-hidden', String(reverse));
  $('back').setAttribute('aria-hidden', String(!reverse));
  $('flip').setAttribute('aria-expanded', String(reverse));
  $('flip').textContent = reverse ? 'Front cover' : 'Flip sleeve';
  $(reverse ? 'back-title' : 'title').focus({ preventScroll: true });
};
const tabs = [...document.querySelectorAll('[role=tab]')];
function selectTab(selected) {
  for (const tab of tabs) {
    const active = selected === tab;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    $(tab.getAttribute('aria-controls')).hidden = !active;
  }
}
for (const [i, tab] of tabs.entries()) {
  tab.onclick = () => selectTab(tab);
  tab.onkeydown = event => {
    const next = { ArrowLeft: (i + 2) % 3, ArrowRight: (i + 1) % 3, Home: 0, End: 2 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectTab(tabs[next]);
    tabs[next].focus();
  };
}
window.addEventListener('pagehide', () => { relay.stop(); stopSound(); });
window.addEventListener('pageshow', event => { if (event.persisted) relay.next(); });
showPosition(opening);
relay.next();
