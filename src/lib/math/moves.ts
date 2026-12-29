import { answer, show } from "./answer";
import { ce, isInexact, stop, type Expr } from "./engine";
import { compareAt, numeric, orderedNames, verified } from "./numeric";
import type { CurveMove, OperationValue } from "./operation-types";
import { jsonOf, readSubject, readValue, variableOf } from "./subject";

/** Shifts, stretches and reflections of a graph, written as a new formula. */
export function moveCurve(latex: string, asked: string | null, move: CurveMove): OperationValue {
  const subject = readSubject(latex);
  if (subject.kind === "equation") stop("unsupported", "MathLab moves the graph of a function, such as $y=x^2$, and not yet of a curve given by an equation.");
  const variable = variableOf(subject, asked);
  const number = (text: string | undefined, usual: number): { expr: Expr; value: number } => {
    const expr = text === undefined ? ce.number(usual) : readValue(text);
    const value = expr.unknowns.length > 0 ? NaN : expr.N().re;
    return Number.isFinite(value) ? { expr, value } : stop("undefined-symbol", "How far to move has to be a number.");
  };
  const [right, up, wide, tall] = [number(move.right, 0), number(move.up, 0), number(move.stretchAcross, 1), number(move.stretchUp, 1)];
  if (wide.value === 0 || tall.value === 0) stop("undefined-value", "A stretch by 0 would flatten the graph to nothing.");
  const x = ce.symbol(variable);
  const across = move.isMirrored ? -1 : 1;
  const over = move.isFlipped ? -1 : 1;
  // A shift to the right takes something away from x before anything else is done to it.
  const shifted = right.value === 0 ? x : ce.function("Subtract", [x, right.expr]).simplify();
  const inside = wide.value === 1 && across === 1 ? shifted : ce.function("Divide", [ce.function("Multiply", [ce.number(across), shifted]), wide.expr]).simplify();
  const placed = subject.body.subs({ [variable]: inside });
  const factor = ce.function("Multiply", [ce.number(over), tall.expr]).simplify();
  const scaled = factor.isSame(1) ? placed : ce.function("Multiply", [factor, placed]);
  const result = up.value === 0 ? scaled : ce.function("Add", [scaled, up.expr]);
  // Tidying mustn't multiply out (x − 3)², which shows where the graph has gone.
  const text = show(result);
  const names = orderedNames([subject.body], variable);
  const f = numeric(subject.body, names);
  const moved = (t: number, ...rest: number[]) => over * tall.value * f((across * (t - right.value)) / wide.value, ...rest) + up.value;
  if (compareAt(moved as never, numeric(readValue(text), names), names.length) !== "agree") stop("unsupported", "MathLab worked out an answer, but it failed a numerical check, so it isn’t shown.");
  // It is a new curve, so it doesn't keep the old one's name.
  return answer(`y=${text}`, verified("Each point of the old graph, once moved, lies on the new one."), {
    operand: `y=${text}`, exact: !isInexact(jsonOf(result)), notes: [`${describeMove(move)}.`],
  });
}

const distance = (text: string) => ({ size: text.replace(/^-/, ""), isBack: text.startsWith("-") });
export function describeMove(move: CurveMove): string {
  const parts: string[] = [];
  if (move.isMirrored) parts.push("reflected in the y-axis");
  if (move.isFlipped) parts.push("reflected in the x-axis");
  if (move.stretchAcross) parts.push(`stretched across by a factor of $${move.stretchAcross}$`);
  if (move.stretchUp) parts.push(`stretched upwards by a factor of $${move.stretchUp}$`);
  if (move.right) { const { size, isBack } = distance(move.right); parts.push(`moved ${isBack ? "left" : "right"} by $${size}$`); }
  if (move.up) { const { size, isBack } = distance(move.up); parts.push(`moved ${isBack ? "down" : "up"} by $${size}$`); }
  const text = parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
