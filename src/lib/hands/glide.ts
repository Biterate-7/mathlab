import type { Command } from "./engine";
import { Lead, easedBy } from "./lead";

type Movement = Extract<Command, { do: "pan" | "rotate" | "drag" | "zoom" | "stretch" }>;
type Kind = Movement["do"];

/** When a movement was seen: how long after the one before, and at what time on the screen's clock. */
export interface Seen {
  seconds: number;
  taken: number;
}

/** Movements as rows of numbers that can be shared out. Those with two pixels at the start can be led. */
const KINDS: readonly Kind[] = ["pan", "rotate", "drag", "zoom", "stretch"];
const still = (): Record<Kind, number[]> => ({ pan: [0, 0], rotate: [0, 0], drag: [0, 0, 0, 0], zoom: [0], stretch: [0, 0, 0, 0] });
/** What is too little to see: pixels, degrees, or shares of the size. */
const LEAST: Record<Kind, number[]> = { pan: [0.35, 0.35], rotate: [0.35, 0.35], drag: [0.35, 0.35, 0.001, 0.1], zoom: [0.001], stretch: [0.001, 0.35, 0.35, 0.1] };

const numbersOf = (move: Movement): number[] =>
  move.do === "zoom" ? [Math.log(move.factor)]
  : move.do === "stretch" ? [Math.log(move.factor), move.dx ?? 0, move.dy ?? 0, move.twist ?? 0]
  : move.do === "drag" ? [move.dx, move.dy, move.nearer ?? 0, move.twist ?? 0]
  : [move.dx, move.dy];

/**
 * Spreads each movement over the screen's next few frames. A camera gives 30
 * pictures a second or fewer and a screen shows 60 or more, so without this a
 * graph would move in visible steps. While a hand keeps moving, what it holds
 * is shown where the hand is by now (see `Lead`). It comes to rest within a
 * moment, having moved by exactly what was asked for.
 */
export class Glide {
  /** From what is shown to what was asked for. What is shown may be a little ahead. */
  private left = still();
  /** Only for what keeps to a place under the hand. Turning the view has no such place, and running past a pole and back would show. */
  private readonly leads: Partial<Record<Kind, Lead>> = { pan: new Lead(), drag: new Lead() };
  private at: Extract<Command, { do: "zoom" }>["at"] = null;

  add(command: Movement, seen?: Seen): void {
    const left = this.left[command.do];
    numbersOf(command).forEach((v, i) => (left[i]! += v));
    if (command.do === "zoom") this.at = command.at;
    if (seen && (command.do === "pan" || command.do === "drag")) this.leads[command.do]!.note(command.dx, command.dy, seen.seconds, seen.taken);
  }

  get isMoving(): boolean {
    return KINDS.some((kind) => this.left[kind].some((v) => v !== 0));
  }

  /** What to move by now, after so many seconds. */
  step(seconds: number, now = Infinity): Movement[] {
    return this.take(easedBy(seconds), now);
  }
  /** All that is left, at once: exactly to where the hand was seen. */
  rest(): Movement[] {
    this.stopLeading();
    return this.take(1, Infinity);
  }
  /** Forgets what is left, so that the graph stops where it is. */
  drop(): void {
    this.left = still();
    this.stopLeading();
  }

  private stopLeading(): void {
    for (const lead of Object.values(this.leads)) lead.rest();
  }

  private take(share: number, now: number): Movement[] {
    return KINDS.flatMap((kind) => {
      const left = this.left[kind];
      if (left.every((v) => v === 0)) return [];
      const { dx, dy } = this.leads[kind]?.ahead(now) ?? { dx: 0, dy: 0 };
      const isLed = dx !== 0 || dy !== 0;
      const by = left.map((v, i) => {
        const wanted = v + (i === 0 ? dx : i === 1 ? dy : 0);
        return Math.abs(wanted) < LEAST[kind][i]! && !isLed ? wanted : wanted * share;
      });
      this.left[kind] = left.map((v, i) => (by[i] === v ? 0 : v - by[i]!));
      return [this.movement(kind, by)];
    });
  }

  private movement(kind: Kind, [a = 0, b = 0, c = 0, d = 0]: number[]): Movement {
    switch (kind) {
      case "zoom": return { do: kind, factor: Math.exp(a), at: this.at };
      case "stretch": return { do: kind, factor: Math.exp(a), dx: b, dy: c, twist: d };
      case "drag": return { do: kind, dx: a, dy: b, nearer: c, twist: d };
      default: return { do: kind, dx: a, dy: b };
    }
  }
}
