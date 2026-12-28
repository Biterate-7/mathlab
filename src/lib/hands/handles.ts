import type { Spot } from "./types";

/**
 * Things on a graph that can be taken hold of. A graph says what they are and
 * what moving them does to its mathematics. Whether it is a hand, a mouse or a
 * finger on a screen that moves them makes no difference to it.
 */
export interface Handle {
  /** The same for as long as it stands for the same thing. */
  id: string;
  /** “Vertex”, “Upper limit”. */
  label: string;
  /** What it is now, in a few characters: “(2, −1)” or “x = 3”. */
  value?: string;
  /** Where it is drawn, or null while it is out of sight. */
  spot: Spot | null;
  /** The colour of what it belongs to. */
  color?: string;
  /** How it looks. A `body` is the thing itself, such as a curve, and has no mark of its own. */
  look?: "dot" | "ring" | "body" | "press";
  /** Which ways it can go, for the cursor and the mark. */
  moves?: "both" | "x" | "y";
  /** The way it runs, drawn faintly while a hand is on it. */
  track?: readonly Spot[];
  /** Pixels from a spot, for things that aren’t just a point. */
  distance?(at: Spot): number;
  /** `at` is where the hand was, which is rarely quite on the spot. */
  grab(at: Spot): Grip | null;
}

/** What a hand does besides moving across the picture, since it took hold. A mouse does neither. */
export interface Wrist {
  /** The logarithm of how much larger the hand looks, which it does as it comes nearer. */
  nearer: number;
  /** Degrees it has turned in the picture, clockwise. */
  twist: number;
}
/** Where two hands have got to since they took hold. */
export interface Pull {
  /** How many times as far apart they are. */
  factor: number;
  /** Pixels that the middle between them has moved. */
  dx: number;
  dy: number;
  /** Degrees the line between them has turned, clockwise. */
  twist: number;
}

/** Something being held. */
export interface Grip {
  /** To where the hand has got to, in the same pixels as `at` was. */
  move(to: Spot, wrist?: Wrist): void;
  /** Follows both hands. Only what was taken with both has this. */
  stretch?(pull: Pull): void;
  /** Lets go. Everything since `grab` is one change, and can be undone as one. */
  drop(): void;
}

/** Pixels from a handle at which a hand takes hold of it. A hand is far less exact than a mouse. */
export const REACH = 34;
/** The same for the one already under the hand, which should not slip away while it closes. */
export const KEEPS = 56;
/** For things without a mark, which can only be meant by being right on them. */
const BODY_REACH = 18;
const BODY_KEEPS = 30;

export const between = (a: Spot, b: Spot): number => Math.hypot(a.left - b.left, a.top - b.top);
export const distanceTo = (handle: Handle, at: Spot): number => handle.distance?.(at) ?? (handle.spot ? between(handle.spot, at) : Infinity);

/**
 * What a hand at a spot means. Buttons come first, then marks, then the things
 * themselves, since a mark always lies on something.
 */
export function handleAt(handles: readonly Handle[], at: Spot, held: string | null, scale = 1): Handle | null {
  const ranked: [(h: Handle) => boolean, reach: number, keeps: number][] = [
    [(h) => h.look === "press", 0, 6],
    [(h) => h.look !== "press" && h.look !== "body", REACH, KEEPS],
    [(h) => h.look === "body", BODY_REACH, BODY_KEEPS],
  ];
  for (const [fits, reach, keeps] of ranked) {
    let [best, least]: [Handle | null, number] = [null, Infinity];
    for (const handle of handles) {
      if (!fits(handle)) continue;
      const away = distanceTo(handle, at);
      if (away > (handle.id === held ? keeps : reach) * scale) continue;
      // The one already under the hand has to be clearly beaten.
      const counted = handle.id === held ? away * 0.55 : away;
      if (counted < least) [best, least] = [handle, counted];
    }
    if (best) return best;
  }
  return null;
}

/** Where drawing goes. */
export interface SketchPad {
  readonly state: "none" | "inked" | "waiting";
  /** Whether a drawing is read as soon as the finger has been lifted, without anyone saying so. */
  readonly isQuick?: boolean;
  /** `reach` is the length of the palm in the picture, which grows as the hand comes nearer. */
  ink(at: Spot, time: number, reach: number): void;
  /** The finger has been lifted. What was drawn after `from` was the hand folding away, and isn’t part of it. */
  lift(from: number): void;
  /** Done drawing, or, if something is waiting to be decided, yes to it. */
  finish(): void;
  /** Throws away what is drawn. */
  clear(): void;
  /** Has the same drawing read once more, in the manner that is chosen now. */
  readAgain?(): void;
}
