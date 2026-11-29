import { followMBTA, FRESH_MS } from './feed.js?v=5';
import { LINES, Band, family, noteName, routeName } from './music.js?v=5';
import { PATCHES } from './arrangement.js?v=5';
import { mountControls } from './arranger-controls.js?v=5';
import { RailMap } from './map.js?v=5';

const $ = selector => document.querySelector(selector);
const band = new Band();
const bostonTime = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});
const bostonDate = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric',
});
const shortTime = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});
const duration = sec => Math.floor(sec / 60) + ':' + String(Math.floor(sec % 60)).padStart(2, '0');
const pendingCues = new Set();
let source = 'live', playing = false, starting = false, transportToken = 0;
let auditionToken = 0;
let state = 'connecting', vehicles = [], stopFeed, needsPickup = false;
let map, recording, mapError = false, recordError = false, audioMessage = '';
let tapeSpeed = 1, replayPosition = 0, replayIndex = 0, replayOrigin = 0, replayTimer;

async function getData(file) {
  const response = await fetch(new URL(file, import.meta.url));
  if (!response.ok) throw new Error('Could not load ' + file);
  return response.json();
}

getData('./network.json').then(network => {
  const picker = $('#map-station');
  map = new RailMap($('#map'), network, id => { picker.value = id; });
  for (const station of [...network.stations].sort((a, b) => a.name.localeCompare(b.name))) {
    picker.add(new Option(station.name + ' (' + station.lines.join(' / ') + ')', station.id));
  }
  picker.onchange = () => {
    map.select(picker.value);
    $('#map-menu').open = false;
    $('#map').focus({ preventScroll: true });
  };
  map.setVisible(!$('#front-cover').hidden);
  if (source === 'replay' && recording) map.setReplay(recording, replayClock);
  else map.setVehicles(vehicles);
  document.fonts.ready.then(() => map.paintBase());
}).catch(() => {
  mapError = true;
  $('#map-station').replaceChildren(new Option('Map unavailable', ''));
  for (const button of document.querySelectorAll('.map-tools button')) button.disabled = true;
  renderStatus();
});

const recordingReady = getData('./replay.json').then(data => {
  recording = data;
  const at = new Date(recording.recordedAt);
  $('#record-notes').textContent = 'Recorded on ' + bostonDate.format(at) + ' at ' + shortTime.format(at)
    + '. This take loops ' + recording.events.length + ' observed stops in ' + duration(recording.duration)
    + ' at 1× speed. At 3.5× it averages about 110 calls per minute. The original station times stay in the log.';
  if (source === 'replay') {
    map?.setReplay(recording, replayClock);
    renderStatus();
  }
}).catch(() => {
  recordError = true;
  if (source === 'replay') renderStatus();
});

function setText(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

function renderStatus() {
  const replay = source === 'replay';
  $('#tape-control').hidden = !replay;
  const feedIssue = {
    quiet: 'No trains are reporting right now.',
    stale: 'The latest MBTA positions are delayed.',
    offline: 'The MBTA feed is unavailable. Retrying…',
  }[state];
  setText($('#log-zone'), replay ? 'Recorded Boston time' : 'Boston time');
  const message = audioMessage || (mapError && 'The rail map could not load.')
    || (replay ? recordError && 'The recording could not load.' : feedIssue) || '';
  setText($('#play-message'), message);
  $('#audio-fallback').hidden = !audioMessage;
  $('#play-status').hidden = !message;
  setText($('#play-label'), playing ? 'Pause' : starting ? 'Loading…' : 'Play');
  $('#play').classList.toggle('is-playing', playing);
  $('#play').disabled = starting || (replay && recordError);
  $('#hear-drums').disabled = playing || starting;
  const count = $('#train-count');
  count.hidden = replay || (state !== 'live' && state !== 'quiet');
  if (!count.hidden) setText(count, vehicles.length + (vehicles.length === 1 ? ' train reporting' : ' trains reporting'));
  if (replay) updateReplayCounter();
}

async function audition(part) {
  if (starting) return;
  const token = ++auditionToken;
  audioMessage = '';
  try {
    await band.start();
    if (token !== auditionToken) return;
    band.audition(part);
    if (part !== 'Drums') highlight(family(part));
  } catch {
    if (token !== auditionToken) return;
    if (!playing) band.stop();
    audioMessage = 'Audio could not start on this device.';
  }
  renderStatus();
}

function cue(event, pickup = false) {
  const stop = map?.stations.get(event.stationId);
  const name = stop?.name ?? event.stationName ?? event.stationId;
  if (band.enabled.has(event.line)) highlight(event.line);
  map?.markStop(event);
  const item = document.createElement('li');
  item.style.setProperty('--line', LINES[event.line].ink);
  const station = document.createElement('span');
  station.className = 'log-station';
  if (stop) {
    const button = document.createElement('button');
    button.className = 'log-link';
    button.textContent = name;
    button.title = 'Find ' + name + ' on the map';
    button.onclick = () => { showBack(false); map.select(stop.id); };
    station.append(button);
  } else {
    station.textContent = name;
  }
  const route = document.createElement('span');
  route.className = 'log-route';
  const label = routeName(event.route) + (pickup ? ' at platform' : '');
  route.textContent = label;
  if (playing) {
    const played = [];
    const part = event.route === 'Mattapan' ? 'Red' : event.route;
    band.call(event.route, event.stationId ?? name, (chord, notes) => {
      const patch = PATCHES[part][band.active.patches[part]];
      if (played.at(-1)?.chord !== chord) played.push({ chord, notes: [] });
      played.at(-1).notes.push(notes.map(noteName).join('/'));
      const phrase = played.map(group => group.notes.join(' ') + ' over ' + group.chord);
      route.textContent = [label, patch, ...phrase].join(', ');
      item.title = name + ', ' + route.textContent;
    });
  }
  station.append(route);
  const time = document.createElement('time');
  time.className = 'stamp';
  time.dateTime = new Date(event.time).toISOString();
  time.textContent = bostonTime.format(event.time);
  item.append(station, time);
  $('#log').prepend(item);
  if ($('#log').children.length > 4) $('#log').lastElementChild.remove();
  $('#log-empty').hidden = true;
}

function clearPending() {
  for (const timer of pendingCues) clearTimeout(timer);
  pendingCues.clear();
}

function pickup() {
  if (!playing || !needsPickup) return;
  const train = vehicles.filter(v => v.status === 'STOPPED_AT' && v.stationId &&
    Date.now() - v.time <= FRESH_MS && band.enabled.has(v.line)).sort((a, b) => b.time - a.time)[0];
  if (train) { needsPickup = false; cue(train, true); }
}

function connect() {
  if (stopFeed || source !== 'live') return;
  state = 'connecting';
  renderStatus();
  stopFeed = followMBTA(snapshot => {
    state = snapshot.state;
    vehicles = snapshot.vehicles;
    map?.setVehicles(vehicles);
    const events = snapshot.arrivals;
    if (events.length) needsPickup = false;
    else pickup();
    // Preserve feed order, spreading a poll's simultaneous delivery over a few beats.
    const groups = new Map();
    for (const event of events) {
      if (!groups.has(event.time)) groups.set(event.time, []);
      groups.get(event.time).push(event);
    }
    for (const [time, group] of groups) {
      const span = events.at(-1).time - events[0].time;
      const delay = (time - events[0].time) * Math.min(1, 7000 / Math.max(1, span));
      const timer = setTimeout(() => {
        pendingCues.delete(timer);
        for (const event of group) cue(event);
      }, delay);
      pendingCues.add(timer);
    }
    renderStatus();
  }, () => {
    clearPending();
    state = 'offline';
    vehicles = [];
    map?.setVehicles([]);
    renderStatus();
  });
}

function disconnect() {
  stopFeed?.();
  stopFeed = null;
  clearPending();
  vehicles = [];
  map?.clear();
}

function position() {
  if (!playing || !recording || source !== 'replay') return replayPosition;
  return ((performance.now() - replayOrigin) * tapeSpeed / 1000) % recording.duration;
}

function replayClock() {
  return { seconds: position(), running: playing && source === 'replay' };
}

function updateReplayCounter() {
  setText($('#tape-counter'), recording ? duration(position()) + ' / ' + duration(recording.duration) : '');
}

function runReplay() {
  if (!playing || source !== 'replay') return;
  const now = performance.now();
  const elapsed = (now - replayOrigin) * tapeSpeed / 1000;
  const sec = elapsed % recording.duration;
  if (elapsed >= recording.duration) {
    replayOrigin = now - sec * 1000 / tapeSpeed;
    replayIndex = 0;
  }
  while (replayIndex < recording.events.length && recording.events[replayIndex].at <= sec + 0.012) {
    const e = recording.events[replayIndex++];
    // A throttled background tab must not dump a backlog of missed notes at once.
    if (sec - e.at > 2 * tapeSpeed) continue;
    cue({ stationId: e.station, route: e.route, line: family(e.route),
          time: Date.parse(recording.recordedAt) + e.at * 1000 });
  }
  updateReplayCounter();
  const next = recording.events[replayIndex]?.at ?? recording.duration;
  replayTimer = setTimeout(runReplay, Math.max(12, (next - sec) * 1000 / tapeSpeed));
}

async function startPlayback() {
  auditionToken++;
  const token = ++transportToken;
  starting = true;
  audioMessage = '';
  renderStatus();
  try {
    await band.start();
    if (source === 'replay') await recordingReady;
    if (token !== transportToken) return;
    if (source === 'replay' && !recording) throw new Error('Recording unavailable');
    if (band.context.state !== 'running') throw new Error('Playback interrupted');
    playing = true;
    band.begin();
    if (source === 'live') {
      needsPickup = true;
      connect();
      pickup();
    } else {
      replayOrigin = performance.now() - replayPosition * 1000 / tapeSpeed;
      runReplay();
      map?.draw();
    }
  } catch {
    if (token === transportToken) {
      playing = false;
      band.stop();
      audioMessage = recordError && source === 'replay'
        ? 'The recorded set could not load.' : 'Audio could not start on this device.';
    }
  } finally {
    if (token === transportToken) { starting = false; renderStatus(); }
  }
}

function pause() {
  auditionToken++;
  transportToken++;
  if (source === 'replay') replayPosition = position();
  playing = false;
  starting = false;
  needsPickup = false;
  clearTimeout(replayTimer);
  band.stop();
  map?.draw();
  renderStatus();
}

band.onInterruption = () => {
  if (!playing) return;
  audioMessage = 'Playback was interrupted. Tap Play to resume.';
  pause();
};

function switchSource(next) {
  if (source === next) return;
  const wasPlaying = playing || starting;
  pause();
  disconnect();
  source = next;
  audioMessage = '';
  replayPosition = 0;
  replayIndex = 0;
  $('#log').replaceChildren();
  $('#log-empty').hidden = false;
  if (source === 'live') connect();
  else if (recording) map?.setReplay(recording, replayClock);
  if (wasPlaying) startPlayback();
  else renderStatus();
}

const highlight = mountControls(band, audition);
$('#tape-speed').onchange = e => {
  if (playing && source === 'replay') {
    clearTimeout(replayTimer);
    runReplay();
    clearTimeout(replayTimer);
    replayPosition = position();
  }
  tapeSpeed = Number(e.target.value);
  if (playing && source === 'replay') {
    replayOrigin = performance.now() - replayPosition * 1000 / tapeSpeed;
    runReplay();
  }
};
$('#play').onclick = () => { if (playing) pause(); else startPlayback(); };
$('#volume').oninput = e => {
  const level = Number(e.target.value);
  band.setVolume(level / 100);
  e.target.setAttribute('aria-valuetext', level + ' percent');
};
for (const input of document.querySelectorAll('[name=source]')) {
  input.onchange = () => { if (input.checked) switchSource(input.value); };
}
function showBack(back) {
  $('#front-cover').hidden = back;
  $('#back-cover').hidden = !back;
  $('#map-menu').open = false;
  $('#map-menu').hidden = back;
  $('#flip').setAttribute('aria-expanded', String(back));
  setText($('#flip'), back ? 'Front cover' : 'Flip sleeve');
  map?.setVisible(!back);
  (back ? $('#back-title') : $('#title')).focus({ preventScroll: true });
}

$('#flip').onclick = () => showBack($('#back-cover').hidden);
const tabs = [...document.querySelectorAll('[role=tab]')];
function selectTab(selected) {
  for (const tab of tabs) {
    const active = tab === selected;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !active;
  }
}
tabs.forEach((tab, i) => {
  tab.onclick = () => selectTab(tab);
  tab.onkeydown = e => {
    const next = { ArrowLeft: (i + tabs.length - 1) % tabs.length, ArrowRight: (i + 1) % tabs.length,
      Home: 0, End: tabs.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    selectTab(tabs[next]);
    tabs[next].focus();
  };
});
const menu = $('#map-menu');
document.addEventListener('click', e => {
  if (menu.open && !menu.contains(e.target)) menu.open = false;
});
menu.addEventListener('keydown', e => {
  if (e.key === 'Escape' && menu.open) {
    menu.open = false;
    menu.querySelector('summary').focus();
  }
});

setInterval(() => { if (source === 'replay' && playing && !document.hidden) updateReplayCounter(); }, 1000);
document.addEventListener('visibilitychange', () => {
  map?.draw();
  if (source !== 'live') return;
  if (!document.hidden) connect();
  else if (!playing && !starting) { disconnect(); state = 'standby'; renderStatus(); }
});
window.addEventListener('pagehide', () => { pause(); disconnect(); });
window.addEventListener('pageshow', () => { if (source === 'live') connect(); });
connect();
