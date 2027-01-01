"use client";

import { Expand, Maximize, Minus, Plus, Scan, SquareArrowOutUpRight } from "lucide-react";
import { UNITS, type Diagram, type Unit } from "@/lib/diagram/model";
import type { Editor } from "@/lib/diagram/editor";
import { fillWindow, leaveFullScreen, modeOf, useStage } from "@/lib/graph/stage";
import { showFullScreen } from "@/components/graph/graph-tools";
import { useOpenInWorkspace } from "@/components/grapher/open-in-workspace";
import { Button, IconButton } from "@/components/ui/button";
import { Options, Select, Toggle } from "@/components/visualisation/controls";

/** What is shown behind and beside the drawing, and how measurements are written. */
export function ViewOptions({ editor, diagram }: { editor: Editor; diagram: Diagram }) {
  const { settings, objects } = diagram;
  const { openDiagram } = useOpenInWorkspace();
  const hidden = objects.filter((object) => object.isHidden && object.kind !== "partition").length;
  const toggles = [
    ["hasGrid", "Grid"], ["hasAxes", "Axes"], ["isSnapping", "Snap to the grid and to shapes"], ["isCorrecting", "Correct shapes drawn by hand"], ["hasNames", "Names of points"],
  ] as const;
  return (
    <Options label="Diagram options">
      {toggles.map(([key, label]) => (
        <Toggle key={key} label={label} checked={settings[key]} onChange={(isOn) => editor.setSettings({ [key]: isOn })} />
      ))}
      <label className="flex items-center justify-between gap-3">
        Unit of length
        <Select label="Unit of length" value={settings.unit} options={UNITS.map((unit) => ({ value: unit, label: unit === "none" ? "None" : unit }))} onChange={(unit: Unit) => editor.setSettings({ unit })} />
      </label>
      <label className="flex items-center justify-between gap-3">
        Decimal places
        <Select label="Decimal places" value={String(settings.decimals)} options={[0, 1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: String(n) }))} onChange={(decimals) => editor.setSettings({ decimals: Number(decimals) })} />
      </label>
      <Button onClick={() => void openDiagram(diagram)}><SquareArrowOutUpRight size={14} aria-hidden /> Open a copy in the graphing workspace</Button>
      {hidden > 0 && <Button onClick={() => editor.showHidden()}>Show {hidden === 1 ? "what is hidden" : `the ${hidden} hidden things`}</Button>}
    </Options>
  );
}

/** Buttons for more room, while the diagram is in its page. */
export function RoomButtons({ blockId }: { blockId: string }) {
  if (useStage((s) => modeOf(s, blockId)) !== "page") return null;
  return (
    <>
      <IconButton label="Fill window" onClick={() => fillWindow(blockId)}><Expand size={14} /></IconButton>
      <IconButton label="Full screen" onClick={() => showFullScreen(blockId)}><Maximize size={14} /></IconButton>
    </>
  );
}

const ZOOM_STEP = 1.3;
export function ZoomButtons({ blockId, editor }: { blockId: string; editor: Editor }) {
  const isFull = useStage((s) => modeOf(s, blockId)) === "screen";
  const button = "flex size-7 items-center justify-center text-muted hover:bg-hover hover:text-ink";
  return (
    <div role="group" aria-label="View" className="elevated absolute bottom-2.5 left-2.5 flex overflow-hidden rounded-md border border-line bg-canvas shadow-sm">
      <button type="button" aria-label="Zoom out" title="Zoom out (−)" className={button} onClick={() => editor.zoomBy(1 / ZOOM_STEP)}><Minus size={14} /></button>
      <button type="button" aria-label="Zoom in" title="Zoom in (+)" className={button} onClick={() => editor.zoomBy(ZOOM_STEP)}><Plus size={14} /></button>
      <button type="button" aria-label="Show everything" title="Show everything (0)" className={button} onClick={() => editor.fit()}><Scan size={14} /></button>
      {isFull && <button type="button" className="border-l border-line px-2.5 text-[13px] text-muted hover:bg-hover hover:text-ink" onClick={leaveFullScreen}>Leave full screen</button>}
    </div>
  );
}
