/** Pixels from the top left of a graph. */
export interface Spot {
  left: number;
  top: number;
}

/**
 * Things on a graph that can be taken hold of. A graph says what they are and
 * what moving them does to its mathematics. Whether it is a mouse, a pen or a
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
  look?: "dot" | "ring" | "body";
  /** Which ways it can go, for the cursor and the mark. */
  moves?: "both" | "x" | "y";
  /** The way it runs, drawn faintly while the pointer is on it. */
  track?: readonly Spot[];
  /** Pixels from a spot, for things that aren’t just a point. */
  distance?(at: Spot): number;
  /** `at` is where the pointer was, which is rarely quite on the spot. */
  grab(at: Spot): Grip | null;
}

/** Something being held. */
export interface Grip {
  /**
   * To where the pointer has got to, in the same pixels as `at` was. `nearer` is
   * how much nearer the wheel has brought it since it was taken hold of, as the
   * logarithm of its size.
   */
  move(to: Spot, nearer?: number): void;
  /** Lets go. Everything since `grab` is one change, and can be undone as one. */
  drop(): void;
}

/** Pixels from a handle at which it can be taken hold of, before allowing for how finely the pointer is aimed. */
export const REACH = 34;
/** For things without a mark, which can only be meant by being right on them. */
const BODY_REACH = 18;

export const between = (a: Spot, b: Spot): number => Math.hypot(a.left - b.left, a.top - b.top);
export const distanceTo = (handle: Handle, at: Spot): number => handle.distance?.(at) ?? (handle.spot ? between(handle.spot, at) : Infinity);

/** What is meant at a spot. Marks come before the things themselves, since a mark always lies on something. */
export function handleAt(handles: readonly Handle[], at: Spot, scale = 1): Handle | null {
  for (const [isBody, reach] of [[false, REACH], [true, BODY_REACH]] as const) {
    let [best, least]: [Handle | null, number] = [null, Infinity];
    for (const handle of handles) {
      if ((handle.look === "body") !== isBody) continue;
      const away = distanceTo(handle, at);
      if (away <= reach * scale && away < least) [best, least] = [handle, away];
    }
    if (best) return best;
  }
  return null;
}
