/**
 * The cities of Frontz. To add one: add an entry, then
 * `npm run cities -- <key>`.
 *
 * All gangs are fictional. Keep it that way: no real gang, club or family names.
 */
export interface City {
  /** GameMapType key; the lowercase form is the map's folder. */
  id: string;
  name: string;
  country: string;
  /** Centre of the map. */
  lat: number;
  lon: number;
  /** Ground covered by one tile. 4 unless the city needs more room. */
  metresPerTile?: number;
  /** A town of houses: apartment blocks from 14 m count as its towers. */
  lowRise?: boolean;
  blurb: string;
  gangs: { name: string; lat: number; lon: number }[];
  /** Names to show, where the map data has no quarters. */
  places?: { name: string; lat: number; lon: number }[];
  /** Small crews that hold a few blocks each. */
  crews: string[];
}

export const TILES_W = 1200;
export const TILES_H = 900;
const METRES_PER_TILE = 4;
export const scaleOf = (c: City) => c.metresPerTile ?? METRES_PER_TILE;

export const CITIES: Record<string, City> = {
  newyork: {
    id: "FrontzNewYork",
    name: "New York",
    country: "United States",
    lat: 40.7125,
    lon: -73.9945,
    blurb:
      "Two boroughs, three bridges. Whoever holds the crossings holds the city.",
    gangs: [
      { name: "Bowery Saints", lat: 40.7225, lon: -73.9935 },
      { name: "Canal Street Union", lat: 40.7195, lon: -74.0035 },
      { name: "Battery Park Firm", lat: 40.7075, lon: -74.0135 },
      { name: "Two Bridges Set", lat: 40.7115, lon: -73.9945 },
      { name: "Avenue C Kings", lat: 40.7225, lon: -73.9785 },
      { name: "Dumbo Exchange", lat: 40.7022, lon: -73.9875 },
      { name: "Navy Yard Crew", lat: 40.6995, lon: -73.9725 },
      { name: "Court Street Social", lat: 40.6985, lon: -73.993 },
    ],
    crews: [
      "Ludlow Boys",
      "Eldridge Six",
      "Mott Street Runners",
      "Pike Slip Crew",
      "Orchard Lot",
      "Hudson Nights",
      "Jay Street Few",
      "Water Street Set",
      "Myrtle Line",
      "Delancey Late",
      "Grand Street Ten",
      "Pier 35",
      "Rivington Row",
      "Henry Street",
      "Fulton Hands",
      "Tillary Crew",
      "Vandam Heads",
      "Spring Street",
      "Gold Street",
      "Cherry Block",
    ],
  },
  berlin: {
    id: "FrontzBerlin",
    name: "Berlin",
    country: "Germany",
    lat: 52.5115,
    lon: 13.4085,
    blurb:
      "Wide avenues and open flanks. Take the Spree crossings before someone else does.",
    gangs: [
      { name: "Kotti Kollektiv", lat: 52.4995, lon: 13.4185 },
      { name: "Spree Syndikat", lat: 52.5125, lon: 13.4225 },
      { name: "Alex Nord", lat: 52.5225, lon: 13.4135 },
      { name: "Torstrasse Klub", lat: 52.5275, lon: 13.3965 },
      { name: "Checkpoint Firma", lat: 52.5075, lon: 13.3905 },
      { name: "Ostbahn Jungs", lat: 52.5105, lon: 13.4375 },
      { name: "Potsdamer Ring", lat: 52.5085, lon: 13.3775 },
      { name: "Moritzplatz Crew", lat: 52.5035, lon: 13.4105 },
    ],
    crews: [
      "Oranien Eck",
      "Linien Bande",
      "Adalbert Acht",
      "Mehringhof",
      "Kanal Nacht",
      "Jannowitz Jungs",
      "Wall Street West",
      "Hackesche Zehn",
      "Admiral Block",
      "Rosenthaler Runde",
      "Koepenicker",
      "Leipziger Lot",
      "Museumsinsel Crew",
      "Karl Marx Allee",
      "Dresdener Hof",
      "Mohren Eck",
      "Ritter Gang",
      "Heine Strasse",
      "Volkspark Crew",
      "Prinzen Bande",
    ],
  },
  hongkong: {
    id: "FrontzHongKong",
    name: "Hong Kong",
    country: "China",
    lat: 22.2915,
    lon: 114.1715,
    blurb: "One harbour, no bridges. Cross by boat or hold your shore.",
    gangs: [
      { name: "Temple Street Club", lat: 22.3045, lon: 114.1705 },
      { name: "Ferry Pier Firm", lat: 22.296, lon: 114.1725 },
      { name: "Hung Hom Works", lat: 22.3045, lon: 114.1845 },
      { name: "Canton Road Circle", lat: 22.3015, lon: 114.1675 },
      { name: "Central Escalator Set", lat: 22.2825, lon: 114.1545 },
      { name: "Wan Chai Lanterns", lat: 22.2775, lon: 114.1725 },
      { name: "Causeway Nine", lat: 22.2795, lon: 114.1845 },
      { name: "Admiralty House", lat: 22.2785, lon: 114.1645 },
    ],
    crews: [
      "Jordan Late",
      "Nathan Neon",
      "Lockhart Lot",
      "Hennessy Few",
      "Tramline Boys",
      "Pier Seven",
      "Wing Lok Row",
      "Hollywood Road",
      "Lan Kwai Heads",
      "Chatham Block",
      "Granville Crew",
      "Mody Street",
      "Gloucester Run",
      "Jaffe Road",
      "Queens Road East",
      "Austin Set",
      "Kimberley Ten",
      "Haiphong Hands",
      "Peel Street",
      "Tin Hau Side",
    ],
  },
  tallinn: {
    id: "FrontzTallinn",
    name: "Tallinn",
    country: "Estonia",
    lat: 59.439,
    lon: 24.7455,
    blurb:
      "A walled old town in the middle of everything. Hard to take, harder to leave.",
    gangs: [
      { name: "Kalamaja Kutid", lat: 59.4475, lon: 24.7325 },
      { name: "Vanalinna Vennad", lat: 59.4375, lon: 24.7455 },
      { name: "Sadama Grupp", lat: 59.4425, lon: 24.7605 },
      { name: "Telliskivi Klubi", lat: 59.4395, lon: 24.7285 },
      { name: "Rotermanni Kompanii", lat: 59.4365, lon: 24.7565 },
      { name: "Kadrioru Ring", lat: 59.436, lon: 24.7805 },
      { name: "Juhkentali Jõuk", lat: 59.4275, lon: 24.7615 },
      { name: "Kassisaba Crew", lat: 59.4315, lon: 24.7325 },
    ],
    crews: [
      "Balti Jaam",
      "Kopli Trammid",
      "Viru Nurk",
      "Linnahalli Öö",
      "Pikk Street",
      "Noblessner Nine",
      "Tartu Maantee",
      "Pelgulinna Poisid",
      "Raua Rida",
      "Gonsiori Few",
      "Toompea Late",
      "Liivalaia Lot",
      "Uus Maailm",
      "Tatari Block",
      "Koidu Crew",
      "Lennusadam",
      "Suur Patarei",
      "Narva Side",
      "Kreutzwaldi",
      "Veerenni Ten",
    ],
  },
  parnu: {
    id: "FrontzParnu",
    name: "Pärnu",
    country: "Estonia",
    // The whole town, limit to limit: 8.9 by 8.3 km.
    lat: 58.379,
    lon: 24.5278,
    metresPerTile: 9.4,
    lowRise: true,
    blurb:
      "The whole town, beach to bog, split by one river. Hold the bridges and you hold summer.",
    gangs: [
      { name: "Kesklinna Klubi", lat: 58.3847, lon: 24.5012 },
      { name: "Rannarajooni Ring", lat: 58.3765, lon: 24.4993 },
      { name: "Vana-Pärnu Vennad", lat: 58.3855, lon: 24.4688 },
      { name: "Ülejõe Grupp", lat: 58.4008, lon: 24.4848 },
      { name: "Rääma Rahvas", lat: 58.3951, lon: 24.5278 },
      { name: "Mai Kvartal", lat: 58.3713, lon: 24.5415 },
      { name: "Raeküla Kutid", lat: 58.3569, lon: 24.5632 },
      { name: "Tammiste Kompanii", lat: 58.3845, lon: 24.5639 },
    ],
    crews: [
      "Rüütli Rida",
      "Eeslinna Öö",
      "Lodja Poisid",
      "Papiniidu Few",
      "Muuli Crew",
      "Riia Maantee",
      "Suvituse Set",
      "Mere Puiestee",
      "Kuninga Nurk",
      "Tallinna Värav",
      "Jannseni Lot",
      "Haapsalu Side",
      "Vallikääru Ten",
      "Ranna Rulad",
      "Supeluse Late",
      "Liiva Block",
      "Savi Tänav",
      "Sauga Suu",
      "Aisa Nurk",
      "Jahtklubi Nine",
    ],
  },
  skrunda: {
    id: "FrontzSkrunda",
    name: "Skrunda",
    country: "Latvia",
    // The town, the fish ponds and Ciecere: 6 by 4.5 km.
    lat: 56.678,
    lon: 22.022,
    metresPerTile: 5,
    lowRise: true,
    blurb:
      "One small town, one river. Everybody knows everybody, so nobody can hide.",
    places: [
      { name: "Centrs", lat: 56.6762, lon: 22.0158 },
      { name: "Stacija", lat: 56.6808, lon: 22.0118 },
      { name: "Estrāde", lat: 56.6728, lon: 22.0262 },
      { name: "Lidlauks", lat: 56.6845, lon: 21.997 },
      { name: "Zivju dīķi", lat: 56.6705, lon: 21.98 },
      { name: "Venta", lat: 56.6731, lon: 22.0085 },
      { name: "Ciecere", lat: 56.6792, lon: 22.0605 },
      { name: "Kušaiņi", lat: 56.684, lon: 22.052 },
      { name: "Krievu kalns", lat: 56.67, lon: 22.0451 },
    ],
    gangs: [
      { name: "Centra Bass", lat: 56.6765, lon: 22.0185 },
      { name: "Stacijas Ritms", lat: 56.6825, lon: 22.0125 },
      { name: "Ventas Krasts", lat: 56.6712, lon: 22.0165 },
      { name: "Lidlauka Reivs", lat: 56.689, lon: 21.9985 },
      { name: "Zivju Kompanija", lat: 56.6665, lon: 21.99 },
      { name: "Skrundas Disko", lat: 56.6745, lon: 21.998 },
      { name: "Ciecere Nights", lat: 56.6785, lon: 22.0595 },
      { name: "Kalna Afterparty", lat: 56.6675, lon: 22.043 },
    ],
    crews: [
      "Warm Beer",
      "No Requests",
      "One More Track",
      "Lost Lighter",
      "Aux Cord",
      "Low End",
      "Side B",
      "Last Bottle",
      "Bottle Return",
      "Red Line",
      "Hot Cue",
      "Loop Roll",
      "Zip Up",
      "Track Pants",
      "Sunrise Set",
      "Encore",
      "Bass Bin Boys",
      "Cap Collectors",
      "Wrong Speed",
      "Taxi At Six",
    ],
  },
};
