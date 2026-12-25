"use client";

import { useState } from "react";
import { MAX_SPAN, MIN_SPAN } from "@/lib/graph/viewport";
import type { GraphSettings, Viewport } from "@/lib/notebook/model";

const TOGGLES = [
  ["showGrid", "Grid"],
  ["showAxes", "Axes"],
  ["showLabels", "Axis numbers"],
  ["equalScale", "Equal scale on both axes"],
] as const;

export function GraphSettingsPanel({
  settings,
  viewport,
  onSettings,
  onViewport,
}: {
  settings: GraphSettings;
  /** The range on screen when the panel opened. */
  viewport: Viewport;
  onSettings(patch: Partial<GraphSettings>): void;
  onViewport(viewport: Viewport): void;
}) {
  const round = (n: number) => String(Number(n.toPrecision(6)));
  const [draft, setDraft] = useState({
    xMin: round(viewport.xMin),
    xMax: round(viewport.xMax),
    yMin: round(viewport.yMin),
    yMax: round(viewport.yMax),
  });
  const [problem, setProblem] = useState<string | null>(null);

  const apply = (axis: "x" | "y") => {
    const values = Object.fromEntries(
      Object.entries(draft).map(([key, text]) => [key, text.trim() === "" ? NaN : Number(text)]),
    ) as unknown as Viewport;
    const spans = [values.xMax - values.xMin, values.yMax - values.yMin];
    if (Object.values(values).some((n) => !Number.isFinite(n))) return setProblem("Enter a number in every box.");
    if (spans.some((s) => s <= 0)) return setProblem("The first number must be smaller than the second.");
    if (spans.some((s) => s < MIN_SPAN || s > MAX_SPAN)) return setProblem("That range is too small or too large to draw.");
    setProblem(null);
    // A chosen vertical range can't also be derived from the horizontal one.
    if (axis === "y" && settings.equalScale) onSettings({ equalScale: false });
    onViewport(values);
  };

  const range = (axis: "x" | "y") => (
    <div className="flex items-center gap-2">
      <span className="w-3 font-serif italic">{axis}</span>
      {(["Min", "Max"] as const).map((end, i) => {
        const key = `${axis}${end}` as keyof Viewport;
        return (
          <span key={key} className="contents">
            {i === 1 && <span className="text-muted">to</span>}
            <input
              aria-label={`${axis} ${end === "Min" ? "minimum" : "maximum"}`}
              inputMode="decimal"
              value={draft[key]}
              onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              onBlur={(e) => {
                if (Number(e.target.value) !== Number(round(viewport[key]))) apply(axis);
              }}
              onKeyDown={(e) => e.key === "Enter" && apply(axis)}
              className="h-7 w-20 rounded border border-line-strong px-2 tabular-nums"
            />
          </span>
        );
      })}
    </div>
  );

  return (
    <div className="w-64 space-y-2.5 p-3">
      {TOGGLES.map(([key, label]) => (
        <label key={key} className="flex items-center gap-2.5">
          <input
            type="checkbox"
            className="size-4 accent-accent"
            checked={settings[key]}
            onChange={(e) => onSettings({ [key]: e.target.checked })}
          />
          {label}
        </label>
      ))}
      <div className="space-y-2 border-t border-line pt-3">
        {range("x")}
        {range("y")}
        {problem && (
          <p role="alert" className="text-[13px] text-danger">
            {problem}
          </p>
        )}
      </div>
    </div>
  );
}
