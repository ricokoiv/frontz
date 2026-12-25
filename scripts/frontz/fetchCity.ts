/** Downloads a city's streets, buildings, water and parks from OpenStreetMap. */
import fs from "node:fs";
import path from "node:path";
import { type City, scaleOf, TILES_H, TILES_W } from "./cities";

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

export function bounds(city: City) {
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

function query(city: City): string {
  const b = bounds(city);
  const box = `(${b.south},${b.west},${b.north},${b.east})`;
  const parts = [
    `way["building"]`,
    `relation["building"]["type"="multipolygon"]`,
    `way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|pedestrian|service)(_link)?$"]["area"!="yes"]`,
    `way["natural"~"^(water|coastline|wood)$"]`,
    `relation["natural"="water"]`,
    `way["leisure"~"^(park|garden|pitch)$"]`,
    `relation["leisure"="park"]`,
    `way["landuse"~"^(grass|cemetery|forest|recreation_ground)$"]`,
    `way["man_made"="pier"]`,
    `way["railway"~"^(rail|light_rail|subway)$"]["tunnel"!="yes"]`,
    `node["place"~"^(suburb|quarter|neighbourhood)$"]["name"]`,
  ];
  return `[out:json][timeout:180][maxsize:1000000000];(${parts.map((p) => p + box + ";").join("")});out geom qt;`;
}

export async function loadCity(key: string, city: City): Promise<OsmElement[]> {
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
        body: new URLSearchParams({ data: query(city) }),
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
