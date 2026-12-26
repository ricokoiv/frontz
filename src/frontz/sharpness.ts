const STEP = 0.8;
const LEAST = 0.5;
/** A frame longer than this, in ms, is one the player can feel. */
const LONG = 20;
/** Late frames, on balance, before the map gets coarser. */
const TOO_MANY = 12;

/**
 * How sharp the city is drawn, as a share of the screen's resolution. It goes
 * down while the graphics chip can't keep up, and back up to see if it can now.
 */
export class Sharpness {
  value = 1;
  private late = 0;
  private last = 0;
  private since = 0;
  /** How long to wait before the next try, in ms. Longer after each failure. */
  private wait = 10_000;
  private trying = false;

  /**
   * Once a frame. `behind`: the chip hadn't finished the last one yet. Without
   * that a long frame says nothing: some browsers only draw 30 a second.
   */
  frame(now: number, behind: boolean): number {
    const slow = behind && now - this.last > LONG;
    this.last = now;
    this.late = slow ? this.late + 1 : Math.max(0, this.late - 0.25);
    if (this.late >= TOO_MANY && this.value > LEAST) {
      if (this.trying) this.wait *= 2;
      this.to(Math.max(LEAST, this.value * STEP), now, false);
    } else if (this.value < 1 && now - this.since > this.wait)
      this.to(Math.min(1, this.value / STEP), now, true);
    return this.value;
  }

  private to(value: number, now: number, trying: boolean) {
    this.value = value;
    this.since = now;
    this.trying = trying;
    this.late = 0;
  }
}
