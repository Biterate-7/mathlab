"use client";

import { Box, Grab, Move, Pencil, Redo2, Rotate3d, Spline, Undo2, type LucideIcon } from "lucide-react";
import { useStore } from "zustand";
import { hands, targets, useActiveTarget, useActivity, useHands, useOffered } from "@/lib/hands";
import type { Activity } from "@/lib/hands/engine";
import type { HandSettings } from "@/lib/hands/settings";
import { steps } from "@/lib/store";
import { HandPress } from "./hand-press";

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
const DRAWINGS: { id: HandSettings["drawing"]; name: string; hint: string }[] = [
  { id: "smart", name: "Smart", hint: "Works out the shape you meant and makes it exact" },
  { id: "smooth", name: "Smooth", hint: "Keeps the curve you drew, without the tremble" },
  { id: "precise", name: "Precise", hint: "Puts the shape you meant on round numbers" },
];

/** Chooses what hands and the mouse are for on the graph in hand, and takes back what they did. */
export function ModeBar() {
  const id = useActiveTarget();
  const activity = useActivity(id);
  const isIntroduced = useHands((s) => s.introduction === null);
  const { done, undone } = useStore(steps.store);
  const drawing = useHands((s) => s.settings.drawing);
  const offered = useOffered();
  if (offered.length < 2 || !isIntroduced) return null;
  const tool = "flex size-6 items-center justify-center rounded-full text-muted hover:bg-panel-strong hover:text-ink disabled:pointer-events-none disabled:opacity-35";
  const choose = (next: HandSettings["drawing"]) => {
    hands.change({ drawing: next });
    targets.active?.sketch?.()?.readAgain?.();
  };
  return (
    <div className="flex flex-wrap items-start justify-end gap-2">
      {(activity === "draw" || activity === "create") && (
        <div role="radiogroup" aria-label="What becomes of a drawing" className="hud flex h-8 items-center gap-0.5 rounded-full p-0.5 shadow-pop">
          {DRAWINGS.map(({ id, name, hint }) => (
            <HandPress
              key={id}
              name={`drawing-${id}`}
              role="radio"
              aria-checked={drawing === id}
              title={hint}
              className={CHOICE}
              onClick={() => choose(id)}
            >
              {name}
            </HandPress>
          ))}
        </div>
      )}
      <div role="radiogroup" aria-label="What hands do" className="hud flex h-8 items-center gap-0.5 rounded-full p-0.5 shadow-pop">
        {offered.map((name) => {
          const { icon: Icon, ...words } = ACTIVITIES[name];
          return (
            <HandPress
              key={name}
              name={`mode-${name}`}
              role="radio"
              aria-checked={activity === name}
              title={words.hint}
              className={CHOICE}
              onClick={() => hands.choose(name)}
            >
              <Icon size={13} aria-hidden />
              <span className="max-lg:sr-only">{words.name}</span>
            </HandPress>
          );
        })}
      </div>
      {(done.length > 0 || undone.length > 0) && (
        <div className="hud flex h-8 items-center gap-0.5 rounded-full px-1 shadow-pop">
          <HandPress name="undo" aria-label="Undo" title={done.length > 0 ? `Undo: ${done.at(-1)!.label}` : "Undo"} disabled={done.length === 0} className={tool} onClick={() => steps.undo()}>
            <Undo2 size={14} />
          </HandPress>
          <HandPress name="redo" aria-label="Redo" title={undone.length > 0 ? `Redo: ${undone.at(-1)!.label}` : "Redo"} disabled={undone.length === 0} className={tool} onClick={() => steps.redo()}>
            <Redo2 size={14} />
          </HandPress>
        </div>
      )}
    </div>
  );
}
