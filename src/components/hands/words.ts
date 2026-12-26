import type { Mode } from "@/lib/hands/engine";
import type { Placement } from "@/lib/hands/introduction";
import type { Pose } from "@/lib/hands/poses";
import type { GraphTarget } from "@/lib/hands/targets";

/** What the interface calls things. */
export const POSE_NAMES: Record<Pose, string> = {
  none: "None",
  point: "Pointing",
  two: "Two fingers",
  pinch: "Pinch",
  rotate: "Finger and thumb",
  palm: "Open palm",
  fist: "Fist",
};

export const MODE_NAMES: Record<Mode, string> = {
  idle: "Ready",
  point: "Pointing",
  select: "Selecting",
  pan: "Moving",
  rotate: "Turning",
  zoom: "Zooming",
  reset: "Resetting the view",
  paused: "Paused by a fist",
};

export const PLACEMENTS: Record<Placement, string> = {
  none: "No hand in view yet.",
  far: "A little closer.",
  near: "A little further away.",
  unclear: "Hard to make out. More light helps, and nothing behind your hand.",
  good: "Good. Hold it there.",
};

export interface Gesture {
  pose: Exclude<Pose, "none">;
  /** Takes both hands. */
  isBoth?: boolean;
  name: string;
  does: string;
}
const BOTH: Gesture = { pose: "pinch", isBoth: true, name: "Pinch with both hands", does: "Apart zooms in. Together zooms out." };
const REST: Gesture[] = [
  { pose: "palm", name: "Open palm, held still", does: "Resets the view. Your work isn’t touched." },
  { pose: "fist", name: "Fist", does: "Pauses, until you open your hand." },
];
export const GESTURES: Record<GraphTarget["kind"], Gesture[]> = {
  plane: [
    { pose: "point", name: "Point", does: "Moves the cursor and reads coordinates. It catches on curves, and on places where two meet." },
    { pose: "two", name: "Two fingers, held still", does: "Selects the point under the cursor, and zooming centres on it." },
    { pose: "pinch", name: "Pinch and move", does: "Drags the graph." },
    BOTH,
    ...REST,
  ],
  space: [
    { pose: "rotate", name: "Finger and thumb out, and move", does: "Turns the figure: sideways to spin it, up and down to tilt it." },
    { pose: "pinch", name: "Pinch and move", does: "Slides the figure." },
    BOTH,
    ...REST,
    { pose: "point", name: "Point", does: "Moves the cursor. These figures have no points to select." },
  ],
};
