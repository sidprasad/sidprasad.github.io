import { FORMS, GROOVES, HORN_ROUTES, KEYS, PATCHES, nextSet, parseChart, voiceChart } from './arrangement.js?v=5';
import { LINES } from './music.js?v=6';

const $ = id => document.getElementById(id);

export function mountControls(band, audition) {
  const rows = new Map(), patches = new Map();
  let customChart, displayedChords, currentBar = 0, currentBeat = -1;

  function patchPicker(part) {
    const select = document.createElement('select');
    select.className = 'patch-select';
    select.setAttribute('aria-label', part + ' instrument');
    for (const [id, name] of Object.entries(PATCHES[part])) select.add(new Option(name, id));
    select.onchange = () => band.change({ patches: { ...band.requested.patches, [part]: select.value } });
    patches.set(part, select);
    return select;
  }

  function auditionButton(part, letter) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'badge';
    button.textContent = letter;
    button.title = button.ariaLabel = 'Audition ' + (part === 'Green' ? 'the Green horn section' : part);
    button.onclick = () => audition(part);
    return button;
  }

  for (const [line, voice] of Object.entries(LINES)) {
    const group = document.createElement('div');
    group.style.setProperty('--line', voice.ink);
    const row = document.createElement('div');
    row.className = 'channel';
    const name = document.createElement('label');
    name.className = 'line-name';
    name.htmlFor = 'channel-' + line;
    name.textContent = line + ' Line';
    const toggle = document.createElement('label');
    toggle.className = 'switch-label';
    toggle.innerHTML = '<input type="checkbox" role="switch" checked><span class="switch" aria-hidden="true"></span>';
    const input = toggle.querySelector('input');
    input.id = name.htmlFor;
    input.ariaLabel = line + ' Line sound';
    input.onchange = () => {
      band.setLine(line, input.checked);
      for (const button of group.querySelectorAll('button.badge')) button.disabled = !input.checked;
    };
    row.append(auditionButton(line, line[0]), name);
    if (line === 'Green') {
      const label = document.createElement('span');
      label.className = 'instrument'; label.textContent = 'Horn section';
      row.append(label);
    } else row.append(patchPicker(line));
    row.append(toggle);
    group.append(row);
    if (line === 'Green') {
      const chairs = document.createElement('div');
      chairs.className = 'horn-chairs';
      for (const part of HORN_ROUTES) {
        const chair = document.createElement('div');
        chair.append(auditionButton(part, part.slice(-1)), patchPicker(part));
        chairs.append(chair);
      }
      group.append(chairs);
    }
    rows.set(line, { row });
    $('mixer').append(group);
  }

  for (const [id, style] of Object.entries(GROOVES)) $('groove').add(new Option(style.name, id));
  for (const [key, name] of KEYS.entries()) $('key').add(new Option(name, key));
  for (const [id, form] of Object.entries(FORMS)) $('form').add(new Option(form.name, id));
  $('groove').onchange = e => band.change({ style: e.target.value });
  $('drum-kit').onchange = e => band.change({ kit: e.target.value });
  $('hear-drums').onclick = () => audition('Drums');
  $('key').onchange = e => band.change({ key: Number(e.target.value) });
  $('form').onchange = e => {
    const form = e.target.value;
    band.change({ form, chart: form === 'custom' ? customChart : FORMS[form].bars });
  };
  $('tempo').oninput = e => {
    band.tempo = Number(e.target.value);
    $('tempo-value').textContent = band.tempo + ' BPM';
    e.target.setAttribute('aria-valuetext', band.tempo + ' BPM');
  };
  $('comp').onchange = e => { band.comp = e.target.checked; };
  $('rotate').onchange = e => { band.rotate = e.target.checked; };
  $('next-set').onclick = () => band.change(nextSet(band.requested));

  function showEditor(open) {
    $('chart-editor').hidden = !open;
    $('edit-chart').setAttribute('aria-expanded', String(open));
    $('edit-chart').textContent = open ? 'Close chord editor' : 'Edit chords';
    $('chart-error').textContent = '';
    $('chart-input').removeAttribute('aria-invalid');
    if (open) {
      const a = band.requested;
      $('chart-input').value = voiceChart(a.chart, a.key).map(c => c.symbol).join(' | ');
      $('chart-input').focus();
    }
  }
  $('edit-chart').onclick = () => showEditor($('chart-editor').hidden);
  $('chart-editor').onsubmit = e => {
    e.preventDefault();
    try {
      customChart = parseChart($('chart-input').value, band.requested.key);
      if (!$('form').querySelector('option[value="custom"]')) $('form').add(new Option('Custom chart', 'custom'));
      band.change({ form: 'custom', chart: customChart });
      showEditor(false);
      $('edit-chart').focus();
    } catch (error) {
      $('chart-error').textContent = error.message;
      $('chart-input').setAttribute('aria-invalid', 'true');
      $('chart-input').focus();
    }
  };

  function cursor() {
    const bar = Math.min(currentBar, band.chords.length - 1);
    for (const [i, cell] of Array.from($('chord-sheet').children).entries()) {
      if (band.running && i === bar) cell.setAttribute('aria-current', 'step');
      else cell.removeAttribute('aria-current');
    }
    for (const [i, dot] of Array.from($('beat-dots').children).entries()) {
      dot.classList.toggle('beat', band.running && i === currentBeat);
    }
    const state = band.running ? 'Bar ' + (bar + 1) + ' of ' + band.chords.length : '';
    $('score-status').textContent = band.pending ? state + ' (changes on the next bar)' : state;
  }

  function refresh() {
    const target = band.requested;
    $('comp').checked = band.comp;
    $('groove').value = target.style;
    $('drum-kit').value = target.kit;
    $('key').value = target.key;
    $('form').value = target.form;
    for (const [part, select] of patches) select.value = target.patches[part];
    if (displayedChords !== band.chords) {
      displayedChords = band.chords;
      $('chord-sheet').replaceChildren(...band.chords.map((chord, i) => {
        const cell = document.createElement('li');
        cell.textContent = chord.symbol;
        cell.ariaLabel = 'Bar ' + (i + 1) + ', ' + chord.symbol;
        return cell;
      }));
    }
    const beats = GROOVES[band.active.style].beats;
    $('meter').textContent = beats + '/4';
    if ($('beat-dots').childElementCount !== beats) {
      $('beat-dots').replaceChildren(...Array.from({ length: beats }, () => document.createElement('i')));
    }
    if (!band.running) { currentBar = 0; currentBeat = -1; }
    cursor();
  }
  band.onSettings = refresh;
  band.onBeat = ({ bar, beat }) => { currentBar = bar; currentBeat = beat; cursor(); };
  refresh();
  return function highlight(line) {
    const channel = rows.get(line);
    clearTimeout(channel.timer);
    channel.row.classList.add('hit');
    channel.timer = setTimeout(() => channel.row.classList.remove('hit'), 550);
  };
}
