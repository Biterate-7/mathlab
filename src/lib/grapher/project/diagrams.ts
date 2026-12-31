import { newDiagram, type Diagram, type DiagramObject, type Style as DrawnStyle } from "@/lib/diagram/model";
import { resolve, type Shown } from "@/lib/diagram/resolve";
import type { GraphColor } from "@/lib/notebook/colors";
import { Engine } from "../engine/engine";
import type { Pt, Shape } from "../engine/values";
import { pointLatex } from "../engine/write";
import type { Node } from "../language/ast";
import { nameLatex, numberLatex } from "../language/latex";
import type { Session } from "../runtime/session";
import { linesOf, optionsOf } from "./lines";
import type { CurveColor } from "./colors";
import { DEFAULT_SETTINGS, DEFAULT_STYLE, isConcealed, newExpression, newGraph, type Expression, type Graph } from "./model";

/**
 * Drawings from a notebook as lines of a graph, and back again. A shape keeps
 * what it was built from: the midpoint of A and B is still their midpoint, and
 * moves when they do.
 */

/** The nearest of the graph's colours to each of the page's. */
export const FROM_NOTEBOOK: Record<GraphColor, CurveColor> = { blue: "blue", red: "orange", green: "green", violet: "violet", ochre: "ochre", graphite: "graphite" };

const LETTERS = "ABCDFGHJKLMNPQRSTUVWXYZ".split("");
const tidy = (v: number): number => Number(v.toPrecision(10));
const at = (p: readonly number[]): string => pointLatex(p.map(tidy));
const call = (f: string, ...args: string[]): string => `\\operatorname{${f}}\\left(${args.join(",")}\\right)`;

export function graphFromDiagram(diagram: Diagram): { graph: Graph; left: number } {
  const shown = resolve(diagram.objects);
  const names = new Map<string, string>();
  const taken = new Set<string>();
  const claim = (wanted: string, prefixes: readonly string[]): string => {
    const clean = wanted.trim();
    const options = [...(/^[A-Z]$/.test(clean) && clean !== "E" && clean !== "I" ? [clean] : []), ...prefixes];
    const found = options.find((n) => !taken.has(n)) ?? Array.from({ length: 500 }, (_, k) => `${prefixes[0]}_${k + 1}`).find((n) => !taken.has(n))!;
    taken.add(found);
    return found;
  };
  const numbered = (prefix: string) => Array.from({ length: 200 }, (_, k) => `${prefix}_${k + 1}`);
  // The names points already have are kept for them.
  for (const object of diagram.objects) {
    if (object.kind === "point") names.set(object.id, claim(object.name, LETTERS));
    else if (["line", "circle", "arc", "polygon", "image"].includes(object.kind)) names.set(object.id, claim("", numbered({ line: "l", circle: "c", arc: "a", polygon: "p", image: "s" }[object.kind as "line"])));
  }
  const n = (id: string): string => (names.has(id) ? nameLatex(names.get(id)!).trim() : "");
  /** A line, or one side of a shape as a line between two of its corners. */
  const line = (ref: string): string => {
    const [id = "", side] = ref.split("#");
    if (side === undefined) return n(id);
    const object = diagram.objects.find((o) => o.id === id);
    if (object?.kind === "polygon") return call("segment", n(object.points[Number(side)]!), n(object.points[(Number(side) + 1) % object.points.length]!));
    if (object?.kind === "line") return n(id);
    const corners = shown.get(id);
    return corners?.kind === "polygon" ? call("segment", at(corners.points[Number(side)]!), at(corners.points[(Number(side) + 1) % corners.points.length]!)) : "";
  };
  const items: Expression[] = [];
  /** What each line should come to, to check it against. */
  const expected = new Map<string, Shown>();
  let left = 0;
  for (const object of diagram.objects) {
    const place = shown.get(object.id);
    const made = place ? lineFor(object, place, { n, line }) : null;
    if (!made) {
      left += 1;
      continue;
    }
    const heading = names.has(object.id) ? `${n(object.id)}=` : "";
    const { style = {} } = object;
    const isPoint = object.kind === "point";
    const item = newExpression({
      latex: heading + made.latex, fields: made.fields ?? {}, isHidden: object.isHidden ?? false, color: colorOf(style.color, isPoint),
      style: { ...DEFAULT_STYLE, line: style.isDashed ? "dashed" : "solid", width: Math.min(6, Math.max(1, (style.width ?? 1.8) * 1.2)), opacity: style.opacity ?? 1, fill: style.fill ? 0.3 : object.kind === "polygon" ? 0.06 : 0.2, size: object.kind === "text" || object.kind === "angle" ? 2 : isPoint && !object.isDot ? 5 : 8 },
      ...(isPoint ? { hasLabel: diagram.settings.hasNames, label: names.get(object.id)! } : {}), ...(made.label ? { hasLabel: true, label: made.label } : {}),
    });
    items.push(item);
    if (place) expected.set(item.id, place);
  }
  const settings = { ...DEFAULT_SETTINGS, grid: diagram.settings.hasGrid ? ("major" as const) : ("none" as const), hasAxes: diagram.settings.hasAxes, hasNumbers: diagram.settings.hasAxes };
  const [wide, tall] = [720 / diagram.view.scale / 2, diagram.height / diagram.view.scale / 2];
  const view = { x: [diagram.view.x - wide, diagram.view.x + wide] as [number, number], y: [diagram.view.y - tall, diagram.view.y + tall] as [number, number] };
  return { graph: newGraph({ title: diagram.title, items: checked(items, expected, settings), view, home: view, settings }), left };
}
const colorOf = (color: GraphColor | undefined, isPoint: boolean): CurveColor => (color ? FROM_NOTEBOOK[color] : isPoint ? "graphite" : "blue");

interface Made {
  latex: string;
  label?: string;
  fields?: Record<string, string>;
}
interface Names {
  n(id: string): string;
  line(ref: string): string;
}
function lineFor(object: DiagramObject, place: Shown, { n, line }: Names): Made | null {
  switch (object.kind) {
    case "point": {
      const { at: how } = object;
      const literal = place.kind === "point" ? at(place.at) : "";
      switch (how.by) {
        case "midpoint": return { latex: call("midpoint", n(how.of[0]), n(how.of[1])) };
        case "meet": return { latex: call("intersection", line(how.of[0]), line(how.of[1]), String(how.n + 1)) };
        case "foot": return { latex: call("foot", n(how.from), line(how.to)) };
        case "corner": return { latex: `${call("vertices", n(how.of))}\\left[${how.n + 1}\\right]` };
        case "centre": return { latex: how.which === "centroid" ? call("centroid", n(how.of)) : literal };
        default: return { latex: literal };
      }
    }
    case "line": {
      const { course, extent } = object;
      if (course.by === "points") return { latex: call(extent, n(course.of[0]), n(course.of[1])) };
      if (extent === "line") switch (course.by) {
        case "parallel": case "perpendicular": return { latex: call(course.by, line(course.to), n(course.point)) };
        case "bisector": return { latex: call("line", n(course.of[1]), `${n(course.of[1])}+${call("unit", `${n(course.of[0])}-${n(course.of[1])}`)}+${call("unit", `${n(course.of[2])}-${n(course.of[1])}`)}`) };
        case "perpendicular-bisector": return { latex: call("perpbisector", n(course.of[0]), n(course.of[1])) };
      }
      return place.kind === "line" ? { latex: call(extent, at(place.a), at(place.b)) } : null;
    }
    case "circle": {
      const { radius } = object;
      return { latex: call("circle", n(object.centre), radius.by === "length" ? numberLatex(tidy(radius.value)) : radius.by === "point" ? n(radius.id) : call("foot", n(object.centre), line(radius.to))) };
    }
    case "ellipse": {
      if (place.kind !== "ellipse") return null;
      const [c, s] = [Math.cos(place.tilt), Math.sin(place.tilt)].map(tidy) as [number, number];
      const n2 = (v: number) => (v < 0 ? `\\left(${numberLatex(tidy(v))}\\right)` : numberLatex(tidy(v)));
      const [x, y] = [`\\left(x-${n2(place.c[0])}\\right)`, `\\left(y-${n2(place.c[1])}\\right)`];
      return { latex: `\\frac{\\left(${n2(c)}${x}+${n2(s)}${y}\\right)^{2}}{${n2(place.rx ** 2)}}+\\frac{\\left(${n2(c)}${y}-${n2(s)}${x}\\right)^{2}}{${n2(place.ry ** 2)}}=1` };
    }
    case "arc": {
      if (place.kind !== "arc" || object.form !== "arc") return null;
      const on = (a: number) => at([place.c[0] + place.r * Math.cos(a), place.c[1] + place.r * Math.sin(a)]);
      return { latex: call("arc", on(place.from), on(place.from + place.by / 2), on(place.from + place.by)) };
    }
    case "polygon": return { latex: call("polygon", ...object.points.map(n)) };
    case "angle": {
      if (place.kind !== "angle") return null;
      const [a, v, c] = object.of.map(n) as [string, string, string];
      return object.isReflex ? null : { latex: `${v}+0.6\\left(${call("unit", `${a}-${v}`)}+${call("unit", `${c}-${v}`)}\\right)`, label: `\${\\frac{180}{\\pi}${call("angle", a, v, c)}}°` };
    }
    case "curve": return { latex: object.latex };
    case "text": return object.text.trim() && object.text.length <= 200 ? { latex: at([object.x, object.y]), label: object.text.replaceAll("${", "$ {") } : null;
    case "image": {
      const { move, of } = object;
      const centre = (id: string | null) => (id === null ? "\\left(0,0\\right)" : n(id));
      switch (move.by) {
        case "translate": return { latex: call("translate", n(of), at([move.x, move.y])) };
        case "rotate": return { latex: call("rotate", n(of), `\\frac{${numberLatex(tidy(move.degrees))}\\pi}{180}`, centre(move.centre)) };
        case "enlarge": return { latex: call("dilate", n(of), numberLatex(tidy(move.factor)), centre(move.centre)) };
        case "reflect": {
          const axis = { "x-axis": [1, 0], "y-axis": [0, 1], "y=x": [1, 1], "y=-x": [1, -1] }[move.line];
          return { latex: call("reflect", n(of), axis ? call("line", "\\left(0,0\\right)", at(axis)) : line(move.line)) };
        }
      }
      return null;
    }
    default: return null;
  }
}

/** Works the lines out, and writes the plain coordinates of any point that would have ended up somewhere else, such as the other of two crossings. */
function checked(items: Expression[], expected: ReadonlyMap<string, Shown>, settings: Graph["settings"]): Expression[] {
  const engine = new Engine();
  let now = items;
  for (let round = 0; round < 4; round += 1) {
    engine.update(now.flatMap(linesOf), optionsOf({ settings, seed: 1 }));
    let isChanged = false;
    now = now.map((item) => {
      const place = expected.get(item.id);
      const statement = engine.statement(item.id);
      if (place?.kind !== "point" || !statement) return item;
      const value = statement.type?.kind === "point" && !statement.type.list ? (statement.value as Pt) : null;
      const reach = 1e-6 * (1 + Math.abs(place.at[0]) + Math.abs(place.at[1]));
      if (value && Math.hypot(value[0]! - place.at[0], value[1]! - place.at[1]) < reach) return item;
      const latex = `${item.latex.split("=")[0]}=${at(place.at)}`;
      if (latex === item.latex) return item;
      isChanged = true;
      return { ...item, latex };
    });
    if (!isChanged) break;
  }
  return now;
}

// ------------------------------------------------------------ and back

const COLORS: Record<CurveColor, GraphColor> = { blue: "blue", orange: "red", green: "green", violet: "violet", ochre: "ochre", rose: "red", graphite: "graphite" };

/** The points and shapes of a graph as a drawing. Curves have no place in one. */
export function diagramFrom(session: Session): { diagram: Diagram; left: number } {
  const objects: DiagramObject[] = [];
  const { items, graph } = session.store;
  const points = new Map<string, string>();
  let left = 0;
  let count = 0;
  const newId = () => `n${(count += 1)}`;
  const common = (style?: DrawnStyle) => ({ id: newId(), name: "", labels: {}, ...(style ? { style } : {}) });
  const free = (p: Pt, name = "", isDot = false): string => {
    const made: DiagramObject = { ...common(), name, kind: "point", at: { by: "free", x: tidy(p[0]!), y: tidy(p[1]!) }, isDot };
    objects.push(made);
    return made.id;
  };
  const visible = items.filter((item): item is Expression => item.type === "expression" && !isConcealed(items, item));
  for (const item of visible) {
    const statement = session.statement(item.id);
    if (statement?.type?.kind !== "point" || statement.type.list || statement.problem) continue;
    const p = statement.value as Pt;
    if (p.length !== 2 || !p.every(Number.isFinite)) continue;
    const name = statement.defines?.name ?? "";
    const id = free(p, /^[A-Z]$/.test(name) ? name : "", true);
    if (name) points.set(name, id);
  }
  for (const item of visible) {
    const statement = session.statement(item.id);
    if (!statement || statement.problem || statement.plots.length === 0) continue;
    if (statement.type?.kind === "point" && !statement.type.list) continue;
    if (statement.type?.kind !== "shape" || statement.type.list) {
      left += 1;
      continue;
    }
    const shape = statement.value as Shape;
    const style: DrawnStyle = { color: COLORS[item.color], width: item.style.width / 1.2, ...(item.style.line === "solid" ? {} : { isDashed: true }) };
    const args = argumentsOf(statement.node);
    /** The point a shape was drawn from, if it has a name, and otherwise a new one in the same place. */
    const corner = (i: number, p: Pt): string => {
      const arg = args[i];
      const id = arg?.t === "name" ? points.get(arg.n) : undefined;
      const known = id === undefined ? undefined : objects.find((o) => o.id === id);
      return known?.kind === "point" && known.at.by === "free" && Math.hypot(known.at.x - p[0]!, known.at.y - p[1]!) < 1e-6 ? known.id : free(p);
    };
    switch (shape.s) {
      case "segment": case "line": case "ray": case "vector":
        objects.push({ ...common(style), kind: "line", extent: shape.s, course: { by: "points", of: [corner(0, shape.a), corner(1, shape.b)] } });
        break;
      case "circle":
        if (shape.r > 0) objects.push({ ...common(style), kind: "circle", centre: corner(0, shape.c), radius: { by: "length", value: tidy(shape.r) } });
        break;
      case "polygon":
        if (shape.pts.length >= 3 && shape.pts.length <= 60) objects.push({ ...common({ ...style, fill: COLORS[item.color], opacity: 1 }), kind: "polygon", points: shape.pts.map((p, i) => corner(i, p)) });
        else left += 1;
        break;
      case "arc": {
        const on = (a: number): Pt => [shape.c[0]! + shape.r * Math.cos(a), shape.c[1]! + shape.r * Math.sin(a)];
        const [from, to] = shape.by >= 0 ? [shape.from, shape.from + shape.by] : [shape.from + shape.by, shape.from];
        objects.push({ ...common(style), kind: "arc", form: "arc", of: [free(shape.c), free(on(from)), free(on(to))] });
        break;
      }
      default: left += 1;
    }
  }
  const { view, settings } = graph;
  const base = newDiagram();
  return {
    diagram: {
      ...base, title: graph.title, objects,
      view: { x: (view.x[0] + view.x[1]) / 2, y: (view.y[0] + view.y[1]) / 2, scale: Math.min(720 / (view.x[1] - view.x[0]), base.height / (view.y[1] - view.y[0])) },
      settings: { ...base.settings, hasGrid: settings.grid !== "none", hasAxes: settings.hasAxes },
    },
    left,
  };
}
function argumentsOf(node: Node | null): readonly Node[] {
  const body = node?.t === "rel" ? node.args.at(-1)! : node;
  return body?.t === "call" ? body.args : [];
}
