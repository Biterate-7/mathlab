"use client";

import { create } from "zustand";
import { getLocalStorage } from "@/lib/persistence/journal";
import type { Pad } from "@/lib/sketch/pad";
import type { Manner } from "@/lib/sketch/reconstruct";

/** What a graph is being used for. `navigate` only looks at it. The others change its mathematics, or draw on it. */
export type Activity = "navigate" | "grab" | "rotate" | "manipulate" | "draw" | "create";

/** A graph on the page that can be edited on the graph itself. */
export interface Editable {
  readonly activities: readonly Activity[];
  /** What is being drawn on, if anything. */
  pad(): Pad | null;
  /** How to take things back, for a graph that remembers more than what was done by hand. */
  readonly history?: History;
}
export interface History {
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  subscribe(listener: () => void): () => void;
}

interface Editing {
  /** The one graph whose tools are open. It stays chosen while it is briefly away, as when its expression is being changed. */
  activeId: string | null;
  activity: Activity;
  /** What becomes of a drawing. */
  manner: Manner;
  graphs: Readonly<Record<string, Editable>>;
}

/** All that can be done with a graph that offers nothing more. */
export const ONLY_LOOKING: readonly Activity[] = ["navigate"];
const MANNERS: readonly Manner[] = ["smart", "smooth", "precise"];
const KEY = "mathlab:drawing";
/** How long a graph may be away before its tools are closed. */
const GONE_MS = 1500;
/** The same for one that was chosen before it was there, whose mathematics may still have to be worked out. */
const COMING_MS = 10_000;

function savedManner(): Manner {
  try {
    const saved = getLocalStorage()?.getItem(KEY);
    return MANNERS.find((manner) => manner === saved) ?? "smart";
  } catch {
    return "smart";
  }
}

export const useEditing = create<Editing>(() => ({ activeId: null, activity: "navigate", manner: savedManner(), graphs: {} }));

const offeredIn = ({ activeId, graphs }: Editing): readonly Activity[] => (activeId === null ? undefined : graphs[activeId]?.activities) ?? ONLY_LOOKING;
/** What the graph whose tools are open can be used for. */
export const useOffered = (): readonly Activity[] => useEditing(offeredIn);
/** What a graph is being used for. Only the one whose tools are open is ever used for more than looking. */
export const useActivity = (id: string): Activity => useEditing((s) => (s.activeId === id && offeredIn(s).includes(s.activity) ? s.activity : "navigate"));

let gone: ReturnType<typeof setTimeout> | undefined;
let wasThere = false;
/** Closes the tools of a graph that has been taken off the page. */
function follow(): void {
  const { activeId, graphs } = useEditing.getState();
  if (activeId === null || graphs[activeId]) {
    clearTimeout(gone);
    gone = undefined;
    wasThere = activeId !== null;
  } else gone ??= setTimeout(closeEditing, wasThere ? GONE_MS : COMING_MS);
}

/** Says that a graph is on the page and what it can be used for. Returns how to take that back. */
export function offerEditing(id: string, graph: Editable): () => void {
  useEditing.setState(({ graphs }) => ({ graphs: { ...graphs, [id]: graph } }));
  follow();
  return () => {
    // A graph drawn anew under the same name has already taken its place.
    if (useEditing.getState().graphs[id] !== graph) return;
    useEditing.setState(({ graphs: { [id]: _, ...others } }) => ({ graphs: others }));
    follow();
  };
}

function take(change: Pick<Editing, "activeId"> & Partial<Editing>): void {
  clearTimeout(gone);
  gone = undefined;
  wasThere = false;
  useEditing.setState(change);
  follow();
}
/** Opens the tools of a graph, which may be on the page only in a moment. */
export const openEditing = (id: string): void => take({ activeId: id });
export const closeEditing = (): void => take({ activeId: null, activity: "navigate" });
/** Goes on with another graph, if tools are open at all. */
export function passEditing(id: string, activity: Activity): void {
  if (useEditing.getState().activeId !== null) take({ activeId: id, activity });
}

export function chooseActivity(activity: Activity): void {
  if (offeredIn(useEditing.getState()).includes(activity)) useEditing.setState({ activity });
}

/** What has just been drawn is read once more in the new manner. */
export function chooseManner(manner: Manner): void {
  useEditing.setState({ manner });
  try {
    getLocalStorage()?.setItem(KEY, manner);
  } catch (error) {
    // With storage full or forbidden, the choice lasts until the page is closed.
    console.warn("The way of drawing could not be saved", error);
  }
  const { activeId, graphs } = useEditing.getState();
  if (activeId !== null) graphs[activeId]?.pad()?.readAgain();
}
