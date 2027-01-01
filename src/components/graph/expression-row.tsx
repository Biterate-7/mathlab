"use client";

import { Eye, EyeOff, X } from "lucide-react";
import { memo, useEffect, useMemo } from "react";
import { createPlot, type PlotResult } from "@/lib/math/plot";
import type { MathJson } from "@/lib/math/types";
import type { GraphExpression } from "@/lib/notebook/model";
import { MathField, type MathFieldHandle } from "@/components/math/math-field";
import { useMath } from "@/components/math/use-math";
import { graphColors } from "@/lib/graph/colors";
import { onScreen } from "@/lib/theme/ink";

/** What an expression was read as, and which text that was. While a new one is being read, the last is still shown. */
export interface Plotted {
  latex: string | null;
  json: MathJson | null;
  result: PlotResult;
}

interface ExpressionRowProps {
  expression: GraphExpression;
  removable: boolean;
  onChange(id: string, patch: Partial<GraphExpression>): void;
  onRemove(id: string): void;
  onEnter(id: string): void;
  onLeave(id: string, direction: "previous" | "next"): boolean;
  onPlot(id: string, plotted: Plotted | null): void;
  register(id: string, handle: MathFieldHandle): () => void;
}

export const ExpressionRow = memo(function ExpressionRow({
  expression,
  removable,
  onChange,
  onRemove,
  onEnter,
  onLeave,
  onPlot,
  register,
}: ExpressionRowProps) {
  const { id, latex, color, visible } = expression;
  const { result, pending } = useMath(id, "parse", { latex });
  const plotted = useMemo<PlotResult | null>(() => {
    if (!result || result.status === "empty") return null;
    return result.status === "parsed" ? createPlot(result.json) : result;
  }, [result]);
  const json = result?.status === "parsed" ? result.json : null;
  const read = pending ? null : latex;

  useEffect(() => {
    onPlot(id, plotted && { latex: read, json, result: plotted });
    return () => onPlot(id, null);
  }, [id, plotted, json, read, onPlot]);

  const issue = plotted?.status === "issue" ? plotted.issue : null;
  const { hex, name } = graphColors[color];
  const ink = onScreen(hex);
  const ToggleIcon = visible ? Eye : EyeOff;

  return (
    <li className="group border-b border-line">
      <div className="flex items-center">
        <button
          type="button"
          aria-pressed={visible}
          aria-label={`Show ${name.toLowerCase()} curve`}
          title={visible ? "Hide this curve" : "Show this curve"}
          onClick={() => onChange(id, { visible: !visible })}
          className="group/toggle flex w-9 shrink-0 items-center justify-center self-stretch"
        >
          <span
            className="flex size-5 items-center justify-center rounded-full border-2"
            style={{ borderColor: ink, background: visible ? ink : "transparent" }}
          >
            <ToggleIcon
              size={11}
              strokeWidth={2.5}
              className={visible ? "opacity-0 group-hover/toggle:opacity-100" : ""}
              color={visible ? "var(--color-canvas)" : ink}
            />
          </span>
        </button>
        <MathField
          label={`Expression, ${name.toLowerCase()} curve`}
          placeholder="y = f(x)"
          className={`flex-1 py-1 text-[18px] ${visible ? "" : "opacity-50"}`}
          value={latex}
          onChange={(next) => onChange(id, { latex: next })}
          onEnter={() => onEnter(id)}
          onRemove={() => onRemove(id)}
          onLeave={(direction) => onLeave(id, direction)}
          onReady={(handle) => register(id, handle)}
        />
        <button
          type="button"
          aria-label="Remove expression"
          title="Remove expression"
          disabled={!removable && !latex}
          onClick={() => onRemove(id)}
          className="mr-1 flex size-6 shrink-0 items-center justify-center rounded text-faint opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-panel-strong hover:text-ink disabled:invisible [@media(hover:none)]:opacity-100"
        >
          <X size={14} />
        </button>
      </div>
      {issue && (
        <p role="status" className={`pr-2 pb-2 pl-9 text-[13px] ${issue.code === "incomplete" ? "text-muted" : "text-danger"}`}>
          {issue.message}
        </p>
      )}
    </li>
  );
});
