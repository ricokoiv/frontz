// <flap-board text="Tallinn" cells="9">: a departure board. Each tile flips
// through the letters before its own, and they land from left to right.
import { play } from "./sound";

const DRUM = " ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÕÜ";
/** Letters wider than a tile, and how far to narrow them. */
const NARROW: Record<string, number> = { M: 0.88, W: 0.77 };
/** One flip, and the last one, which settles. */
const FLIP = 70;
const LAND = 190;

const calm = matchMedia("(prefers-reduced-motion: reduce)");

function print(char: string, ...halves: HTMLElement[]) {
  for (const half of halves) {
    const letter = half.firstElementChild as HTMLElement;
    letter.textContent = char;
    letter.style.transform = `scaleX(${NARROW[char] ?? 1})`;
  }
}

class Tile {
  readonly el = document.createElement("i");
  private shown = " ";
  private target = " ";
  /** Flips to go, counting the one that lands. */
  private left = 0;
  private turning = false;
  private halves = ["", "lower", "", "lower"].map((name) => {
    const half = document.createElement("b");
    half.className = name;
    const letter = document.createElement("span");
    half.append(letter);
    this.el.append(half);
    return half;
  });

  /** A tile already turning goes on from where it is. */
  aim(char: string, flips: number) {
    if (char === this.target) return;
    this.target = char;
    this.left = flips;
    if (!this.turning) void this.turn();
  }

  private async turn() {
    const [top, bottom, falling, landing] = this.halves;
    this.turning = true;
    while (this.shown !== this.target || this.left > 0) {
      if (calm.matches || !this.el.isConnected) this.left = 0;
      this.left = Math.max(0, this.left - 1);
      const at = DRUM.indexOf(this.target) - this.left;
      const next =
        this.left === 0
          ? this.target
          : DRUM[(at + DRUM.length * 2) % DRUM.length];
      const old = this.shown;
      this.shown = next;
      print(next, top, landing);
      print(old, bottom, falling);
      if (!calm.matches && this.el.isConnected) {
        // Transforms alone, so a flip stays smooth while the next map loads.
        const half = (this.left === 0 ? LAND : FLIP) / 2;
        falling.animate(
          { transform: ["rotateX(0)", "rotateX(-90deg)"] },
          { duration: half, easing: "ease-in", fill: "forwards" },
        );
        await landing
          .animate(
            { transform: ["rotateX(90deg)", "rotateX(0)"] },
            { duration: half, delay: half, easing: "ease-out", fill: "both" },
          )
          // Cancelled when the board leaves the page.
          .finished.catch(() => {});
        if (this.el.isConnected) play(this.left === 0 ? "land" : "flip");
      }
      // The fallen flap too: it rests edge-on, a sliver of it in sight.
      print(next, bottom, falling);
    }
    this.turning = false;
  }
}

class FlapBoard extends HTMLElement {
  static observedAttributes = ["text"];
  private tiles: Tile[] = [];

  connectedCallback() {
    if (this.tiles.length === 0) {
      const cells = Number(this.getAttribute("cells"));
      this.tiles = Array.from({ length: cells }, () => new Tile());
      this.append(...this.tiles.map((t) => t.el));
    }
    this.show();
  }
  attributeChangedCallback() {
    this.show();
  }
  private show() {
    const text = (this.getAttribute("text") ?? "").toUpperCase();
    this.tiles.forEach((t, i) => t.aim(text[i] ?? " ", 4 + i));
  }
}
customElements.define("flap-board", FlapBoard);
