import { createStore, type StoreApi } from "zustand/vanilla";
import type { Grip, Handle, Pull, Wrist } from "@/lib/hands/handles";
import type { Spot } from "@/lib/hands/types";
import { significant } from "@/lib/math/formula";
import type { Placement, Vector } from "@/lib/notebook/figures";
import { add, scaled, size, subtract, type Mesh } from "./geometry";
import { INSIDE, hull } from "./hull";
import { about, isSame, joined, placer, turnedBy, type Lying } from "./placement";
import type { Sight } from "./sight";
import { snapless } from "./steps";

/** An object in space that can be taken hold of as a whole. */
export interface Thing {
  /** Where it lies now. */
  placement: Placement;
  /** What it looks like, in its own coordinates. */
  mesh: Mesh;
  /** Whether both hands can make it larger. Its equation has to be able to say so. */
  grows: boolean;
  /** Takes in where it has been left, and saves it. */
  settle(lying: Lying, label: string): void;
}
interface PlacingState {
  /** Where the object is while a hand has it, and until that has been saved. */
  now: Lying | null;
  isHeld: boolean;
}

/** An object comes nearer by more than the hand does, because an arm is short. */
const DEPTH = 1.7;
/** It can be brought this close to the eye, and taken this far from it, beside how far off the middle of the scene is. */
const DEPTHS = { least: 0.12, most: 12 };
const GROWTH = { least: 0.05, most: 20 };
/** Further out than this a figure can’t say where it is. */
const FURTHEST = 1000;
/** Pixels across which a pinch turns an object by one radian. Smaller things turn with the hand on them, and larger ones a little faster than that, or an arm would not reach. */
const BALL = { least: 90, most: 150 };
/** Pixels from an object at which a hand still means it. */
const NEAR = 16;
const AT_REST: Wrist = { nearer: 0, twist: 0 };

/**
 * Moves and turns an object as a whole, with a hand, with both, or with a mouse.
 * What a hand has hold of stays under it. Nothing the object is made of changes
 * meanwhile, so all of this can be shown by moving the finished picture of it,
 * and nothing is saved until it is let go.
 */
export class Placing {
  readonly store: StoreApi<PlacingState> = createStore<PlacingState>(() => ({ now: null, isHeld: false }));

  /** `begin` is called when an object that was taken hold of first moves. */
  constructor(private readonly begin: () => void = () => {}) {}

  /** The object itself, to be moved or to be turned. */
  handles(activity: "grab" | "rotate", thing: Thing, sight: Sight): Handle[] {
    const outline = hull(extremes(thing.mesh).map((p) => sight.spot(placer(thing.placement)(p))));
    const handle = { id: "object", look: "body" as const, spot: null };
    return activity === "grab"
      ? [{ ...handle, label: "Move the object", distance: (at) => Math.max(INSIDE, outline.distance(at) - NEAR), grab: (at) => this.move(thing, sight, at) }]
      // Turning needs no aim: there is only one thing here to turn.
      : [{ ...handle, label: "Turn the object", distance: () => INSIDE, grab: (at) => this.turn(thing, sight, at) }];
  }

  private move(thing: Thing, sight: Sight, at: Spot): Grip {
    const from = touched(thing, sight, at);
    const depth = sight.depthOf(from);
    const { least, most } = DEPTHS;
    return this.held(thing, sight, "Object moved", (to, { nearer }) => {
      const far = Math.min(sight.camera.distance * most, Math.max(sight.camera.distance * least, depth * Math.exp(-DEPTH * nearer)));
      return { ...thing.placement, position: add(thing.placement.position, subtract(sight.atDepth(to, far), from)), scale: 1 };
    });
  }

  private turn(thing: Thing, sight: Sight, at: Spot): Grip {
    const middle = middleOf(thing);
    const centre = placer(thing.placement)(middle);
    const across = Math.min(BALL.most, Math.max(BALL.least, reachOf(thing.mesh) / sight.unitAt(centre)));
    let [last, twisted, turn] = [at, 0, thing.placement.turn];
    return this.held(thing, sight, "Object turned", (to, { twist }) => {
      // Rolled under the hand like a ball, a little at a time, so that it turns the way the hand goes whichever way it lies by now.
      const [dx, dy] = [to.left - last.left, to.top - last.top];
      const far = Math.hypot(dx, dy);
      if (far > 0) turn = joined(about(add(scaled(sight.up, dx), scaled(sight.right, dy)), (far / across) * (180 / Math.PI)), turn);
      if (twist !== twisted) turn = joined(about(sight.back, twisted - twist), turn);
      [last, twisted] = [to, twist];
      return { turn, position: subtract(centre, turnedBy(turn, middle)), scale: 1 };
    });
  }

  /** Both hands hold it: it grows as they part, turns as the line between them does, and goes where they go. */
  gather(thing: Thing, sight: Sight, [a, b]: [Spot, Spot]): Grip {
    const centre = placer(thing.placement)(middleOf(thing));
    const depth = sight.depthOf(centre);
    const between: Spot = { left: (a.left + b.left) / 2, top: (a.top + b.top) / 2 };
    const from = sight.atDepth(between, depth);
    const next = ({ factor, dx, dy, twist }: Pull): Lying => {
      const scale = thing.grows ? Math.min(GROWTH.most, Math.max(GROWTH.least, factor)) : 1;
      const turn = about(sight.back, -twist);
      const to = sight.atDepth({ left: between.left + dx, top: between.top + dy }, depth);
      return { scale, turn: joined(turn, thing.placement.turn), position: add(to, scaled(turnedBy(turn, subtract(thing.placement.position, from)), scale)) };
    };
    return this.held(thing, sight, "Object moved with both hands", () => null, next);
  }

  private held(thing: Thing, sight: Sight, label: string, next: (to: Spot, wrist: Wrist) => Lying | null, stretch?: (pull: Pull) => Lying): Grip {
    const start: Lying = { ...thing.placement, scale: 1 };
    let now: Lying | null = null;
    const become = (lying: Lying | null) => {
      if (!lying) return;
      if (!now) this.begin();
      now = { ...lying, position: lying.position.map((v) => Math.min(FURTHEST, Math.max(-FURTHEST, v))) as Vector };
      this.store.setState({ now, isHeld: true });
    };
    return {
      move: (to, wrist = AT_REST) => become(next(to, wrist)),
      ...(stretch ? { stretch: (pull: Pull) => become(stretch(pull)) } : {}),
      drop: () => {
        if (!now) return;
        const left = rounded(now, sight, thing);
        now = null;
        if (isSame(left, start)) return this.store.setState({ now: null, isHeld: false });
        this.store.setState({ now: left, isHeld: false });
        thing.settle(left, label);
      },
    };
  }

  /** What was saved is drawn by itself now. */
  settled(): void {
    const { now, isHeld } = this.store.getState();
    if (now && !isHeld) this.store.setState({ now: null });
  }
}

/** Saved with no more digits than anyone could see, which moves it by less than half a pixel. */
function rounded({ position, turn, scale }: Lying, sight: Sight, thing: Thing): Lying {
  const step = sight.unitAt(placer({ position, turn, scale })(middleOf(thing))) * 0.5;
  return { position: position.map((v) => snapless(v, step)) as Vector, turn: turn.map((v) => Number(v.toFixed(7))) as Lying["turn"], scale: significant(scale, 3) };
}

/** The place of an object that is seen at a spot, or, just beside it, the place there that is as deep as its middle. */
function touched(thing: Thing, sight: Sight, at: Spot): Vector {
  const hit = sight.within(thing.placement).hit(thing.mesh, at);
  return hit ? placer(thing.placement)(hit) : sight.beside(at, placer(thing.placement)(middleOf(thing)));
}

interface Shape {
  middle: Vector;
  reach: number;
  corners: Vector[];
}
const shapes = new WeakMap<Mesh, Shape>();
function shapeOf(mesh: Mesh): Shape {
  const known = shapes.get(mesh);
  if (known) return known;
  const { points } = mesh;
  const [low, high] = [0, 1].map((end) => [0, 1, 2].map((i) => points.reduce((most, p) => (end === 0 ? Math.min(most, p[i]!) : Math.max(most, p[i]!)), end === 0 ? Infinity : -Infinity)) as Vector) as [Vector, Vector];
  const middle = scaled(add(low, high), 0.5);
  const corners = new Set<Vector>();
  for (const way of WAYS) {
    let [best, most]: [Vector | null, number] = [null, -Infinity];
    for (const p of points) {
      const far = p[0] * way[0] + p[1] * way[1] + p[2] * way[2];
      if (far > most) [best, most] = [p, far];
    }
    if (best) corners.add(best);
  }
  const shape = { middle, reach: Math.max(1e-6, ...[...corners].map((p) => size(subtract(p, middle)))), corners: [...corners] };
  shapes.set(mesh, shape);
  return shape;
}
/** Directions spread evenly all round. */
const WAYS: Vector[] = Array.from({ length: 96 }, (_, i) => {
  const z = 1 - (2 * i + 1) / 96;
  const angle = i * Math.PI * (3 - Math.sqrt(5));
  return [Math.sqrt(1 - z * z) * Math.cos(angle), Math.sqrt(1 - z * z) * Math.sin(angle), z];
});
/** The points that stick out furthest. Seen from anywhere, they have the outline of the whole. */
const extremes = (mesh: Mesh): Vector[] => shapeOf(mesh).corners;
const middleOf = ({ mesh }: Thing): Vector => shapeOf(mesh).middle;
const reachOf = (mesh: Mesh): number => shapeOf(mesh).reach;
export const centreOf = (thing: Thing, lying: Placement & { scale?: number } = thing.placement): Vector => placer(lying)(middleOf(thing));
