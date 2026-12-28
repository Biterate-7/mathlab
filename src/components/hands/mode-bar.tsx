"use client";

import { Box, Move, Pencil, Redo2, Spline, Undo2, type LucideIcon } from "lucide-react";
import { useStore } from "zustand";
import { hands, useActiveTarget, useActivity, useHands, useOffered } from "@/lib/hands";
import type { Activity } from "@/lib/hands/engine";
import { steps } from "@/lib/store";
import { HandPress } from "./hand-press";

const ACTIVITIES: Record<Activity, { name: string; hint: string; icon: LucideIcon }> = {
  navigate: { name: "Navigate", hint: "Move, turn and zoom the view", icon: Move },
  manipulate: { name: "Manipulate", hint: "Take hold of the mathematics itself and change it", icon: Spline },
  draw: { name: "Draw", hint: "Draw a curve and get its equation", icon: Pencil },
  create: { name: "Create 3D", hint: "Draw a profile and make a solid or surface of it", icon: Box },
};

/** Chooses what hands and the mouse are for on the graph in hand, and takes back what they did. */
export function ModeBar() {
  const id = useActiveTarget();
  const activity = useActivity(id);
  const isIntroduced = useHands((s) => s.introduction === null);
  const { done, undone } = useStore(steps.store);
  const offered = useOffered();
  if (offered.length < 2 || !isIntroduced) return null;
  const tool = "flex size-6 items-center justify-center rounded-full text-muted hover:bg-panel-strong hover:text-ink disabled:pointer-events-none disabled:opacity-35";
  return (
    <div className="flex items-start gap-2">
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
              className="flex h-[26px] items-center gap-1.5 rounded-full px-2.5 whitespace-nowrap text-muted transition-colors hover:text-ink aria-checked:bg-panel-strong aria-checked:text-ink"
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
