import { Engine, type Problem, type Statement } from "../engine/engine";
import { branch } from "../engine/plots";
import { nameLatex } from "../language/latex";
import { linesOf, optionsOf } from "./lines";
import { newExpression, nextColor, type Expression, type Graph, type Item } from "./model";

/**
 * What the rest of MathLab asks about a graph without opening it. The answers
 * come from the same engine that draws it, so what is said to be possible here
 * is what the graph will show.
 */

/** What a line draws, as far as choosing a view for it goes. */
export type Shown = { kind: "y-of-x"; f(x: number): number } | { kind: "point"; x: number; y: number } | { kind: "other" };
export interface LineReading {
  shown: Shown[];
  /** The line is only a number, which has a value and no curve. */
  isNumber: boolean;
  /** It gives a letter or a function a meaning. */
  defines: string | null;
  problem: Problem | null;
}

function shownBy(statement: Statement): Shown[] {
  // An integral without limits is found by the algebra system, once the graph is open.
  if (statement.asks) return [{ kind: "other" }];
  return statement.plots.flatMap((plot): Shown[] => {
    if (plot.p === "points") return plot.at.map(([x, y]) => ({ kind: "point", x: x!, y: y! }));
    if (plot.p !== "explicit" || plot.axis !== "y") return [{ kind: "other" }];
    const { f, range } = plot;
    const run = branch(f, 0);
    return [{ kind: "y-of-x", f: (x) => { const [low, high] = range?.() ?? [-Infinity, Infinity]; return x < low || x > high ? NaN : run(x); } }];
  });
}

/** Reads the lines of a graph, each beside all the others. */
export function readLines(graph: Pick<Graph, "items" | "settings" | "seed">): Map<string, LineReading> {
  const engine = new Engine();
  engine.update(graph.items.flatMap(linesOf), optionsOf(graph));
  return new Map(
    graph.items.flatMap((item) => {
      const statement = engine.statement(item.id);
      return statement ? [[item.id, { shown: shownBy(statement), isNumber: statement.type?.kind === "num" && !statement.type.list && statement.plots.length === 0, defines: statement.defines?.name ?? null, problem: statement.problem }] as const] : [];
    }),
  );
}

/** Lines that give letters a number, each with a slider to change it. */
export function slidersFor(names: readonly string[], items: readonly Item[]): Expression[] {
  return names.reduce<Expression[]>((made, n) => [...made, newExpression({ latex: `${nameLatex(n).trim()}=1`, color: nextColor([...items, ...made]) })], []);
}
