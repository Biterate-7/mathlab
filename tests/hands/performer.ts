import type { RawHand } from "@/lib/hands/types";
import { POSES, noise, placeHand, type Placement, type PoseName } from "./hand-model";

/** One made-up hand in view. */
export interface Acted extends Omit<Placement, "x" | "y"> {
  pose: PoseName;
  /** As in a mirror, which is how the person sees it: 0 is their left. */
  x?: number;
  y?: number;
  score?: number;
  /** Metres between the tips when pinching, if not the usual. */
  gap?: number;
}
export const ASPECT = 4 / 3;
const PICTURE_MS = 1000 / 30;

export function rawHand({ pose, x = 0.5, y = 0.5, score = 0.95, gap, ...at }: Acted, random?: () => number): RawHand {
  return { ...placeHand(gap === undefined ? POSES[pose] : { ...POSES[pose], gap }, { ...at, x: 1 - x, y }, ASPECT, random), side: at.side ?? "right", score };
}

/** Acts out gestures as the model would report them, with the small shake every real hand has. */
export class Performer {
  time = 1000;
  private readonly random = noise(7);

  constructor(private readonly feed: (hands: RawHand[], time: number) => void) {}

  picture(...hands: Acted[]): void {
    this.time += PICTURE_MS;
    this.feed(hands.map((h) => rawHand({ jitter: 0.0015, ...h }, this.random)), this.time);
  }
  hold(milliseconds: number, ...hands: Acted[]): void {
    for (let t = 0; t < milliseconds; t += PICTURE_MS) this.picture(...hands);
  }
  /** Moves each hand from where it is to where `to` says, and leaves it there. */
  move(milliseconds: number, ...hands: { hand: Acted; to: Pick<Acted, "x" | "y"> }[]): void {
    const pictures = Math.ceil(milliseconds / PICTURE_MS);
    for (let i = 1; i <= pictures; i += 1) {
      const between = (from = 0.5, to = from) => from + ((to - from) * i) / pictures;
      this.picture(...hands.map(({ hand, to }) => ({ ...hand, x: between(hand.x, to.x), y: between(hand.y, to.y) })));
    }
  }
}
