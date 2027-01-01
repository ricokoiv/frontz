/** Matches kept in the browser's own cache: at 2 MB they're too big for localStorage. */
import { GameStartInfoSchema } from "@openfront/engine-api/Schemas";
import {
  readVersioned,
  SnapshotError,
  snapshotType,
} from "@openfront/engine-lib/snapshot/SnapshotType";
import { assetUrl } from "@openfront/shared/AssetUrls";
import { z } from "zod";
import { CITIES } from "./cities";
import { HistorySchema, type Kept } from "./history";
import type { Staged } from "./match";
import type { Tutor } from "./tutor";

/** `match` is the autosave, `moment` the one kept by hand in development. */
type Slot = "match" | "moment";
export type Save = {
  city: string;
  /** What the tutor has seen so far. */
  mistakes?: Tutor["totals"];
  /** How often the player clicked so far. */
  clicks?: number;
  /** How it went so far. */
  history?: Kept;
} & Pick<Staged, "info" | "foe" | "snapshot">;

/**
 * What goes with the engine's snapshot, whose records have versions and
 * migrations of their own. To change the layout here or there, by more than an
 * optional field, raise the version, add a migration from the one before and keep a save for the test
 * (tests/FrontzSaves.test.ts).
 */
const META = snapshotType({
  name: "Save",
  version: 1,
  schema: z.object({
    city: z.string(),
    /** The terrain it was played on, see mapOf. */
    map: z.string().optional(),
    info: GameStartInfoSchema,
    foe: z
      .object({ does: z.enum(["raid", "attack"]), home: z.number() })
      .optional(),
    mistakes: z.record(z.string(), z.number()).optional(),
    clicks: z.number().optional(),
    history: HistorySchema.optional(),
  }),
});

/** The address of a city's terrain, which in a release changes with what's in it. */
const mapOf = (city: string) => {
  const id = CITIES.find((c) => c.key === city)?.mapId.toLowerCase();
  return assetUrl(`maps/${id}/map.bin`);
};

const at = (slot: Slot) => `/frontz-saved-${slot}`;

export async function save(slot: Slot, { snapshot, ...meta }: Save) {
  const cache = await caches.open("frontz");
  await cache.put(
    at(slot),
    new Response(snapshot as Uint8Array<ArrayBuffer>, {
      headers: {
        meta: encodeURIComponent(
          JSON.stringify({ v: META.version, map: mapOf(meta.city), ...meta }),
        ),
      },
    }),
  );
}

/** Throws a SnapshotError if this build can't read it. */
export async function load(slot: Slot): Promise<Save | null> {
  const r = await (await caches.open("frontz")).match(at(slot));
  if (r === undefined) return null;
  // The first ones had no version.
  const { v = 1, ...d } = JSON.parse(
    decodeURIComponent(r.headers.get("meta")!),
  );
  const meta = readVersioned(META, { v, d });
  // Every city but Tallinn was redrawn since saves without their map.
  if (
    meta.map === undefined
      ? meta.city !== "tallinn"
      : meta.map !== mapOf(meta.city)
  )
    throw new SnapshotError("The map has changed since this save");
  // The gangs were handed out before the save.
  delete meta.info.scenario;
  return { ...meta, snapshot: new Uint8Array(await r.arrayBuffer()) };
}

const CARD = "/frontz-saved-card";

/** The card of the last win, as the picture it's shared as: one opens in any build. */
export async function saveWin(card: File) {
  const cache = await caches.open("frontz");
  await cache.put(CARD, new Response(card, { headers: { name: card.name } }));
}

export async function loadWin(): Promise<File | null> {
  const r = await (await caches.open("frontz")).match(CARD);
  if (r === undefined) return null;
  const name = r.headers.get("name")!;
  return new File([await r.blob()], name, { type: "image/png" });
}

export async function drop(slot: Slot) {
  await (await caches.open("frontz")).delete(at(slot));
}
