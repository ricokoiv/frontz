/**
 * Dev only: a panel to get to any screen or moment of the game quickly. It
 * opens with the key left of the 1. Its words aren't translated: no player
 * ever sees it.
 */
import { html, nothing, render } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { translateText } from "../client/Translate";
import { Lobby, MAX_PLAYERS, type LobbyEvents } from "./lobby";
import type { Match } from "./match";
import { SCENARIOS } from "./scenarios";

interface Game {
  readonly match: Match | null;
  readonly lobby: Lobby | null;
  events: LobbyEvents;
  jump(state: string): Promise<void>;
  /** Puts this lobby and message on the menu, in place of what is there. */
  show(lobby: Lobby | null, problem?: string): void;
  /** Opens a lobby, or joins the one this invite leads to. */
  enter(invite?: string): Promise<void>;
  paint(): void;
}

/** A guest in a lobby that isn't there, so it stays as it's put. */
function pretend(events: LobbyEvents, players: number, lost = false) {
  const nobody = () => {};
  const wire = {
    me: "peer1",
    send: nobody,
    ping: async () => 42,
    onData: nobody,
    onJoin: nobody,
    onLeave: nobody,
    close: nobody,
  };
  const keys = { who: "me", sign: async () => "", check: async () => false };
  const lobby = new Lobby(wire, "peer0", events, keys);
  lobby.seats = Array.from({ length: players }, (_, i) => ({
    peer: `peer${i}`,
    name: `Test gang ${i + 1}`,
    color: i % 6,
    side: i % 2,
    wins: i % 3,
    ready: i % 2 === 0,
    who: `${i}`,
  }));
  lobby.lost = lost;
  // Its host counts as connected, so that it has a ping.
  lobby["wire"].onJoin("peer0");
  return lobby;
}

const text = (key: string) => translateText(`frontz.lobby_${key}`);

const SCREENS: Record<string, (g: Game) => void> = {
  Connecting: (g) => g.show(pretend(g.events, 0)),
  "Still looking": (g) => g.show(pretend(g.events, 0), text("unreached")),
  "Connection lost": (g) => g.show(pretend(g.events, 3, true)),
  "Two in the lobby": (g) => g.show(pretend(g.events, 2)),
  "Full lobby": (g) => g.show(pretend(g.events, MAX_PLAYERS)),
  "Broken invite": (g) => g.show(null, "That invite link is incomplete"),
  "Lobby gone": (g) => g.show(null, text("gone")),
  "Start screen": (g) => g.show(null),
};

export function devPanel(g: Game) {
  const root = document.createElement("div");
  root.hidden = true;
  document.body.append(root);

  const button = (
    label: string,
    click: () => unknown,
    off = false,
    on = false,
  ) =>
    html`<button
      type="button"
      ?disabled=${off}
      aria-pressed=${on}
      @click=${async () => {
        await click();
        g.paint();
        draw();
      }}
    >
      ${label}
    </button>`;

  /** Friends are the game in a frame, each a player of their own. */
  let friends: { id: number; invite: string }[] = [];
  let added = 0;
  /** The lobby this tab dropped out of. */
  let dropped = "";
  const frameOf = (id: number) =>
    root.querySelector<HTMLIFrameElement>(`iframe[name="friend${id}"]`);

  async function addFriend() {
    if (g.lobby === null) await g.enter();
    if (g.lobby === null) return;
    friends = [...friends, { id: ++added, invite: g.lobby.invite }];
  }

  /** Gone without a word, as if the connection broke. */
  function drop() {
    // Without a reload this tab keeps its id, and would take itself for the
    // host in the link. So the link names nobody, and whoever hosts answers.
    dropped = `${g.lobby!.invite.split(".")[0]}.nobody`;
    g.lobby!["wire"].send = () => {};
    g.show(null);
  }

  async function comeBack() {
    await g.enter(dropped);
    dropped = "";
  }

  function draw() {
    const m = g.match;
    const guest = m?.shared?.host === false;
    render(
      html`<style>
          .dev {
            position: fixed;
            top: 80px;
            right: 16px;
            z-index: 10;
            width: 290px;
            max-height: calc(100vh - 96px);
            overflow: auto;
            padding: 14px;
            background: var(--glass);
            border-top: 3px solid var(--slowing);
            font-size: 13px;
            line-height: 18px;
          }
          .dev h3 {
            margin: 12px 0 6px;
            font-weight: 700;
          }
          .dev h3:first-of-type {
            margin-top: 0;
          }
          .dev div {
            display: flex;
            flex-wrap: wrap;
            gap: 4px;
          }
          .dev button {
            padding: 4px 8px;
            background: var(--tile);
            text-align: left;
          }
          .dev button[aria-pressed="true"] {
            background: var(--white);
            color: var(--black);
          }
          .dev button:disabled {
            opacity: 0.4;
          }
          .friends {
            position: fixed;
            top: 64px;
            left: 16px;
            z-index: 10;
            display: flex;
            gap: 8px;
          }
          .friends figure {
            margin: 0;
            background: var(--glass);
            border-top: 3px solid var(--slowing);
          }
          .friends figcaption {
            display: flex;
            align-items: center;
            gap: 4px;
            padding: 6px;
            font-size: 13px;
          }
          .friends button {
            padding: 2px 8px;
            background: var(--tile);
          }
          .friends iframe {
            display: block;
            /* A phone, at about half its size. */
            width: 375px;
            height: 667px;
            border: 0;
            zoom: 0.55;
          }
          .dev p {
            margin-top: 6px;
            color: var(--soft);
          }
        </style>
        <section class="dev" aria-label="Developer tools">
          <h3>Test matches</h3>
          <div>
            ${Object.entries(SCENARIOS).map(([key, s]) =>
              button(s.name, () => g.jump(key)),
            )}
          </div>
          <h3>This moment</h3>
          <div>
            ${button("Save", () => g.jump("save"), m === null)}
            ${button("Go back to it", () => g.jump("saved"))}
          </div>
          <h3>Time</h3>
          <div>
            ${button(
              m?.paused ? "Resume" : "Pause",
              () => (m!.paused = !m!.paused),
              m === null || guest,
            )}
            ${[1, 5, 99].map((n) =>
              button(
                n === 99 ? "Fastest" : `${n}×`,
                () => (m!.speed = n),
                m === null || guest,
                m?.speed === n,
              ),
            )}
          </div>
          ${guest ? html`<p>The host's tab sets the time.</p>` : nothing}
          <h3>Screens</h3>
          <div>
            ${Object.entries(SCREENS).map(([name, put]) =>
              button(name, () => put(g)),
            )}
          </div>
          <h3>Friends</h3>
          <div>
            ${button("Add a friend", addFriend, m !== null)}
            ${
              dropped !== "" && g.lobby === null
                ? button("Come back", comeBack)
                : button(
                    g.lobby?.host ? "Drop the host (you)" : "Drop out",
                    drop,
                    g.lobby === null,
                  )
            }
          </div>
        </section>
        <div class="friends">
          ${repeat(
            friends,
            (f) => f.id,
            (f) =>
              html`<figure>
                <figcaption>
                  Friend ${f.id}
                  ${button("Reload", () => frameOf(f.id)?.contentWindow?.location.reload())}
                  ${button("Drop", () => {
                    friends = friends.filter((o) => o !== f);
                  })}
                </figcaption>
                <iframe
                  name="friend${f.id}"
                  title="Friend ${f.id}"
                  src="${location.pathname}?friend=${f.id}#join=${f.invite}"
                ></iframe>
              </figure>`,
          )}
        </div>`,
      root,
    );
  }

  addEventListener("keydown", (e) => {
    // The same key has another code on some Mac keyboards.
    if (e.code !== "Backquote" && e.code !== "IntlBackslash") return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.target as Element).closest("input, textarea")) return;
    root.hidden = !root.hidden;
    draw();
  });
  setInterval(() => {
    if (!root.hidden) draw();
  }, 500);
}
