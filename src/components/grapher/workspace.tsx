"use client";

import { Keyboard, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent } from "react";
import { describeGraph } from "@/lib/grapher/project/describe";
import { UNTITLED_GRAPH } from "@/lib/grapher/project/model";
import type { Session } from "@/lib/grapher/runtime/session";
import { IconButton } from "@/components/ui/button";
import { AnalysisPanel } from "./analysis";
import { BoardContext, useBoard, useBoardApi, type Board } from "./board";
import { SessionContext, lineFocus, useGraph, useSession } from "./context";
import type { PainterRef } from "./export";
import { Header } from "./header";
import { Keypad } from "./keypad";
import { AddButton, LineList } from "./list";
import { PlaneView } from "./plane-view";
import { SettingsPanel } from "./settings";
import { SpaceView } from "./space-view";

const LIST_WIDTH = { min: 280, max: 640, usual: 372 };
const WIDTH_KEY = "mathlab:graph-list-width";
const isTyping = (target: EventTarget | null): boolean => target instanceof HTMLElement && target.closest("input:not([type=range]):not([type=checkbox]), textarea, select, math-field, [contenteditable=true]") !== null;

export function Workspace({ session, board }: { session: Session; board: Board }) {
  return (
    <SessionContext value={session}>
      <BoardContext value={board}>
        <Layout />
      </BoardContext>
    </SessionContext>
  );
}

function Layout() {
  const session = useSession();
  const board = useBoardApi();
  const painter = useRef<PainterRef>(null);
  const dimension = useGraph((s) => s.graph.settings.dimension);
  const textSize = useGraph((s) => s.graph.settings.textSize);
  const hasList = useBoard((s) => s.hasList);
  const hasKeypad = useBoard((s) => s.hasKeypad);
  const panel = useBoard((s) => s.panel);
  const describedBy = useId();
  const title = useGraph((s) => s.graph.title);
  useEffect(() => {
    const write = () => (document.title = title || UNTITLED_GRAPH);
    write();
    // Next.js puts the app's own title back when it finishes changing pages, which can be after this.
    const timer = setTimeout(write, 400);
    return () => clearTimeout(timer);
  }, [title]);
  const [width, setWidth] = useListWidth();

  // Someone who has just made a graph is about to type into it.
  useEffect(() => {
    const [first, second] = session.store.items;
    if (first?.type !== "expression" || first.latex || second) return;
    session.store.select(first.id);
    lineFocus.focus(first.id);
  }, [session]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isTyping(event.target) || !(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "z") {
        if (event.shiftKey) session.store.redo();
        else session.store.undo();
      } else if (key === "y") session.store.redo();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [session]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Header painter={painter} />
      <div className="relative flex min-h-0 flex-1 max-md:flex-col-reverse">
        {hasList && (
          <section aria-label="Expressions" className="flex min-h-0 shrink-0 flex-col border-line max-md:h-[46%] max-md:border-t md:w-(--list-width) md:border-r" style={{ "--list-width": `${width}px`, "--size": textSize, "--text-xs": `${12 * textSize}px`, fontSize: `${14 * textSize}px` } as React.CSSProperties}>
            <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line px-2">
              <AddButton />
              <span className="flex-1" />
              <IconButton label={hasKeypad ? "Hide the keypad" : "Show the keypad"} aria-pressed={hasKeypad} className={hasKeypad ? "bg-panel-strong text-ink" : ""} onClick={() => board.setState({ hasKeypad: !hasKeypad })}><Keyboard size={16} /></IconButton>
              <IconButton label="Hide the expressions" onClick={() => board.setState({ hasList: false })}><PanelLeftClose size={16} /></IconButton>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin]"><LineList /></div>
          </section>
        )}
        {hasList && <Divider width={width} onChange={setWidth} />}
        <div className="relative min-h-0 min-w-0 flex-1">
          {dimension === 3 ? <SpaceView describedBy={describedBy} painterRef={painter} /> : <PlaneView describedBy={describedBy} />}
          {!hasList && (
            <div className="absolute top-3 left-3 z-2 elevated rounded-md border border-line bg-canvas p-0.5 shadow-pop">
              <IconButton label="Show the expressions" onClick={() => board.setState({ hasList: true })}><PanelLeftOpen size={16} /></IconButton>
            </div>
          )}
        </div>
        {panel && (
          <aside aria-label={panel === "analysis" ? "Analysis" : "Graph settings"} className="z-3 flex min-h-0 shrink-0 flex-col border-line bg-canvas max-md:absolute max-md:inset-0 md:w-78 md:border-l">
            <div className="flex h-10 shrink-0 items-center justify-between border-b border-line pr-2 pl-4">
              <h2 className="font-medium">{panel === "analysis" ? "Analysis" : "Graph settings"}</h2>
              <IconButton label="Close" onClick={() => board.setState({ panel: null })}><X size={15} /></IconButton>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 [scrollbar-width:thin]">{panel === "analysis" ? <AnalysisPanel /> : <SettingsPanel />}</div>
          </aside>
        )}
      </div>
      {hasKeypad && <Keypad />}
      <Description id={describedBy} />
      <Announcer />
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
  const onKeyDown = (event: ReactKeyboardEvent) => {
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
        start.current = { x: event.clientX, width };
      }}
      onPointerMove={(event) => start.current && onChange(start.current.width + event.clientX - start.current.x)}
      onPointerUp={() => (start.current = null)}
      onPointerCancel={() => (start.current = null)}
      className="z-2 -mx-1 w-2 shrink-0 cursor-col-resize touch-none hover:bg-accent/40 max-md:hidden"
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
