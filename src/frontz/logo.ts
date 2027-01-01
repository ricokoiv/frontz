import { BLOCKS, type Cols, namePath, type Progress } from "./plots";

const calm = matchMedia("(prefers-reduced-motion: reduce)");

/**
 * In seconds: a step with the wait after it, how long its wave spreads, as
 * long as turf over the map (previewTurf), and how long one point moves once
 * the wave is there.
 */
const STEP = 2.5;
const WAVE = 1.4;
const MOVE = 0.7;

/** From 0 to 1, with its speed and its change of speed 0 at both ends. */
const ease = (p: number) => p * p * p * (p * (p * 6 - 15) + 10);

/** A random pose that leans the other way from this one, so that a step shows. */
const another = (pose: number) =>
  Math.floor(Math.random() * 20_000) * 2 + (1 - (pose & 1));

/**
 * The logo, which goes from one random pose to the next in waves. `cols` is how
 * many letters stand side by side: 2, 3 or 6. `skew` and `speed` are 1 as
 * designed.
 */
class FrontzLogo extends HTMLElement {
  private frame = 0;
  private last = 0;
  /** Seconds into this step. It starts with the wait. */
  private time = WAVE + MOVE;
  private from = another(0);
  private to = this.from;
  /** Where in the name the wave starts, from 0 to 1. */
  private start = 0;

  connectedCallback() {
    this.setAttribute("role", "img");
    this.setAttribute("aria-label", "Frontz");
    const { w, h } = BLOCKS[this.cols];
    this.innerHTML = `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd"/></svg>`;
    this.last = performance.now();
    this.tick(this.last);
  }

  disconnectedCallback() {
    cancelAnimationFrame(this.frame);
  }

  private get cols() {
    return Number(this.getAttribute("cols") ?? 6) as Cols;
  }

  private tick = (now: number) => {
    const number = (name: string) => Number(this.getAttribute(name) ?? 1);
    if (!calm.matches)
      this.time += ((now - this.last) / 1000) * number("speed");
    this.last = now;
    if (this.time >= STEP) {
      // A tab that was hidden for long takes one step, not all it missed.
      this.time %= STEP;
      this.from = this.to;
      this.to = another(this.from);
      this.start = Math.random();
    }
    const { w, h } = BLOCKS[this.cols];
    const start = this.start * w;
    const furthest = Math.hypot(Math.max(start, w - start), h / 2);
    const wave: Progress = (x, y) => {
      // Fast at first and slower further out, like the turf.
      const far = Math.hypot(x - start, y - h / 2) / furthest;
      // The very end of it is too slow to wait for.
      const arrives = WAVE * (1 - Math.cbrt(1 - 0.92 * far));
      return ease(Math.min(Math.max((this.time - arrives) / MOVE, 0), 1));
    };
    this.querySelector("path")!.setAttribute(
      "d",
      namePath(this.cols, number("skew"), this.from, this.to, wave),
    );
    this.frame = requestAnimationFrame(this.tick);
  };
}
customElements.define("frontz-logo", FrontzLogo);
