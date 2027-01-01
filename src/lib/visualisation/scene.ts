/**
 * A drawing as plain data, in points from the top left. The page, an earlier
 * version and an exported document all draw the same scene, so a figure can't
 * look different in one of them.
 */
export type Spot = [x: number, y: number];

/** A face turned to or from the light: a colour with some black or white in it. `fill` is what that comes to on paper. */
export interface Lit {
  color: string;
  mix: "black" | "white";
  share: number;
}

export type SceneItem =
  | { kind: "path"; lines: Spot[][]; closed?: boolean; fill?: string; lit?: Lit; fillOpacity?: number; /** What lies inside two of its lines is outside. */ isEvenOdd?: boolean; stroke?: string; strokeOpacity?: number; strokeWidth?: number; dash?: number[]; hasRoundEnds?: boolean }
  | { kind: "rect"; x: number; y: number; width: number; height: number; fill?: string; fillOpacity?: number; stroke?: string; strokeWidth?: number; dash?: number[] }
  | { kind: "circle"; x: number; y: number; radius: number; fill?: string; fillOpacity?: number; stroke?: string; strokeOpacity?: number; strokeWidth?: number }
  | { kind: "text"; x: number; y: number; text: string; size: number; color: string; anchor?: "start" | "middle" | "end"; italic?: boolean; halo?: boolean }
  | { kind: "image"; x: number; y: number; width: number; height: number; href: string; /** Turned about its middle, clockwise, in radians. */ angle?: number; opacity?: number };

export interface Scene {
  width: number;
  height: number;
  /** What a person who can't see the drawing should be told. */
  label: string;
  items: SceneItem[];
}

/** What drawings are drawn on, and what shows through them. */
export const PAPER = "#ffffff";
/** How things look on paper. Every drawing takes its colours from here, so that `onScreen` in lib/theme can give what they are in the theme that is shown. */
export const PALETTE = {
  ink: "#16191d", muted: "#59626d", axis: "#5b6470", grid: "#e6e9ec", line: "#c3c9d0", panel: "#f5f6f7",
  blue: "#1d5fa8", red: "#c23b32", green: "#2a7a4b", violet: "#7048b6", ochre: "#9a5b00", graphite: "#3d444d",
  gridMinor: "#f1f3f5", gridMajor: "#e0e4e8", edge: "#0f3a6b", edgeSoft: "#5f83b0", edgeFaint: "#8fa9c8",
} as const;

/** Round numbers that divide a range into roughly `count` parts. */
export function ticks(low: number, high: number, count: number): number[] {
  const rough = (high - low) / Math.max(1, count);
  if (!(rough > 0) || !Number.isFinite(rough)) return [];
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough * 0.999)!;
  const first = Math.ceil(low / step - 1e-9);
  const last = Math.floor(high / step + 1e-9);
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => Number(((first + i) * step).toPrecision(12)));
}

/** A number short enough to stand beside an axis. */
export function label(value: number, digits = 4): string {
  if (!Number.isFinite(value)) return value > 0 ? "∞" : value < 0 ? "−∞" : "?";
  const size = Math.abs(value);
  const text = size !== 0 && (size >= 1e6 || size < 1e-4) ? value.toExponential(2).replace(/\.?0+e/, "e").replace("e+", "e") : String(Number(value.toPrecision(digits)));
  return text.replace(/-/g, "−");
}

/** A number written in LaTeX, as a line of plain text: 7/12. */
export const plainNumber = (latex: string): string =>
  latex
    .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "$1/$2")
    .replace(/\\times10\^\{(-?\d+)\}/g, "e$1")
    .replace(/\\[,;!]/g, "")
    .replace(/-/g, "−");
