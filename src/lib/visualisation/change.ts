import { createStore, type StoreApi } from "zustand/vanilla";
import type { Grip, Pull, Wrist } from "@/lib/hands/handles";
import type { Spot } from "@/lib/hands/types";

/**
 * Starts a change to a figure. `next` says what it becomes once the hand has got
 * to a spot, or null if it can’t go there, in which case it waits where it was.
 * `stretch` says the same for both hands together.
 */
export type Hold<T> = (label: string, next: (to: Spot, wrist: Wrist) => T | null, stretch?: (pull: Pull) => T | null) => Grip;
const AT_REST: Wrist = { nearer: 0, twist: 0 };

interface ChangeState<T> {
  now: T | null;
  isHeld: boolean;
}

/**
 * A figure while something of it is held. Nothing is saved before it is let go,
 * so a drag is one step to undo. What was made of it then stays on screen until
 * the engine has worked out the figure anew, so that it doesn’t jump back first.
 */
export class Change<T> {
  readonly store: StoreApi<ChangeState<T>> = createStore<ChangeState<T>>(() => ({ now: null, isHeld: false }));

  constructor(
    private readonly commit: (label: string, change: T) => void,
    /** Something that has been taken hold of is about to change. */
    private readonly begin: () => void = () => {},
  ) {}

  readonly hold: Hold<T> = (label, next, stretch) => {
    let last: T | null = null;
    const become = (change: T | null) => {
      if (change === null) return;
      if (last === null) this.begin();
      last = change;
      this.store.setState({ now: change, isHeld: true });
    };
    return {
      move: (to, wrist = AT_REST) => become(next(to, wrist)),
      ...(stretch ? { stretch: (pull: Pull) => become(stretch(pull)) } : {}),
      drop: () => {
        if (last === null) return;
        const change = last;
        last = null;
        this.store.setState({ now: change, isHeld: false });
        this.commit(label, change);
      },
    };
  };

  /** Changes it at once, without a hand on it. */
  make(label: string, change: T): void {
    this.store.setState({ now: change, isHeld: false });
    this.commit(label, change);
  }

  /** The figure has been worked out again, so what was made of it by hand has become what it is. */
  settle(): void {
    if (!this.store.getState().isHeld && this.store.getState().now !== null) this.store.setState({ now: null, isHeld: false });
  }
}
