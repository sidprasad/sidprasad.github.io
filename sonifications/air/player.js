const personalSite = ['www.siddharthaprasad.com', 'siddharthaprasad.com'].includes(location.hostname);
const backend = personalSite ? 'https://air-delhi-radio.outerblackbird16.chatgpt.site' : location.origin;
const hlsLibrary = 'https://cdn.jsdelivr.net/npm/hls.js@1.6.15/dist/hls.min.js';
const hlsIntegrity = 'sha384-iZBI1/lW9u8FcBjxuQ8nPTsU7TXhZNtzkV8H3gQHSTgz+VYQoKWqGlBHqhO84alJ';
const byId = (id) => document.getElementById(id);
const radio = byId('radio');
const listen = byId('listen');
const original = byId('original');
const xAt = (i) => 38 + i * 466 / 23;
const yAt = (value) => 232 - Math.min(value, 500) * 220 / 500;
const shortTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit',
});
const fullTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});

let readings;
let loadFailed = false;
let mode = 'live';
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
  const amount = original.checked || aqi === null ? 0 : Math.max(0, Math.min(1, (aqi - 50) / 400));
  const { context, lowpass, highpass, dry, wet, breakup } = graph;
  const now = context.currentTime;
  lowpass.frequency.setTargetAtTime(7600 * (820 / 7600) ** amount, now, .12);
  highpass.frequency.setTargetAtTime(65 + 300 * amount ** 1.6, now, .12);
  const blend = Math.min(1, amount * 1.65);
  dry.gain.setTargetAtTime(1 - blend, now, .10);
  wet.gain.setTargetAtTime(blend, now, .10);
  breakup.port.postMessage(amount);
}

function drawChart(hours) {
  const path = hours.map(({ aqi }, index) => {
    if (aqi === null) return '';
    const x = xAt(index);
    const y = yAt(aqi);
    const connected = index > 0 && hours[index - 1].aqi !== null;
    return connected ? `L${x},${y}` : `M${x},${y}h.01`;
  }).join(' ');
  byId('trace').setAttribute('d', path);
  for (const [id, index] of [['chart-start', 0], ['chart-middle', 12], ['chart-end', 23]]) {
    byId(id).textContent = shortTime.format(hours[index].time);
  }
  const values = hours.map((hour) => hour.aqi).filter((aqi) => aqi !== null);
  byId('chart-description').textContent = values.length
    ? `Hourly Sirifort AQI from ${Math.min(...values)} to ${Math.max(...values)}. ${values.length} of 24 hours available.`
    : 'No hourly readings available.';
}

function update() {
  const timeline = replay?.hours ?? readings?.hours;
  const index = replay?.index ?? 23;
  const historical = timeline?.[index];
  const latest = readings?.latest;
  const fresh = latest && !loadFailed && Date.now() - latest.time <= staleAfter;
  const selected = mode === 'replay' ? historical : latest;
  const value = selected?.aqi ?? null;
  const aqi = mode === 'replay' || fresh ? value : null;
  const time = selected?.time;
  byId('reading').textContent = value === null ? 'AQI unavailable' : `${value} AQI`;
  byId('aqi-status').textContent = time
    ? `${fullTime.format(time)} IST${mode === 'live' && !fresh ? ' · live data delayed' : value === null ? ' · no reading' : ''}`
    : loadFailed ? 'AQI feed unavailable' : 'Waiting for a reading…';
  const cursor = byId('cursor');
  const point = byId('point');
  cursor.toggleAttribute('hidden', !replay);
  cursor.setAttribute('d', `M${xAt(index)},12V232`);
  point.toggleAttribute('hidden', !historical || historical.aqi === null);
  if (historical?.aqi != null) {
    point.setAttribute('cx', xAt(index));
    point.setAttribute('cy', yAt(historical.aqi));
  }
  setSound(aqi);
}

async function refresh() {
  try {
    const response = await fetch(`${backend}/api/aqi`, { signal: AbortSignal.timeout(22000) });
    if (!response.ok) throw new Error('AQI request failed');
    readings = await response.json();
    loadFailed = false;
    if (!replay) drawChart(readings.hours);
  } catch {
    loadFailed = true;
  }
  update();
  setTimeout(refresh, 120000);
}

function stopReplay() {
  clearInterval(replayTick);
  replay = undefined;
  if (readings) drawChart(readings.hours);
}

function startReplay() {
  stopReplay();
  if (!readings?.hours.some(({ aqi }) => aqi !== null)) return;
  replay = { hours: readings.hours, index: 0, started: performance.now() };
  drawChart(replay.hours);
  replayTick = setInterval(() => {
    const index = Math.floor((performance.now() - replay.started) / 1000);
    if (index >= 24) {
      stopReplay();
      stopRadio('Replay finished.');
    } else if (index !== replay.index) {
      replay.index = index;
      update();
    }
  }, 80);
  update();
}

async function createAudioGraph() {
  const Context = window.AudioContext ?? window.webkitAudioContext;
  if (!Context) throw new Error('Web Audio unavailable');
  const context = new Context();
  try {
    await Promise.all([context.resume(), context.audioWorklet.addModule('./distortion.js')]);
    const lowpass = new BiquadFilterNode(context, { type: 'lowpass', Q: .6 });
    const highpass = new BiquadFilterNode(context, { type: 'highpass', Q: .6 });
    const dry = new GainNode(context, { gain: 1 });
    const wet = new GainNode(context, { gain: 0 });
    const breakup = new AudioWorkletNode(context, 'signal-breakup');
    const source = context.createMediaElementSource(radio);
    source.connect(dry).connect(context.destination);
    source.connect(lowpass).connect(highpass).connect(breakup).connect(wet).connect(context.destination);
    return { context, lowpass, highpass, dry, wet, breakup };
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
  if (mode === 'replay') update();
}

async function startRadio() {
  if (mode === 'replay' && !readings?.hours.some(({ aqi }) => aqi !== null)) {
    byId('audio-status').textContent = 'No hourly AQI readings are available for replay.';
    return;
  }
  const attempt = ++session;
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
        if (data.fatal && attempt === session) stopRadio('Akashvani is unavailable. Try again.');
      });
      hls.loadSource(stream);
      hls.attachMedia(radio);
    }
    const deadline = setTimeout(() => {
      if (attempt === session && listen.textContent === 'Cancel') stopRadio('Akashvani is taking too long to connect. Try again.');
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
      stopRadio('Could not play Akashvani in this browser. Try again.');
    }
  }
}

listen.addEventListener('click', () => active ? stopRadio() : startRadio());
original.addEventListener('change', update);
for (const input of document.querySelectorAll('[name="mode"]')) {
  input.addEventListener('change', () => {
    mode = input.value;
    if (mode === 'replay' && listen.getAttribute('aria-pressed') === 'true') startReplay();
    if (mode === 'live') stopReplay();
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
  if (active) stopRadio('Akashvani stopped. Try again.');
});
refresh();
