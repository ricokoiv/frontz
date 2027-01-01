/** How to play: a dialog with pictures from a real match and what cash buys. */
import { UnitType } from "@openfront/engine-api/game/GameTypes";
import { html, nothing, svg, type TemplateResult } from "lit";
import { translateText } from "../client/Translate";
import { isDay } from "./day";
import { glyph } from "./icons";
import "./guide.css";

/** What the first of each costs. tests/FrontzGuide.test.ts holds them to the engine. */
export const PRICES: Record<string, number> = {
  [UnitType.City]: 125_000,
  [UnitType.Factory]: 125_000,
  [UnitType.Port]: 125_000,
  [UnitType.DefensePost]: 50_000,
  [UnitType.SAMLauncher]: 1_500_000,
  [UnitType.MissileSilo]: 1_000_000,
  raid: 750_000,
  sleepers: 500_000,
  speedboat: 250_000,
  sweep: 5_000_000,
};

export interface Item {
  icon: string;
  name: string;
  price: string;
  does: string;
  /** What the dock's short description leaves out. */
  more: string;
  /** What an upgrade gives, for a building. */
  upgrade?: TemplateResult;
}

const t = (key: string, params?: Record<string, string>) =>
  translateText(`frontz.guide_${key}`, params);

/** A picture that fades into the page, with its words under it. */
const shot = (
  name: "land" | "ring" | "build" | "raid",
  text = name as string,
) =>
  html`<figure class=${name}>
    <div>
      <img
        src=${new URL(`./guide/${name}-${isDay() ? "day" : "night"}.webp`, import.meta.url).href}
        alt=${t(`${name}_alt`)}
        loading="lazy"
        draggable="false"
      />
    </div>
    <figcaption><b>${t(`${name}_title`)}</b> ${t(text)}</figcaption>
  </figure>`;

const list = (items: Item[]) =>
  html`<ul>
    ${items.map(
      (i) =>
        html`<li>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            ${svg`<path d=${i.icon} />`}
          </svg>
          <h3>${i.name}</h3>
          <span class="num">${i.price}</span>
          <p>${i.does}. ${i.more}${i.upgrade ?? nothing}</p>
        </li>`,
    )}
  </ul>`;

const KEYS = [
  ["W A S D", "move"],
  ["Q E", "zoom"],
  ["1 – 0", "pick"],
  ["− =", "share"],
  ["Esc", "cancel"],
  ["Space", "terrain"],
  ["T", "terrain_stay"],
  ["C", "home"],
  ["P", "pause"],
  ["V F", "speed"],
  ["R", "emoji"],
  ["U", "style"],
  ["N", "day"],
  ["M", "mute"],
  ["H", "guide"],
];

const find = () => document.querySelector<HTMLDialogElement>("#guide")!;
export const openGuide = () => {
  find().showModal();
  find().scrollTop = 0;
};

export const guide = (o: {
  buildings: Item[];
  moves: Item[];
  /** Percent of the city that wins. */
  goal: number;
  touch: boolean;
  closed: () => void;
  /** Starts the tutorial, where that's possible. */
  learn?: () => void;
}) =>
  html`<dialog
    id="guide"
    class="guide"
    aria-labelledby="guide-title"
    @close=${o.closed}
  >
    <article>
      <button
        type="button"
        class="shut"
        aria-label=${translateText("frontz.close")}
        @click=${() => find().close()}
      >
        ${glyph("x")}
      </button>
      <header>
        <h2 id="guide-title">${t("title")}</h2>
        <p>${t("goal", { goal: String(o.goal) })}</p>
        ${
          o.learn === undefined
            ? ""
            : html`<div class="learn">
                <button
                  type="button"
                  class="primary"
                  @click=${() => {
                    find().close();
                    o.learn!();
                  }}
                >
                  ${translateText("frontz.learn")}
                </button>
                <p>${translateText("frontz.learn_does")}</p>
              </div>`
        }
      </header>
      <div class="pair">
        ${shot("land")}${shot("ring", o.touch ? "ring_touch" : "ring")}
      </div>
      <section>${shot("build")}${list(o.buildings)}</section>
      <section class="moves">${shot("raid")}${list(o.moves)}</section>
      ${
        o.touch
          ? ""
          : html`<dl>
              ${KEYS.map(
                ([key, does]) =>
                  html`<div>
                    <dt><kbd>${key}</kbd></dt>
                    <dd>${t(`key_${does}`)}</dd>
                  </div>`,
              )}
            </dl>`
      }
    </article>
  </dialog>`;
