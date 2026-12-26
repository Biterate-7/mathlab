import { FINGERS, distance, flatDistance, middleOf, palmCentre, type Finger } from "./landmarks";
import type { TrackedHand } from "./tracker";
import type { Point } from "./types";

/** What a hand is doing, in numbers that don't depend on its size, its distance or which hand it is. */
export interface Features {
  /** From 0, folded into the palm, to 1, straight out. */
  extension: Record<Finger, number>;
  /** Average of the four fingers. */
  openness: number;
  /**
   * Between the tips of thumb and index finger across the picture, in palm lengths.
   * It is the average of the model's two reports, from the picture and in metres:
   * either alone can put touching tips as far apart as those of a hand at rest,
   * depending on where the light falls.
   */
  pinch: number;
  /** The same in space. Far less certain, since one tip often hides the other. */
  pinchDepth: number;
  /** 1 when the palm faces the camera, −1 when the back of the hand does. */
  facing: number;
  /** Degrees the hand leans in the picture. 0 is upright, positive leans right. */
  roll: number;
  /** Length of the palm in the picture. */
  palm: number;
  centre: Point;
  indexTip: Point;
  /** Between the tips of index and middle finger. */
  pairTip: Point;
  /** What a pinching hand holds on by. */
  grip: Point;
  /** Palm lengths a second. */
  speed: number;
  direction: "left" | "right" | "up" | "down" | null;
}

const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));
/** Where `v` lies between two marks, as 0 to 1. */
const between = (v: number, low: number, high: number) => clamp((v - low) / (high - low));
const degrees = (r: number) => (r * 180) / Math.PI;
const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const cross = (a: Point, b: Point): Point => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

const STILL = 0.6;

export function readFeatures(hand: TrackedHand): Features {
  const { points, world, palm, velocity } = hand;
  const wrist = world[0]!;
  const ruler = Math.max(distance(wrist, world[9]!), distance(world[5]!, world[17]!) * 1.35, 1e-4);

  const reach = (finger: Finger): number => {
    const [knuckle, second, third, tip] = FINGERS[finger].map((i) => world[i]!) as [Point, Point, Point, Point];
    const length = distance(knuckle, second) + distance(second, third) + distance(third, tip);
    // A finger is out only if it is both straight and far from the wrist. The model gets one of them wrong now and then.
    const straight = between(distance(knuckle, tip) / Math.max(length, 1e-6), 0.55, 0.92);
    const far = between(distance(wrist, tip) / Math.max(distance(wrist, knuckle), 1e-6), 1.1, 1.65);
    return Math.min(straight, far);
  };
  const thumbTip = world[4]!;
  const indexKnuckle = world[5]!;
  const extension: Features["extension"] = {
    // The thumb folds sideways, so what counts is how far its tip is from the rest of the hand.
    thumb: between(Math.min(distance(thumbTip, indexKnuckle), distance(thumbTip, world[9]!) * 0.85) / ruler, 0.4, 0.85),
    index: reach("index"),
    middle: reach("middle"),
    ring: reach("ring"),
    little: reach("little"),
  };

  const across = cross(minus(indexKnuckle, wrist), minus(world[17]!, wrist));
  const facing = (across.z / Math.max(Math.hypot(across.x, across.y, across.z), 1e-9)) * (hand.side === "right" ? -1 : 1);
  const up = minus(points[9]!, points[0]!);
  const [tipOfThumb, tipOfIndex, tipOfMiddle] = [points[4]!, points[8]!, points[12]!];
  const centre = palmCentre(points);
  const speed = Math.hypot(velocity.x, velocity.y);

  return {
    extension,
    openness: (extension.index + extension.middle + extension.ring + extension.little) / 4,
    pinch: (flatDistance(tipOfThumb, tipOfIndex) / palm + flatDistance(thumbTip, world[8]!) / ruler) / 2,
    pinchDepth: distance(thumbTip, world[8]!) / ruler,
    facing,
    roll: degrees(Math.atan2(up.x, -up.y)),
    palm,
    centre,
    indexTip: tipOfIndex,
    pairTip: middleOf(tipOfIndex, tipOfMiddle),
    grip: middleOf(centre, middleOf(tipOfThumb, tipOfIndex)),
    speed,
    direction: speed < STILL ? null : Math.abs(velocity.x) > Math.abs(velocity.y) ? (velocity.x > 0 ? "right" : "left") : velocity.y > 0 ? "down" : "up",
  };
}
