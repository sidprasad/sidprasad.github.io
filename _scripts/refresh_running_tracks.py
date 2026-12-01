"""Refresh the record's local sample of public OpenStreetMap running traces."""

import gzip
import io
import json
import math
import re
import sys
import time
import xml.etree.ElementTree as XML
import zipfile
import zlib
from datetime import datetime, timezone
from http.client import HTTPException
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import Request, urlopen


SITE = "https://www.openstreetmap.org"
FEED = f"{SITE}/traces/tag/running/rss"
DEST = Path(__file__).resolve().parents[1] / "sonifications/run-on-sentence/runs.json"
USER_AGENT = "RunOnSentence/1.0 (https://www.siddharthaprasad.com/sonifications/)"
MAX_BYTES = 16 * 1024 * 1024
OTHER_SPORT = re.compile(r"(?:^|[^a-z])(?:bike|biking|cycle|cycling|mtb)(?:[^a-z]|$)", re.I)


def read_limited(stream):
    data = stream.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("oversize trace")
    return data


def fetch(url):
    with urlopen(Request(url, headers={"User-Agent": USER_AGENT}), timeout=12) as stream:
        return read_limited(stream)


def track_ids():
    items = XML.fromstring(fetch(FEED)).findall("./channel/item")
    ids = []
    for item in items:
        match = re.search(r"/traces?/(\d+)/?$", item.findtext("link", ""))
        if match and not OTHER_SPORT.search(item.findtext("title", "")):
            ids.append(int(match.group(1)))
    return list(dict.fromkeys(ids))


def track_xml(data):
    if data.startswith(b"\x1f\x8b"):
        with gzip.GzipFile(fileobj=io.BytesIO(data)) as stream:
            data = read_limited(stream)
    elif data.startswith(b"PK\x03\x04"):
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            name = next((n for n in archive.namelist() if n.lower().endswith(".gpx")), None)
            if not name:
                raise ValueError("no GPX file in archive")
            with archive.open(name) as stream:
                data = read_limited(stream)
    return XML.fromstring(data)


def timed_position(point):
    try:
        stamp = datetime.fromisoformat(point.findtext("{*}time", "").strip().replace("Z", "+00:00"))
        lat, lon = float(point.attrib["lat"]), float(point.attrib["lon"])
    except (ValueError, KeyError):
        return None
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return None
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=timezone.utc)
    return stamp.timestamp(), lat, lon


def simplify(points):
    # Limit error against the position at the same instant. A pause or a pace
    # change on a straight street matters just as much as a turn.
    retain = {0, len(points) - 1}
    spans = [(0, len(points) - 1)]
    while spans:
        first, last = spans.pop()
        t0, x0, y0 = points[first]
        t1, x1, y1 = points[last]
        worst, split = 1.5 ** 2, None
        for i in range(first + 1, last):
            t, x, y = points[i]
            fraction = (t - t0) / (t1 - t0)
            error = (x - x0 - fraction * (x1 - x0)) ** 2 + (y - y0 - fraction * (y1 - y0)) ** 2
            if error > worst:
                worst, split = error, i
        if split is not None:
            retain.add(split)
            spans.extend([(first, split), (split, last)])
    return [points[i] for i in sorted(retain)]


def usable(segments):
    # Count only recorded time, so a signal gap cannot turn a handful of
    # implausibly fast fixes into an apparent jog.
    seconds = sum(segment[-1][0] - segment[0][0] for segment in segments)
    distance = sum(math.hypot(b[1] - a[1], b[2] - a[2])
                   for segment in segments for a, b in zip(segment, segment[1:]))
    return seconds >= 60 and 100 <= distance <= 9 * seconds


def convert(trace_id, root):
    origin = None
    last_time = -1
    segments = []
    for track in root.findall("{*}trk"):
        if OTHER_SPORT.search(track.findtext("{*}type", "")):
            continue
        for segment in track.findall("{*}trkseg"):
            points = []
            for point in segment.findall("{*}trkpt"):
                position = timed_position(point)
                if position is None:
                    continue
                stamp, lat, lon = position
                if origin is None:
                    origin = position
                t = round(stamp - origin[0])
                if t <= last_time:
                    continue
                # Local metre offsets keep north up without shipping raw locations.
                lon_difference = (lon - origin[2] + 180) % 360 - 180
                x = round(6371000 * math.radians(lon_difference) * math.cos(math.radians(origin[1])))
                y = round(6371000 * math.radians(lat - origin[1]))
                if points:
                    dt = t - points[-1][0]
                    distance = math.hypot(x - points[-1][1], y - points[-1][2])
                    if (dt > 120 and distance > 60) or (distance > 30 and distance / dt > 15):
                        if len(points) > 1:
                            segments.append(points)
                        points = []
                points.append([t, x, y])
                last_time = t
            if len(points) > 1:
                segments.append(points)

    if not usable(segments):
        raise ValueError("insufficient running data")
    start, x0, y0 = segments[0][0]
    date = datetime.fromtimestamp(origin[0] + start, timezone.utc)
    if date.year < 1980:
        raise ValueError("placeholder track date")
    run = {
        "id": trace_id,
        "date": date.date().isoformat(),
        "segments": [[[t - start, x - x0, y - y0] for t, x, y in simplify(segment)]
                     for segment in segments],
    }
    return run, (origin[1], origin[2], x0, y0)


def map_file(trace_id):
    return DEST.parent / "maps" / f"{trace_id}.json"


def parkrun_venue(root):
    # Organized parkruns identify the venue in the recording. This can be more
    # specific than a nearby neighbourhood, especially on a short park loop.
    title = root.findtext("{*}trk/{*}name", "").replace("_", " ").strip()
    match = re.fullmatch(r"(.{2,60}?)\s+parkrun(?:\s.*)?", title, re.I)
    return match.group(1) if match else ""


def write_asset(path, text):
    path.parent.mkdir(exist_ok=True)
    with NamedTemporaryFile("w", dir=path.parent, delete=False, encoding="utf-8") as output:
        output.write(text)
    prepared = Path(output.name)
    prepared.chmod(0o644)
    prepared.replace(path)


def write_runs(runs):
    body = ",\n".join(json.dumps(run, separators=(",", ":")) for run in runs)
    write_asset(DEST, '{"attribution":"OpenStreetMap contributors",'
                '"license":"https://opendatacommons.org/licenses/odbl/1-0/","runs":[\n' + body + "\n]}\n")


def keep_cached(old, cached):
    if not cached:
        return 1
    if len(cached) != len(old):
        write_runs(cached.values())
    return 0


def main():
    old = json.loads(DEST.read_text())["runs"] if DEST.exists() else []
    cached = {run["id"]: run for run in old if usable(run["segments"]) and map_file(run["id"]).is_file()}
    try:
        ids = track_ids()
    except (OSError, HTTPException, XML.ParseError, ValueError) as error:
        print(f"Running feed unavailable: {error}", file=sys.stderr)
        return keep_cached(old, cached)

    runs = []
    source = None
    failed = False
    for trace_id in ids:
        if trace_id in cached:
            runs.append(cached[trace_id])
            continue
        if source is None:
            try:
                from running_map import TileSource, build_map
            except ImportError as error:
                print(f"Map decoder unavailable: {error}. Keeping mapped runs.", file=sys.stderr)
                return keep_cached(old, cached)
            source = TileSource(USER_AGENT)
        try:
            time.sleep(0.4)
            recorded = track_xml(fetch(f"{SITE}/trace/{trace_id}/data"))
            run, frame = convert(trace_id, recorded)
        except (OSError, HTTPException) as error:
            failed = True
            print(f"Could not fetch trace {trace_id}: {error}", file=sys.stderr)
        except (ValueError, XML.ParseError, EOFError, zipfile.BadZipFile, zlib.error) as error:
            print(f"Skipping trace {trace_id}: {error}", file=sys.stderr)
        else:
            try:
                geography = build_map(run, frame, source)
                geography["place"] = parkrun_venue(recorded) or geography["place"]
                write_asset(map_file(trace_id), json.dumps(geography, separators=(",", ":"), ensure_ascii=False) + "\n")
                runs.append(run)
                print(f"Mapped trace {trace_id} ({geography['place']})", flush=True)
            except (OSError, ValueError, HTTPException, EOFError, zlib.error) as error:
                failed = True
                print(f"Map unavailable for trace {trace_id}: {error}", file=sys.stderr)

    if failed and len(runs) < len(cached):
        extras = [run for key, run in cached.items() if key not in ids]
        runs.extend(extras[:len(cached) - len(runs)])
    if not runs:
        print("No new usable tracks; keeping the existing collection.", file=sys.stderr)
        return keep_cached(old, cached)

    write_runs(runs)
    if source is not None:
        print(f"Read {source.count} vector tiles ({source.size:,} bytes)")
    print(f"{len(runs)} running traces in {DEST.name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
