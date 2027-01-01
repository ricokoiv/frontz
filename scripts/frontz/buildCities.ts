import {
  BRIDGE_MAGNITUDE,
  ROAD_MAGNITUDE,
} from "@openfront/engine-lib/mapgen/TerrainBytes";
/**
 * Turns OpenStreetMap data into Frontz cities:
 *  - map-generator/assets/maps/<id>/ : what `npm run gen-maps` makes the
 *    engine's terrain from
 *  - resources/frontz/<key>/ : the detailed layer and place names the
 *    renderer draws (channels: see KIND in src/frontz/cityLayer.ts)
 */
import fs from "node:fs";
import path from "node:path";
import { CITIES as SHOWN } from "../../src/frontz/cities";
import { DETAIL, KIND } from "../../src/frontz/cityLayer";
import {
  CITIES,
  type City,
  isRegion,
  isWide,
  scaleOf,
  TILES_H,
  TILES_W,
} from "./cities";
import { frame, loadCity, loadLand, type OsmElement } from "./fetchCity";
import { encodePng, fillPolygon, type Pt, strokeLine } from "./raster";

/** imageTerrain reads the blue of a tile as its magnitude, two steps each. */
const ROAD_BLUE = 140 + ROAD_MAGNITUDE * 2;
const BRIDGE_BLUE = 140 + BRIDGE_MAGNITUDE * 2;
const W = TILES_W * DETAIL;
const H = TILES_H * DETAIL;

/** Carriageway widths in metres, exaggerated a little so streets read. */
const ROAD_M: Record<string, number> = {
  motorway: 22,
  trunk: 20,
  primary: 18,
  secondary: 15,
  tertiary: 12,
  residential: 9,
  unclassified: 9,
  living_street: 7,
  pedestrian: 7,
  service: 4,
};
const MAJOR = new Set(["motorway", "trunk", "primary", "secondary"]);

function hash(n: number): number {
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  n = Math.imul(n ^ (n >>> 12), 0x297a2d39);
  return (n ^ (n >>> 15)) >>> 0;
}

function heightOf(e: OsmElement, lowRise: boolean): number {
  const t = e.tags ?? {};
  const h = parseFloat(t.height ?? "");
  if (h > 0) return h;
  const levels = parseFloat(t["building:levels"] ?? "");
  if (levels > 0) return levels * 3.3;
  return lowRise ? 5 + (hash(e.id) % 5) : 9 + (hash(e.id) % 10);
}

/** Open land that is green where it rains. */
const OPEN = /^(scrub|heath|grassland|meadow|farmland|vineyard)$/;

/** Land that houses, shops or works stand on. */
const BUILT = /^(residential|commercial|retail|industrial)$/;
/** A made-up block and the gap beside it, in pixels. */
const BLOCK_W = 10;
const BLOCK_H = 8;
/** Metres: a street of houses has them this far to both sides together. */
const HOUSES_M = 240;

function build(
  city: City,
  elements: OsmElement[],
  cover: OsmElement[],
  sandy: boolean,
) {
  const b = frame(city);
  const towers = city.lowRise ? 14 : 60;
  const PX_PER_M = DETAIL / scaleOf(city);
  const region = isRegion(city);
  // In a region a true-to-scale road would vanish: draw it most of a tile wide.
  const minRoad = region ? (0.75 * DETAIL) / PX_PER_M : 0;
  const turn = ((city.turn ?? 0) * Math.PI) / 180;
  const project = (lat: number, lon: number): Pt => {
    const x = ((lon - b.west) / (b.east - b.west)) * W;
    const y = ((b.north - lat) / (b.north - b.south)) * H;
    if (turn === 0) return [x, y];
    const [dx, dy] = [x - W / 2, y - H / 2];
    return [
      W / 2 + dx * Math.cos(turn) + dy * Math.sin(turn),
      H / 2 - dx * Math.sin(turn) + dy * Math.cos(turn),
    ];
  };
  const lines = (e: OsmElement): Pt[][] =>
    (e.type === "relation"
      ? (e.members ?? []).map((m) => m.geometry ?? [])
      : [e.geometry ?? []]
    )
      .map((g) => g.filter(Boolean).map((p) => project(p.lat, p.lon)))
      .filter((l) => l.length > 1);

  const kind = new Uint8Array(W * H).fill(KIND.ground);
  const height = new Uint8Array(W * H);
  const id = new Uint8Array(W * H);
  const tag = (e: OsmElement, k: string) => e.tags?.[k];
  const ofKind = (f: (e: OsmElement) => boolean) => elements.filter(f);
  const paint = (es: OsmElement[], k: number) => {
    for (const e of es)
      fillPolygon(lines(e), W, H, (i) => {
        kind[i] = k;
      });
  };

  const bare = (e: OsmElement) =>
    /^(beach|sand)$/.test(tag(e, "natural") ?? "");
  const open = (e: OsmElement) =>
    OPEN.test(tag(e, "natural") ?? tag(e, "landuse") ?? "");
  paint(
    cover.filter((e) => !bare(e) && !(sandy && open(e))),
    KIND.park,
  );
  paint(
    ofKind((e) => tag(e, "leisure") === "pitch"),
    KIND.park,
  );
  paint(cover.filter(bare), KIND.sand);

  // The sea. OSM draws coastlines with water on the right. Each region the
  // coastline encloses is sea if most of its shore says so: one point alone can
  // land on the far bank of a narrow inlet.
  const coast = ofKind((e) => tag(e, "natural") === "coastline").flatMap(lines);
  if (coast.length > 0) {
    const WALL = -1;
    const region = new Int32Array(W * H);
    for (const l of coast)
      strokeLine(l, 1.8, W, H, (i) => {
        region[i] = WALL;
      });
    let regions = 0;
    const flood = (from: number) => {
      const label = ++regions;
      const stack = [from];
      while (stack.length > 0) {
        const i = stack.pop()!;
        if (region[i] !== 0) continue;
        region[i] = label;
        const x = i % W;
        if (x > 0) stack.push(i - 1);
        if (x < W - 1) stack.push(i + 1);
        if (i >= W) stack.push(i - W);
        if (i < W * (H - 1)) stack.push(i + W);
      }
    };
    const votes = new Map<number, number>();
    const vote = (x: number, y: number, v: number) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const i = Math.floor(y) * W + Math.floor(x);
      if (region[i] === 0) flood(i);
      if (region[i] > 0) votes.set(region[i], (votes.get(region[i]) ?? 0) + v);
    };
    for (const l of coast)
      for (let k = 1; k < l.length; k++) {
        const dx = l[k][0] - l[k - 1][0];
        const dy = l[k][1] - l[k - 1][1];
        const len = Math.hypot(dx, dy);
        const steps = Math.ceil(len / 3);
        for (let s = 0; s < steps; s++) {
          const t = (s + 0.5) / steps;
          const x = l[k - 1][0] + dx * t;
          const y = l[k - 1][1] + dy * t;
          // y points down, so the right-hand side of (dx, dy) is (-dy, dx).
          vote(x - (dy / len) * 2.5, y + (dx / len) * 2.5, 1);
          vote(x + (dy / len) * 2.5, y - (dx / len) * 2.5, -1);
        }
      }
    for (let i = 0; i < W * H; i++) {
      if (region[i] > 0 && (votes.get(region[i]) ?? 0) > 0)
        kind[i] = KIND.water;
    }
  }
  paint(
    ofKind((e) => tag(e, "natural") === "water"),
    KIND.water,
  );
  if (city.noBreakwaters) {
    // The coastline runs out and back round a breakwater. Along the coast, keep
    // only land that a square of THIN pixels fits on.
    const THIN = 7;
    const wide = new Uint8Array(W * H);
    for (let y = 0; y + THIN <= H; y++)
      for (let x = 0, run = 0; x < W; x++) {
        let dry = true;
        for (let j = 0; dry && j < THIN; j++)
          dry = kind[(y + j) * W + x] !== KIND.water;
        run = dry ? run + 1 : 0;
        if (run < THIN) continue;
        for (let j = 0; j < THIN; j++) {
          const end = (y + j) * W + x + 1;
          wide.fill(1, end - THIN, end);
        }
      }
    for (const l of coast)
      strokeLine(l, THIN * 2, W, H, (i) => {
        if (!wide[i]) kind[i] = KIND.water;
      });
  }
  const piers = ofKind((e) => tag(e, "man_made") === "pier");
  for (const e of piers) {
    const g = e.geometry ?? [];
    const closed =
      g.length > 3 &&
      g[0].lat === g[g.length - 1].lat &&
      g[0].lon === g[g.length - 1].lon;
    if (closed) paint([e], KIND.ground);
  }

  for (const e of ofKind(
    (e) => tag(e, "railway") !== undefined && tag(e, "bridge") === undefined,
  )) {
    for (const l of lines(e))
      strokeLine(l, 4 * PX_PER_M, W, H, (i) => {
        if (kind[i] !== KIND.water) kind[i] = KIND.rail;
      });
  }

  const wide = isWide(city);
  const lane = (e: OsmElement) => tag(e, "highway") === "residential";
  const roads = ofKind(
    (e) =>
      tag(e, "highway") !== undefined &&
      (tag(e, "tunnel") ?? "no") === "no" &&
      !(wide && lane(e)),
  )
    .map((e) => {
      const type = tag(e, "highway")!;
      const cls = type.replace("_link", "");
      const width = ROAD_M[cls] * (type.endsWith("_link") ? 0.6 : 1);
      return {
        e,
        width,
        major: MAJOR.has(cls),
        service: cls === "service",
        bridge: (tag(e, "bridge") ?? "no") !== "no",
      };
    })
    .sort((a, b) => a.width - b.width);
  const drawRoad = (r: (typeof roads)[number], overWater: boolean) => {
    // Bridges are at least 20 m and three tiles wide, so a crew can fight
    // across one.
    const width = overWater
      ? Math.max(r.width, 20, (3 * DETAIL) / PX_PER_M)
      : Math.max(r.width, minRoad);
    for (const l of lines(r.e))
      strokeLine(l, width * PX_PER_M, W, H, (i) => {
        // A region's bridges are widened over water only, not over other roads.
        if (overWater ? !region || water[i] : kind[i] !== KIND.water)
          kind[i] = r.major ? KIND.avenue : KIND.street;
      });
  };
  const water = region ? kind.map((k) => +(k === KIND.water)) : kind;
  if (!region) for (const r of roads) if (!r.bridge) drawRoad(r, false);

  // A wide map has no houses: made-up ones fill the land they stand on.
  // Much of a city has no land use mapped, but its residential streets are.
  if (wide) {
    const house = (i: number) => {
      if (kind[i] !== KIND.ground) return;
      const [x, y] = [i % W, Math.floor(i / W)];
      if (x % BLOCK_W === 0 || y % BLOCK_H === 0) return;
      const block = hash(
        Math.floor(y / BLOCK_H) * W + Math.floor(x / BLOCK_W) + 1,
      );
      kind[i] = KIND.building;
      height[i] = 5 + (block % 12);
      id[i] = (block >>> 8) & 255;
    };
    for (const e of ofKind((e) => BUILT.test(tag(e, "landuse") ?? "")))
      fillPolygon(lines(e), W, H, house);
    for (const e of ofKind(lane))
      for (const l of lines(e)) strokeLine(l, HOUSES_M * PX_PER_M, W, H, house);
  }

  const buildings = ofKind(
    (e) =>
      tag(e, "building") !== undefined && tag(e, "location") !== "underground",
  )
    .map((e) => ({ e, h: heightOf(e, city.lowRise ?? false) }))
    .sort((a, b) => a.h - b.h);
  for (const { e, h } of buildings) {
    fillPolygon(lines(e), W, H, (i) => {
      kind[i] = KIND.building;
      height[i] = Math.min(255, Math.max(3, Math.round(h)));
      id[i] = hash(e.id) & 255;
    });
  }
  // A region's widened roads run over the houses beside them, or those cut them.
  if (region) for (const r of roads) drawRoad(r, false);
  const wet = kind.map((k) => +(k === KIND.water));
  for (const r of roads) if (r.bridge && !r.service) drawRoad(r, true);
  for (let i = 0; i < W * H; i++) if (kind[i] !== KIND.building) height[i] = 0;

  // Engine terrain: one tile is DETAIL x DETAIL pixels. Streets are quick to
  // take, blocks slower, towers slowest. See imageTerrain for the encoding.
  const terrain = new Uint8Array(TILES_W * TILES_H * 3);
  const land = new Uint8Array(TILES_W * TILES_H);
  for (let ty = 0; ty < TILES_H; ty++)
    for (let tx = 0; tx < TILES_W; tx++) {
      let water = 0;
      let under = 0;
      let built = 0;
      let road = 0;
      let tall = 0;
      for (let y = 0; y < DETAIL; y++)
        for (let x = 0; x < DETAIL; x++) {
          const i = (ty * DETAIL + y) * W + tx * DETAIL + x;
          if (kind[i] === KIND.water) water++;
          under += wet[i];
          if (kind[i] === KIND.building) built++;
          if (kind[i] === KIND.street || kind[i] === KIND.avenue) road++;
          tall = Math.max(tall, height[i]);
        }
      const n = DETAIL * DETAIL;
      const t = ty * TILES_W + tx;
      land[t] = water * 2 > n ? 0 : 1;
      // A lane between two tiles covers half of each: that is still a road.
      const open = road * 3 >= n ? ROAD_BLUE : 146;
      const bridge = land[t] === 1 && under * 2 > n;
      const blue = bridge
        ? BRIDGE_BLUE
        : land[t] === 0
          ? 106
          : built * 2 < n
            ? open
            : tall < towers
              ? 168
              : 190;
      terrain.fill(blue, t * 3, t * 3 + 3);
    }

  const snap = (lat: number, lon: number): [number, number] => {
    const [px, py] = project(lat, lon);
    const cx = Math.round(px / DETAIL);
    const cy = Math.round(py / DETAIL);
    for (let r = 0; r < 80; r++)
      for (let y = cy - r; y <= cy + r; y++)
        for (let x = cx - r; x <= cx + r; x++) {
          if (x < 5 || y < 5 || x >= TILES_W - 5 || y >= TILES_H - 5) continue;
          if (
            Math.max(Math.abs(x - cx), Math.abs(y - cy)) === r &&
            land[y * TILES_W + x]
          )
            return [x, y];
        }
    throw new Error(`${city.name}: no land near ${lat}, ${lon}`);
  };

  const rgb = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H; i++) rgb.set([height[i], kind[i], id[i]], i * 3);
  const named =
    city.places ??
    elements
      .filter((e) => e.type === "node" && tag(e, "place") !== undefined)
      .map((e) => ({
        name: tag(e, "name:en") ?? tag(e, "name")!,
        lat: e.lat!,
        lon: e.lon!,
      }));
  const places = named
    .map(({ name, lat, lon }) => {
      const [x, y] = project(lat, lon);
      return {
        name,
        x: Math.round(x / DETAIL),
        y: Math.round(y / DETAIL),
      };
    })
    .filter(
      (p) => p.x > 20 && p.y > 20 && p.x < TILES_W - 20 && p.y < TILES_H - 20,
    );
  return { terrain, rgb, places, land, snap, buildings: buildings.length };
}

const wanted = process.argv.slice(2);
for (const [key, city] of Object.entries(CITIES)) {
  if (wanted.length > 0 && !wanted.includes(key)) continue;
  const out = build(
    city,
    await loadCity(key, city),
    await loadLand(key, city),
    SHOWN.find((c) => c.key === key)?.sandy === true,
  );
  const mapDir = path.resolve(
    "map-generator/assets/maps",
    city.id.toLowerCase(),
  );
  const layerDir = path.resolve("resources/frontz", key);
  fs.mkdirSync(mapDir, { recursive: true });
  fs.mkdirSync(layerDir, { recursive: true });
  fs.writeFileSync(
    path.join(mapDir, "image.png"),
    encodePng(TILES_W, TILES_H, out.terrain),
  );
  fs.writeFileSync(
    path.join(mapDir, "info.json"),
    JSON.stringify(
      {
        $schema: "../../../info.schema.json",
        id: city.id,
        // Map names are plain ASCII; display_name keeps the accents.
        name: `Frontz ${city.name.normalize("NFD").replace(/\p{M}/gu, "")}`,
        translation_key: `map.${city.id.toLowerCase()}`,
        display_name: city.name,
        categories: ["fictional"],
        description: city.blurb,
        join_waters: city.joinWaters,
        custom_tribes: city.crews,
        nations: city.gangs.map((g) => ({
          name: g.name,
          coordinates: out.snap(g.lat, g.lon),
        })),
      },
      null,
      2,
    ) + "\n",
  );
  fs.writeFileSync(path.join(layerDir, "city.png"), encodePng(W, H, out.rgb));
  fs.writeFileSync(
    path.join(layerDir, "city.json"),
    JSON.stringify(
      {
        name: city.name,
        country: city.country,
        blurb: city.blurb,
        places: out.places,
      },
      null,
      2,
    ) + "\n",
  );
  const landShare = out.land.reduce((a, v) => a + v, 0) / out.land.length;
  console.log(
    `${city.name}: ${out.buildings} buildings, ${out.places.length} places, ${(landShare * 100).toFixed(0)}% land`,
  );
}
