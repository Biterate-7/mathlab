import { box, toLatex } from "./engine";
import { derivativeOf } from "./functions";
import { argsOf, headOf, someNode } from "./mathjson";
import type { Subject } from "./subject";
import { jsonOf } from "./subject";
import type { MathJson } from "./types";

export interface Step {
  rule: string;
  latex: string;
}

const MAX_STEPS = 24;
const FUNCTIONS: ReadonlySet<string> = new Set([
  "Sin", "Cos", "Tan", "Sec", "Csc", "Cot", "Arcsin", "Arccos", "Arctan",
  "Sinh", "Cosh", "Tanh", "Ln", "Log", "Lb", "Exp", "Sqrt", "Root", "Abs",
]);

/**
 * Names the rule used at each level of a derivative, by following the shape of
 * the expression. Every derivative quoted comes from the engine, not from here.
 */
export function derivativeSteps(subject: Subject, variable: string): Step[] {
  const steps: Step[] = [];
  const depends = (json: MathJson) => someNode(json, (n) => n === variable);
  const show = (json: MathJson) => toLatex(box(json));
  const slope = (json: MathJson) => derivativeOf(box(json), variable);
  const equation = (json: MathJson) => `\\frac{d}{d${variable}}\\left(${show(json)}\\right)=${toLatex(slope(json))}`;
  const add = (rule: string, latex: string) => {
    if (steps.length < MAX_STEPS && !steps.some((s) => s.latex === latex)) steps.push({ rule, latex });
  };
  /** u = …, v = …, with their derivatives, for the rules that need both. */
  const pair = (u: MathJson, v: MathJson) =>
    `u=${show(u)},\\quad v=${show(v)},\\quad u'=${toLatex(slope(u))},\\quad v'=${toLatex(slope(v))}`;

  const visit = (json: MathJson): void => {
    const head = headOf(json);
    const args = argsOf(json);
    if (!depends(json)) return add("A constant has derivative 0", equation(json));
    if (json === variable) return add(`The derivative of ${variable} is 1`, equation(json));
    if (head === "Add" || head === "Subtract") {
      add("Sum rule: differentiate each term on its own", equation(json));
      return args.forEach(visit);
    }
    if (head === "Negate") {
      add("Constant multiple rule: keep the factor −1", equation(json));
      return visit(args[0]!);
    }
    if (head === "Multiply") {
      const constants = args.filter((a) => !depends(a));
      const rest = args.filter(depends);
      if (constants.length > 0) {
        add("Constant multiple rule: keep the constant and differentiate the rest", equation(json));
        return visit(rest.length === 1 ? rest[0]! : ["Multiply", ...rest]);
      }
      const [u, ...others] = rest as [MathJson, ...MathJson[]];
      const v: MathJson = others.length === 1 ? others[0]! : ["Multiply", ...others];
      add("Product rule, (uv)' = u'v + uv': name the factors", pair(u, v));
      add("Product rule: combine them", equation(json));
      visit(u);
      return visit(v);
    }
    if (head === "Divide") {
      const [u, v] = args as [MathJson, MathJson];
      if (!depends(v)) {
        add("Constant multiple rule: the denominator is a constant", equation(json));
        return visit(u);
      }
      add("Quotient rule, (u/v)' = (u'v − uv')/v²: name the parts", pair(u, v));
      add("Quotient rule: combine them", equation(json));
      visit(u);
      return visit(v);
    }
    if (head === "Power") {
      const [base, exponent] = args as [MathJson, MathJson];
      if (!depends(exponent)) {
        if (base === variable) return add("Power rule: bring the power down and reduce it by 1", equation(json));
        add("Chain rule with the power rule: multiply by the derivative of the inside", equation(json));
        return visit(base);
      }
      if (!depends(base)) {
        add(exponent === variable ? "Derivative of an exponential" : "Chain rule: an exponential times the derivative of its exponent", equation(json));
        return exponent === variable ? undefined : visit(exponent);
      }
      return add("Logarithmic differentiation: both base and power vary", equation(json));
    }
    if (head && FUNCTIONS.has(head)) {
      const [inside] = args as [MathJson];
      if (inside === variable) return add("Standard derivative", equation(json));
      add("Chain rule: the derivative of the outside, times the derivative of the inside", equation(json));
      return visit(inside);
    }
    add("Derivative found by the engine", equation(json));
  };

  visit(jsonOf(subject.body));
  return steps;
}
