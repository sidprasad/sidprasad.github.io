"""Extract local map geometry from OpenFreeMap's OpenMapTiles vector tiles."""

import gzip
import json
import math
from functools import lru_cache
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import mapbox_vector_tile
import numpy as np
from google.protobuf.message import DecodeError
from shapely import clip_by_rect, make_valid, transform, union_all
from shapely.errors import GEOSException
from shapely.geometry import shape


EARTH = 6371000
MAJOR = {"motorway", "trunk", "primary", "secondary", "tertiary"}
MINOR = {"minor", "residential", "unclassified", "service", "living_street", "raceway"}
PATH = {"path", "track", "pedestrian"}
GREEN = {"park", "wood", "forest", "grass", "garden", "recreation_ground",
         "national_park", "nature_reserve", "village_green", "cemetery", "pitch", "golf_course"}
MAIN_PLACES = {"city", "town", "village", "suburb"}
PLACES = MAIN_PLACES | {"neighbourhood", "quarter", "hamlet", "locality"}
LAYERS = {"transportation", "water", "waterway", "landcover", "landuse", "park", "place", "poi"}
CREDITS = {"attribution": "OpenFreeMap, © OpenMapTiles, © OpenStreetMap contributors",
           "license": "https://opendatacommons.org/licenses/odbl/1-0/"}


def classify(layer, props):
    kind = props.get("class")
    if layer == "transportation":
        road = "major" if kind in MAJOR else "minor" if kind in MINOR else "path" if kind in PATH else ""
        if road and props.get("service") not in ("parking_aisle", "driveway"):
            return road
    if layer == "water":
        return "water"
    if layer == "waterway":
        return "waterways"
    if layer == "park" or layer in ("landuse", "landcover", "poi") and kind in GREEN:
        return "parks"
    if layer == "place" and kind in PLACES:
        return "place"
    return None


class TileSource:
    def __init__(self, user_agent):
        self.headers = {"User-Agent": user_agent, "Accept-Encoding": "gzip"}
        self.count = self.size = 0
        self.template = None

    def read(self, url):
        request = Request(url, headers=self.headers)
        with urlopen(request, timeout=18) as response:
            # One serial build batch observes the provider's entire offline-pack limit.
            allowance = min(50_000_000 - self.size, 8_000_000)
            if allowance <= 0 or int(response.headers.get("Content-Length", 0)) > allowance:
                raise OSError("OpenFreeMap download size limit reached")
            raw = response.read(allowance)
            self.size += len(raw)
            if len(raw) == allowance and "Content-Length" not in response.headers:
                raise OSError("OpenFreeMap download size limit reached")
            return gzip.decompress(raw) if raw.startswith(b"\x1f\x8b") else raw

    @lru_cache(maxsize=40)
    def tile(self, z, x, y):
        if self.template is None:
            self.template = json.loads(self.read("https://tiles.openfreemap.org/planet"))["tiles"][0]
        if self.count >= 3000 or self.size >= 50_000_000:
            raise OSError("OpenFreeMap offline download limit reached")
        self.count += 1
        try:
            data = self.read(self.template.format(z=z, x=x, y=y))
        except HTTPError as error:
            if error.code == 404:
                return []  # The planet has empty tiles.
            raise
        decoded = mapbox_vector_tile.decode(data, default_options={"y_coord_down": True})
        features = []
        for layer, content in decoded.items():
            if layer not in LAYERS:
                continue
            for item in content["features"]:
                props = item["properties"]
                ink = classify(layer, props)
                if not ink:
                    continue
                # Only place and park names contribute to the caption beneath the sleeve.
                caption = None
                if ink in ("place", "parks"):
                    name = props.get("name") or props.get("name:en")
                    if name and len(name) <= 70:
                        if ink == "parks":
                            rank = 2
                        else:
                            rank = 0 if props.get("class") in MAIN_PLACES else 1
                        caption = rank, name
                if ink != "place" or caption:
                    features.append((content["extent"], ink, caption, shape(item["geometry"])))
        return features


def parts(geometry, geometry_type):
    if geometry.is_empty:
        return
    if geometry.geom_type == geometry_type:
        yield geometry
    elif geometry.geom_type.startswith("Multi") or geometry.geom_type == "GeometryCollection":
        for subgeometry in geometry.geoms:
            yield from parts(subgeometry, geometry_type)


def vertices(line):
    result = []
    for x, y in line.coords:
        point = [round(x), round(y)]
        if not result or result[-1] != point:
            result.append(point)
    return result


def map_bounds(run):
    points = [p for segment in run["segments"] for p in segment]
    xs, ys = list(zip(*points))[1:]
    width, height = max(xs) - min(xs), max(ys) - min(ys)
    half = math.ceil(342 * max(width / 490, height / 330, 1))
    cx, cy = round((min(xs) + max(xs)) / 2), round((min(ys) + max(ys)) / 2)
    return [cx - half, cy - half, cx + half, cy + half]


def build_map(run, frame, source):
    try:
        return extract_map(run, frame, source)
    except (GEOSException, DecodeError) as error:
        raise ValueError("unreadable vector tile geometry") from error


def extract_map(run, frame, source):
    latitude, longitude, x_offset, y_offset = frame
    east_per_degree = EARTH * math.pi / 180 * math.cos(math.radians(latitude))
    north_per_degree = EARTH * math.pi / 180
    west, south, east, north = bounds = map_bounds(run)
    side, cx, cy = east - west, (east + west) / 2, (north + south) / 2
    tolerance = max(1, side / 3000)
    # About three tiles across the sleeve; zoom 14 includes ordinary city footpaths.
    zoom = max(0, min(14, round(math.log2(360 * east_per_degree * 3 / side))))
    count = 2 ** zoom

    def tile_position(x, y):
        lon = longitude + (x + x_offset) / east_per_degree
        lat = max(-85.051129, min(85.051129, latitude + (y + y_offset) / north_per_degree))
        return (lon + 180) / 360 * count, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * count

    left, top = tile_position(west, north)
    right, bottom = tile_position(east, south)
    roads = {k: [] for k in ("major", "minor", "path")}
    fills = {k: [] for k in ("water", "parks")}
    waterways = []
    nearest_place = None

    for tx in range(math.floor(left), math.ceil(right)):
        for ty in range(max(0, math.floor(top)), min(count, math.ceil(bottom))):
            for extent, ink, caption, geometry in source.tile(zoom, tx % count, ty):
                cut = clip_by_rect(geometry,
                                   max(0, left - tx) * extent, max(0, top - ty) * extent,
                                   min(1, right - tx) * extent, min(1, bottom - ty) * extent)
                if cut.is_empty:
                    continue

                def metres(coords):
                    lon = (tx + coords[:, 0] / extent) / count * 360 - 180
                    merc = math.pi * (1 - 2 * (ty + coords[:, 1] / extent) / count)
                    lat = np.degrees(np.arctan(np.sinh(merc)))
                    return np.column_stack(((lon - longitude) * east_per_degree - x_offset,
                                            (lat - latitude) * north_per_degree - y_offset))

                local = transform(cut, metres)
                if ink in fills:
                    valid = local if local.is_valid else make_valid(local)
                    fills[ink].extend(parts(valid, "Polygon"))
                elif ink in roads or ink == "waterways":
                    target = waterways if ink == "waterways" else roads[ink]
                    for line in parts(local, "LineString"):
                        if line.length >= side / 900:
                            coords = vertices(line.simplify(tolerance))
                            if len(coords) >= 2:
                                target.append(coords)

                if caption:
                    rank, name = caption
                    anchor = local.representative_point()
                    distance = math.hypot(anchor.x - cx, anchor.y - cy)
                    candidate = rank, distance, name
                    if nearest_place is None or candidate < nearest_place:
                        nearest_place = candidate

    polygons = {}
    for ink in fills:
        polygons[ink] = []
        for area in parts(union_all(fills[ink]).simplify(tolerance), "Polygon"):
            if area.area < (side / 1000) ** 2:
                continue
            shell = vertices(area.exterior)
            if len(shell) >= 4:
                holes = [vertices(ring) for ring in area.interiors]
                polygons[ink].append([shell, *(ring for ring in holes if len(ring) >= 4)])

    place = nearest_place[2] if nearest_place else ""
    if not (any(roads.values()) or any(polygons.values()) or waterways):
        raise ValueError("no geographic map features found")
    # An open copy of the previous player still reads this array when changing runs.
    return {"bounds": bounds, "place": place, "roads": roads, **polygons, "waterways": waterways,
            "labels": [], **CREDITS}
