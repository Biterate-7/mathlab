import { plainNumber } from "../engine/write";
import { GROUNDS, shadeOf } from "../project/colors";
import type { GraphSettings, ShownSettings, View } from "../project/model";
import type { CurveHit } from "../runtime/hits";
import { scaleOf, type Size } from "../runtime/view";
import type { Asymptote, Feature, FeatureKind } from "../sampling/features";
import type { Pen } from "./pen";
import { dot, throughView, writeOver } from "./plane";

export const FEATURE_NAMES: Record<FeatureKind, string> = { zero: "Zero", intercept: "y-intercept", max: "Maximum", min: "Minimum", inflection: "Point of inflection", hole: "Hole", end: "End", crossing: "Intersection" };

/** What is drawn on top of the graph while it is being used, and never belongs to it. */
export interface Over {
  view: View;
  size: Size;
  settings: ShownSettings;
  /** Points of interest on the selected line. */
  features: readonly Feature[];
  hovered: Feature | null;
  asymptotes: readonly Asymptote[];
  pins: readonly { x: number; y: number }[];
  trace: CurveHit | null;
  traceColor: string;
  pointer: { x: number; y: number } | null;
  /** Points already pressed for a construction. */
  picked: readonly { x: number; y: number }[];
  isConstructing: boolean;
  isOpenEnded: boolean;
}

export const placeText = (x: number, y: number, settings: GraphSettings): string => `(${plainNumber(x, settings.precision)}, ${plainNumber(y, settings.precision)})`;

export function paintOver(pen: Pen, over: Over): void {
  const { view, size, settings, trace, pointer } = over;
  const ground = GROUNDS[settings.theme];
  const scale = scaleOf(view, size);
  const height = 13 * settings.textSize;
  pen.globalAlpha = 1;

  if (settings.hasCrosshair && pointer) {
    pen.strokeStyle = ground.axis;
    pen.globalAlpha = 0.6;
    pen.lineWidth = 1;
    pen.setLineDash([3, 3]);
    pen.beginPath();
    pen.moveTo(Math.round(pointer.x) + 0.5, 0);
    pen.lineTo(Math.round(pointer.x) + 0.5, size.height);
    pen.moveTo(0, Math.round(pointer.y) + 0.5);
    pen.lineTo(size.width, Math.round(pointer.y) + 0.5);
    pen.stroke();
    pen.globalAlpha = 1;
  }

  pen.setLineDash([6, 5]);
  pen.lineWidth = 1.5;
  pen.strokeStyle = ground.text;
  for (const { kind, at, m, c } of over.asymptotes) {
    const [a, b] = kind === "vertical" ? [[at, 0], [at, 1]] : [[0, c], [1, m + c]];
    const ends = throughView(a!, b!, view, -Infinity);
    if (!ends) continue;
    pen.beginPath();
    pen.moveTo(scale.toX(ends[0]![0]!), scale.toY(ends[0]![1]!));
    pen.lineTo(scale.toX(ends[1]![0]!), scale.toY(ends[1]![1]!));
    pen.stroke();
  }
  pen.setLineDash([]);

  for (const { x, y } of over.features) dot(pen, scale.toX(x), scale.toY(y), 4, "dot", ground.text, ground.paper);
  const write = (text: string, x: number, y: number) => {
    pen.textBaseline = "middle";
    pen.font = `500 ${height}px sans-serif`;
    // On whichever side has room for it.
    const isLeft = scale.toX(x) + 14 + text.length * height * 0.56 > size.width;
    pen.textAlign = isLeft ? "right" : "left";
    writeOver(pen, text, scale.toX(x) + (isLeft ? -11 : 11), Math.max(height, Math.min(size.height - height, scale.toY(y) - 13)), ground, height);
  };
  for (const { x, y } of over.pins) {
    dot(pen, scale.toX(x), scale.toY(y), 5, "ring", ground.strong, ground.paper);
    write(placeText(x, y, settings), x, y);
  }
  if (over.hovered) {
    const { x, y } = over.hovered;
    dot(pen, scale.toX(x), scale.toY(y), 5.5, "ring", ground.strong, ground.paper);
    if (!over.pins.some((p) => p.x === x && p.y === y)) write(placeText(x, y, settings), x, y);
  }
  if (trace) {
    dot(pen, scale.toX(trace.x), scale.toY(trace.y), 6, "ring", over.traceColor, ground.paper);
    write(placeText(trace.x, trace.y, settings), trace.x, trace.y);
  }

  if (over.isConstructing) {
    const color = shadeOf("blue", settings.theme);
    const last = over.picked.at(-1);
    if (last && pointer) {
      pen.strokeStyle = color;
      pen.lineWidth = 1.5;
      pen.setLineDash([5, 4]);
      pen.beginPath();
      over.picked.forEach((p, i) => (i === 0 ? pen.moveTo(scale.toX(p.x), scale.toY(p.y)) : pen.lineTo(scale.toX(p.x), scale.toY(p.y))));
      pen.lineTo(pointer.x, pointer.y);
      pen.stroke();
      pen.setLineDash([]);
    }
    for (const p of over.picked) dot(pen, scale.toX(p.x), scale.toY(p.y), 6, "ring", color, ground.paper);
  }
}
