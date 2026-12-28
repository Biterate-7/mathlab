"use client";

import { Box, Grab, Move, Pencil, Redo2, Rotate3d, Spline, Undo2, type LucideIcon } from "lucide-react";
import { useLayoutEffect } from "react";
import { useStore } from "zustand";
import { chooseActivity, chooseManner, useActivity, useEditing, useOffered, type Activity } from "@/lib/editing";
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

/** Chooses what the pointer does on the graph, and takes back what it did. */
function ModeBar({ id }: { id: string }) {
  const activity = useActivity(id);
  const { done, undone } = useStore(steps.store);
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
      {(done.length > 0 || undone.length > 0) && (
        <div className="hud flex h-8 items-center gap-0.5 rounded-full px-1 shadow-pop">
          <button type="button" aria-label="Undo" title={done.length > 0 ? `Undo: ${done.at(-1)!.label}` : "Undo"} disabled={done.length === 0} className={tool} onClick={() => steps.undo()}>
            <Undo2 size={14} />
          </button>
          <button type="button" aria-label="Redo" title={undone.length > 0 ? `Redo: ${undone.at(-1)!.label}` : "Redo"} disabled={undone.length === 0} className={tool} onClick={() => steps.redo()}>
            <Redo2 size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
