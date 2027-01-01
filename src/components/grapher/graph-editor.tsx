"use client";

import { ChartSpline, Keyboard, PanelLeftClose, PanelLeftOpen, Redo2, Shrink, SlidersHorizontal, Undo2, X } from "lucide-react";
import { memo, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { useEditing } from "@/lib/editing";
import { leaveWindow, modeOf, useStage } from "@/lib/graph/stage";
import { describeGraph } from "@/lib/grapher/project/describe";
import { GRAPH_HEIGHT } from "@/lib/grapher/project/model";
import type { Session } from "@/lib/grapher/runtime/session";
import { registerFocus, useUi } from "@/lib/store/ui";
import { GraphStage } from "@/components/graph/graph-stage";
import { IconButton } from "@/components/ui/button";
import { HeightHandle } from "@/components/ui/height-handle";
import { AnalysisPanel } from "./analysis";
import { BoardContext, createBoard, takeTool, useBoard, useBoardApi } from "./board";
import { focusEdge } from "./commands";
import { BlockContext, SessionContext, useBlockId, useGraph, useSession } from "./context";
import { Segments } from "./controls";
import type { PainterRef } from "./export";
import { Keypad } from "./keypad";
import { AddButton, LineList } from "./list";
import { PlaneView } from "./plane-view";
import { SettingsPanel } from "./settings";
import { ShareMenu } from "./share";
import { SpaceView } from "./space-view";
import { ToolMenu } from "./tools";
import { redoHere, undoHere, undoKeyHere } from "./undo";

const LIST_WIDTH = { min: 240, max: 640, usual: 300 };
const WIDTH_KEY = "mathlab:graph-list-width";
const isTyping = (target: EventTarget | null): boolean => target instanceof HTMLElement && target.closest("input:not([type=range]):not([type=checkbox]), textarea, select, math-field, [contenteditable=true]") !== null;

/**
 * A graph with all there is to do on it, in the flow of its page. Everything in
 * here reads from the graph's own session, so nothing that is done on it draws
 * the rest of the page again.
 */
export const GraphEditor = memo(function GraphEditor({ blockId, session }: { blockId: string; session: Session }) {
  const [board] = useState(createBoard);
  return (
    <BlockContext value={blockId}>
      <SessionContext value={session}>
        <BoardContext value={board}>
          <Layout />
        </BoardContext>
      </SessionContext>
    </BlockContext>
  );
});

function Layout() {
  const session = useSession();
  const board = useBoardApi();
  const blockId = useBlockId();
  const { store } = session;
  const root = useRef<HTMLDivElement>(null);
  const painter = useRef<PainterRef>(null);
  const describedBy = useId();
  const [dimension, theme, textSize] = [useGraph((s) => s.graph.settings.dimension), useGraph((s) => s.graph.settings.theme), useGraph((s) => s.graph.settings.textSize)];
  const [height, hasList] = [useGraph((s) => s.graph.height), useGraph((s) => s.graph.hasList)];
  const hasKeypad = useBoard((s) => s.hasKeypad);
  const panel = useBoard((s) => s.panel);
  const [width, setWidth] = useListWidth();

  useEffect(
    () => registerFocus(blockId, (edge) => {
      if (store.graph.hasList) focusEdge(session, edge);
      else root.current?.querySelector<HTMLElement>("[data-graph]")?.focus();
    }),
    [blockId, session, store],
  );
  // Somebody who has gone on to another block is done with the line they were on.
  useEffect(
    () => useUi.subscribe(({ activeBlockId }, before) => {
      if (activeBlockId === before.activeBlockId || before.activeBlockId !== blockId) return;
      store.select(null);
      board.setState({ trace: null, tool: null, picked: [] });
    }),
    [blockId, store, board],
  );
  // A line that is chosen on the graph is brought into view in the list. The page itself stays where it is.
  useEffect(
    () => store.api.subscribe(({ selected }, before) => {
      if (selected === before.selected || selected === null) return;
      requestAnimationFrame(() => {
        const list = root.current?.querySelector("[data-lines]");
        const row = list?.querySelector(`[data-line="${CSS.escape(selected)}"]`);
        if (!list || !row) return;
        const [seen, own] = [list.getBoundingClientRect(), row.getBoundingClientRect()];
        if (own.top < seen.top) list.scrollTop -= seen.top - own.top;
        else if (own.bottom > seen.bottom) list.scrollTop += Math.min(own.bottom - seen.bottom, own.top - seen.top);
      });
    }),
    [store],
  );
  const onKeyDown = (event: KeyboardEvent) => {
    if (!event.defaultPrevented && !isTyping(event.target) && undoKeyHere(event, session, blockId)) event.preventDefault();
  };

  return (
    <div ref={root} data-graph-editor data-theme={theme === "app" ? undefined : theme} className="my-1 rounded-md border border-line bg-canvas text-ink focus-within:border-line-strong" onKeyDown={onKeyDown}>
      <GraphStage id={blockId} hasBar={false}>
        <div className="@container/graph flex h-full flex-col">
          <Bar painter={painter} />
          <div
            className="flex min-h-0 flex-col group-data-[stage]/stage:h-auto! group-data-[stage]/stage:flex-1 @2xl/graph:h-(--graph-height) @2xl/graph:flex-row"
            style={{ "--graph-height": `${height}px`, "--list-width": `${width}px` } as CSSProperties}
          >
            {hasList && (
              <section
                aria-label="Expressions"
                data-lines
                className={`min-h-0 overflow-y-auto overscroll-contain border-line [scrollbar-width:thin] group-data-[stage=screen]/stage:hidden @max-2xl/graph:max-h-60 @max-2xl/graph:shrink-0 @max-2xl/graph:border-b @2xl/graph:w-[min(var(--list-width),45%)] @2xl/graph:shrink-0 @2xl/graph:border-r ${panel ? "@max-5xl/graph:hidden" : ""}`}
                style={{ "--size": textSize, "--text-xs": `${12 * textSize}px`, fontSize: `${14 * textSize}px` } as CSSProperties}
              >
                <LineList />
              </section>
            )}
            {hasList && !panel && <Divider width={width} onChange={setWidth} />}
            <div className="relative min-w-0 overflow-hidden group-data-[stage]/stage:h-auto! group-data-[stage]/stage:min-h-0 group-data-[stage]/stage:flex-1 @max-2xl/graph:h-(--graph-height) @2xl/graph:flex-1">
              {dimension === 3 ? <SpaceView describedBy={describedBy} painterRef={painter} /> : <PlaneView describedBy={describedBy} />}
            </div>
            {panel && (
              <aside
                aria-label={panel === "analysis" ? "Analysis" : "Graph settings"}
                className="flex min-h-0 shrink-0 flex-col border-line group-data-[stage=screen]/stage:hidden @max-5xl/graph:order-first @max-2xl/graph:max-h-80 @max-2xl/graph:border-b @2xl/graph:w-[min(20rem,48%)] @max-5xl/graph:@2xl/graph:border-r @5xl/graph:border-l"
              >
                <div className="flex h-9 shrink-0 items-center justify-between border-b border-line pr-1 pl-3">
                  <h2 className="font-medium">{panel === "analysis" ? "Analysis" : "Graph settings"}</h2>
                  <IconButton label="Close" onClick={() => board.setState({ panel: null })}><X size={15} /></IconButton>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto p-3 [scrollbar-width:thin]">{panel === "analysis" ? <AnalysisPanel /> : <SettingsPanel />}</div>
              </aside>
            )}
          </div>
          {hasList && hasKeypad && <div className="group-data-[stage=screen]/stage:hidden"><Keypad /></div>}
          <Description id={describedBy} />
          <Announcer />
        </div>
      </GraphStage>
      <HeightHandle label="Graph height" range={GRAPH_HEIGHT} height={height} onChange={(next) => store.setHeight(next)} />
    </div>
  );
}

/** One slim bar for what concerns the graph as a whole. What concerns one line is beside that line. */
function Bar({ painter }: { painter: RefObject<PainterRef> }) {
  const session = useSession();
  const board = useBoardApi();
  const blockId = useBlockId();
  const { store } = session;
  // The editing tools have an undo of their own, which does the same.
  const isEditing = useEditing((s) => s.activeId === blockId);
  const isWide = useStage((s) => modeOf(s, blockId) === "window");
  const [dimension, title, hasList] = [useGraph((s) => s.graph.settings.dimension), useGraph((s) => s.graph.title), useGraph((s) => s.graph.hasList)];
  const [canUndo, canRedo] = [useGraph((s) => s.past.length > 0), useGraph((s) => s.future.length > 0)];
  const hasKeypad = useBoard((s) => s.hasKeypad);
  const panel = useBoard((s) => s.panel);
  const toggle = (which: "analysis" | "settings") => board.setState((s) => ({ panel: s.panel === which ? null : which }));
  const pressed = (isOn: boolean) => (isOn ? "bg-panel-strong text-ink" : "");
  return (
    <div role="group" aria-label="Graph" className="flex min-h-9 shrink-0 flex-wrap items-center gap-0.5 border-b border-line px-1 py-0.5 group-data-[stage=screen]/stage:hidden">
      {isWide && (
        <button type="button" className="mr-1 inline-flex h-7 items-center gap-1.5 rounded px-2 text-muted hover:bg-panel-strong hover:text-ink" onClick={leaveWindow}>
          <Shrink size={14} aria-hidden /> Show in page
        </button>
      )}
      <IconButton label={hasList ? "Hide the expressions" : "Show the expressions"} aria-pressed={hasList} onClick={() => store.showList(!hasList)}>{hasList ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}</IconButton>
      {hasList && (
        <>
          <AddButton />
          <IconButton label={hasKeypad ? "Hide the keypad" : "Show the keypad"} aria-pressed={hasKeypad} className={pressed(hasKeypad)} onClick={() => board.setState({ hasKeypad: !hasKeypad })}><Keyboard size={16} /></IconButton>
        </>
      )}
      {title && <span className="min-w-0 truncate px-2 font-medium @max-2xl/graph:hidden">{title}</span>}
      <div className="ml-auto flex items-center gap-0.5">
        {(canUndo || canRedo) && !isEditing && (
          <>
            <IconButton label="Undo" disabled={!canUndo} onClick={() => undoHere(session, blockId)}><Undo2 size={15} /></IconButton>
            <IconButton label="Redo" disabled={!canRedo} onClick={() => redoHere(session, blockId)}><Redo2 size={15} /></IconButton>
          </>
        )}
        {dimension === 2 && <ToolMenu />}
        <button type="button" aria-label="Analysis" aria-pressed={panel === "analysis"} title="Analysis" onClick={() => toggle("analysis")} className={`inline-flex h-7 items-center gap-1.5 rounded px-1.5 hover:bg-panel-strong hover:text-ink ${panel === "analysis" ? "bg-panel-strong text-ink" : "text-muted"}`}>
          <ChartSpline size={15} aria-hidden /><span className="@max-4xl/graph:sr-only">Analysis</span>
        </button>
        <div className="mx-1 w-19">
          <Segments label="Dimensions" value={String(dimension) as "2" | "3"} options={[{ value: "2", label: "2D" }, { value: "3", label: "3D" }]} onChange={(d) => {
            takeTool(board, null);
            store.setSettings({ dimension: d === "3" ? 3 : 2 });
          }} />
        </div>
        <ShareMenu painter={painter} />
        <IconButton label="Graph settings" aria-pressed={panel === "settings"} onClick={() => toggle("settings")} className={pressed(panel === "settings")}><SlidersHorizontal size={15} /></IconButton>
      </div>
    </div>
  );
}

function useListWidth(): [number, (width: number) => void] {
  const [width, setWidth] = useState(() => {
    try {
      const kept = Number(localStorage.getItem(WIDTH_KEY));
      return kept >= LIST_WIDTH.min && kept <= LIST_WIDTH.max ? kept : LIST_WIDTH.usual;
    } catch {
      return LIST_WIDTH.usual;
    }
  });
  const change = (next: number) => {
    const held = Math.round(Math.min(LIST_WIDTH.max, Math.max(LIST_WIDTH.min, next)));
    setWidth(held);
    try {
      localStorage.setItem(WIDTH_KEY, String(held));
    } catch { /* It is only a preference. */ }
  };
  return [width, change];
}
function Divider({ width, onChange }: { width: number; onChange(width: number): void }) {
  const start = useRef<{ x: number; width: number } | null>(null);
  const onKeyDown = (event: KeyboardEvent) => {
    const way = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!way) return;
    event.preventDefault();
    onChange(width + way * 16);
  };
  return (
    <div
      role="separator"
      aria-label="Width of the expressions"
      aria-orientation="vertical"
      aria-valuenow={width}
      aria-valuemin={LIST_WIDTH.min}
      aria-valuemax={LIST_WIDTH.max}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onDoubleClick={() => onChange(LIST_WIDTH.usual)}
      onPointerDown={(event: PointerEvent) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        // The list may be narrower than it was last made, where there is little room.
        start.current = { x: event.clientX, width: event.currentTarget.previousElementSibling?.clientWidth ?? width };
      }}
      onPointerMove={(event) => start.current && onChange(start.current.width + event.clientX - start.current.x)}
      onPointerUp={() => (start.current = null)}
      onPointerCancel={() => (start.current = null)}
      className="z-2 -mx-1 w-2 shrink-0 cursor-col-resize touch-none group-data-[stage=screen]/stage:hidden hover:bg-accent/40 @max-2xl/graph:hidden"
    />
  );
}

/** Words for the graph, put together again once it has been still for a moment. */
function Description({ id }: { id: string }) {
  const session = useSession();
  const [text, setText] = useState("");
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const write = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setText(describeGraph(session)), 500);
    };
    write();
    const stop = session.subscribe(write);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [session]);
  return <p id={id} className="sr-only">{text}</p>;
}
function Announcer() {
  return <p aria-live="polite" className="sr-only">{useBoard((s) => s.said)}</p>;
}
