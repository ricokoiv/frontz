/** Downloads a city's streets, buildings, water and parks from OpenStreetMap. */
import fs from "node:fs";
import path from "node:path";
import {
  type City,
  isRegion,
  isWide,
  scaleOf,
  TILES_H,
  TILES_W,
} from "./cities";

export const CACHE_DIR = path.resolve("generated/frontz-osm");
const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

export interface OsmElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
  members?: {
    role: string;
    geometry?: { lat: number; lon: number }[];
  }[];
}

/** The map's four sides, before the city is turned. */
export function frame(city: City) {
  const dLat = (TILES_H * scaleOf(city)) / 2 / 111_320;
  const dLon =
    (TILES_W * scaleOf(city)) /
    2 /
    (111_320 * Math.cos((city.lat * Math.PI) / 180));
  return {
    south: city.lat - dLat,
    north: city.lat + dLat,
    west: city.lon - dLon,
    east: city.lon + dLon,
  };
}

/** What to download: a turned map's corners reach past its frame. */
function bounds(city: City) {
  const { south, north, west, east } = frame(city);
  const turn = ((city.turn ?? 0) * Math.PI) / 180;
  const [cos, sin] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
  const tall = cos + (sin * TILES_W) / TILES_H;
  const wide = cos + (sin * TILES_H) / TILES_W;
  return {
    south: city.lat - (city.lat - south) * tall,
    north: city.lat + (north - city.lat) * tall,
    west: city.lon - (city.lon - west) * wide,
    east: city.lon + (east - city.lon) * wide,
  };
}

/** A region is too much for one download, so it comes as a grid of boxes. */
function boxes(city: City): string[] {
  const n = isRegion(city) ? 4 : 1;
  const b = bounds(city);
  const lat = (i: number) => b.south + ((b.north - b.south) * i) / n;
  const lon = (i: number) => b.west + ((b.east - b.west) * i) / n;
  return Array.from({ length: n * n }, (_, k) => {
    const y = Math.floor(k / n);
    const x = k % n;
    return `(${lat(y)},${lon(x)},${lat(y + 1)},${lon(x + 1)})`;
  });
}

function query(city: City, box: string): string {
  const region = isRegion(city);
  const wide = isWide(city);
  const roads = wide
    ? "motorway|trunk|primary|secondary"
    : region
      ? "motorway|trunk|primary|secondary|tertiary"
      : "motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|pedestrian|service";
  const parts = [
    ...(wide
      ? [
          // From 30 metres or 10 floors, and the land the rest stand on.
          `way["building"]["height"~"^([3-9][0-9]|[1-9][0-9][0-9])([^0-9]|$)"]`,
          `way["building"]["building:levels"~"^[1-9][0-9]"]`,
          `way["highway"="residential"]`,
          `way["landuse"~"^(residential|commercial|retail|industrial)$"]`,
          `relation["landuse"~"^(residential|commercial|retail|industrial)$"]["type"="multipolygon"]`,
        ]
      : [`way["building"]`, `relation["building"]["type"="multipolygon"]`]),
    `way["highway"~"^(${roads})(_link)?$"]["area"!="yes"]`,
    `way["natural"~"^(water|coastline|wood)$"]`,
    `relation["natural"="water"]`,
    `way["leisure"~"^(park|garden|pitch)$"]`,
    `relation["leisure"="park"]`,
    `way["landuse"~"^(grass|cemetery|forest|recreation_ground)$"]`,
    `way["man_made"="pier"]`,
    `way["railway"~"^(rail|light_rail|subway)$"]["tunnel"!="yes"]`,
    `node["place"~"^(suburb|quarter|neighbourhood)$"]["name"]`,
    // Without these a region's big forests would be bare ground.
    ...(region
      ? [
          `relation["landuse"="forest"]["type"="multipolygon"]`,
          `relation["natural"="wood"]["type"="multipolygon"]`,
        ]
      : []),
  ];
  return `[out:json][timeout:180][maxsize:1000000000];(${parts.map((p) => p + box + ";").join("")});out geom qt;`;
}

/**
 * What grows, or lies bare, between the streets. On its own, so the saved
 * downloads of streets and buildings still count.
 */
export function loadLand(key: string, city: City): Promise<OsmElement[]> {
  const { south, west, north, east } = bounds(city);
  const parts = [
    `["natural"~"^(wood|scrub|heath|grassland|wetland|beach|sand)$"]`,
    `["landuse"~"^(forest|meadow|grass|farmland|orchard|vineyard|allotments|plant_nursery|village_green|cemetery|recreation_ground)$"]`,
    `["leisure"~"^(park|garden|golf_course)$"]`,
  ];
  return loadBox(
    `${key}-land`,
    `[out:json][timeout:180][maxsize:1000000000][bbox:${south},${west},${north},${east}];(${parts.map((p) => `way${p};relation${p}["type"="multipolygon"];`).join("")});out geom qt;`,
  );
}

export async function loadCity(key: string, city: City): Promise<OsmElement[]> {
  const parts = boxes(city);
  // What crosses from one box to the next is in both.
  const all = new Map<string, OsmElement>();
  for (const [i, box] of parts.entries()) {
    const name = parts.length === 1 ? key : `${key}-${i}`;
    for (const e of await loadBox(name, query(city, box)))
      all.set(`${e.type}${e.id}`, e);
  }
  return [...all.values()];
}

async function loadBox(key: string, data: string): Promise<OsmElement[]> {
  const file = path.join(CACHE_DIR, `${key}.json`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(ENDPOINTS[attempt % ENDPOINTS.length], {
        method: "POST",
        headers: {
          "User-Agent": "city-map-builder/1.0",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ data }),
      }).catch((e: Error) => e);
      if (!(res instanceof Error) && res.ok) {
        const text = await res.text();
        const body = JSON.parse(text) as { remark?: string };
        // Overpass reports a timeout as a 200 with a partial body.
        if (body.remark === undefined) {
          fs.writeFileSync(file, text);
          break;
        }
        console.warn(`${key}: ${body.remark}`);
      } else {
        console.warn(
          `${key}: ${res instanceof Error ? res.message : res.status}`,
        );
      }
      if (attempt >= 5)
        throw new Error(`${key}: OpenStreetMap download failed`);
      await new Promise((r) => setTimeout(r, 10_000 * (attempt + 1)));
    }
  }
  return (
    JSON.parse(fs.readFileSync(file, "utf8")) as { elements: OsmElement[] }
  ).elements;
}
