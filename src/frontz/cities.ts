import type { GameMapType } from "@openfront/engine-api/game/GameTypes";

/** A city as the menu shows it. Its map comes from scripts/frontz/cities.ts. */
export interface CityDef {
  key: string;
  mapId: keyof typeof GameMapType;
  name: string;
  blurb: string;
  /** Where the menu's camera rests, in tiles. */
  view: { x: number; y: number };
  /** Its open ground is dry and pale, not a city's grey. */
  sandy?: true;
  /** A station from there, live. Over https and not HLS, or browsers refuse it. */
  radio: { name: string; url: string };
}

export const CITIES: CityDef[] = [
  {
    key: "parnu",
    mapId: "FrontzParnu",
    name: "Pärnu",
    view: { x: 390, y: 600 },
    radio: {
      name: "Tre Raadio Pärnu",
      url: "https://cdn.treraadio.ee/parnu",
    },
    blurb:
      "The whole town, beach to bog, split by one river. Hold the bridges, or cross by boat.",
  },
  {
    key: "tartu",
    mapId: "FrontzTartu",
    name: "Tartu",
    view: { x: 600, y: 450 },
    radio: {
      name: "Raadio Elmar",
      url: "https://router.euddn.net/8103046e16b71d15d692b57c187875c7/elmar.aac",
    },
    blurb:
      "A student town on a slow river. Pick a side, then fight for the bridges.",
  },
  {
    key: "tallinn",
    mapId: "FrontzTallinn",
    name: "Tallinn",
    view: { x: 620, y: 460 },
    radio: {
      name: "Raadio 2",
      url: "https://icecast.err.ee/raadio2.mp3",
    },
    blurb:
      "A walled old town in the middle of everything. Hard to take, harder to leave.",
  },
  {
    key: "newyork",
    mapId: "FrontzNewYork",
    name: "New York",
    view: { x: 450, y: 640 },
    radio: {
      name: "WKCR 89.9",
      url: "https://wkcr.streamguys1.com/live",
    },
    blurb:
      "Four bridges over the East River, none over the Hudson. Whoever holds the crossings holds the city.",
  },
  {
    key: "hongkong",
    mapId: "FrontzHongKong",
    name: "Hong Kong",
    view: { x: 470, y: 262 },
    radio: {
      name: "RTHK Radio 2",
      url: "https://stm2.rthk.hk/radio2",
    },
    blurb:
      "A crowded harbour, a mountain island below it and wild islands beyond. No bridge crosses the harbour, so bring boats.",
  },
  {
    key: "istanbul",
    mapId: "FrontzIstanbul",
    name: "Istanbul",
    view: { x: 420, y: 570 },
    radio: {
      name: "İstanbul'un Sesi",
      url: "https://yayin.radyomadyo.com:9180/stream",
    },
    blurb:
      "Two continents, two bridges, and an inlet through the middle. Shut a crossing and you cut the city in half.",
  },
  {
    key: "stockholm",
    mapId: "FrontzStockholm",
    name: "Stockholm",
    view: { x: 620, y: 440 },
    radio: {
      name: "P4 Stockholm",
      url: "https://live1.sr.se/p4sth-mp3-96",
    },
    blurb:
      "Fourteen islands and a lock between two waters. The bridges decide everything.",
  },
  {
    key: "seoul",
    mapId: "FrontzSeoul",
    name: "Seoul",
    view: { x: 560, y: 500 },
    radio: {
      name: "Verdi Radio",
      url: "https://radio.verthi.me/stream/kr-music.aac",
    },
    blurb:
      "One wide river, mountains all around. Hold your bank, then pick where to cross.",
  },
  {
    key: "pyongyang",
    mapId: "FrontzPyongyang",
    name: "Pyongyang",
    view: { x: 640, y: 430 },
    radio: {
      name: "Voice of Chongro",
      url: "https://stream.zeno.fm/oldwnjuma3duv",
    },
    blurb:
      "One wide river, a smaller one behind it, and islands under the bridges. Hold a bank, then pick where to cross.",
  },
  {
    key: "malta",
    mapId: "FrontzMalta",
    name: "Malta",
    view: { x: 900, y: 580 },
    sandy: true,
    radio: {
      name: "89.7 Bay",
      url: "https://stream.v3.network/proxy/897bay/stream.mp3",
    },
    blurb:
      "Two big islands and a small one between them. No bridges: every crossing is by boat.",
  },
  {
    key: "rio",
    mapId: "FrontzRio",
    name: "Rio",
    view: { x: 470, y: 330 },
    radio: {
      name: "FM O Dia",
      url: "https://wz7.servidoresbrasil.com:8274/stream",
    },
    blurb:
      "Two shores of one huge bay, and a single long bridge between them. Hold it, or land a fleet.",
  },
  {
    key: "floripa",
    mapId: "FrontzFloripa",
    name: "Floripa",
    view: { x: 640, y: 440 },
    radio: {
      name: "Atlântida Florianópolis",
      url: "https://playerservices.streamtheworld.com/api/livestream-redirect/ATL_FLO.mp3",
    },
    blurb:
      "An island city and the mainland, pinched together at one narrow strait. Everyone wants the bridges.",
  },
  {
    key: "bayarea",
    mapId: "FrontzBayArea",
    name: "Bay Area",
    view: { x: 400, y: 340 },
    radio: {
      name: "KALX Berkeley",
      url: "https://stream.kalx.berkeley.edu:8443/kalx-128.mp3",
    },
    blurb:
      "A dozen towns around one bay, and five long bridges between them. Hold a bridge, or go the long way round.",
  },
];
