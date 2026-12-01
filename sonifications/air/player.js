const personalSite = ['www.siddharthaprasad.com', 'siddharthaprasad.com'].includes(location.hostname);
const backend = personalSite ? 'https://air-delhi-radio.outerblackbird16.chatgpt.site' : location.origin;
const hlsLibrary = 'https://cdn.jsdelivr.net/npm/hls.js@1.6.15/dist/hls.min.js';
const hlsIntegrity = 'sha384-iZBI1/lW9u8FcBjxuQ8nPTsU7TXhZNtzkV8H3gQHSTgz+VYQoKWqGlBHqhO84alJ';
const byId = (id) => document.getElementById(id);
const radio = byId('radio');
const listen = byId('listen');
const xAt = (index, length) => 80 + index * 452 / Math.max(1, length - 1);
const yAt = (value) => 308 - Math.min(value, 500) * 292 / 500;
const shortTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit',
});
const fullTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});

const monthLabel = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', month: 'short', year: '2-digit' });
const dayLabel = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
const replayDayMs = 5000;
// CPCB National Air Quality Index, inclusive upper limits.
const categories = [
  [50, 'good'], [100, 'satisfactory'], [200, 'moderate'],
  [300, 'poor'], [400, 'very poor'], [500, 'severe'],
];
const flapCount = Math.max(...categories.map(([, name]) => name.length));

let readings;
let annual;
let annualFailed = false;
let annualRequest;
let loadFailed = false;
let mode = document.querySelector('[name="mode"]:checked').value;
let active = false;
let hls;
let library;
let graph;
let openingGraph;
let session = 0;
let replay;
let replayTick;
const staleAfter = 3 * 60 * 60 * 1000;

function setSound(aqi) {
  if (!graph) return;
  const excess = Math.max(0, Math.min(450, (aqi ?? 50) - 50));
  const severity = excess / 450;
  const { context, lowpass, highpass, dry, wet, staticRatio } = graph;
  const now = context.currentTime;
  const upper = 12500 * (850 / 12500) ** severity;
  lowpass.frequency.setTargetAtTime(Math.min(upper, context.sampleRate / 2), now, .12);
  highpass.frequency.setTargetAtTime(55 * (450 / 55) ** severity, now, .12);
  const blend = Math.min(1, excess / 150);
  dry.gain.setTargetAtTime(1 - blend, now, .10);
  wet.gain.setTargetAtTime(blend, now, .10);
  // Shift the exponential to zero at 50 and calibrate equal hiss and voice at 400.
  const ratio = (2 ** (excess / 50) - 1) / (2 ** 7 - 1);
  if (aqi === null) {
    staticRatio.cancelScheduledValues(now);
    staticRatio.setValueAtTime(0, now);
  } else {
    staticRatio.setTargetAtTime(ratio, now, .12);
  }
}

function timeline() {
  return mode === 'replay' ? (replay?.days ?? annual) : readings?.hours;
}

function drawChart() {
  const points = timeline() ?? [];
  const yearly = mode === 'replay';
  const label = yearly ? monthLabel : shortTime;
  byId('history-label').textContent = yearly ? 'Daily air quality across Delhi over the past year' : 'Air quality at Sirifort over the past day';
  const path = points.map(({ aqi }, index) => {
    if (aqi === null) return '';
    const x = xAt(index, points.length).toFixed(2);
    const y = yAt(aqi);
    const connected = index > 0 && points[index - 1].aqi !== null;
    return connected ? `L${x},${y}` : `M${x},${y}h.01`;
  }).join(' ');
  byId('trace').setAttribute('d', path);
  const end = points.length - 1;
  for (const [id, index] of [['chart-start', 0], ['chart-middle', Math.round(end / 2)], ['chart-end', end]]) {
    byId(id).textContent = points[index] ? label.format(points[index].time) : '';
  }
  const values = points.map(({ aqi }) => aqi).filter((aqi) => aqi !== null);
  byId('chart-description').textContent = values.length
    ? `${yearly ? 'Daily Delhi' : 'Hourly Sirifort'} AQI from ${Math.min(...values)} to ${Math.max(...values)}. ${values.length} of ${points.length} ${yearly ? 'days' : 'hours'} available.`
    : yearly && !annualFailed ? 'Loading daily Delhi AQI.' : 'No AQI readings available.';
}

function showFlaps(category) {
  const board = byId('flaps');
  const word = (category ?? '').toUpperCase();
  const previous = board.dataset.word ?? '';
  if (word === previous) return;
  board.hidden = !word;
  board.dataset.word = word;
  const tiles = Array.from(word ? word.padEnd(flapCount) : '', (letter, index) => {
    const tile = document.createElement('span');
    tile.className = 'flap';
    tile.textContent = letter;
    const old = previous[index] ?? ' ';
    if (old !== letter) {
      tile.classList.add('turning');
      tile.dataset.from = old;
      tile.dataset.to = letter;
      tile.style.setProperty('--delay', index * 16 + 'ms');
      const lower = document.createElement('span');
      lower.className = 'old-lower';
      lower.textContent = old;
      tile.append(lower);
    }
    return tile;
  });
  board.replaceChildren(...tiles);
}

function update() {
  const points = timeline();
  const yearly = mode === 'replay';
  const index = yearly ? (replay?.index ?? 0) : (points?.length ?? 1) - 1;
  const historical = points?.[index];
  const latest = readings?.latest;
  const fresh = latest && !loadFailed && Date.now() - latest.time <= staleAfter;
  const selected = yearly ? historical : latest;
  const value = selected?.aqi ?? null;
  const time = selected?.time;
  const pending = yearly ? !annual && !annualFailed : !readings && !loadFailed;
  const category = Number.isFinite(value) && value >= 0
    ? categories.find(([upper]) => value <= upper)?.[1] : undefined;
  const cover = byId('cover');
  const condition = byId('condition');
  const status = byId('aqi-status');
  for (const region of [condition, status]) region.setAttribute('aria-live', replay ? 'off' : 'polite');
  let verb = 'has';
  let reading = yearly ? 'no replay data.' : 'no current reading.';
  let detail = yearly && time ? dayLabel.format(time) : '';
  if (category) {
    cover.dataset.category = category;
    verb = 'is';
    reading = category + '.';
    if (!yearly && !fresh) {
      verb = 'was';
      detail = 'Live update delayed. Last reading ' + fullTime.format(time) + ' in Delhi.';
    }
  } else {
    delete cover.dataset.category;
    if (pending) {
      verb = 'is';
      reading = 'awaiting a reading.';
    } else if (yearly && time) reading = 'no bulletin.';
  }
  showFlaps(category);
  for (const [element, text] of [[byId('verb'), verb], [byId('reading'), reading], [status, detail]]) {
    if (element.textContent !== text) element.textContent = text;
  }
  const cursor = byId('cursor');
  const point = byId('point');
  cursor.toggleAttribute('hidden', !replay);
  point.toggleAttribute('hidden', historical?.aqi == null);
  if (points?.length) {
    const x = xAt(index, points.length);
    cursor.setAttribute('d', `M${x},16V308`);
    if (historical?.aqi != null) {
      point.setAttribute('cx', x);
      point.setAttribute('cy', yAt(historical.aqi));
    }
  }
  setSound(active && category && (yearly ? replay : fresh) ? value : null);
}

async function loadAnnual() {
  if (annual) return annual;
  annualRequest ??= (async () => {
    annualFailed = false;
    try {
      const response = await fetch(`${backend}/api/aqi-year`, { signal: AbortSignal.timeout(22000) });
      if (!response.ok) throw new Error('AQI archive request failed');
      const { days } = await response.json();
      if (!days?.some(({ aqi }) => aqi !== null)) throw new Error('AQI archive is empty');
      annual = days;
    } catch {
      annualFailed = true;
    } finally {
      annualRequest = undefined;
      if (mode === 'replay') {
        drawChart();
        update();
      }
    }
    return annual;
  })();
  return annualRequest;
}

async function refresh() {
  try {
    const response = await fetch(`${backend}/api/aqi`, { signal: AbortSignal.timeout(22000) });
    if (!response.ok) throw new Error('AQI request failed');
    readings = await response.json();
    loadFailed = false;
  } catch {
    loadFailed = true;
  }
  if (mode === 'live') {
    drawChart();
    update();
  }
  setTimeout(refresh, 120000);
}

function stopReplay() {
  clearInterval(replayTick);
  replay = undefined;
}

async function startReplay() {
  const attempt = session;
  const days = annual ?? await loadAnnual();
  if (attempt !== session || mode !== 'replay' || !active) return;
  if (!days) {
    stopRadio('Daily Delhi readings are unavailable. Press Listen to try again.');
    return;
  }
  stopReplay();
  replay = { days, index: 0, started: performance.now() };
  drawChart();
  replayTick = setInterval(() => {
    const index = Math.floor((performance.now() - replay.started) / replayDayMs);
    if (index >= days.length) {
      stopRadio('The replay has finished.');
    } else if (index !== replay.index) {
      replay.index = index;
      update();
    }
  }, 45);
  update();
}

async function createAudioGraph() {
  const Context = window.AudioContext ?? window.webkitAudioContext;
  if (!Context) throw new Error('Web Audio unavailable');
  const context = new Context();
  try {
    await Promise.all([context.resume(), context.audioWorklet.addModule('./distortion.js?v=2')]);
    const lowpass = new BiquadFilterNode(context, { type: 'lowpass', Q: .6 });
    const highpass = new BiquadFilterNode(context, { type: 'highpass', Q: .6 });
    const dry = new GainNode(context, { gain: 1 });
    const wet = new GainNode(context, { gain: 0 });
    const receiver = new AudioWorkletNode(context, 'signal-breakup');
    const source = context.createMediaElementSource(radio);
    source.connect(dry).connect(receiver);
    source.connect(lowpass).connect(highpass).connect(wet).connect(receiver);
    receiver.connect(context.destination);
    return { context, lowpass, highpass, dry, wet, staticRatio: receiver.parameters.get('staticRatio') };
  } catch (error) {
    await context.close();
    throw error;
  }
}

function loadHls() {
  library ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = hlsLibrary;
    script.integrity = hlsIntegrity;
    script.crossOrigin = 'anonymous';
    script.onload = () => resolve(window.Hls);
    script.onerror = () => {
      library = undefined;
      script.remove();
      reject(new Error('Radio player unavailable'));
    };
    document.head.append(script);
  });
  return library;
}

function stopRadio(message = '') {
  session++;
  active = false;
  hls?.destroy();
  hls = undefined;
  radio.pause();
  radio.removeAttribute('src');
  radio.load();
  listen.textContent = 'Listen';
  listen.setAttribute('aria-pressed', 'false');
  byId('audio-status').textContent = message;
  stopReplay();
  update();
}

async function startRadio() {
  const attempt = ++session;
  if (mode === 'replay') loadAnnual();
  active = true;
  listen.textContent = 'Cancel';
  byId('audio-status').textContent = 'Tuning to Akashvani…';
  try {
    openingGraph ??= createAudioGraph().catch((error) => {
      openingGraph = undefined;
      throw error;
    });
    graph = await openingGraph;
    if (attempt !== session) return;
    await graph.context.resume();
    if (attempt !== session) return;
    update();
    const stream = `${backend}/radio/air00164kbps.m3u8`;
    if (radio.canPlayType('application/vnd.apple.mpegurl')) {
      radio.src = stream;
    } else {
      const Hls = await loadHls();
      if (attempt !== session) return;
      if (!Hls?.isSupported()) throw new Error('HLS unavailable');
      hls = new Hls({ lowLatencyMode: false, maxLiveSyncPlaybackRate: 1.05 });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal && attempt === session) stopRadio('Akashvani is unavailable. Press Listen to reconnect.');
      });
      hls.loadSource(stream);
      hls.attachMedia(radio);
    }
    const deadline = setTimeout(() => {
      if (attempt === session && listen.textContent === 'Cancel') stopRadio('Akashvani is taking too long to connect. Press Listen to retry.');
    }, 24000);
    try { await radio.play(); }
    finally { clearTimeout(deadline); }
    if (attempt !== session) return;
    listen.textContent = 'Pause';
    listen.setAttribute('aria-pressed', 'true');
    byId('audio-status').textContent = '';
    if (mode === 'replay') startReplay();
  } catch (error) {
    if (attempt === session) {
      console.warn(error);
      stopRadio('Akashvani could not start in this browser. Press Listen to try again.');
    }
  }
}

listen.addEventListener('click', () => active ? stopRadio() : startRadio());
for (const input of document.querySelectorAll('[name="mode"]')) {
  input.addEventListener('change', () => {
    mode = input.value;
    if (mode === 'live') stopReplay();
    else if (listen.getAttribute('aria-pressed') === 'true') startReplay();
    else loadAnnual();
    drawChart();
    update();
  });
}
byId('flip').addEventListener('click', () => {
  const showNotes = byId('notes').hidden;
  byId('cover').hidden = showNotes;
  byId('notes').hidden = !showNotes;
  byId('flip').setAttribute('aria-expanded', String(showNotes));
  byId('flip').textContent = showNotes ? 'Show cover' : 'Flip sleeve';
  byId(showNotes ? 'notes-title' : 'title').focus();
});
radio.addEventListener('error', () => {
  if (active) stopRadio('The Akashvani stream stopped. Press Listen to reconnect.');
});
drawChart();
if (mode === 'replay') loadAnnual();
refresh();
