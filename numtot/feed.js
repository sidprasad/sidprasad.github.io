import { family } from './music.js?v=4';

const endpoint = new URL('https://api-v3.mbta.com/vehicles');
endpoint.search = new URLSearchParams({
  'filter[route]': 'Red,Mattapan,Orange,Blue,Green-B,Green-C,Green-D,Green-E',
  include: 'stop',
  'fields[vehicle]': 'route,trip,stop,current_status,current_stop_sequence,updated_at,latitude,longitude,revenue_status',
  'fields[stop]': 'name,parent_station',
});
export const POLL_MS = 10_000;
export const FRESH_MS = 120_000;

export class Arrivals {
  constructor() {
    this.seen = new Map();
    this.lastGood = null;
  }

  read(payload, now) {
    if (!Array.isArray(payload?.data)) throw new Error('Invalid vehicle feed');
    const stops = new Map((payload.included ?? []).filter(x => x.type === 'stop').map(x => [x.id, x]));
    const vehicles = [];
    const arrivals = [];
    let oldReports = 0;
    // A first snapshot (including after a gap) describes occupancy, not new arrivals.
    const baseline = this.lastGood === null || now - this.lastGood > POLL_MS * 3;
    for (const [key, seenAt] of this.seen) {
      if (now - seenAt > 20 * 60_000) this.seen.delete(key);
    }
    for (const item of payload.data) {
      const attrs = item.attributes;
      const rel = item.relationships;
      const route = rel?.route?.data?.id;
      const line = family(route);
      if (!attrs || !line || attrs.revenue_status === 'NON_REVENUE') continue;
      const time = Date.parse(attrs.updated_at);
      if (!Number.isFinite(time) || now - time > FRESH_MS || time > now + 30_000) {
        oldReports++;
        continue;
      }
      const platform = rel.stop?.data?.id;
      const stop = stops.get(platform);
      const point = Number.isFinite(attrs.longitude) && Number.isFinite(attrs.latitude)
        ? [attrs.longitude, attrs.latitude] : null;
      const stationId = stop?.relationships?.parent_station?.data?.id ?? platform;
      const vehicle = {
        id: item.id, tripId: rel.trip?.data?.id, route, line, time, point, stationId,
        stationName: stop?.attributes?.name, status: attrs.current_status,
      };
      vehicles.push(vehicle);
      if (vehicle.status !== 'STOPPED_AT' || !stationId) continue;
      const visit = JSON.stringify([item.id, route, vehicle.tripId, stationId, attrs.current_stop_sequence]);
      if (!baseline && !this.seen.has(visit)) arrivals.push(vehicle);
      this.seen.set(visit, now);
    }
    const state = vehicles.length ? 'live' : oldReports ? 'stale' : 'quiet';
    this.lastGood = state === 'stale' ? null : now;
    arrivals.sort((a, b) => a.time - b.time);
    return { vehicles, arrivals, state };
  }
}

function retryDelay(response) {
  const after = response.headers.get('Retry-After');
  if (after !== null) {
    const seconds = Number(after);
    if (Number.isFinite(seconds)) return seconds * 1000;
    const date = Date.parse(after);
    if (Number.isFinite(date)) return date - Date.now();
  }
  const reset = Number(response.headers.get('x-ratelimit-reset'));
  return reset > 0 ? reset * 1000 - Date.now() : 0;
}

// Each subscription owns one active request and timer. Switching sources tears both down.
export function followMBTA(onSnapshot, onFailure) {
  const tracker = new Arrivals();
  let closed = false;
  let timer;
  let controller;
  let failures = 0;
  async function poll() {
    controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 9000);
    let delay = POLL_MS;
    try {
      const response = await fetch(endpoint, { signal: controller.signal, cache: 'no-store' });
      if (!response.ok) {
        if (response.status === 429 || response.status === 503) delay = Math.max(delay, retryDelay(response));
        throw new Error('MBTA returned ' + response.status);
      }
      const snapshot = tracker.read(await response.json(), Date.now());
      if (!closed) onSnapshot(snapshot);
      failures = 0;
    } catch {
      if (!closed) {
        failures++;
        delay = Math.max(delay, Math.min(120_000, POLL_MS * 2 ** (failures - 1)));
        tracker.lastGood = null;
        onFailure();
      }
    } finally {
      clearTimeout(deadline);
      if (!closed) timer = setTimeout(poll, delay);
    }
  }
  poll();
  return () => {
    closed = true;
    clearTimeout(timer);
    controller?.abort();
  };
}
