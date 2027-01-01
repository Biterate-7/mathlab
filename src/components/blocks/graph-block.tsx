"use client";

import { Plus, SlidersHorizontal, SquareArrowOutUpRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { focusNeighbour } from "@/lib/block-actions";
import type { GraphView } from "@/lib/graph/types";
import { createGraphExpression } from "@/lib/notebook/block-definitions";
import { GRAPH_HEIGHT, type BlockOf, type GraphExpression, type GraphSettings } from "@/lib/notebook/model";
import { workspace } from "@/lib/store";
import { FocusRegistry, registerFocus, type FocusEdge } from "@/lib/store/ui";
import { ExpressionRow, type Plotted } from "@/components/graph/expression-row";
import { GraphPlot } from "@/components/graph/graph-plot";
import { GraphSettingsPanel } from "@/components/graph/graph-settings";
import { expressionsOf, saveExpressions, useCurveEditing } from "@/components/graph/use-curve-editing";
import { useOpenInWorkspace } from "@/components/grapher/open-in-workspace";
import type { MathFieldHandle } from "@/components/math/math-field";
import { HeightHandle } from "@/components/ui/height-handle";
import { useDisclosure } from "@/components/ui/menu";
import { Popover } from "@/components/ui/popover";
import type { BlockViewProps } from "./types";

export function GraphBlock({ block }: BlockViewProps<"graph">) {
  const { openGraph } = useOpenInWorkspace();
  const { id } = block;
  const { expressions, viewport, settings } = block.content;
  const [plots, setPlots] = useState<Record<string, Plotted>>({});
  const view = useRef<GraphView | null>(null);
  const options = useDisclosure();
  const [rows] = useState(() => new FocusRegistry());
  const register = useCallback((rowId: string, handle: MathFieldHandle) => rows.register(rowId, handle.focus), [rows]);
  const focus = useCallback(
    (rowId: string | undefined, edge: FocusEdge) => void (rowId !== undefined && rows.focus(rowId, edge)),
    [rows],
  );

  useEffect(
    () =>
      registerFocus(id, (edge) => focus(expressionsOf(id).at(edge === "start" ? 0 : -1)?.id, edge)),
    [id, focus],
  );

  const onPlot = useCallback((expressionId: string, plotted: Plotted | null) => {
    setPlots((current) => {
      if (plotted) return { ...current, [expressionId]: plotted };
      const next = { ...current };
      delete next[expressionId];
      return next;
    });
  }, []);

  const onChange = useCallback(
    (expressionId: string, patch: Partial<GraphExpression>) =>
      saveExpressions(id, expressionsOf(id).map((e) => (e.id === expressionId ? { ...e, ...patch } : e))),
    [id],
  );
  const addAfter = useCallback(
    (expressionId?: string) => {
      const current = expressionsOf(id);
      const added = createGraphExpression("", current);
      const at = expressionId ? current.findIndex((e) => e.id === expressionId) + 1 : current.length;
      saveExpressions(id, current.toSpliced(at, 0, added));
      focus(added.id, "start");
    },
    [id, focus],
  );
  const onRemove = useCallback(
    (expressionId: string) => {
      const current = expressionsOf(id);
      const index = current.findIndex((e) => e.id === expressionId);
      const rest = current.filter((e) => e.id !== expressionId);
      const next = rest.length > 0 ? rest : [createGraphExpression()];
      saveExpressions(id, next);
      focus(next[Math.max(0, index - 1)]?.id, "end");
    },
    [id, focus],
  );
  const onLeave = useCallback(
    (expressionId: string, direction: "previous" | "next") => {
      const current = expressionsOf(id);
      const target = current[current.findIndex((e) => e.id === expressionId) + (direction === "next" ? 1 : -1)];
      if (!target) return focusNeighbour(id, direction);
      focus(target.id, direction === "next" ? "start" : "end");
      return true;
    },
    [id, focus],
  );

  const { curves, editing } = useCurveEditing(id, expressions, plots);
  const { height, showAxes, showGrid, showLabels, equalScale } = settings;
  const display = useMemo(
    () => ({ showAxes, showGrid, showLabels, equalScale }),
    [showAxes, showGrid, showLabels, equalScale],
  );
  const updateSettings = (patch: Partial<GraphSettings>) => {
    const current = workspace.state.blocks[id] as BlockOf<"graph"> | undefined;
    if (current) workspace.updateBlock(id, "graph", { settings: { ...current.content.settings, ...patch } });
  };

  return (
    <div className="@container my-1">
      <div className="overflow-hidden rounded-md border border-line focus-within:border-line-strong">
        <div className="flex flex-col @2xl:h-(--graph-height) @2xl:flex-row" style={{ "--graph-height": `${height}px` } as object}>
          <div className="flex min-h-0 flex-col border-line @max-2xl:max-h-60 @max-2xl:border-b @2xl:w-64 @2xl:shrink-0 @2xl:border-r">
            <ul aria-label="Expressions" className="min-h-0 overflow-y-auto">
              {expressions.map((expression) => (
                <ExpressionRow
                  key={expression.id}
                  expression={expression}
                  removable={expressions.length > 1}
                  onChange={onChange}
                  onRemove={onRemove}
                  onEnter={addAfter}
                  onLeave={onLeave}
                  onPlot={onPlot}
                  register={register}
                />
              ))}
            </ul>
            <div className="flex items-center justify-between p-1.5">
              <button
                type="button"
                onClick={() => addAfter()}
                className="flex items-center gap-1.5 rounded px-2 py-1 text-muted hover:bg-hover hover:text-ink"
              >
                <Plus size={14} aria-hidden />
                Add expression
              </button>
              <button
                type="button"
                aria-label="Open a copy in the graphing workspace"
                title="Open a copy in the graphing workspace"
                onClick={() => void openGraph(block.content)}
                className="ml-auto flex size-7 items-center justify-center rounded text-muted hover:bg-hover hover:text-ink"
              >
                <SquareArrowOutUpRight size={14} />
              </button>
              <button
                type="button"
                aria-label="Graph settings"
                title="Graph settings"
                aria-haspopup="dialog"
                className="flex size-7 items-center justify-center rounded text-muted hover:bg-hover hover:text-ink"
                {...options.trigger}
              >
                <SlidersHorizontal size={14} />
              </button>
            </div>
          </div>
          <div className="min-w-0 flex-1 @max-2xl:h-(--graph-height) @max-2xl:flex-none">
            <GraphPlot
              id={id}
              label={`Graph of ${curves.length === 1 ? "1 curve" : `${curves.length} curves`}`}
              curves={curves}
              viewport={viewport}
              display={display}
              onViewportChange={(next) => workspace.updateBlock(id, "graph", { viewport: next })}
              viewRef={view}
              editing={editing}
            />
          </div>
        </div>
        <HeightHandle label="Graph height" range={GRAPH_HEIGHT} height={height} onChange={(next) => updateSettings({ height: next })} />
      </div>
      {options.anchor && (
        <Popover anchor={options.anchor} onClose={options.close}>
          <OpenSettings view={view} fallback={viewport} settings={settings} onSettings={updateSettings} blockId={id} />
        </Popover>
      )}
    </div>
  );
}

/** Reads the range on screen once, on opening: with equal scales it differs from the stored one. */
function OpenSettings({
  view,
  fallback,
  settings,
  onSettings,
  blockId,
}: {
  view: { current: GraphView | null };
  fallback: BlockOf<"graph">["content"]["viewport"];
  settings: GraphSettings;
  onSettings(patch: Partial<GraphSettings>): void;
  blockId: string;
}) {
  const [shown] = useState(() => view.current?.getViewport() ?? fallback);
  return (
    <GraphSettingsPanel
      settings={settings}
      viewport={shown}
      onSettings={onSettings}
      onViewport={(viewport) => workspace.updateBlock(blockId, "graph", { viewport })}
    />
  );
}
