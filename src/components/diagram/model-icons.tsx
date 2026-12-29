import type { ModelName } from "@/lib/diagram/models";

const DRAWINGS: Record<ModelName | "graph", { d: string; tint?: string }> = {
  "comparison-bars": { d: "M3 4.5h14v4H3zM3 11.5h8v4H3z" },
  "part-whole-bars": { d: "M3 4.5h14v4H3zM3 11.5h14v4H3zM11.5 11.5v4" },
  "ratio-bars": { d: "M3 4.5h9.3v4H3zM7.7 4.5v4M3 11.5h14v4H3zM7.7 11.5v4M12.3 11.5v4" },
  "fraction-bar": { d: "M3 7.5h14v5H3zM6.5 7.5v5M10 7.5v5M13.5 7.5v5", tint: "M3 7.5h10.5v5H3z" },
  "percentage-bar": { d: "M3 5.5h14v4.5H3zM3 13v2M10 13v2M17 13v2M3 14h14", tint: "M3 5.5h6v4.5H3z" },
  "area-model": { d: "M4 4h12v12H4zM11.5 4v12M4 11h12" },
  "fraction-product": { d: "M4 4h12v12H4zM8 4v12M12 4v12M4 10h12", tint: "M4 4h8v6H4z" },
  "number-line": { d: "M2 11h16M5 8.5v5M10 8.5v5M15 8.5v5M5 6a2.5 2 0 0 1 5 0" },
  venn: { d: "M2.5 10a5 5 0 1 0 10 0a5 5 0 1 0 -10 0M7.5 10a5 5 0 1 0 10 0a5 5 0 1 0 -10 0" },
  "two-way-table": { d: "M3 4h14v12H3zM3 8h14M8 4v12M3 12h14M12.5 4v12" },
  tree: { d: "M3 10L10 5L17 3M10 5L17 7.5M3 10L10 15L17 12.5M10 15L17 17" },
  graph: { d: "M4 3V16H17M4 13C8 13 8 5 11 5S14 11 17 4" },
};

export function ModelIcon({ name, size = 18 }: { name: ModelName | "graph"; size?: number }) {
  const { d, tint } = DRAWINGS[name];
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {tint && <path d={tint} fill="currentColor" fillOpacity={0.28} stroke="none" />}
      <path d={d} />
    </svg>
  );
}
