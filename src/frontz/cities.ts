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
    key: "tartu",
    mapId: "FrontzTartu",
    name: "Tartu",
    view: { x: 600, y: 450 },
    blurb:
      "A student town on a slow river. Pick a side, then fight for the bridges.",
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
    key: "hongkong",
    mapId: "FrontzHongKong",
    name: "Hong Kong",
    view: { x: 650, y: 262 },
    blurb: "One harbour, no bridges. Cross by boat or hold your shore.",
  },
  {
    key: "istanbul",
    mapId: "FrontzIstanbul",
    name: "Istanbul",
    view: { x: 420, y: 570 },
    blurb:
      "Two continents, two bridges, and an inlet through the middle. Shut a crossing and you cut the city in half.",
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
  {
    key: "copenhagen",
    mapId: "FrontzCopenhagen",
    name: "Copenhagen",
    view: { x: 600, y: 450 },
    blurb:
      "One harbour down the middle, canals and lakes on the sides. Hold a bridge or bring a boat.",
  },
  {
    key: "malta",
    mapId: "FrontzMalta",
    name: "Malta",
    view: { x: 900, y: 580 },
    blurb:
      "Two big islands and a small one between them. No bridges: every crossing is by boat.",
  },
];
