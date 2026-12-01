import { prepareRun } from "./route.js";
import { RunMap } from "./map.js";

const byId = id => document.getElementById(id);
const audio = byId("voice");
const listen = byId("listen");
const another = byId("another");
const seek = byId("seek");
const message = byId("message");
const elapsedLabel = byId("elapsed");
const rateLabel = byId("voice-rate");
const paceLabel = byId("pace");
const map = new RunMap(byId("route"));
const speakerNames = { slavoj: "Slavoj Žižek", werner: "Werner Herzog" };
const dateFormat = new Intl.DateTimeFormat("en", {
  day: "numeric", month: "long", year: "numeric", timeZone: "UTC"
});

let runs = [], remaining = [], speakers, clips;
let run, traceId, speaker, clipIndex;
let elapsed = 0, startedAt = null, clockTimer;
let listening = false, playRequest = 0, loadTimeout;
const failedClips = new Set();

function timeLabel(seconds) {
  const value = Math.floor(seconds);
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor(value / 60) % 60;
  const secs = String(value % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${secs}` : `${minutes}:${secs}`;
}

function runTime() {
  const advance = startedAt === null ? 0 : (performance.now() - startedAt) / 1000;
  return Math.min(run.duration, elapsed + advance);
}

function paint(time) {
  map.setTime(time);
  const second = Math.floor(time);
  const pace = run.secondsPerKm(time);
  let paceText = "— min/km";
  if (Number.isFinite(pace)) {
    paceText = Math.floor(pace / 60) + ":" + String(pace % 60).padStart(2, "0") + " min/km";
  } else if (pace === Infinity) {
    paceText = "Stopped";
  }
  if (paceLabel.textContent !== paceText) paceLabel.textContent = paceText;
  if (seek.valueAsNumber !== second || !seek.hasAttribute("aria-valuetext")) {
    seek.value = second;
  }
  const label = timeLabel(time);
  if (elapsedLabel.textContent !== label || !seek.hasAttribute("aria-valuetext")) {
    elapsedLabel.textContent = label;
    seek.setAttribute("aria-valuetext", label + " of " + timeLabel(run.duration));
  }
  const rate = run.voiceRate(time);
  if (Math.abs(audio.playbackRate - rate) > 0.001) audio.playbackRate = rate;
  const printedRate = speakerNames[speaker] + " at " + rate.toFixed(2) + "×";
  if (rateLabel.textContent !== printedRate) rateLabel.textContent = printedRate;
}

function updateButton() {
  if (listening) listen.textContent = startedAt === null ? "Cancel" : "Pause";
  else if (elapsed >= run.duration) listen.textContent = "Replay";
  else listen.textContent = elapsed > 0 ? "Resume" : "Listen";
}

function freeze() {
  elapsed = runTime();
  startedAt = null;
  clearInterval(clockTimer);
  paint(elapsed);
}

function stop() {
  listening = false;
  playRequest++;
  clearTimeout(loadTimeout);
  freeze();
  audio.pause();
  message.textContent = "";
  updateButton();
}

function tick() {
  if (runTime() >= run.duration) stop();
  else paint(runTime());
}

function jump(time) {
  elapsed = Math.max(0, Math.min(run.duration, time));
  if (startedAt !== null) startedAt = performance.now();
  if (elapsed === run.duration && listening) stop();
  else {
    paint(elapsed);
    updateButton();
  }
}

function chooseRun() {
  const wasListening = listening;
  if (run) stop();
  // Draw without replacement so "Another run" always changes the sleeve.
  if (!remaining.length) remaining = [...runs];
  const choices = remaining.filter(candidate => candidate.id !== traceId);
  const pool = choices.length ? choices : remaining;
  const selected = pool[Math.floor(Math.random() * pool.length)];
  remaining.splice(remaining.indexOf(selected), 1);
  traceId = selected.id;
  run = prepareRun(selected);
  map.setRun(run, traceId);
  speaker = Math.random() < 0.5 ? "slavoj" : "werner";
  clips = speakers[speaker];
  failedClips.clear();
  cue(Math.floor(Math.random() * clips.length));
  byId("narrator").textContent = speakerNames[speaker];
  const distance = (run.length / 1000).toFixed(1) + " km";
  const date = dateFormat.format(new Date(selected.date + "T00:00:00Z"));
  byId("distance").textContent = distance;
  byId("route-description").textContent = `Street map of a ${distance} run from ${date}. The orange line follows the runner.`;
  byId("run-source").href = "https://www.openstreetmap.org/trace/" + selected.id;
  byId("run-source").textContent = "View the trace from " + date;
  byId("duration").textContent = timeLabel(run.duration);
  seek.max = run.duration;
  seek.removeAttribute("aria-valuetext");
  jump(0);
  if (wasListening) {
    listening = true;
    playVoice();
  }
}

function cue(index) {
  clipIndex = index;
  const clip = clips[index];
  byId("clip-source").href = clip.source;
  audio.preload = clip.local ? "auto" : "metadata";
  audio.src = clip.local || clip.src;
  audio.preservesPitch = true;
  if ("webkitPreservesPitch" in audio) audio.webkitPreservesPitch = true;
}

function audioFailed() {
  if (!listening) return;
  playRequest++;
  clearTimeout(loadTimeout);
  freeze();
  failedClips.add(clipIndex);
  const local = clips.findIndex((clip, i) => clip.local && !failedClips.has(i));
  if (local < 0) {
    stop();
    message.textContent = "The voice couldn’t play. Try listening again.";
    return;
  }
  cue(local);
  playVoice();
}

function buffer() {
  freeze();
  updateButton();
  message.textContent = "Loading the voice…";
  clearTimeout(loadTimeout);
  loadTimeout = setTimeout(audioFailed, 8000);
}

function playVoice() {
  const request = ++playRequest;
  buffer();
  // The first play call stays inside the tap handler, including on mobile Safari.
  audio.play().catch(error => {
    if (!listening || request !== playRequest) return;
    if (error.name === "NotAllowedError") {
      stop();
      message.textContent = "Tap the playback button to start the voice.";
    } else {
      audioFailed();
    }
  });
}

audio.addEventListener("playing", () => {
  if (!listening) { audio.pause(); return; }
  clearTimeout(loadTimeout);
  if (startedAt === null) startedAt = performance.now();
  clearInterval(clockTimer);
  clockTimer = setInterval(tick, 180);
  message.textContent = "";
  updateButton();
});
audio.addEventListener("waiting", () => { if (listening) buffer(); });
audio.addEventListener("timeupdate", () => { if (startedAt !== null) tick(); });
audio.addEventListener("pause", () => {
  if (listening && startedAt !== null && audio.paused && !audio.ended) stop();
});
audio.addEventListener("ended", () => {
  if (!listening) return;
  freeze();
  if (elapsed >= run.duration) { stop(); return; }
  failedClips.clear();
  cue((clipIndex + 1) % clips.length);
  playVoice();
});
audio.addEventListener("error", () => { if (audio.error) audioFailed(); });

async function loadRecord() {
  listen.disabled = true;
  message.textContent = "";
  try {
    const [routes, speech] = await Promise.all(["runs.json", "speech.json"].map(async file => {
      const response = await fetch("./" + file);
      if (!response.ok) throw new Error(file);
      return response.json();
    }));
    if (!routes.runs.length || !speech.speakers.slavoj.length || !speech.speakers.werner.length) {
      throw new Error("Empty record");
    }
    runs = routes.runs;
    speakers = speech.speakers;
    chooseRun();
    another.disabled = runs.length < 2;
    seek.disabled = false;
  } catch {
    run = null;
    listen.textContent = "Retry";
    message.textContent = "The record couldn’t load.";
  }
  listen.disabled = false;
}

listen.addEventListener("click", () => {
  if (!run) { loadRecord(); return; }
  if (listening) { stop(); return; }
  if (elapsed >= run.duration) jump(0);
  failedClips.clear();
  if (audio.error) cue(clipIndex);
  listening = true;
  playVoice();
});
another.addEventListener("click", chooseRun);
seek.addEventListener("input", () => jump(seek.valueAsNumber));
byId("flip").addEventListener("click", event => {
  const notes = byId("notes");
  const show = notes.hidden;
  byId("cover").hidden = show;
  notes.hidden = !show;
  byId("map-menu").open = false;
  byId("map-menu").hidden = show;
  event.currentTarget.setAttribute("aria-expanded", String(show));
  event.currentTarget.textContent = show ? "Front cover" : "Flip sleeve";
  byId(show ? "notes-title" : "title").focus({ preventScroll: true });
});
loadRecord();
