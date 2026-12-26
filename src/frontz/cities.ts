import type { GameMapType } from "@openfront/engine-api/game/GameTypes";

/** A city as the menu shows it. Its map comes from scripts/frontz/cities.ts. */
export interface CityDef {
  key: string;
  mapId: keyof typeof GameMapType;
  name: string;
  blurb: string;
  /** Where the menu's camera rests, in tiles. */
  view: { x: number; y: number };
}

export const CITIES: CityDef[] = [
  {
    key: "parnu",
    mapId: "FrontzParnu",
    name: "Pärnu",
    view: { x: 450, y: 390 },
    blurb:
      "The whole town, beach to bog, split by one river. No bridges: cross by boat or hold your bank.",
  },
  {
    key: "skrunda",
    mapId: "FrontzSkrunda",
    name: "Skrunda",
    view: { x: 540, y: 500 },
    blurb:
      "One small town, one river. Everybody knows everybody, so nobody can hide.",
  },
  {
    key: "tallinn",
    mapId: "FrontzTallinn",
    name: "Tallinn",
    view: { x: 620, y: 460 },
    blurb:
      "A walled old town in the middle of everything. Hard to take, harder to leave.",
  },
  {
    key: "newyork",
    mapId: "FrontzNewYork",
    name: "New York",
    view: { x: 430, y: 480 },
    blurb:
      "Two boroughs, three bridges. Whoever holds the crossings holds the city.",
  },
  {
    key: "berlin",
    mapId: "FrontzBerlin",
    name: "Berlin",
    view: { x: 560, y: 400 },
    blurb:
      "Wide avenues and open flanks. Take the Spree crossings before someone else does.",
  },
  {
    key: "hongkong",
    mapId: "FrontzHongKong",
    name: "Hong Kong",
    view: { x: 650, y: 262 },
    blurb: "One harbour, no bridges. Cross by boat or hold your shore.",
  },
  {
    key: "zurich",
    mapId: "FrontzZurich",
    name: "Zürich",
    view: { x: 560, y: 480 },
    blurb:
      "Lake, airport and every town between. No one block matters, but every road does.",
  },
  {
    key: "stockholm",
    mapId: "FrontzStockholm",
    name: "Stockholm",
    view: { x: 620, y: 440 },
    blurb:
      "Fourteen islands and a lock between two waters. The bridges decide everything.",
  },
  {
    key: "seoul",
    mapId: "FrontzSeoul",
    name: "Seoul",
    view: { x: 560, y: 500 },
    blurb:
      "One wide river, mountains all around. Hold your bank, then pick where to cross.",
  },
];
