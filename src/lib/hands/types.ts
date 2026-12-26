export interface Point {
  x: number;
  y: number;
  z: number;
}
/** The person's own left or right hand. */
export type Side = "left" | "right";

/** One hand as the landmark model reports it, before any of it is trusted. */
export interface RawHand {
  /** 21 points as fractions of the picture, which is not mirrored. */
  image: Point[];
  /** The same points in metres about the middle of the hand. */
  world: Point[];
  side: Side;
  /** How sure the model is, from 0 to 1. */
  score: number;
}
export interface RawFrame {
  /** When the picture was taken, in milliseconds. */
  time: number;
  /** Width over height of the picture. */
  aspect: number;
  hands: RawHand[];
}

/** Pixels from the top left of a graph. */
export interface Spot {
  left: number;
  top: number;
}
