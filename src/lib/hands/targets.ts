import { createStore, type StoreApi } from "zustand/vanilla";
import type { Activity } from "./engine";
import type { Grip, Handle, SketchPad } from "./handles";
import type { Spot } from "./types";

/**
 * A graph that hands can control. Each graph on the page offers the actions it
 * already has for the mouse, so its own limits and rules always apply.
 */
export interface GraphTarget {
  readonly id: string;
  readonly kind: "plane" | "space";
  readonly label: string;
  /** The box the graph is drawn in. */
  readonly element: HTMLElement;
  /** Moves the picture by pixels, as dragging does. */
  pan(dx: number, dy: number): void;
  /** Above 1 brings it closer. */
  zoom(factor: number, at: Spot | null): void;
  /** Turns it by as much as dragging that many pixels does. Only in three dimensions. */
  rotate?(dx: number, dy: number): void;
  /** Back to the view it starts from. Never touches the mathematics. */
  reset(): void;
  /** Says what is at a spot, on the graph itself. */
  point?(at: Spot): void;
  /** Marks what is at a spot. False if there is nothing there. */
  select?(at: Spot): boolean;
  /** The pointing hand has gone. */
  leave?(): void;
  /** Where the marked point is, if it is in view. */
  focus?(): Spot | null;
  /** What it can be used for besides looking at it. Only `navigate`, if left out. The same list each time, until `changed` is called. */
  activities?(): readonly Activity[];
  /** What can be taken hold of now, for what hands are doing. */
  handles?(activity: Activity): readonly Handle[];
  /** Whether both hands can take hold of the whole thing. */
  gathers?(activity: Activity): boolean;
  /** Takes it with both hands, which are at two spots. Null if it has no size to change. Nothing happens to it before the grip is used. */
  gather?(activity: Activity, between: [Spot, Spot]): Grip | null;
  sketch?(): SketchPad | null;
}

/** All that can be done with a graph that offers nothing more. */
export const ONLY_LOOKING: readonly Activity[] = ["navigate"];

interface TargetsState {
  /** In the order they appeared. */
  ids: string[];
  activeId: string | null;
}

export class Targets {
  readonly store: StoreApi<TargetsState> = createStore(() => ({ ids: [], activeId: null }));
  private readonly all = new Map<string, GraphTarget>();

  /** Returns how to take it away again. */
  add(target: GraphTarget): () => void {
    this.all.set(target.id, target);
    this.store.setState({ ids: [...this.all.keys()] });
    return () => {
      // A graph drawn anew under the same name has already taken its place.
      if (this.all.get(target.id) !== target) return;
      this.all.delete(target.id);
      this.store.setState({ ids: [...this.all.keys()] });
    };
  }

  /** Says that what a graph can be used for may have changed, as once its mathematics has been worked out. */
  changed(): void {
    this.store.setState({ ids: [...this.all.keys()] });
  }

  /** The chosen graph stays chosen while it is briefly away, as when its expression is being edited. */
  get active(): GraphTarget | null {
    const { activeId } = this.store.getState();
    return activeId === null ? null : (this.all.get(activeId) ?? null);
  }

  choose(id: string | null): void {
    if (this.store.getState().activeId !== id) this.store.setState({ activeId: id });
  }
}
