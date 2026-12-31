"use client";

import { COLOR_NAMES, CURVE_COLORS, shadeOf, type CurveColor } from "@/lib/grapher/project/colors";
import type { Style } from "@/lib/grapher/project/model";
import { useGraph } from "./context";
import { Range, Segments } from "./controls";

export function ColorPicker({ value, onChange }: { value: CurveColor; onChange(color: CurveColor): void }) {
  const theme = useGraph((s) => s.graph.settings.theme);
  return (
    <div role="radiogroup" aria-label="Colour" className="flex justify-between">
      {CURVE_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={color === value}
          aria-label={COLOR_NAMES[color]}
          title={COLOR_NAMES[color]}
          onClick={() => onChange(color)}
          className={`flex size-7 items-center justify-center rounded-full ${color === value ? "ring-2 ring-ink ring-offset-2 ring-offset-canvas" : ""}`}
        >
          <span className="size-6 rounded-full" style={{ background: shadeOf(color, theme) }} />
        </button>
      ))}
    </div>
  );
}

const DASHES = { solid: "", dashed: "7 5", dotted: "0.1 5" };
const POINTS: Record<Style["point"], React.ReactNode> = {
  dot: <circle cx="7" cy="7" r="4.5" fill="currentColor" />,
  ring: <circle cx="7" cy="7" r="3.8" fill="none" stroke="currentColor" strokeWidth="2" />,
  square: <rect x="3" y="3" width="8" height="8" fill="currentColor" />,
  cross: <path d="M3.5 3.5l7 7m0-7l-7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />,
  diamond: <path d="M7 1.5L12.5 7 7 12.5 1.5 7z" fill="currentColor" />,
};
const POINT_NAMES: Record<Style["point"], string> = { dot: "Dot", ring: "Open circle", square: "Square", cross: "Cross", diamond: "Diamond" };

/** How something looks. Only what applies to it is offered. */
export function StyleControls({ style, has, onChange }: { style: Style; has: { line: boolean; fill: boolean; point: boolean }; onChange(style: Style, key: string): void }) {
  const set = <K extends keyof Style>(key: K, value: Style[K]) => onChange({ ...style, [key]: value }, key);
  const measure = (label: string, key: "width" | "size" | "opacity" | "fill", min: number, max: number, step: number, text: (v: number) => string) => (
    <div className="flex items-center gap-3">
      <span className="w-16 shrink-0 text-muted">{label}</span>
      <Range label={label} text={text(style[key])} value={style[key]} min={min} max={max} step={step} className="min-w-0 flex-1" onChange={(v) => set(key, v)} />
      <span className="w-9 shrink-0 text-right tabular-nums">{text(style[key])}</span>
    </div>
  );
  const percent = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <div className="space-y-2.5">
      {has.line && (
        <>
          <Segments
            label="Line"
            value={style.line}
            options={(["solid", "dashed", "dotted"] as const).map((line) => ({
              value: line,
              name: line[0]!.toUpperCase() + line.slice(1),
              label: (
                <svg width="40" height="14" aria-hidden>
                  <line x1="3" x2="37" y1="7" y2="7" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeDasharray={DASHES[line]} />
                </svg>
              ),
            }))}
            onChange={(line) => set("line", line)}
          />
          {measure("Thickness", "width", 0.5, 12, 0.5, String)}
        </>
      )}
      {has.point && (
        <>
          <Segments
            label="Points"
            value={style.point}
            options={(Object.keys(POINTS) as Style["point"][]).map((point) => ({ value: point, name: POINT_NAMES[point], label: <svg width="14" height="14" aria-hidden>{POINTS[point]}</svg> }))}
            onChange={(point) => set("point", point)}
          />
          {measure("Size", "size", 3, 30, 1, String)}
        </>
      )}
      {has.fill && measure("Shading", "fill", 0, 1, 0.05, percent)}
      {measure("Opacity", "opacity", 0.1, 1, 0.05, percent)}
    </div>
  );
}
