"use client";

import { Box, Grab, Move, Pencil, Redo2, Rotate3d, Spline, Undo2, type LucideIcon } from "lucide-react";
import { useCallback, useLayoutEffect, useSyncExternalStore } from "react";
import { useStore } from "zustand";
import { chooseActivity, chooseManner, useActivity, useEditing, useOffered, type Activity, type History } from "@/lib/editing";
import { fillWindow, leaveWindow } from "@/lib/graph/stage";
import type { Manner } from "@/lib/sketch/reconstruct";
import { steps } from "@/lib/store";

const ACTIVITIES: Record<Activity, { name: string; hint: string; icon: LucideIcon }> = {
  navigate: { name: "Navigate", hint: "Move, turn and zoom the view", icon: Move },
  grab: { name: "Grab", hint: "Take hold of the object and move it anywhere", icon: Grab },
  rotate: { name: "Rotate", hint: "Turn the object itself any way", icon: Rotate3d },
  manipulate: { name: "Deform", hint: "Take hold of the mathematics itself and change it", icon: Spline },
  draw: { name: "Draw", hint: "Draw a curve and get its equation", icon: Pencil },
  create: { name: "Create 3D", hint: "Draw a profile and make a solid or surface of it", icon: Box },
};

const CHOICE = "flex h-[26px] items-center gap-1.5 rounded-full px-2.5 whitespace-nowrap text-muted transition-colors hover:text-ink aria-checked:bg-panel-strong aria-checked:text-ink";

/** What becomes of a drawing. */
const MANNERS: { id: Manner; name: string; hint: string }[] = [
  { id: "smart", name: "Smart", hint: "Works out the shape you meant and makes it exact" },
  { id: "smooth", name: "Smooth", hint: "Keeps the curve you drew, without the tremble" },
  { id: "precise", name: "Precise", hint: "Puts the shape you meant on round numbers" },
];

/** The tools of the graph that is being edited, which has the whole window meanwhile. The full screen is left for the person to ask for. */
export function EditingTools() {
  const id = useEditing((s) => s.activeId);
  useLayoutEffect(() => {
    if (id !== null) fillWindow(id);
    else leaveWindow();
  }, [id]);
  return id === null ? null : <ModeBar id={id} />;
}

const never = () => () => {};
const can = (history: History | undefined, which: "canUndo" | "canRedo") => () => history?.[which]() ?? false;

/** Chooses what the pointer does on the graph, and takes back what it did. */
function ModeBar({ id }: { id: string }) {
  const activity = useActivity(id);
  const { done, undone } = useStore(steps.store);
  const history = useEditing((s) => s.graphs[id]?.history);
  const subscribe = useCallback((listener: () => void) => (history?.subscribe ?? never)(listener), [history]);
  const canUndo = useSyncExternalStore(subscribe, can(history, "canUndo"), () => false) || done.length > 0;
  const canRedo = useSyncExternalStore(subscribe, can(history, "canRedo"), () => false) || undone.length > 0;
  // A graph may have been changed in some other way since, and it is that which is taken back first.
  const [last, next] = [done.at(-1), undone.at(-1)];
  const [undoes, redoes] = [last && (!history || last.isAt("after")) ? `Undo: ${last.label}` : "Undo", next && (!history || next.isAt("before")) ? `Redo: ${next.label}` : "Redo"];
  const chosen = useEditing((s) => s.manner);
  const offered = useOffered();
  if (offered.length < 2) return null;
  const tool = "flex size-6 items-center justify-center rounded-full text-muted hover:bg-panel-strong hover:text-ink disabled:pointer-events-none disabled:opacity-35";
  return (
    <div className="flex flex-wrap items-start justify-end gap-2">
      {(activity === "draw" || activity === "create") && (
        <div role="radiogroup" aria-label="What becomes of a drawing" className="hud flex h-8 items-center gap-0.5 rounded-full p-0.5 shadow-pop">
          {MANNERS.map(({ id, name, hint }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={chosen === id}
              title={hint}
              className={CHOICE}
              onClick={() => chooseManner(id)}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      <div role="radiogroup" aria-label="Tool" className="hud flex h-8 items-center gap-0.5 rounded-full p-0.5 shadow-pop">
        {offered.map((name) => {
          const { icon: Icon, ...words } = ACTIVITIES[name];
          return (
            <button
              key={name}
              type="button"
              role="radio"
              aria-checked={activity === name}
              title={words.hint}
              className={CHOICE}
              onClick={() => chooseActivity(name)}
            >
              <Icon size={13} aria-hidden />
              <span className="max-lg:sr-only">{words.name}</span>
            </button>
          );
        })}
      </div>
      {(canUndo || canRedo) && (
        <div className="hud flex h-8 items-center gap-0.5 rounded-full px-1 shadow-pop">
          <button type="button" aria-label="Undo" title={undoes} disabled={!canUndo} className={tool} onClick={() => (history ? history.undo() : steps.undo())}>
            <Undo2 size={14} />
          </button>
          <button type="button" aria-label="Redo" title={redoes} disabled={!canRedo} className={tool} onClick={() => (history ? history.redo() : steps.redo())}>
            <Redo2 size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
