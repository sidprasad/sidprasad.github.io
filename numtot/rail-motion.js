// Distances use local latitude degrees with longitude scaled at Boston's latitude.
export const longitudeScale = Math.cos(42.35 * Math.PI / 180);
const maxOffset = .002; // About 220 m between a report and the available route geometry.

function locate(track, point) {
  let best;
  for (const part of track.parts) {
    const x = (point[0] - part.a[0]) * longitudeScale, y = point[1] - part.a[1];
    const u = Math.max(0, Math.min(1, (x * part.dx + y * part.dy) / (part.length ** 2)));
    const error = Math.hypot(x - u * part.dx, y - u * part.dy);
    if (!best || error < best.error) best = { error, distance: part.start + u * part.length };
  }
  return best;
}

export function pointAlong(track, distance) {
  const part = track.parts.find(p => p.start + p.length >= distance) ?? track.parts.at(-1);
  const u = Math.max(0, Math.min(1, (distance - part.start) / part.length));
  return { point: [part.a[0] + (part.b[0] - part.a[0]) * u, part.a[1] + part.dy * u], angle: part.angle };
}

export class RailPaths {
  constructor(shapes) {
    this.routes = new Map();
    for (const { route, line, path } of shapes) {
      let start = 0;
      const parts = [];
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i];
        const dx = (b[0] - a[0]) * longitudeScale, dy = b[1] - a[1], length = Math.hypot(dx, dy);
        if (!length) continue;
        parts.push({ a, b, dx, dy, start, length, angle: Math.atan2(-dy, dx) });
        start += length;
      }
      if (!parts.length) continue;
      if (!this.routes.has(route)) this.routes.set(route, []);
      this.routes.get(route).push({ line, parts });
    }
  }

  // Both ends must lie on the same branch, including on the branching Red Line.
  span(route, from, to = from) {
    let best;
    for (const track of this.routes.get(route) ?? []) {
      const a = locate(track, from), b = from === to ? a : locate(track, to);
      if (a.error > maxOffset || b.error > maxOffset) continue;
      const error = a.error + b.error;
      if (!best || error < best.error) best = { track, from: a.distance, to: b.distance, error };
    }
    return best;
  }
}
