import type { Activity, Mode } from "@/lib/hands/engine";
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
  grab: "Holding",
  stretch: "Holding with both hands",
  draw: "Drawing",
  finish: "Finishing",
  clear: "Clearing the drawing",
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
const NAVIGATING: Record<GraphTarget["kind"], Gesture[]> = {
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

const MOVE_VIEW: Record<GraphTarget["kind"], string> = { plane: "drags the graph", space: "turns the view" };
const POINT: Gesture = { pose: "point", name: "Point, or open your hand", does: "Moves the cursor. What it can take hold of lights up." };
const PAUSE: Gesture = { pose: "fist", name: "Fist", does: "Pauses, until you open your hand." };
const BOTH_ON_OBJECT: Gesture = { pose: "pinch", isBoth: true, name: "Pinch with both hands", does: "Carries, turns and resizes the object between your hands." };

/** What each shape does, in what the person is doing. */
export function gesturesFor(kind: GraphTarget["kind"], activity: Activity): Gesture[] {
  switch (activity) {
    case "navigate":
      return NAVIGATING[kind];
    case "grab":
      return [
        POINT,
        { pose: "pinch", name: "Pinch the object and move", does: `Moves it with your hand, also nearer and further away. Beside the object, it ${MOVE_VIEW[kind]}.` },
        BOTH_ON_OBJECT,
        PAUSE,
      ];
    case "rotate":
      return [
        POINT,
        { pose: "pinch", name: "Pinch anywhere and move", does: "Turns the object under your hand, any way round. Twist your wrist to turn it like a dial." },
        BOTH_ON_OBJECT,
        PAUSE,
      ];
    case "manipulate":
      return [
        POINT,
        { pose: "pinch", name: "Pinch and move", does: `Moves what is lit up, and its equation with it. Where there is nothing, it ${MOVE_VIEW[kind]}.` },
        {
          pose: "pinch",
          isBoth: true,
          name: "Pinch with both hands",
          does: kind === "space" ? "Stretches the object the way your hands are apart, or all of it if they are aslant." : "Makes the curve larger or smaller, or zooms if it has no size of its own.",
        },
        PAUSE,
      ];
    case "draw":
    case "create": {
      // On a graph a drawn curve is put there by itself. Anything else has to be told what to become.
      const isQuick = activity === "draw" && kind === "plane";
      return [
        { pose: "point", name: "Point with one finger", does: isQuick ? "Draws. Stop pointing, and the curve is put on the graph." : "Draws." },
        { pose: "two", name: "Two fingers", does: "Moves without drawing." },
        ...(isQuick ? [] : [{ pose: "fist", name: "Fist, held for a moment", does: "Finishes the drawing. The next one keeps what was made of it." } as const]),
        { pose: "palm", name: "Open palm, held still", does: "Clears the drawing." },
        { pose: "pinch", name: "Pinch and move", does: `Presses a button you point at. Anywhere else it ${MOVE_VIEW[kind]}.` },
        BOTH,
      ];
    }
  }
}
