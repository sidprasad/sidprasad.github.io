// Time belongs to the run. Distance never jumps across a break in the GPS trace.
export function prepareRun(run) {
  const points = [];
  const legs = [];
  let length = 0;

  for (const segment of run.segments) {
    if (segment.length < 2) continue;
    const first = points.length;
    let previous;
    for (const [time, x, y] of segment) {
      if (previous) length += Math.hypot(x - previous.x, y - previous.y);
      const point = { time, x, y, length, leg: legs.length };
      points.push(point);
      previous = point;
    }
    legs.push({ first, last: points.length - 1 });
  }

  const duration = points.at(-1).time;
  function at(time) {
    let low = 0;
    let high = points.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (points[mid].time > time) high = mid - 1;
      else low = mid;
    }
    const a = points[low];
    const b = points[low + 1];
    if (!b || a.leg !== b.leg || b.time <= a.time || time <= a.time) return a;
    const f = (time - a.time) / (b.time - a.time);
    return {
      x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f,
      length: a.length + (b.length - a.length) * f, leg: a.leg
    };
  }

  function speedAt(time) {
    const from = Math.max(0, time - 2.5);
    const to = Math.min(duration, time + 2.5);
    return (at(to).length - at(from).length) / (to - from);
  }

  // Sample in elapsed time so a watch's recording frequency doesn't weight the median.
  const moving = [];
  const interval = Math.max(5, duration / 2400);
  for (let t = interval / 2; t < duration; t += interval) {
    const speed = speedAt(t);
    if (speed >= 0.65) moving.push(speed);
  }
  moving.sort((a, b) => a - b);
  const usualSpeed = moving[Math.floor(moving.length / 2)] || length / duration || 1;
  // Treat small GPS wander as a stop. A runner's fastest sustained stretches
  // establish half speed without letting a single bad fix set the whole scale.
  const stoppedSpeed = Math.min(0.35, usualSpeed / 2);
  const fastSpeed = Math.max(moving[Math.floor(moving.length * 0.95)] || usualSpeed, usualSpeed + 0.2);
  function secondsPerKm(time) {
    // Between GPS segments at() holds the last fix; no pace was recorded there.
    if (at(time).time < time) return null;
    const speed = speedAt(time);
    return speed <= stoppedSpeed ? Infinity : Math.round(1000 / speed);
  }
  function voiceRate(time) {
    const difference = speedAt(time) - usualSpeed;
    const slope = difference <= 0 ? 1 / (usualSpeed - stoppedSpeed) : 0.5 / (fastSpeed - usualSpeed);
    return Math.round(100 * Math.max(0.5, Math.min(2, 1 - difference * slope))) / 100;
  }
  return { points, legs, length, duration, at, voiceRate, secondsPerKm };
}

const SVG_NS = "http://www.w3.org/2000/svg";

export function coverProjection(points) {
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
  for (const { x, y } of points) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    bottom = Math.min(bottom, y);
    top = Math.max(top, y);
  }
  // Leave room for the two lines of title. The cartography uses this same projection.
  const scale = Math.min(490 / Math.max(right - left, 1), 330 / Math.max(top - bottom, 1));
  return {
    x: x => 300 + (x - (right + left) / 2) * scale,
    y: y => 300 - (y - (top + bottom) / 2) * scale
  };
}

export function drawRoute(run, unrun, travelled, runner, projection = coverProjection(run.points)) {
  const { x: printX, y: printY } = projection;
  unrun.replaceChildren();
  travelled.replaceChildren();
  const inks = run.legs.map(({ first, last }) => {
    const path = document.createElementNS(SVG_NS, "path");
    const d = run.points.slice(first, last + 1).map(({ x, y }, i) =>
      (i === 0 ? "M" : "L") + printX(x).toFixed(2) + " " + printY(y).toFixed(2)
    ).join(" ");
    path.setAttribute("d", d);
    unrun.append(path);
    const ink = path.cloneNode();
    ink.setAttribute("pathLength", "1");
    ink.setAttribute("stroke-dasharray", "1 1");
    travelled.append(ink);
    const start = run.points[first].length;
    return { ink, start, length: run.points[last].length - start };
  });

  runner.removeAttribute("hidden");
  return time => {
    const point = run.at(time);
    unrun.classList.toggle("guide", time > 0);
    for (const { ink, start, length } of inks) {
      const fraction = length ? Math.max(0, Math.min(1, (point.length - start) / length)) : 0;
      ink.style.visibility = fraction > 0 ? "visible" : "hidden";
      ink.setAttribute("stroke-dashoffset", 1 - fraction);
    }
    runner.setAttribute("transform", `translate(${printX(point.x)} ${printY(point.y)})`);
  };
}
