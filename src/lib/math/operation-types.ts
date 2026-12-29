import type { MathIssue } from "./types";

/** What can be asked of the symbolic engine, and what it answers. Plain data, safe to send to a worker. */

export type FunctionAspect =
  | "domain"
  | "range"
  | "intercepts"
  | "stationary_points"
  | "monotonicity"
  | "asymptotes"
  | "symmetry";

export type MatrixOperation =
  | "determinant"
  | "inverse"
  | "transpose"
  | "multiply"
  | "add"
  | "eigenvalues"
  | "trace"
  | "rank";

/** Expressions are LaTeX. `variable` may be null when the expression makes it plain. */
export type Operation =
  | { op: "transform"; expression: string; into: "simplified" | "expanded" | "factorised" | "completed-square" }
  | { op: "substitute"; expression: string; values: { symbol: string; value: string }[] }
  | { op: "solve"; equations: string[]; variables: string[] }
  | { op: "differentiate"; expression: string; variable: string | null; order: number; at: string | null }
  | { op: "derivative_steps"; expression: string; variable: string | null }
  /** The line that touches a curve at a point, or the one that crosses it there at right angles. */
  | { op: "tangent"; expression: string; variable: string | null; at: string; isNormal: boolean }
  | { op: "integrate"; expression: string; variable: string | null; from: string | null; to: string | null }
  | { op: "limit"; expression: string; variable: string | null; approaches: string; side: "both" | "left" | "right" }
  | { op: "analyse"; expression: string; variable: string | null; aspect: FunctionAspect }
  | { op: "compare"; first: string; second: string; variable: string | null }
  | { op: "table"; expressions: string[]; variable: string | null; from: number; to: number; rows: number }
  | { op: "matrix"; operation: MatrixOperation; matrices: string[] };

/**
 * How far an answer has been tested. "verified" means a second method agreed;
 * "computed" means it comes from the engine alone.
 */
export interface Check {
  status: "verified" | "computed";
  how: string;
}

/** One of several things an answer consists of, each usable on its own. */
export interface ResultPart {
  latex: string;
  /** What it is, such as "local maximum". */
  label: string | null;
}

export interface OperationValue {
  /** The whole answer as mathematics, ready to stand on a line of its own. */
  latex: string;
  /** What to use when a later operation or graph refers to this answer. Null when only its parts can be used. */
  operand: string | null;
  parts: ResultPart[];
  /** False when any number shown has been rounded. */
  exact: boolean;
  /** Decimal value of a single exact number. */
  decimal: string | null;
  check: Check;
  notes: string[];
  table: { columns: string[]; rows: string[][] } | null;
  steps: { rule: string; latex: string }[] | null;
}

export type OperationResult =
  | { status: "done"; value: OperationValue }
  | { status: "issue"; issue: MathIssue };
