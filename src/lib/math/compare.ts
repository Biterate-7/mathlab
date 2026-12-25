import { answer, pointLatex } from "./answer";
import { ce, stop, toLatex } from "./engine";
import { domainOf, setLatex, valueAt } from "./functions";
import { compareAt, numeric, orderedNames, verified, type RealFunction } from "./numeric";
import type { OperationValue, ResultPart } from "./operation-types";
import { readSubject, variableOf, type Subject } from "./subject";
import { realZeros, roundedLatex } from "./zeros";

/** Whether two functions are equal, where their graphs meet, and how one graph is made from the other. */
export function compareFunctions(first: string, second: string, asked: string | null): OperationValue {
  const [f, g] = [readSubject(first), readSubject(second)];
  if (f.kind === "equation" || g.kind === "equation") stop("unsupported", "Compare two functions or expressions, not equations.");
  const variable = asked ?? (f.body.unknowns.length ? variableOf(f, null) : variableOf(g, null));
  const names = orderedNames([f.body, g.body], variable);
  const [F, G] = [numeric(f.body, names), numeric(g.body, names)];
  const difference = ce.function("Subtract", [f.body, g.body]);
  const [left, right] = [toLatex(f.body), toLatex(g.body)];

  if (compareAt(F, G, names.length) === "agree") {
    const proved = difference.simplify().isSame(0) || ce.function("Expand", [difference]).evaluate().simplify().isSame(0);
    const notes = proved ? [] : ["They agree at every value tried, but MathLab couldn’t prove it symbolically."];
    return answer(`${left}${proved ? "=" : "\\approx"}${right}`, proved ? verified("Their difference simplifies to 0.") : { status: "computed", how: "Compared at 12 sample points only." }, {
      notes: [...notes, ...differentDomains(f, g, variable)],
    });
  }
  if (names.length > 1) return answer(`${left}\\neq ${right}`, verified("They give different values at a sample point."));

  const notes: string[] = [];
  const change = transformation(F, G, f, g, variable);
  if (change) notes.push(change);
  const zeros = realZeros(difference, variable);
  const parts: ResultPart[] = zeros.points
    .filter((p) => Number.isFinite(F(p.value)) && Number.isFinite(G(p.value)))
    .map((p) => ({ latex: pointLatex(p.latex, valueAt(f.body, variable, p).latex), label: "intersection" }));
  if (zeros.period && parts.length > 0) notes.push(`The intersections repeat every $${toLatex(zeros.period.expr)}$.`);
  else if (zeros.coverage === "searched") notes.push("Intersections were searched for numerically between −1000 and 1000.");
  if (parts.length === 0) notes.push(zeros.coverage === "all" ? "Their graphs don’t meet." : "No intersections were found.");
  notes.push(...differentDomains(f, g, variable));
  return answer(`${left}\\neq ${right}`, verified("They differ at sample points. Each intersection was put back into both functions."), {
    parts, notes, exact: zeros.points.every((p) => p.exact),
  });
}

function differentDomains(f: Subject, g: Subject, variable: string): string[] {
  try {
    const [a, b] = [domainOf(f, variable), domainOf(g, variable)];
    if (a.repeating || b.repeating) return [];
    const [x, y] = [setLatex(a.intervals), setLatex(b.intervals)];
    return x === y ? [] : [`Their domains differ: the first is defined on $${x}$ and the second on $${y}$.`];
  } catch {
    return [];
  }
}

/** A tidy fraction, root or multiple of π, or null when a number is none of them. */
function tidy(value: number): string | null {
  for (let q = 1; q <= 24; q += 1) {
    const p = value * q;
    if (Math.abs(p - Math.round(p)) < 1e-7) return toLatex(ce.number([Math.round(p), q]));
  }
  for (let q = 1; q <= 12; q += 1) {
    const p = (value / Math.PI) * q;
    if (Math.abs(p - Math.round(p)) < 1e-7) return toLatex(ce.function("Multiply", [ce.number([Math.round(p), q]), ce.symbol("Pi")]).simplify());
  }
  const square = Math.round(value * value);
  return value > 0 && Math.abs(value * value - square) < 1e-7 ? `\\sqrt{${square}}` : null;
}

interface Horizontal {
  words: string | null;
  map: (x: number) => number;
}

function transformation(F: RealFunction, G: RealFunction, f: Subject, g: Subject, variable: string): string | null {
  const shift = (c: number): Horizontal => ({ words: `shifted ${c > 0 ? "right" : "left"} by $${tidy(Math.abs(c)) ?? roundedLatex(Math.abs(c))}$`, map: (x) => x - c });
  const candidates: Horizontal[] = [{ words: null, map: (x) => x }, { words: "reflected in the y-axis", map: (x) => -x }];
  const vertices = [f, g].map(({ body }) => {
    const c = body.polynomialCoefficients(variable)?.map((v) => v.N().re);
    return c?.length === 3 && c.every(Number.isFinite) ? -c[1]! / (2 * c[0]!) : null;
  });
  if (vertices[0] !== null && vertices[1] !== null) candidates.push(shift(vertices[1]! - vertices[0]!));
  for (let n = 1; n <= 20; n += 1) candidates.push(shift(n / 2), shift(-n / 2));
  for (let n = 1; n <= 12; n += 1) candidates.push(shift((n * Math.PI) / 12), shift((-n * Math.PI) / 12));
  for (const [k, by] of [[2, "\\frac12"], [3, "\\frac13"], [4, "\\frac14"], [0.5, "2"], [1 / 3, "3"], [0.25, "4"]] as const) {
    candidates.push({ words: `stretched horizontally by a factor of $${by}$`, map: (x) => k * x });
  }
  const samples = [0.31, 0.83, 1.47, -0.62, 2.9, -1.71, 4.2];
  let best: string[] | null = null;
  for (const { words, map } of candidates) {
    const pairs = samples.map((x) => [F(map(x)), G(x)] as const).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
    const [p] = pairs;
    const q = pairs.find(([a]) => Math.abs(a - p![0]) > 1e-3);
    if (!p || !q) continue;
    const scale = (q[1] - p[1]) / (q[0] - p[0]);
    const lift = p[1] - scale * p[0];
    if (Math.abs(scale) < 1e-9 || compareAt((x) => scale * F(map(x!)) + lift, G, 1, 1e-7) !== "agree") continue;
    const steps = words ? [words] : [];
    if (scale < 0) steps.push("reflected in the x-axis");
    if (Math.abs(Math.abs(scale) - 1) > 1e-8) steps.push(`stretched vertically by a factor of $${tidy(Math.abs(scale)) ?? roundedLatex(Math.abs(scale))}$`);
    if (Math.abs(lift) > 1e-8) steps.push(`shifted ${lift > 0 ? "up" : "down"} by $${tidy(Math.abs(lift)) ?? roundedLatex(Math.abs(lift))}$`);
    if (steps.length > 0 && (!best || steps.length < best.length)) best = steps;
  }
  return best && `The second graph is the first ${best.join(", then ")}.`;
}
