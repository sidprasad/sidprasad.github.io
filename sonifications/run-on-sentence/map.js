import { coverProjection, drawRoute } from "./route.js";

const SVG = "http://www.w3.org/2000/svg";
const SIZE = 600;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

function mapPath(lines, project, close = false) {
  return lines.map(line => line.map(([x, y], i) =>
    (i ? "L" : "M") + project.x(x).toFixed(1) + " " + project.y(y).toFixed(1)
  ).join("") + (close ? "Z" : "")).join("");
}

function shape(layer, d) {
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("class", layer);
  path.setAttribute("d", d);
  return path;
}

export class RunMap {
  constructor(svg) {
    this.svg = svg;
    this.ground = svg.querySelector("#geography");
    this.place = document.getElementById("place");
    this.retry = document.getElementById("retry-map");
    this.closer = document.getElementById("zoom-in");
    this.further = document.getElementById("zoom-out");
    this.fit = document.getElementById("fit-run");
    const menu = document.getElementById("map-menu");
    document.addEventListener("pointerdown", event => {
      if (menu.open && !menu.contains(event.target)) menu.open = false;
    });
    menu.addEventListener("keydown", event => {
      if (event.key === "Escape") { menu.open = false; menu.querySelector("summary").focus(); }
    });
    this.fit.addEventListener("click", () => this.fitRun());
    this.closer.addEventListener("click", () => this.zoomBy(1.5));
    this.further.addEventListener("click", () => this.zoomBy(1 / 1.5));
    this.retry.addEventListener("click", () => this.loadMap());
    this.bindNavigation();
    new ResizeObserver(() => this.updateView()).observe(svg);
  }

  setRun(run, id) {
    this.request?.abort();
    this.run = run;
    this.id = id;
    this.project = coverProjection(run.points);
    this.trace = drawRoute(run, this.svg.querySelector("#unrun"), this.svg.querySelector("#travelled"),
      this.svg.querySelector("#runner"), this.project);
    this.ground.replaceChildren();
    this.place.textContent = "";
    this.limits = [0, 0, SIZE, SIZE];
    this.setTime(0);
    this.fitRun();
    this.loadMap();
  }

  async loadMap() {
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    this.retry.hidden = true;
    try {
      const response = await fetch(`./maps/${this.id}.json`, { signal: request.signal });
      if (!response.ok) throw new Error("Map unavailable");
      const map = await response.json();
      if (request.signal.aborted) return;
      const project = this.project;
      const features = document.createDocumentFragment();
      for (const layer of ["parks", "water"]) {
        // Each areal layer was unioned before export. Its disjoint polygons and
        // their holes can share one even-odd path, even on a dense city sleeve.
        const path = shape(layer, mapPath(map[layer].flat(), project, true));
        path.setAttribute("fill-rule", "evenodd");
        features.append(path);
      }
      features.append(shape("waterways", mapPath(map.waterways, project)));
      for (const layer of ["path", "minor", "major"]) {
        features.append(shape(layer, mapPath(map.roads[layer], project)));
      }
      const [west, south, east, north] = map.bounds;
      this.limits = [project.x(west), project.y(north), project.x(east), project.y(south)];
      this.ground.classList.toggle("dense", map.roads.minor.length + map.roads.path.length > 1600);
      this.ground.replaceChildren(features);
      this.place.textContent = map.place || "";
      this.updateView();
    } catch {
      if (!request.signal.aborted) this.retry.hidden = false;
    }
  }

  setTime(time) {
    this.time = time;
    this.trace(time);
  }

  fitRun() {
    this.zoom = 1;
    this.cx = this.cy = SIZE / 2;
    this.updateView();
  }

  zoomBy(factor) {
    if (!this.run) return;
    if (this.zoom === 1 && factor > 1) {
      const point = this.run.at(this.time);
      this.cx = this.project.x(point.x);
      this.cy = this.project.y(point.y);
    }
    const zoom = clamp(this.zoom * factor, 1, 4);
    if (zoom <= 1.001) { this.fitRun(); return; }
    this.zoom = zoom;
    this.updateView();
  }

  pan(dx, dy) {
    if (this.zoom <= 1) return;
    const unitsPerPixel = SIZE / (this.zoom * this.svg.clientWidth);
    this.cx -= dx * unitsPerPixel;
    this.cy -= dy * unitsPerPixel;
    this.updateView();
  }

  updateView() {
    if (!this.run || !this.svg.clientWidth) return;
    const side = SIZE / this.zoom, half = side / 2;
    const [left, top, right, bottom] = this.limits;
    this.cx = clamp(this.cx, left + half, right - half);
    this.cy = clamp(this.cy, top + half, bottom - half);
    this.svg.setAttribute("viewBox", [this.cx - half, this.cy - half, side, side].join(" "));
    this.svg.style.setProperty("--pen", (SIZE / this.svg.clientWidth) ** 0.3 / this.zoom ** 0.85);
    this.svg.classList.toggle("zoomed", this.zoom > 1);
    this.closer.disabled = this.zoom >= 4;
    this.further.disabled = this.fit.disabled = this.zoom <= 1;
  }

  bindNavigation() {
    let drag;
    this.svg.addEventListener("pointerdown", event => {
      if (!event.isPrimary || event.button !== 0 || this.zoom <= 1) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      this.svg.setPointerCapture(event.pointerId);
    });
    this.svg.addEventListener("pointermove", event => {
      if (drag?.id !== event.pointerId) return;
      this.pan(event.clientX - drag.x, event.clientY - drag.y);
      drag.x = event.clientX;
      drag.y = event.clientY;
    });
    this.svg.addEventListener("lostpointercapture", () => { drag = null; });
    this.svg.addEventListener("keydown", event => {
      const moves = {
        "+": () => this.zoomBy(1.5), "=": () => this.zoomBy(1.5), "-": () => this.zoomBy(1 / 1.5),
        Home: () => this.fitRun(), ArrowLeft: () => this.pan(50, 0), ArrowRight: () => this.pan(-50, 0),
        ArrowUp: () => this.pan(0, 50), ArrowDown: () => this.pan(0, -50)
      };
      if (this.run && Object.hasOwn(moves, event.key)) { event.preventDefault(); moves[event.key](); }
    });
  }
}
