import type { Statement } from "../engine/engine";
import { pointLatex } from "../engine/write";
import { nameLatex } from "../language/latex";
import type { Session } from "../runtime/session";
import { toPixel, spanOf } from "../runtime/view";
import { DEFAULT_STYLE, newExpression, nextColor, type Expression } from "./model";

/**
 * Drawing with a compass and ruler. Each tool writes ordinary lines such as
 * `segment(A, B)`, so that what is drawn can be read, changed and calculated
 * with like everything else.
 */
export type ToolId =
  | "point" | "segment" | "line" | "ray" | "vector" | "circle" | "circle3" | "arc" | "polygon"
  | "midpoint" | "intersection" | "perpendicular" | "parallel" | "perpbisector" | "bisector" | "touching" | "incircle"
  | "reflect" | "rotate" | "translate" | "dilate" | "distance" | "angle" | "area";
/** What a step asks for: a point, a line of some kind, a round shape, or anything drawn. */
export type Wanted = "point" | "line" | "round" | "closed" | "thing";
export interface Tool {
  id: ToolId;
  label: string;
  group: "Draw" | "Construct" | "Transform" | "Measure";
  steps: readonly { wants: Wanted; says: string }[];
  /** Goes on taking points until the first is pressed again. */
  isOpenEnded?: boolean;
}
const point = (says: string) => ({ wants: "point" as const, says });
const pair = [point("Press the first point"), point("Press the second point")];
export const TOOLS: readonly Tool[] = [
  { id: "point", label: "Point", group: "Draw", steps: [point("Press where the point should be")] },
  { id: "segment", label: "Segment", group: "Draw", steps: pair },
  { id: "line", label: "Line", group: "Draw", steps: pair },
  { id: "ray", label: "Ray", group: "Draw", steps: [point("Press where it starts"), point("Press a point it goes through")] },
  { id: "vector", label: "Vector", group: "Draw", steps: [point("Press its tail"), point("Press its head")] },
  { id: "circle", label: "Circle", group: "Draw", steps: [point("Press the centre"), point("Press a point on the circle")] },
  { id: "circle3", label: "Circle through three points", group: "Draw", steps: [...pair, point("Press the third point")] },
  { id: "arc", label: "Arc", group: "Draw", steps: [point("Press where it starts"), point("Press a point it goes through"), point("Press where it ends")] },
  { id: "polygon", label: "Polygon", group: "Draw", steps: [point("Press each corner, then the first one again")], isOpenEnded: true },
  { id: "midpoint", label: "Midpoint", group: "Construct", steps: pair },
  { id: "intersection", label: "Intersection", group: "Construct", steps: [{ wants: "thing", says: "Press the first line or circle" }, { wants: "thing", says: "Press the second" }] },
  { id: "perpendicular", label: "Perpendicular", group: "Construct", steps: [{ wants: "line", says: "Press the line" }, point("Press the point it goes through")] },
  { id: "parallel", label: "Parallel", group: "Construct", steps: [{ wants: "line", says: "Press the line" }, point("Press the point it goes through")] },
  { id: "perpbisector", label: "Perpendicular bisector", group: "Construct", steps: pair },
  { id: "bisector", label: "Angle bisector", group: "Construct", steps: [point("Press a point on one side"), point("Press the corner"), point("Press a point on the other side")] },
  { id: "touching", label: "Tangents to a circle", group: "Construct", steps: [{ wants: "round", says: "Press the circle" }, point("Press the point they start from")] },
  { id: "incircle", label: "Incircle", group: "Construct", steps: [...pair, point("Press the third point")] },
  { id: "reflect", label: "Reflect", group: "Transform", steps: [{ wants: "thing", says: "Press what to reflect" }, { wants: "line", says: "Press the mirror line" }] },
  { id: "rotate", label: "Rotate", group: "Transform", steps: [{ wants: "thing", says: "Press what to turn" }, point("Press the centre")] },
  { id: "translate", label: "Translate", group: "Transform", steps: [{ wants: "thing", says: "Press what to move" }, point("Press where the move starts"), point("Press where it ends")] },
  { id: "dilate", label: "Enlarge", group: "Transform", steps: [{ wants: "thing", says: "Press what to enlarge" }, point("Press the centre")] },
  { id: "distance", label: "Distance", group: "Measure", steps: pair },
  { id: "angle", label: "Angle", group: "Measure", steps: [point("Press a point on one side"), point("Press the corner"), point("Press a point on the other side")] },
  { id: "area", label: "Area", group: "Measure", steps: [{ wants: "closed", says: "Press a polygon or a circle" }] },
];
export const toolNamed = (id: ToolId): Tool => TOOLS.find((t) => t.id === id)!;

const LETTERS = "A B C D F G H J K L M N P Q R S T U V W X Y Z".split(" ");
const PREFIX: Partial<Record<ToolId, string>> = { segment: "s", line: "l", ray: "l", vector: "v", circle: "c", circle3: "c", incircle: "c", arc: "c", polygon: "p", perpendicular: "l", parallel: "l", perpbisector: "l", bisector: "l" };

const isPoint = (s: Statement | null): boolean => s?.type?.kind === "point" && !s.type.list;
/** Whether a line is what a step asks for. */
export function suits(session: Session, id: string, wants: Wanted): boolean {
  const statement = session.statement(id);
  if (!statement || statement.problem || !statement.type || statement.type.list) return false;
  if (isPoint(statement)) return wants === "point" || wants === "thing";
  if (statement.type.kind !== "shape") return false;
  const shape = statement.value as { s: string };
  switch (wants) {
    case "point": return false;
    case "line": return ["segment", "line", "ray", "vector"].includes(shape.s);
    case "round": return shape.s === "circle";
    case "closed": return shape.s === "circle" || shape.s === "polygon";
    case "thing": return true;
  }
}

/** The name a line goes by, which it is given now if it has none yet. */
export function nameFor(session: Session, id: string): string | null {
  const statement = session.statement(id);
  const item = session.store.item(id);
  if (!statement || item?.type !== "expression") return null;
  if (statement.defines?.as === "variable") return statement.defines.name;
  const name = isPoint(statement) ? session.engine.freeName(LETTERS) : numbered(session, "s");
  session.store.update<Expression>(id, { latex: `${nameLatex(name).trim()}=${item.latex}`, ...(isPoint(statement) ? { hasLabel: true, label: item.label || plainName(name) } : {}) }, { tag: "construct" });
  return name;
}
function numbered(session: Session, prefix: string): string {
  for (let k = 1; ; k += 1) if (session.engine.freeName([`${prefix}_${k}`]) === `${prefix}_${k}`) return `${prefix}_${k}`;
}
const SMALL = "₀₁₂₃₄₅₆₇₈₉";
const plainName = (name: string): string => name.replace(/_(\d+)/, (_, digits: string) => [...digits].map((d) => SMALL[Number(d)]).join(""));

/** Puts a new point on the graph, at a place that can be written with a few figures. */
export function placePoint(session: Session, x: number, y: number): string {
  const { view, size } = session;
  const at = [toPixel(x, spanOf(view.x) / Math.max(1, size.width)), toPixel(y, spanOf(view.y) / Math.max(1, size.height))];
  const name = session.engine.freeName(LETTERS);
  add(session, { latex: `${nameLatex(name).trim()}=${pointLatex(at)}`, hasLabel: true, label: plainName(name), color: "graphite" });
  return name;
}
function add(session: Session, given: Partial<Expression>): string {
  const { items } = session.store;
  const after = items.at(-1)?.id ?? null;
  const item = newExpression({ color: nextColor(items, after), ...given });
  session.store.add([item], after, { tag: "construct" });
  return item.id;
}
const call = (name: string, ...args: string[]): string => `\\operatorname{${name}}\\left(${args.join(",")}\\right)`;

/** Finishes a tool. `names` are those of everything that was pressed, in order. Gives back the new line. */
export function construct(session: Session, tool: ToolId, names: readonly string[]): string | null {
  const args = names.map((n) => nameLatex(n).trim());
  const [a = "", b = "", c = ""] = args;
  const prefix = PREFIX[tool];
  const drawn = (latex: string) => add(session, { latex: prefix ? `${nameLatex(numbered(session, prefix)).trim()}=${latex}` : latex });
  const named = (latex: string) => {
    const name = session.engine.freeName(LETTERS);
    return add(session, { latex: `${nameLatex(name).trim()}=${latex}`, hasLabel: true, label: plainName(name) });
  };
  /** A number shown on the graph itself, which keeps up as things move. */
  const measured = (at: string, text: string) => add(session, { latex: at, hasLabel: true, label: text, color: "graphite", style: { ...DEFAULT_STYLE, size: 2, opacity: 0.6 } });
  const letter = (from: string, start: string) => {
    const name = session.engine.freeName([from]);
    add(session, { latex: `${nameLatex(name).trim()}=${start}` });
    return nameLatex(name).trim();
  };
  const isPointNamed = (n: string) => session.engine.valueOf(n)?.kind === "point";
  const moved = (latex: string) => (names[0] !== undefined && isPointNamed(names[0]) ? named(latex) : add(session, { latex: `${nameLatex(numbered(session, "s")).trim()}=${latex}` }));
  const { isDegrees } = session.store.graph.settings;
  switch (tool) {
    case "point": return null;
    case "segment": case "line": case "ray": case "vector": case "circle": case "arc": case "perpbisector": case "bisector": case "incircle": case "perpendicular": case "parallel": return drawn(call(tool, ...args));
    case "polygon": return args.length < 3 ? null : drawn(call("polygon", ...args));
    case "circle3": return drawn(call("circumcircle", ...args));
    case "midpoint": return named(call("midpoint", a, b));
    case "intersection": case "touching": return drawn(call(tool, a, b));
    case "reflect": return moved(call("reflect", a, b));
    case "rotate": return moved(call("rotate", a, letter("alpha", isDegrees ? "60" : "1"), b));
    case "translate": return moved(call("translate", a, `${c}-${b}`));
    case "dilate": return moved(call("dilate", a, letter("k", "2"), b));
    case "distance": return measured(call("midpoint", a, b), `\${${call("distance", a, b)}}`);
    case "angle": {
      const away = (34 * spanOf(session.view.x)) / Math.max(1, session.size.width);
      return measured(`${b}+${Number(away.toPrecision(2))}\\left(${call("unit", `${a}-${b}`)}+${call("unit", `${c}-${b}`)}\\right)`, `\${${call("angle", a, b, c)}}${isDegrees ? "°" : ""}`);
    }
    case "area": return measured(call(names[0] !== undefined && (session.engine.valueOf(names[0])?.value as { s?: string } | undefined)?.s === "circle" ? "center" : "centroid", a), `\${${call("area", a)}}`);
  }
}
