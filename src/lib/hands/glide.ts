import type { Command } from "./engine";

type Movement = Extract<Command, { do: "pan" | "rotate" | "zoom" }>;

/**
 * Spreads each movement over the screen's next few frames. A camera gives 30
 * pictures a second or fewer and a screen shows 60 or more, so without this a
 * graph would move in visible steps. It only ever hands on what was asked for,
 * so it always comes to rest within a moment.
 */
const SETTLE_SECONDS = 0.028;

export class Glide {
  private pan = { dx: 0, dy: 0 };
  private rotate = { dx: 0, dy: 0 };
  private zoom = 0;
  private at: Extract<Command, { do: "zoom" }>["at"] = null;

  add(command: Movement): void {
    if (command.do === "zoom") {
      this.zoom += Math.log(command.factor);
      this.at = command.at;
    } else {
      this[command.do].dx += command.dx;
      this[command.do].dy += command.dy;
    }
  }

  get isMoving(): boolean {
    return this.zoom !== 0 || [this.pan, this.rotate].some(({ dx, dy }) => dx !== 0 || dy !== 0);
  }

  /** What to move by now, after so many seconds. */
  step(seconds: number): Movement[] {
    const share = 1 - Math.exp(-Math.max(0, seconds) / SETTLE_SECONDS);
    const moves: Movement[] = [];
    for (const kind of ["pan", "rotate"] as const) {
      const { dx, dy } = this[kind];
      if (dx === 0 && dy === 0) continue;
      const by = Math.hypot(dx, dy) < 0.5 ? 1 : share;
      moves.push({ do: kind, dx: dx * by, dy: dy * by });
      this[kind] = by === 1 ? { dx: 0, dy: 0 } : { dx: dx * (1 - by), dy: dy * (1 - by) };
    }
    if (this.zoom !== 0) {
      const by = Math.abs(this.zoom) < 0.001 ? 1 : share;
      moves.push({ do: "zoom", factor: Math.exp(this.zoom * by), at: this.at });
      this.zoom = by === 1 ? 0 : this.zoom * (1 - by);
    }
    return moves;
  }

  /** Forgets what is left, so that the graph stops where it is. */
  drop(): void {
    this.pan = { dx: 0, dy: 0 };
    this.rotate = { dx: 0, dy: 0 };
    this.zoom = 0;
  }
}
