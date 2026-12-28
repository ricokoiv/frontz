/** Day mode: the same city in daylight, black on white. */
import type { Rgb } from "./render";

// index.html sets it before the first paint.
const root = document.documentElement;

export const isDay = () => root.hasAttribute("data-day");

export function toggleDay() {
  const day = root.toggleAttribute("data-day");
  localStorage.setItem("frontz-day", day ? "1" : "0");
  tintBar();
}

/** A phone's browser colours its own bar to match the page. */
export function tintBar() {
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content =
    isDay() ? "#ffffff" : "#000000";
}

/**
 * Colours are written for the night. By day the greys turn over, so white is
 * black, and the pastels deepen until they stand out on a pale map.
 */
export function byLight(c: Rgb): Rgb {
  if (!isDay()) return c;
  const [r, g, b] = c;
  if (r === g && g === b) return [255 - r, 255 - g, 255 - b];
  const pale = Math.min(r, g, b) * 0.6;
  return [Math.round(r - pale), Math.round(g - pale), Math.round(b - pale)];
}

/** Does something in this light, before the page is drawn again. */
export function inLight<T>(light: "day" | "night", what: () => T): T {
  const day = isDay();
  root.toggleAttribute("data-day", light === "day");
  try {
    return what();
  } finally {
    root.toggleAttribute("data-day", day);
  }
}
