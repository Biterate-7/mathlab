import type { Plot } from "@/lib/math/plot";
import type { Viewport } from "@/lib/notebook/model";
import type { Theme } from "@/lib/theme/theme";

/** A curve that a figure has worked out for itself, to be drawn as those of a graph are. */
export interface Curve {
  id: string;
  color: string;
  plot: Plot;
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

export interface GraphDisplay {
  showGrid: boolean;
  showAxes: boolean;
  showLabels: boolean;
  /** Keeps circles round by using the same scale on both axes. */
  equalScale: boolean;
}

export interface GraphView {
  setCurves(curves: Curve[]): void;
  setRegions(regions: Region[]): void;
  setDisplay(display: GraphDisplay): void;
  /** Once the page has it already, as the colours are read from there. */
  setTheme(theme: Theme): void;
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
  viewport: Viewport;
  display: GraphDisplay;
  theme: Theme;
  /** Called when the person pans or zooms, not when the app sets the viewport. */
  onNavigate(viewport: Viewport): void;
}
