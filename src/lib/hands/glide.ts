import type { Command } from "./engine";

type Movement = Extract<Command, { do: "pan" | "rotate" | "drag" | "zoom" | "stretch" }>;

/**
 * Spreads each movement over the screen's next few frames. A camera gives 30
 * pictures a second or fewer and a screen shows 60 or more, so without this a
 * graph would move in visible steps. It only ever hands on what was asked for,
 * so it always comes to rest within a moment.
 */
const SETTLE_SECONDS = 0.028;
const SLIDES = ["pan", "rotate", "drag"] as const;
const SCALES = ["zoom", "stretch"] as const;
const still = () => ({ pan: { dx: 0, dy: 0 }, rotate: { dx: 0, dy: 0 }, drag: { dx: 0, dy: 0 }, zoom: 0, stretch: 0 });

export class Glide {
  private left = still();
  private at: Extract<Command, { do: "zoom" }>["at"] = null;

  add(command: Movement): void {
    if (command.do === "zoom" || command.do === "stretch") {
      this.left[command.do] += Math.log(command.factor);
      if (command.do === "zoom") this.at = command.at;
    } else {
      this.left[command.do].dx += command.dx;
      this.left[command.do].dy += command.dy;
    }
  }

  get isMoving(): boolean {
    return SCALES.some((kind) => this.left[kind] !== 0) || SLIDES.some((kind) => this.left[kind].dx !== 0 || this.left[kind].dy !== 0);
  }

  /** What to move by now, after so many seconds. */
  step(seconds: number): Movement[] {
    return this.take(1 - Math.exp(-Math.max(0, seconds) / SETTLE_SECONDS));
  }
  /** All that is left, at once. */
  rest(): Movement[] {
    return this.take(1);
  }

  private take(share: number): Movement[] {
    const moves: Movement[] = [];
    for (const kind of SLIDES) {
      const { dx, dy } = this.left[kind];
      if (dx === 0 && dy === 0) continue;
      const by = Math.hypot(dx, dy) < 0.5 ? 1 : share;
      moves.push({ do: kind, dx: dx * by, dy: dy * by });
      this.left[kind] = by === 1 ? { dx: 0, dy: 0 } : { dx: dx * (1 - by), dy: dy * (1 - by) };
    }
    for (const kind of SCALES) {
      const left = this.left[kind];
      if (left === 0) continue;
      const by = Math.abs(left) < 0.001 ? 1 : share;
      const factor = Math.exp(left * by);
      moves.push(kind === "zoom" ? { do: kind, factor, at: this.at } : { do: kind, factor });
      this.left[kind] = by === 1 ? 0 : left * (1 - by);
    }
    return moves;
  }

  /** Forgets what is left, so that the graph stops where it is. */
  drop(): void {
    this.left = still();
  }
}
