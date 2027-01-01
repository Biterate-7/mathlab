"use client";

import { ChartSpline, Check, CircleAlert, LoaderCircle, PanelLeft, Redo2, SlidersHorizontal, Undo2 } from "lucide-react";
import type { RefObject } from "react";
import { UNTITLED_GRAPH } from "@/lib/grapher/project/model";
import { describeStorageError } from "@/lib/persistence/repository";
import { useWorkspace, workspace } from "@/lib/store";
import { graphs, useGraphs } from "@/lib/store/graphs";
import { useUi } from "@/lib/store/ui";
import { IconButton } from "@/components/ui/button";
import { takeTool, useBoard, useBoardApi } from "./board";
import { useGraph, useSession } from "./context";
import { Segments } from "./controls";
import type { PainterRef } from "./export";
import { ShareMenu } from "./share";
import { ToolMenu } from "./tools";

export function Header({ painter }: { painter: RefObject<PainterRef> }) {
  const session = useSession();
  const { store } = session;
  const board = useBoardApi();
  const collapsed = useWorkspace((s) => s.settings.sidebarCollapsed);
  const title = useGraph((s) => s.graph.title);
  const dimension = useGraph((s) => s.graph.settings.dimension);
  const [canUndo, canRedo] = [useGraph((s) => s.past.length > 0), useGraph((s) => s.future.length > 0)];
  const panel = useBoard((s) => s.panel);
  const toggle = (which: "analysis" | "settings") => board.setState((s) => ({ panel: s.panel === which ? null : which }));
  return (
    <header className="flex h-12 shrink-0 items-center gap-1 border-b border-line px-3">
      <IconButton label="Open notebooks" className="md:hidden" onClick={() => useUi.setState({ drawerOpen: true })}><PanelLeft size={16} /></IconButton>
      {collapsed && <IconButton label="Show sidebar" className="max-md:hidden" onClick={() => workspace.updateSettings({ sidebarCollapsed: false })}><PanelLeft size={16} /></IconButton>}
      <input
        type="text"
        aria-label="Name of the graph"
        value={title}
        placeholder={UNTITLED_GRAPH}
        maxLength={200}
        onChange={(event) => store.rename(event.target.value)}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        className="h-8 w-56 min-w-0 shrink truncate rounded border border-transparent bg-transparent px-2 font-medium hover:border-line focus:border-accent focus:outline-none"
      />
      <SaveState />
      <div className="ml-auto flex shrink-0 items-center gap-1 pl-2">
        <IconButton label="Undo" disabled={!canUndo} onClick={() => store.undo()}><Undo2 size={16} /></IconButton>
        <IconButton label="Redo" disabled={!canRedo} onClick={() => store.redo()}><Redo2 size={16} /></IconButton>
        {dimension === 2 && <ToolMenu />}
        <div className="mx-1 w-22">
          <Segments label="Dimensions" value={String(dimension) as "2" | "3"} options={[{ value: "2", label: "2D" }, { value: "3", label: "3D" }]} onChange={(d) => {
            takeTool(board, null);
            store.setSettings({ dimension: d === "3" ? 3 : 2 });
          }} />
        </div>
        <button type="button" aria-pressed={panel === "analysis"} title="Analysis" onClick={() => toggle("analysis")} className={`inline-flex h-7 items-center gap-1.5 rounded px-2 hover:bg-panel-strong hover:text-ink ${panel === "analysis" ? "bg-panel-strong text-ink" : "text-muted"}`}>
          <ChartSpline size={15} aria-hidden /><span className="max-lg:sr-only">Analysis</span>
        </button>
        <ShareMenu painter={painter} />
        <IconButton label="Graph settings" aria-pressed={panel === "settings"} onClick={() => toggle("settings")} className={panel === "settings" ? "bg-panel-strong text-ink" : ""}><SlidersHorizontal size={15} /></IconButton>
      </div>
    </header>
  );
}

function SaveState() {
  const save = useGraphs((s) => s.save);
  if (save.status === "error") {
    return (
      <div role="alert" className="flex items-center gap-2 text-danger" title={describeStorageError(save.error)}>
        <CircleAlert size={14} aria-hidden />
        <span className="max-lg:sr-only">Unable to save</span>
        <button type="button" className="rounded px-1.5 py-0.5 font-medium underline underline-offset-2" onClick={() => void graphs.flush()}>Try again</button>
      </div>
    );
  }
  const isSaving = save.status === "saving";
  return (
    <div className="flex items-center gap-1.5 text-muted max-sm:hidden" data-testid="graph-save-state">
      {isSaving ? <LoaderCircle size={14} aria-hidden /> : <Check size={14} aria-hidden />}
      <span className="max-lg:sr-only">{isSaving ? "Saving…" : "Saved"}</span>
    </div>
  );
}
