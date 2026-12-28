"use client";

import { Maximize, Shrink } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { graphColors } from "@/lib/graph/colors";
import { leaveFullScreen, leaveWindow, modeOf, useStage } from "@/lib/graph/stage";
import type { GraphTarget } from "@/lib/hands/targets";
import { figureExpressions, figureLabel } from "@/lib/notebook/figure-definitions";
import { useWorkspace } from "@/lib/store";
import { ShortEquation } from "@/components/hands/equation";
import { showFullScreen } from "./graph-tools";

/**
 * Holds a graph and gives it as much room as it is meant to have. Only the box
 * around the graph changes, so nothing in it is ever drawn from scratch.
 */
export function GraphStage({ id, kind, children }: { id: string; kind: GraphTarget["kind"]; children: ReactNode }) {
  const mode = useStage((s) => modeOf(s, id));
  const isEnlarged = mode !== "page";
  const slot = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const place = slot.current;
    if (!isEnlarged || !stage.current) return;
    const bringBack = setAside(stage.current);
    return () => {
      bringBack();
      // The page may have moved while it was covered.
      place?.scrollIntoView({ block: "nearest" });
    };
  }, [isEnlarged]);
  useEffect(() => {
    if (mode !== "screen") return;
    // The button that was pressed is gone, and the keyboard and wheel should work at once.
    const node = stage.current;
    focusGraph(node);
    return () => focusGraph(node);
  }, [mode]);
  useEffect(
    () => () => {
      if (modeOf(useStage.getState(), id) === "screen") leaveFullScreen();
    },
    [id],
  );

  return (
    <div ref={slot} className="h-full">
      <div ref={stage} data-stage={isEnlarged ? mode : undefined} className={`group/stage flex flex-col ${isEnlarged ? "fixed inset-0 z-40 bg-canvas" : "h-full"}`}>
        {mode === "window" && <StageBar id={id} kind={kind} />}
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    </div>
  );
}

const focusGraph = (stage: HTMLElement | null) => stage?.querySelector<HTMLElement>("[role=application]")?.focus({ preventScroll: true });

/** Makes everything the graph covers unreachable, except what is shown over it. Returns how to undo that. */
function setAside(stage: HTMLElement): () => void {
  const aside: Element[] = [];
  for (let node: HTMLElement = stage; node.parentElement && node.parentElement !== document.body; node = node.parentElement) {
    for (const other of node.parentElement.children) {
      if (other === node || other.hasAttribute("inert") || other.hasAttribute("data-over-stage")) continue;
      other.setAttribute("inert", "");
      aside.push(other);
    }
  }
  return () => aside.forEach((node) => node.removeAttribute("inert"));
}

function StageBar({ id, kind }: { id: string; kind: GraphTarget["kind"] }) {
  const button = "flex h-7 shrink-0 items-center gap-1.5 rounded px-2 text-muted hover:bg-panel-strong hover:text-ink";
  return (
    <header className="flex h-10 shrink-0 items-center gap-3 border-b border-line px-2 text-[13px]">
      <button type="button" className={button} onClick={leaveWindow}>
        <Shrink size={14} aria-hidden /> Show in page
      </button>
      <Legend id={id} />
      <button type="button" className={`ml-auto ${button}`} onClick={() => showFullScreen(id, kind)}>
        <Maximize size={14} aria-hidden /> Full screen
      </button>
    </header>
  );
}

/** What is drawn, since its expressions are in the page underneath. */
function Legend({ id }: { id: string }) {
  const block = useWorkspace((s) => s.blocks[id]);
  let name = "";
  let lines: { key: string; latex: string; color?: string }[] = [];
  if (block?.type === "graph") {
    lines = block.content.expressions.filter((e) => e.visible && e.latex.trim() !== "").map((e) => ({ key: e.id, latex: e.latex, color: graphColors[e.color].hex }));
  } else if (block?.type === "visualisation") {
    name = block.content.title || figureLabel(block.content.figure.kind);
    lines = figureExpressions(block.content.figure).map((latex, i) => ({ key: String(i), latex }));
  }
  return (
    <div data-testid="stage-legend" className="flex min-w-0 items-center gap-4 overflow-hidden whitespace-nowrap">
      {name && <span className="truncate font-medium">{name}</span>}
      {lines.map(({ key, latex, color }) => (
        <span key={key} className="flex shrink-0 items-center gap-1.5">
          {color && <span aria-hidden className="size-2 rounded-full" style={{ background: color }} />}
          <ShortEquation latex={latex} />
        </span>
      ))}
    </div>
  );
}
