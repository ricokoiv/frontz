import { UnitType } from "@openfront/engine-api/game/GameTypes";
/**
 * Dev only: starts a match from a scenario, or from a moment saved earlier.
 * An editor engine lays the scenario out and its snapshot starts the match.
 */
import type { GameStartInfo } from "@openfront/engine-api/Schemas";
import { loadMapFiles } from "@openfront/shared/GameMapLoader";
import {
  loadCachedTerrainMap,
  terrainMapFileLoader,
} from "../client/TerrainMapFileLoader";
import { WorkerClient } from "../client/WorkerClient";
import type { Match, Staged } from "./match";
import { configOf, gangID, layOut, SCENARIOS } from "./scenarios";

export { SCENARIOS };

const FOE = "FOE00000";

export async function stage(key: string, info: GameStartInfo): Promise<Staged> {
  const s = SCENARIOS[key];
  const config = { ...info.config, ...configOf(s) };
  const { gameMap, gameMapSize } = config;
  const [files, terrain] = await Promise.all([
    loadMapFiles(terrainMapFileLoader, gameMap, gameMapSize),
    loadCachedTerrainMap(gameMap, gameMapSize),
  ]);
  const map = terrain.gameMap;
  const { commands, home } = layOut(s, {
    width: map.width(),
    height: map.height(),
    isLand: (t) => map.isLand(t),
    isShore: (t) => map.isShore(t),
    gangs: files.manifest.nations.map((n) => ({
      name: n.name,
      at: n.coordinates as [number, number],
    })),
  });
  const editor = new WorkerClient(
    { ...info, config, players: [] },
    undefined,
    undefined,
    files,
  );
  let snapshot: Uint8Array;
  try {
    await editor.initialize();
    for (const c of commands) await editor.editorCommand(c);
    snapshot = await editor.snapshot();
  } finally {
    editor.cleanup();
  }
  const players = [...info.players];
  if (s.foe !== undefined)
    players.push({
      clientID: FOE,
      username: files.manifest.nations[1].name,
      clanTag: null,
      isLobbyCreator: false,
    });
  return ready({
    snapshot,
    foe: s.foe === undefined ? undefined : { does: s.foe, home },
    // Rivals can't be attacked for a match's first 5 seconds.
    skip: 50,
    info: {
      ...info,
      config,
      players,
      scenario: {
        id: "SCENARIO",
        version: 0,
        hash: "0".repeat(64),
        assignments: players.map((p, i) => ({
          clientID: p.clientID,
          nationID: gangID(i),
        })),
      },
    },
  });
}

type Saved = Omit<Staged, "act">;

function ready(s: Saved): Staged {
  return { ...s, act: s.foe === undefined ? undefined : foeActs(s.foe) };
}

/** What the scripted rival does this turn. */
function foeActs(foe: NonNullable<Staged["foe"]>): Staged["act"] {
  let turn = 0;
  return (m: Match) => {
    turn++;
    const me = m.me;
    const it = m.view.playerViews().find((p) => p.clientID() === FOE);
    if (me === null || it === undefined || !me.isAlive()) return [];
    if (foe.does === "raid")
      return turn % 200 === 80
        ? [
            {
              type: "build_unit",
              unit: UnitType.AtomBomb,
              tile: foe.home,
              clientID: FOE,
            },
          ]
        : [];
    const at = me.nameLocation();
    return turn % 50 === 30
      ? [
          {
            type: "attack",
            targetID: me.id(),
            troops: it.troops() * 0.3,
            clientID: FOE,
          },
          // For what's left of you across the water.
          ...(at === undefined
            ? []
            : [
                {
                  type: "boat" as const,
                  dst: m.view.ref(Math.round(at.x), Math.round(at.y)),
                  troops: it.troops() * 0.2,
                  clientID: FOE,
                },
              ]),
        ]
      : [];
  };
}

// The browser's own cache holds the one saved moment, so it outlives a reload.
const SAVE = "/frontz-saved-moment";

export async function save(m: Match, city: string) {
  const meta = JSON.stringify({ city, info: m.info, foe: m.staged?.foe });
  const bytes = await m.snapshot();
  const cache = await caches.open("frontz");
  await cache.put(
    SAVE,
    new Response(bytes as Uint8Array<ArrayBuffer>, {
      headers: { meta: encodeURIComponent(meta) },
    }),
  );
}

export async function load(): Promise<{ city: string; staged: Staged } | null> {
  const r = await (await caches.open("frontz")).match(SAVE);
  if (r === undefined) return null;
  const { city, info, foe } = JSON.parse(
    decodeURIComponent(r.headers.get("meta")!),
  );
  // The gangs were handed out before the save.
  delete info.scenario;
  const snapshot = new Uint8Array(await r.arrayBuffer());
  return { city, staged: ready({ info, foe, snapshot }) };
}
