import { DEFAULT_POSITION } from './vendor/chess.js';
import { BlitzRelay } from './lichess.js';
import { Duet } from './audio.js?v=2';
import { phraseFor } from './score.js?v=2';
import { BoardView, devanagariDigits, drawPhrase, moveName, tracePhrase } from './view.js?v=2';

const $ = id => document.getElementById(id);
const board = new BoardView($('board'));
const duet = new Duet();
const opening = { fen: DEFAULT_POSITION, ply: 0 };
let game = null, current = null, generation = 0, starting = false;
let lastMate = null;

function clock(seconds) {
  if (!Number.isFinite(seconds)) return '−:−−';
  const time = Math.max(0, Math.floor(seconds));
  return devanagariDigits(Math.floor(time / 60) + ':' + String(time % 60).padStart(2, '0'));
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
  const instrument = frame.mover === 'white' ? 'सितार' : 'सरोद';
  $('move').textContent = frame.lm
    ? instrument + ' / ' + devanagariDigits(Math.ceil(frame.ply / 2)) + (frame.mover === 'white' ? '. ' : '… ') + moveName(frame)
    : 'शुरुआती स्थिति';
  phraseFor(frame.fen).then(phrase => {
    if (token !== generation) return;
    current.phrase = phrase;
    current.heads = drawPhrase($('notation'), phrase);
    if (fresh) playCurrent();
  }).catch(() => {
    if (token === generation) showAudioMessage('इस बिसात की तान तैयार नहीं हो पाई।');
  });
}

function showGame(selected) {
  game = selected;
  duet.releasePhrase();
  duet.stopCheer();
  $('cover-caption').textContent = 'राग भूपाली';
  for (const side of ['white', 'black']) {
    const player = game.players?.[side];
    const name = player?.user?.name || player?.name || (side === 'white' ? 'सफ़ेद' : 'काले');
    $(side + '-name').textContent = name;
  }
  $('game-link').href = 'https://lichess.org/' + game.id;
  $('game-link').textContent = 'लीचेस पर बाज़ी देखें';
  showPosition(opening);
}

function showStatus(status, result) {
  const format = game?.clock ? ' ' + devanagariDigits((game.clock.initial / 60) + '+' + game.clock.increment) : '';
  const names = {
    finding: 'ब्लिट्ज़ की बाज़ी ढूँढ़ रहे हैं…', joining: 'बाज़ी से जुड़ रहे हैं…', live: 'लाइव ब्लिट्ज़' + format,
    retry: 'लीचेस से फिर जुड़ रहे हैं…', rate: 'लीचेस व्यस्त है। एक मिनट में फिर कोशिश होगी।',
    finished: 'बाज़ी पूरी हुई',
  };
  if (status === 'finished') {
    const winner = result?.winner;
    if (winner === 'white' || winner === 'black') names.finished = winner === 'white' ? 'सफ़ेद की जीत' : 'काले की जीत';
    else if (['draw', 'stalemate'].includes(result?.status?.name)) names.finished = 'बाज़ी बराबरी पर छूटी';
    if (result?.status?.name === 'mate') {
      names.finished = 'शह और मात। ' + names.finished;
      $('cover-caption').textContent = 'वाह वाह वाह!';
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
  $('listen-label').textContent = starting ? 'लोड हो रहा है…' : duet.playing ? 'रोकें' : 'सुनें';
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
    showAudioMessage('आवाज़ शुरू नहीं हो पाई। फिर से ‘सुनें’ दबाएँ।');
  } finally {
    starting = false;
    transport();
  }
};
duet.onInterruption = () => {
  stopSound();
  showAudioMessage('आवाज़ रुक गई। जारी रखने के लिए ‘सुनें’ दबाएँ।');
};
$('new-game').onclick = () => { duet.stopCheer(); duet.releasePhrase(); relay.next(); };
$('flip').onclick = () => {
  const reverse = $('jacket').classList.toggle('reverse');
  $('front').inert = reverse;
  $('back').inert = !reverse;
  $('front').setAttribute('aria-hidden', String(reverse));
  $('back').setAttribute('aria-hidden', String(!reverse));
  $('flip').setAttribute('aria-expanded', String(reverse));
  $('flip').textContent = reverse ? 'सामने का कवर' : 'कवर पलटें';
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
