"use client";

import { useEffect, useRef, useState } from "react";
import { DIAGRAM_HEIGHT } from "@/lib/diagram/model";
import { workspace } from "@/lib/store";
import { registerFocus } from "@/lib/store/ui";
import { DiagramCanvas } from "@/components/diagram/canvas";
import { HintBar } from "@/components/diagram/hint-bar";
import { Properties } from "@/components/diagram/properties";
import { Toolbar } from "@/components/diagram/toolbar";
import { useEditor, useShown } from "@/components/diagram/use-editor";
import { RoomButtons, ViewOptions, ZoomButtons } from "@/components/diagram/view-controls";
import { GraphStage } from "@/components/graph/graph-stage";
import { HeightHandle } from "@/components/ui/height-handle";
import type { BlockViewProps } from "./types";

/** A drawing made of mathematics: shapes that can be moved, measured and built on. */
export function DiagramBlock({ block }: BlockViewProps<"diagram">) {
  const { id, content: diagram } = block;
  const editor = useEditor(id);
  const shown = useShown(editor, diagram);
  const canvas = useRef<HTMLDivElement>(null);
  const [isGraphing, setGraphing] = useState(false);
  const focusCanvas = () => canvas.current?.focus({ preventScroll: true });
  useEffect(() => registerFocus(id, () => canvas.current?.focus()), [id]);

  return (
    <div className="@container my-1">
      <div className="overflow-clip rounded-md border border-line focus-within:border-line-strong">
        <div style={{ height: diagram.height + CHROME }}>
          <GraphStage id={id}>
            <div className="flex h-full flex-col bg-canvas">
              {/* The tools stay in sight however far down the drawing the page is. */}
              <div className="sticky top-0 z-10 shrink-0">
                <div className="flex shrink-0 items-center gap-1 border-b border-line bg-panel py-1 pr-2 pl-4">
                  <input
                    aria-label="Title"
                    value={diagram.title}
                    placeholder="Diagram"
                    onChange={(event) => workspace.updateBlock(id, "diagram", { title: event.target.value })}
                    className="min-w-0 flex-1 bg-transparent py-0.5 font-medium placeholder:text-ink focus-visible:outline-none"
                  />
                  <ViewOptions blockId={block.id} editor={editor} diagram={diagram} />
                  <RoomButtons blockId={id} />
                </div>
                <Toolbar blockId={id} editor={editor} onUse={() => { setGraphing(false); focusCanvas(); }} onGraph={() => setGraphing(true)} />
                <HintBar editor={editor} diagram={diagram} isGraphing={isGraphing} onDone={() => { setGraphing(false); focusCanvas(); }} />
              </div>
              <div className="relative min-h-0 flex-1">
                <DiagramCanvas editor={editor} diagram={diagram} shown={shown} frame={canvas} />
                <ZoomButtons blockId={id} editor={editor} />
                <Properties blockId={id} editor={editor} diagram={diagram} shown={shown} onDone={focusCanvas} />
              </div>
            </div>
          </GraphStage>
        </div>
        <HeightHandle label="Diagram height" range={DIAGRAM_HEIGHT} height={diagram.height} onChange={(height) => workspace.updateBlock(id, "diagram", { height })} />
      </div>
    </div>
  );
}

/** The title, the tools and the hint, above the drawing itself. */
const CHROME = 84;
