import type { Statement } from "../engine/engine";
import { withLimit } from "../engine/guard";
import type { PlotOf } from "../engine/plots";
import type { Complex, Pt, Shape } from "../engine/values";
import { plainNumber } from "../engine/write";
import { shadeOf } from "../project/colors";
import { isTyped } from "../project/lines";
import { DEFAULT_STYLE, isConcealed, type Style, type TableItem } from "../project/model";
import type { Drawn } from "../sampling/draw";
import type { DrawnInSpace } from "../sampling/space";
import type { Handle, Session } from "./session";

/** A point as it is drawn. */
export interface Mark {
  at: Pt;
  /** Set where it can be moved by hand. */
  handle: Handle | null;
}
/** One line of the list as it is drawn, whatever kind of line it is. */
export interface Layer {
  id: string;
  /** The item to select when this is pressed. */
  item: string;
  color: string;
  style: Style;
  isSelected: boolean;
  hasArrows: boolean;
  /** Pressing it does something. */
  isButton: boolean;
  drawn: Drawn | null;
  space: DrawnInSpace | null;
  marks: Mark[];
  /** Points joined up in order, as runs of x and y. */
  joined: number[][];
  shapes: readonly Shape[];
  label: string | null;
}
export interface Picture {
  id: string;
  source: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  opacity: number;
  isBehind: boolean;
}

/** Fills in ${a} with what a comes to. */
export function labelText(session: Session, text: string): string {
  return text.replace(/\$\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g, (whole, inside: string) => {
    try {
      const program = session.engine.calculate(inside);
      const value = program.run();
      const { precision } = session.store.graph.settings;
      if (program.kind === "num" && !program.list) return plainNumber(value as number, precision);
      if (program.kind === "complex" && !program.list) {
        const { re, im } = value as Complex;
        return `${plainNumber(re, precision)} ${im < 0 ? "−" : "+"} ${plainNumber(Math.abs(im), precision)}i`;
      }
      if (program.kind === "point" && !program.list) return coordinates(value as Pt, precision);
      return whole;
    } catch {
      return whole;
    }
  });
}
export const coordinates = (p: Pt, precision: number): string => `(${p.map((v) => plainNumber(v, Math.min(precision, 8))).join(", ")})`;

const pointsOf = (statement: Statement): Pt[] => statement.plots.filter((plot): plot is PlotOf<"points"> => plot.p === "points").flatMap((plot) => plot.at.filter((p) => p.every(Number.isFinite)));

/** For all labels together. One that takes longer is shown as it was written. */
const PATIENCE = 400;
/** Everything that is drawn, from the back to the front. */
export const layersOf = (session: Session): Layer[] => withLimit(PATIENCE, () => allLayers(session));
function allLayers(session: Session): Layer[] {
  const { graph } = session.store;
  const { theme } = session;
  const { precision } = graph.settings;
  const layers: Layer[] = [];
  for (const item of session.drawnItems) {
    if (isConcealed(graph.items, item)) continue;
    const isSelected = session.selected === item.id;
    if (item.type === "table") {
      layers.push(...tableLayers(session, item, isSelected));
      continue;
    }
    if (item.type !== "expression" && item.type !== "study") continue;
    const statement = session.statement(item.id);
    if (!statement || statement.problem || session.isLeftOut(item.id)) continue;
    const points = pointsOf(statement);
    const isMovable = statement.movers !== null && points.length === 1;
    const [style, label] = item.type === "expression" ? [item.style, item.hasLabel ? (item.label.trim() ? labelText(session, item.label) : points.length === 1 ? coordinates(points[0]!, precision) : null) : null] : [DEFAULT_STYLE, null];
    layers.push({
      id: item.id, item: item.id, color: shadeOf(item.color, theme), style, isSelected, label,
      hasArrows: item.type === "expression" && item.hasArrows, isButton: item.type === "expression" && item.onClick.trim() !== "" && session.changesOf(`${item.id}:click`) !== null,
      drawn: session.drawing(item.id), space: session.space(item.id),
      marks: points.map((at) => ({ at, handle: isMovable ? { kind: "point", id: item.id } : null })), joined: [],
      shapes: statement.plots.flatMap((plot) => (plot.p === "shapes" ? plot.shapes : [])),
    });
  }
  return layers;
}

/** The numbers in a column, or null if it has none. */
export function columnValues(session: Session, id: string): readonly number[] | null {
  const statement = session.statement(id);
  if (!statement || statement.problem || statement.type?.kind !== "num") return null;
  return statement.type.list ? (statement.value as readonly number[]) : null;
}
function tableLayers(session: Session, table: TableItem, isSelected: boolean): Layer[] {
  const { theme } = session;
  const [first, ...others] = table.columns;
  const xs = first ? columnValues(session, first.id) : null;
  if (!xs || !first) return [];
  return others.flatMap((column): Layer[] => {
    const ys = column.isHidden || session.isLeftOut(column.id) ? null : columnValues(session, column.id);
    if (!ys) return [];
    const count = Math.min(xs.length, ys.length);
    const marks: Mark[] = [];
    const joined: number[][] = [];
    let run: number[] = [];
    const canMove = isTyped(column) || isTyped(first);
    for (let row = 0; row < count; row += 1) {
      const [x, y] = [xs[row]!, ys[row]!];
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        if (run.length > 2) joined.push(run);
        run = [];
        continue;
      }
      const handle: Handle = { kind: "cell", id: table.id, column: column.id, row };
      if (column.hasPoints) marks.push({ at: [x, y], handle: canMove && session.movable(handle).some(Boolean) ? handle : null });
      run.push(x, y);
    }
    if (run.length > 2) joined.push(run);
    return [{ id: column.id, item: table.id, color: shadeOf(column.color, theme), style: column.style, isSelected, hasArrows: false, isButton: false, drawn: null, space: null, marks, joined: column.hasLine ? joined : [], shapes: [], label: null }];
  });
}

/** How far apart the numbered lines are, where that has been set. It may be written as something like π/2. */
export function stepsOf(session: Session): { x: number | null; y: number | null } {
  const { xStep, yStep } = session.store.graph.settings;
  const read = (text: string): number | null => {
    if (!text.trim()) return null;
    try {
      const v = session.engine.calculate(text).run();
      return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
    } catch {
      return null;
    }
  };
  return { x: read(xStep), y: read(yStep) };
}

export function picturesOf(session: Session): Picture[] {
  const { graph } = session.store;
  return graph.items.flatMap((item): Picture[] => {
    if (item.type !== "image" || !item.source || isConcealed(graph.items, item)) return [];
    const { x = 0, y = 0, width = 6, height = 4, angle = 0 } = session.statement(item.id)?.fields ?? {};
    if (![x, y, width, height, angle].every(Number.isFinite)) return [];
    return [{ id: item.id, source: item.source, x, y, width: Math.abs(width), height: Math.abs(height), angle: graph.settings.isDegrees ? (angle * Math.PI) / 180 : angle, opacity: item.opacity, isBehind: item.isBehind }];
  });
}
