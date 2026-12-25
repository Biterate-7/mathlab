import { answer, describe } from "./answer";
import { ce, stop, toLatex, type Expr } from "./engine";
import { numeric, verified } from "./numeric";
import type { OperationValue } from "./operation-types";
import { readSubject } from "./subject";

/** Solves several equations together and puts each answer back into all of them. */
export function solveSystem(equations: string[], asked: string[]): OperationValue {
  if (equations.length > 6) stop("unsupported", "MathLab solves up to six equations together.");
  const bodies = equations.map((latex) => {
    const s = readSubject(latex);
    if (s.kind === "expression") stop("syntax", "Each part of a system must be an equation.");
    if (s.name && s.name.letter !== "y") stop("unsupported", "Write each equation without function names, such as y = 2x + 1.");
    return s.name ? ce.function("Subtract", [ce.symbol("y"), s.body]) : s.body;
  });
  const variables = asked.length > 0 ? asked : [...new Set(bodies.flatMap((b) => [...b.unknowns]))].sort();
  const strangers = bodies.flatMap((b) => b.unknowns.filter((n) => !variables.includes(n)));
  if (strangers.length > 0) stop("unsupported", `The system also contains ${[...new Set(strangers)].join(", ")}. MathLab can only solve for every letter at once.`);

  const functions = bodies.map((b) => numeric(b, variables));
  const linear = linearRanks(functions, variables.length);
  if (linear && linear.system < linear.augmented) return answer("\\text{No solution}", verified("The equations contradict each other: their ranks differ."));
  if (linear && linear.system < variables.length) {
    return stop("unsupported", "These equations have infinitely many solutions, and MathLab can’t describe them yet.");
  }

  const latex = `\\begin{cases}${bodies.map((b) => `${toLatex(b)}=0`).join("\\\\")}\\end{cases}`;
  const solved = ce.parse(latex).solve(variables) as unknown;
  const found = (Array.isArray(solved) ? solved : solved ? [solved] : []) as Record<string, Expr>[];
  const good = found.filter((s) => {
    const values = variables.map((v) => (typeof s[v]?.N === "function" ? s[v].N() : null));
    return values.every((v) => v && Math.abs(v.im) < 1e-12 && Number.isFinite(v.re)) && functions.every((f) => Math.abs(f(...values.map((v) => v!.re))) < 1e-7);
  });
  if (good.length === 0) return stop("unsupported", "MathLab couldn’t solve this system. It handles linear systems, and only a few others.");
  const written = good.map((s) => variables.map((v) => ({ name: v, value: describe(s[v]!) })));
  const parts = written.flatMap((s, i) => s.map(({ name, value }) => ({
    latex: `${name}${value.exact ? "=" : "\\approx"}${value.latex}`, label: good.length > 1 ? `solution ${i + 1}` : null,
  })));
  return answer(
    written.map((s) => s.map(({ name, value }) => `${name}${value.exact ? "=" : "\\approx"}${value.latex}`).join(",\\ ")).join("\\quad\\text{or}\\quad "),
    verified("The values were put back into every equation."),
    {
      parts, exact: written.flat().every((v) => v.value.exact),
      notes: linear ? [] : ["The system isn’t linear, so there may be other solutions that MathLab didn’t find."],
    },
  );
}

/** Ranks of a linear system and of the system with its right-hand sides, or null if it isn't linear. */
function linearRanks(functions: ((...v: number[]) => number)[], size: number): { system: number; augmented: number } | null {
  const zero = Array<number>(size).fill(0);
  const rows = functions.map((f) => {
    const constant = f(...zero);
    return [...zero.map((_, i) => f(...zero.map((__, j) => (i === j ? 1 : 0))) - constant), -constant];
  });
  const test = zero.map((_, i) => 1.7 - 2.3 * i);
  const isLinear = functions.every((f, r) => {
    const row = rows[r]!;
    const predicted = test.reduce((sum, v, i) => sum + v * row[i]!, -row[size]!);
    return Math.abs(f(...test) - predicted) < 1e-8 * (1 + Math.abs(predicted));
  });
  if (!isLinear) return null;
  return { system: rank(rows.map((row) => row.slice(0, size))), augmented: rank(rows) };
}

function rank(matrix: number[][]): number {
  const rows = matrix.map((row) => [...row]);
  let found = 0;
  for (let column = 0; column < (rows[0]?.length ?? 0) && found < rows.length; column += 1) {
    let pivot = found;
    for (let r = found; r < rows.length; r += 1) if (Math.abs(rows[r]![column]!) > Math.abs(rows[pivot]![column]!)) pivot = r;
    if (Math.abs(rows[pivot]![column]!) < 1e-9) continue;
    [rows[found], rows[pivot]] = [rows[pivot]!, rows[found]!];
    for (let r = found + 1; r < rows.length; r += 1) {
      const factor = rows[r]![column]! / rows[found]![column]!;
      rows[r] = rows[r]!.map((v, c) => v - factor * rows[found]![c]!);
    }
    found += 1;
  }
  return found;
}
