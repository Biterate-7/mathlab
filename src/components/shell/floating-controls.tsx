"use client";

import { Minimize } from "lucide-react";
import { useEffect } from "react";
import { leaveFullScreen, useStage, watchForLeaving } from "@/lib/graph/stage";
import { EditingTools } from "@/components/editing/mode-bar";

/** What floats in the upper right corner, over the page or an enlarged graph, without taking any room from it. */
export function FloatingControls() {
  const { isWide, isFull } = useStage();
  return (
    <div data-over-stage className={`fixed right-3 z-40 flex items-start gap-2 ${isFull ? "top-3" : isWide ? "top-13" : "top-15"}`}>
      {isFull && <LeaveFullScreen />}
      <EditingTools />
    </div>
  );
}

function LeaveFullScreen() {
  useEffect(watchForLeaving, []);
  return (
    <button
      type="button"
      className="hud flex h-8 items-center gap-2 rounded-full pr-2 pl-3 whitespace-nowrap shadow-pop transition-colors duration-200 hover:bg-[rgb(18_21_25/0.94)]"
      onClick={leaveFullScreen}
    >
      <Minimize size={13} aria-hidden className="text-muted" />
      Exit full screen
      <kbd aria-hidden className="rounded-full border border-line px-1.5 font-sans text-[11px] text-muted">
        Esc
      </kbd>
    </button>
  );
}
