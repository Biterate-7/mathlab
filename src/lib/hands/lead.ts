/**
 * Makes up for the age of a picture. By the time a hand has been found in one
 * and the screen is drawn, the hand has moved on. How long ago the picture was
 * taken is known, and so is how the hand was moving, so what follows the hand
 * is shown where the hand is by now.
 *
 * It never guesses far, and trusts itself only as long as the hand keeps its
 * direction and speed, so that it doesn't run past a corner or a stop. What a
 * hand leaves behind, whether a drawn line or a moved point, is always where
 * the hand was seen, never where it was expected to be.
 */
const MOST_MS = 40;
/** With no new picture for this long, nothing is known of where the hand is going. */
const GOOD_FOR_MS = 120;
const FADES_MS = 60;
/** Seconds over which speed is evened out. */
const EVEN_SECONDS = 0.04;
/** Pixels a second. Anything slower is as likely to be a tremor, and needs no help to keep up. */
const SLOW = 40;

export class Lead {
  private pace = { dx: 0, dy: 0 };
  private last = { dx: 0, dy: 0 };
  private trust = 0;
  private taken = -Infinity;

  /** A picture taken at `taken` showed it this far from where it was, so many seconds before. */
  note(dx: number, dy: number, seconds: number, taken: number): void {
    this.taken = taken;
    if (!(seconds > 0) || seconds > 0.3) return this.rest();
    const now = { dx: dx / seconds, dy: dy / seconds };
    const by = 1 - Math.exp(-seconds / EVEN_SECONDS);
    this.pace = { dx: this.pace.dx + (now.dx - this.pace.dx) * by, dy: this.pace.dy + (now.dy - this.pace.dy) * by };
    const [size, before] = [Math.hypot(now.dx, now.dy), Math.hypot(this.last.dx, this.last.dy)];
    const agrees = size > 0 && before > 0 ? (now.dx * this.last.dx + now.dy * this.last.dy) / size / before : 0;
    this.trust = Math.max(0, agrees) * (before > 0 ? Math.min(1, size / before) : 0) * Math.min(1, Math.hypot(this.pace.dx, this.pace.dy) / SLOW);
    this.last = now;
  }

  /** How far past the last place it was seen it will be by `now`, on the clock that `taken` is on. */
  ahead(now: number): { dx: number; dy: number } {
    const age = Math.max(0, now - this.taken);
    const fade = Math.min(1, Math.max(0, 1 - (age - GOOD_FOR_MS) / FADES_MS));
    const by = (Math.min(age, MOST_MS) / 1000) * this.trust * fade;
    return { dx: this.pace.dx * by, dy: this.pace.dy * by };
  }

  /** It has stopped, or something else is being followed now. */
  rest(): void {
    this.pace = this.last = { dx: 0, dy: 0 };
    this.trust = 0;
  }
}

/** Seconds for what is shown to close most of the gap to where it should be. A camera gives half as many pictures as the screen shows. */
const EASE_SECONDS = 0.018;
export const easedBy = (seconds: number): number => 1 - Math.exp(-Math.max(0, seconds) / EASE_SECONDS);
