/** Matches kept in the browser's own cache: at 2 MB they're too big for localStorage. */
import { GameStartInfoSchema } from "@openfront/engine-api/Schemas";
import {
  readVersioned,
  snapshotType,
} from "@openfront/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import type { Staged } from "./match";
import type { Tutor } from "./tutor";

/** `match` is the autosave, `moment` the one kept by hand in development. */
type Slot = "match" | "moment";
export type Save = {
  city: string;
  /** What the tutor has seen so far. */
  mistakes?: Tutor["totals"];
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
    info: GameStartInfoSchema,
    foe: z
      .object({ does: z.enum(["raid", "attack"]), home: z.number() })
      .optional(),
    mistakes: z.record(z.string(), z.number()).optional(),
  }),
});

const at = (slot: Slot) => `/frontz-saved-${slot}`;

export async function save(slot: Slot, { snapshot, ...meta }: Save) {
  const cache = await caches.open("frontz");
  await cache.put(
    at(slot),
    new Response(snapshot as Uint8Array<ArrayBuffer>, {
      headers: {
        meta: encodeURIComponent(JSON.stringify({ v: META.version, ...meta })),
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
  // The gangs were handed out before the save.
  delete meta.info.scenario;
  return { ...meta, snapshot: new Uint8Array(await r.arrayBuffer()) };
}

export async function drop(slot: Slot) {
  await (await caches.open("frontz")).delete(at(slot));
}
