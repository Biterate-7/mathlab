"use client";

import { STROKE_WIDTHS, type Pattern, type Style } from "@/lib/diagram/model";
import { graphColors } from "@/lib/graph/colors";
import type { GraphColor } from "@/lib/notebook/colors";
import { onScreen } from "@/lib/theme/ink";
import { useTheme } from "@/lib/theme/store";
import { PALETTE } from "@/lib/visualisation/scene";

const COLORS = Object.keys(graphColors) as GraphColor[];
type Ink = GraphColor | "ink";

/** Colours to choose from. `hasInk` adds black, and `hasNone` a way to have no colour at all. */
export function Swatches<T extends Ink | null>({ label, value, hasInk = false, hasNone = false, onChange }: { label: string; value: T; hasInk?: boolean; hasNone?: boolean; onChange(color: T): void }) {
  // Ink is the colour of writing, which is white on a dark page and black once it is on paper.
  const inkName = useTheme((s) => (s.theme === "dark" ? "White (black on paper)" : "Black"));
  const nameOf = (color: Ink | null) => (color === null ? "No fill" : color === "ink" ? inkName : graphColors[color].name);
  const all: (Ink | null)[] = [...(hasNone ? [null] : []), ...(hasInk ? ["ink" as const] : []), ...COLORS];
  return (
    <span role="group" aria-label={label} className="flex items-center gap-0.5">
      {all.map((color) => (
        <button
          key={color ?? "none"}
          type="button"
          aria-label={nameOf(color)}
          title={nameOf(color)}
          aria-pressed={value === color}
          onClick={() => onChange(color as T)}
          className="flex size-6 items-center justify-center rounded-full hover:bg-panel-strong aria-pressed:ring-2 aria-pressed:ring-accent/70 aria-pressed:ring-inset"
        >
          <span className="relative size-3.5 overflow-hidden rounded-full border border-line-strong" style={color ? { background: onScreen(PALETTE[color]), borderColor: onScreen(PALETTE[color]) } : undefined}>
            {color === null && <span className="absolute top-1/2 left-1/2 h-px w-5 -translate-1/2 -rotate-45 bg-danger" />}
          </span>
        </button>
      ))}
    </span>
  );
}

export function WidthChoice({ value, onChange }: { value: number; onChange(width: number): void }) {
  const nearest = STROKE_WIDTHS.reduce((best, w) => (Math.abs(w - value) < Math.abs(best - value) ? w : best), STROKE_WIDTHS[0] as number);
  return (
    <span role="group" aria-label="Thickness" className="flex items-center">
      {STROKE_WIDTHS.map((width, i) => (
        <button key={width} type="button" aria-label={["Thin", "Medium", "Thick", "Very thick"][i]} title={["Thin", "Medium", "Thick", "Very thick"][i]} aria-pressed={width === nearest} onClick={() => onChange(width)} className="flex size-6 items-center justify-center rounded text-muted hover:bg-panel-strong aria-pressed:bg-panel-strong aria-pressed:text-ink">
          <span className="w-3.5 rounded-full bg-current" style={{ height: width }} />
        </button>
      ))}
    </span>
  );
}

const PATTERN_NAMES: Record<Pattern, string> = { solid: "Tint", lines: "Lines", cross: "Crossed lines", dots: "Dots" };
const PATTERN_PATHS: Record<Pattern, string> = { solid: "", lines: "M2 9L9 2M2 14L14 2M7 14L14 7", cross: "M2 8L8 14M2 2L14 14M8 2L14 8M2 8L8 2M2 14L14 2M8 14L14 8", dots: "M5 5h.01M11 5h.01M8 8h.01M5 11h.01M11 11h.01" };

export function PatternChoice({ value, onChange }: { value: Pattern; onChange(pattern: NonNullable<Style["pattern"]>): void }) {
  return (
    <span role="group" aria-label="Pattern" className="flex items-center">
      {(Object.keys(PATTERN_NAMES) as Pattern[]).map((pattern) => (
        <button key={pattern} type="button" aria-label={PATTERN_NAMES[pattern]} title={PATTERN_NAMES[pattern]} aria-pressed={value === pattern} onClick={() => onChange(pattern)} className="flex size-6 items-center justify-center rounded text-muted hover:bg-panel-strong aria-pressed:bg-panel-strong aria-pressed:text-ink">
          <svg viewBox="0 0 16 16" width={14} height={14} stroke="currentColor" strokeWidth={pattern === "dots" ? 2 : 1} strokeLinecap="round" fill={pattern === "solid" ? "currentColor" : "none"} aria-hidden>
            <rect x={1.5} y={1.5} width={13} height={13} rx={1.5} fillOpacity={0.3} strokeWidth={1} />
            <path d={PATTERN_PATHS[pattern]} />
          </svg>
        </button>
      ))}
    </span>
  );
}
