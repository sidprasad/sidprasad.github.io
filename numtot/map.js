import { LINES } from './music.js?v=4';
import { longitudeScale, pointAlong, RailPaths } from './rail-motion.js?v=4';

const coverCenter = [-71.092, 42.371];
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const labels = [
  'place-pktrm', 'place-north', 'place-harsq', 'place-aport', 'place-kencl',
  'place-alfcl', 'place-forhl', 'place-jfk', 'place-wondl', 'place-ogmnl',
  'place-brntn', 'place-asmnl', 'place-mdftf', 'place-river', 'place-lake',
  'place-matt', 'place-clmnl', 'place-qnctr', 'place-state', 'place-bbsta',
];
const places = [
  ['CAMBRIDGE', -71.106, 42.384], ['SOMERVILLE', -71.088, 42.404],
  ['BROOKLINE', -71.136, 42.323], ['DORCHESTER', -71.061, 42.296],
  ['EAST BOSTON', -71.019, 42.389], ['NEWTON', -71.204, 42.351],
  ['BOSTON HARBOR', -71.006, 42.343], ['QUINCY', -71.012, 42.258],
];

export class RailMap {
  constructor(canvas, network, onSelect) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.background = document.createElement('canvas');
    this.lettering = document.createElement('canvas');
    this.network = network;
    this.stations = new Map(network.stations.map(stop => [stop.id, stop]));
    this.paths = new RailPaths(network.tracks);
    this.center = [...coverCenter];
    this.zoom = 1;
    this.vehicles = new Map();
    this.recentStops = [];
    this.selected = null;
    this.onSelect = onSelect;
    this.visible = true;
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
    this.bindControls();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  resize() {
    const { width, height } = this.canvas.getBoundingClientRect();
    if (!width || !height) return;
    this.width = width;
    this.height = height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    for (const layer of [this.canvas, this.background, this.lettering]) {
      layer.width = Math.round(width * this.dpr);
      layer.height = Math.round(height * this.dpr);
    }
    this.baseScale = Math.min(width, height) / .164;
    this.paintBase();
  }

  project([lon, lat]) {
    const scale = this.baseScale * this.zoom;
    return [this.width / 2 + (lon - this.center[0]) * longitudeScale * scale,
            this.height / 2 - (lat - this.center[1]) * scale];
  }

  trace(ctx, points) {
    for (let i = 0; i < points.length; i++) {
      const [x, y] = this.project(points[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  }

  paintBase() {
    if (!this.visible || !this.width) return;
    const ctx = this.background.getContext('2d');
    const w = this.width, h = this.height;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#f5e8c9';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#83beb0';
    for (const polygon of this.network.water) {
      ctx.beginPath();
      for (const ring of polygon) { this.trace(ctx, ring); ctx.closePath(); }
      ctx.fill('evenodd');
    }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const railWidth = clamp(w * .0083 * Math.sqrt(this.zoom), 2.75, 8);
    for (const track of this.network.tracks) {
      ctx.beginPath();
      this.trace(ctx, track.path);
      ctx.strokeStyle = LINES[track.line].ink;
      ctx.lineWidth = railWidth;
      ctx.stroke();
    }
    for (const station of this.stations.values()) {
      const [x, y] = this.project(station.point);
      if (x < -5 || x > w + 5 || y < -5 || y > h + 5) continue;
      const transfer = station.lines.length > 1;
      ctx.beginPath();
      ctx.arc(x, y, transfer ? railWidth * .99 : railWidth * .62, 0, 2 * Math.PI);
      ctx.fillStyle = '#f5e8c9';
      ctx.fill();
      ctx.strokeStyle = transfer ? '#193b36' : LINES[station.lines[0]].ink;
      ctx.lineWidth = transfer ? 1.8 : 1.3;
      ctx.stroke();
    }
    this.paintLabels();
    document.querySelector('#zoom-in').disabled = this.zoom >= 6;
    document.querySelector('#zoom-out').disabled = this.zoom <= 0.35;
    this.draw();
  }

  paintLabels() {
    const ctx = this.lettering.getContext('2d');
    const w = this.width, h = this.height;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const title = document.querySelector('#title').getBoundingClientRect();
    const cover = this.canvas.getBoundingClientRect();
    this.titleArea = { x: title.left - cover.left - 4, y: title.top - cover.top - 4, width: title.width + 8, height: title.height + 8 };
    const drawn = [this.titleArea];
    function place(x, y, width, height) {
      if (x < 3 || x + width > w - 3 || y < 3 || y + height > h - 3) return false;
      if (drawn.some(r => x < r.x + r.width + 2 && x + width + 2 > r.x &&
        y < r.y + r.height + 2 && y + height + 2 > r.y)) return false;
      drawn.push({ x, y, width, height });
      return true;
    }
    const size = clamp(Math.round(w * .021), 10, 14);
    ctx.font = '650 ' + size + 'px "DM Sans", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    const named = this.zoom > 2.6 ? [...new Set([...labels, ...this.stations.keys()])] : labels;
    for (const id of named) {
      const stop = this.stations.get(id);
      if (!stop) continue;
      const [x, y] = this.project(stop.point);
      if (x < 2 || x > w - 2 || y < 2 || y > h - 2) continue;
      const name = stop.name.replace('JFK/UMass', 'JFK / UMass');
      const width = ctx.measureText(name).width + 3;
      for (const [left, top] of [[x + 8, y - size - 5], [x + 8, y + 4], [x - width - 7, y - size - 5]]) {
        if (!place(left, top, width, size + 3)) continue;
        ctx.strokeStyle = '#f5e8c9'; ctx.lineWidth = 3;
        ctx.strokeText(name, left, top + size);
        ctx.fillStyle = '#1a392f';
        ctx.fillText(name, left, top + size);
        break;
      }
    }
    ctx.font = '600 ' + clamp(Math.round(w * .017), 8, 11) + 'px "DM Sans", Arial, sans-serif';
    ctx.letterSpacing = '.8px';
    for (const [name, lon, lat] of places) {
      const [x, y] = this.project([lon, lat]);
      const width = ctx.measureText(name).width;
      if (!place(x - width / 2, y - 10, width, 12)) continue;
      ctx.fillStyle = '#395c4d';
      ctx.fillText(name, x - width / 2, y);
    }
    ctx.letterSpacing = '0px';
  }

  setVehicles(vehicles) {
    const now = performance.now();
    const next = new Map();
    for (const train of vehicles) {
      if (!train.point) continue;
      const old = this.vehicles.get(train.id);
      const sameTrip = old && old.route === train.route && old.tripId === train.tripId;
      if (sameTrip && old.time >= train.time) {
        next.set(train.id, old);
        continue;
      }
      const fix = this.paths.span(train.route, train.point);
      const pose = fix ? pointAlong(fix.track, fix.to) : { point: train.point, angle: 0 };
      const marker = { ...train, pose };
      const gap = sameTrip ? train.time - old.time : 0;
      if (fix && gap > 0 && gap <= 60_000) {
        const path = this.paths.span(train.route, this.livePose(old, now).point, train.point);
        if (path) {
          const meters = Math.abs(path.to - path.from) * 111_195;
          if (meters > 3 && meters <= gap / 1000 * 35 + 100) {
            const duration = Math.min(gap, train.status === 'STOPPED_AT' ? 700 : 10_000);
            marker.motion = { path, start: now, end: now + duration };
          }
        }
      }
      next.set(train.id, marker);
    }
    this.vehicles = next;
    this.draw();
  }

  livePose(marker, now) {
    const m = marker.motion;
    if (!m || now >= m.end || this.reduced.matches) return marker.pose;
    const u = (now - m.start) / (m.end - m.start);
    return pointAlong(m.path.track, m.path.from + (m.path.to - m.path.from) * u);
  }

  setReplay(recording, clock) {
    if (this.recording !== recording) {
      this.recording = recording;
      this.legs = [];
      for (const leg of recording.journeys ?? []) {
        const origin = this.stations.get(leg.origin), destination = this.stations.get(leg.destination);
        if (!origin || !destination || leg.arrival <= leg.departure) continue;
        const path = this.paths.span(leg.route, origin.point, destination.point);
        if (path) this.legs.push({ ...leg, path });
      }
    }
    this.replayClock = clock;
    this.vehicles.clear();
    this.draw();
  }

  setVisible(visible) {
    this.visible = visible;
    if (visible) this.resize();
    else clearTimeout(this.refreshTimer);
  }

  markStop(event) {
    const point = this.stations.get(event.stationId)?.point ?? event.point;
    if (!point) return;
    this.recentStops.push({ point, line: event.line, until: performance.now() + 1800 });
    this.draw();
  }

  clear() {
    this.vehicles.clear();
    this.replayClock = null;
    this.recentStops = [];
    this.draw();
  }

  draw() {
    clearTimeout(this.refreshTimer);
    if (!this.visible || !this.width || document.hidden) return;
    const ctx = this.ctx;
    const now = performance.now();
    let moving = false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.background, 0, 0);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    for (const train of this.vehicles.values()) {
      this.drawTrain(this.livePose(train, now));
      if (train.motion?.end > now) moving = true;
    }
    if (this.replayClock) {
      const { seconds, running } = this.replayClock();
      for (const leg of this.legs) {
        if (seconds < leg.departure || seconds >= leg.arrival) continue;
        const u = this.reduced.matches ? 0 : (seconds - leg.departure) / (leg.arrival - leg.departure);
        this.drawTrain(pointAlong(leg.path.track, leg.path.from + u * (leg.path.to - leg.path.from)));
      }
      moving = running;
    }
    ctx.drawImage(this.lettering, 0, 0, this.width, this.height);
    this.recentStops = this.recentStops.filter(stop => stop.until > now);
    for (const stop of this.recentStops) {
      const [x, y] = this.project(stop.point);
      ctx.strokeStyle = '#fff9e8';
      ctx.lineWidth = 4;
      ctx.strokeRect(x - 6, y - 6, 12, 12);
      ctx.strokeStyle = LINES[stop.line].ink;
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 6, y - 6, 12, 12);
    }
    if (this.selected) {
      const [x, y] = this.project(this.selected.point);
      ctx.strokeStyle = '#143e39'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.stroke();
      ctx.font = 'bold 13px "DM Sans", Arial, sans-serif';
      const width = ctx.measureText(this.selected.name).width + 12;
      const left = clamp(x - width / 2, 2, this.width - width - 2);
      const top = clamp(y - 34, 2, this.height - 25);
      if (x >= 0 && x <= this.width && y >= 0 && y <= this.height) {
        ctx.fillStyle = '#f5f2e9'; ctx.fillRect(left, top, width, 21);
        ctx.fillStyle = '#172921'; ctx.fillText(this.selected.name, left + 6, top + 15);
      }
    }
    if (moving && !this.reduced.matches) this.refreshTimer = setTimeout(() => this.draw(), 1000 / 30);
    else if (this.recentStops.length) this.refreshTimer = setTimeout(() => this.draw(), this.recentStops[0].until - now + 1);
  }

  drawTrain({ point, angle }) {
    const [x, y] = this.project(point);
    const size = clamp(this.width * .009, 3.8, 6.6);
    if (x < -size || x > this.width + size || y < -size || y > this.height + size) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = '#fff2cf';
    ctx.fillRect(-size - 1, -size * .47 - 1, size * 2 + 2, size * .94 + 2);
    ctx.fillStyle = '#17372e';
    ctx.fillRect(-size, -size * .47, size * 2, size * .94);
    ctx.restore();
  }

  select(id, reveal = true) {
    this.selected = this.stations.get(id) ?? null;
    if (this.selected && reveal) {
      const [x, y] = this.project(this.selected.point);
      const t = this.titleArea;
      const underTitle = t && x >= t.x && x <= t.x + t.width && y >= t.y && y <= t.y + t.height + 30;
      if (underTitle || x < 30 || x > this.width - 30 || y < 38 || y > this.height - 30) {
        this.center = [...this.selected.point];
        this.paintBase();
      }
    }
    this.onSelect(this.selected?.id ?? '');
    this.draw();
  }

  pan(dx, dy) {
    const scale = this.baseScale * this.zoom;
    this.center[0] = clamp(this.center[0] - dx / (scale * longitudeScale), -71.3, -70.93);
    this.center[1] = clamp(this.center[1] + dy / scale, 42.17, 42.48);
    this.paintBase();
  }

  changeZoom(factor) {
    this.zoom = clamp(this.zoom * factor, 0.35, 6);
    this.paintBase();
  }

  fit() {
    const points = this.network.stations.map(s => s.point);
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    const west = Math.min(...xs), east = Math.max(...xs);
    const south = Math.min(...ys), north = Math.max(...ys);
    this.center = [(west + east) / 2, (south + north) / 2];
    this.zoom = clamp(Math.min((this.width - 45) / ((east - west) * longitudeScale),
                               (this.height - 38) / (north - south)) / this.baseScale, .35, 6);
    this.paintBase();
  }

  bindControls() {
    document.querySelector('#zoom-in').onclick = () => this.changeZoom(1.5);
    document.querySelector('#zoom-out').onclick = () => this.changeZoom(1 / 1.5);
    document.querySelector('#fit').onclick = () => this.fit();
    const canvas = this.canvas;
    let drag;
    canvas.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      drag = { firstX: e.clientX, firstY: e.clientY, x: e.clientX, y: e.clientY, moved: false };
    });
    canvas.addEventListener('pointermove', e => {
      if (!drag || !e.isPrimary) return;
      if (Math.hypot(e.clientX - drag.firstX, e.clientY - drag.firstY) > 4) drag.moved = true;
      if (drag.moved) this.pan(e.clientX - drag.x, e.clientY - drag.y);
      drag.x = e.clientX;
      drag.y = e.clientY;
    });
    canvas.addEventListener('pointercancel', () => { drag = null; });
    canvas.addEventListener('pointerup', e => {
      if (!drag || !e.isPrimary) return;
      if (!drag.moved) {
        const box = canvas.getBoundingClientRect();
        let nearest = null, distance = 16;
        for (const station of this.stations.values()) {
          const [x, y] = this.project(station.point);
          const d = Math.hypot(x - e.clientX + box.left, y - e.clientY + box.top);
          if (d < distance) { nearest = station.id; distance = d; }
        }
        this.select(nearest, false);
      }
      drag = null;
    });
    canvas.addEventListener('keydown', e => {
      const keys = {
        '+': () => this.changeZoom(1.5), '=': () => this.changeZoom(1.5),
        '-': () => this.changeZoom(1 / 1.5), Home: () => this.fit(),
        ArrowLeft: () => this.pan(45, 0), ArrowRight: () => this.pan(-45, 0),
        ArrowUp: () => this.pan(0, 45), ArrowDown: () => this.pan(0, -45),
      };
      if (Object.hasOwn(keys, e.key)) { e.preventDefault(); keys[e.key](); }
    });
  }
}
