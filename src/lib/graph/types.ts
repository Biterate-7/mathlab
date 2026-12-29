import type { Plot } from "@/lib/math/plot";
import type { GraphSettings, Viewport } from "@/lib/notebook/model";

/** What the notebook asks of a graphing engine. Nothing outside `lib/graph` knows which one is in use. */
export interface Curve {
  id: string;
  color: string;
  plot: Plot;
  /** Drawn thicker, because it is chosen, or dashed, because nothing has been decided about it. */
  look?: "chosen" | "proposed";
  /** Written beside a point. */
  label?: string;
  /** How far from the point its label starts, in pixels across and up. */
  labelOffset?: [number, number];
}

/** Filled areas drawn beneath the curves, in graph coordinates. */
export interface Region {
  id: string;
  color: string;
  opacity: number;
  outline?: boolean;
  polygons: [x: number, y: number][][];
}

export interface TracePoint {
  curveId: string;
  color: string;
  /** Graph coordinates. */
  x: number;
  y: number;
  /** Pixels from the top left of the plot. */
  left: number;
  top: number;
}

export type GraphDisplay = Omit<GraphSettings, "height">;

export interface GraphView {
  setCurves(curves: Curve[]): void;
  setRegions(regions: Region[]): void;
  setDisplay(display: GraphDisplay): void;
  setViewport(viewport: Viewport): void;
  getViewport(): Viewport;
  /** Factors below 1 zoom in. `at` is in pixels and stays put; it defaults to the centre. */
  zoom(factor: number, at?: { left: number; top: number }): void;
  /** Pans by fractions of the visible width and height. */
  pan(right: number, up: number): void;
  resize(width: number, height: number): void;
  trace(left: number, top: number): TracePoint | null;
  destroy(): void;
}

export interface GraphViewOptions {
  label: string;
  viewport: Viewport;
  display: GraphDisplay;
  /** Called when the person pans or zooms, not when the app sets the viewport. */
  onNavigate(viewport: Viewport): void;
}
