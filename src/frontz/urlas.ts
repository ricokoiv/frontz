/**
 * The Urlas Room style, for any city: a mixtape crew from Pärnu. The rules stay the same, but
 * what you build and pull is theirs. Texts are the `urlas_` keys in en.json.
 */
import { UnitType } from "@openfront/engine-api/game/GameTypes";
import "./urlas.css";

export const URLAS_ICONS: Partial<Record<string, string>> = {
  // A tracksuit top, zipped up.
  [UnitType.City]:
    "M9 4 4 6.500 2 17h4l1-5v8h10v-8l1 5h4L20 6.500 15 4M9 4c.500 2.500 5.500 2.500 6 0M12 6v14",
  // An empty bottle on its way back.
  [UnitType.Factory]:
    "M9.500 3h4M10 3v3.500C8 8 7.500 9 7.500 11v10h8V11c0-2-.500-3-2.500-4.500V3M18.500 9.500a6 6 0 0 1 0 8M20.500 9l-2.200.300.300 2.300M7.500 12.500h8M7.500 17h8",
  // Goldmine, by water.
  [UnitType.Port]:
    "M10.500 2h3M11 2v2.500C9.300 5.500 9 6.500 9 8v8M13 2v2.500c1.700 1 2 2 2 3.500v8M9 9h6M9 13h6M2.500 15.500 5 20h14l2.500-4.500z",
  // A deck: record and tonearm.
  [UnitType.DefensePost]:
    "M2.500 5h19v14h-19zM9.500 16.500a4.500 4.500 0 1 0 0-9 4.500 4.500 0 0 0 0 9M9.500 12.100v-.200M18 7.500v5.500l-2.500 3",
  // A house with a heart in it.
  [UnitType.SAMLauncher]:
    "M3 11.500 12 4l9 7.500M5.500 10v10h13V10M12 17.500c-4-2.500-3-5.500-1.300-5.500.800 0 1.300.800 1.300.800s.500-.800 1.300-.800c1.700 0 2.700 3-1.300 5.500",
  // A phone, already ringing the police.
  [UnitType.MissileSilo]:
    "M5 4h4l1.500 4.500L8 10.500c1 2.500 3 4.500 5.500 5.500l2-2.500L20 15v4c0 1-1 2-2 2C10 20.500 3.500 14 3 6c0-1 1-2 2-2M14 4.500a6 6 0 0 1 5.500 5.500",
  // A speaker, crossed out.
  raid: "M4 9.500v5h3.500L13 19V5L7.500 9.500zM16.500 9.500l5 5M21.500 9.500l-5 5",
  // A stage, crossed out.
  sweep: "M3 20V8l9-4.500L21 8v12M3 8h18M2 20h20M9 11.500l6 6M15 11.500l-6 6",
  // Through the door.
  sleepers:
    "M11 3.500h9v17h-9M11 3.500v4M11 16.500v4M3 12h11M10.500 8.500 14 12l-3.500 3.500",
  // A boat with a mast, on the air.
  speedboat:
    "M2.500 15h19l-3 5H5.500zM12 15V7.500M9.500 15l2.500-7.500 2.500 7.500M8.500 9.500a4.500 4.500 0 0 1 0-6M15.500 9.500a4.500 4.500 0 0 0 0-6",
};

/** A 1.5 litre bottle, filled, in a 9 by 21 box. */
export const BOTTLE =
  "M3 0h3v3c0 1.500 3 2.500 3 6v2.500l-.600.800.600.800V19c0 1.300-.600 2-1.500 2h-6C.600 21 0 20.300 0 19v-5.900l.600-.800L0 11.500V9c0-3.500 3-4.500 3-6z";
