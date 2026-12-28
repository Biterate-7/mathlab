import type { AngleUnit } from "@/lib/notebook/model";
import type { PathsResult } from "@/lib/form/read";
import type { DrawingResult } from "@/lib/sketch/propose";
import type { Drawing } from "@/lib/sketch/reconstruct";
import type { AreaResult, RegionInput, RevolutionInput, RevolutionResult } from "./area";
import type { Operation, OperationResult } from "./operation-types";
import type { SeriesInput, SeriesResult } from "./series";
import type { SolidInput, SolidResult } from "./solids";

/** MathJSON: an expression as data. `["Add", "x", 1]` is x + 1. */
export type MathJson = number | string | { num: string } | { [key: string]: unknown } | MathJson[];

export type MathIssueCode =
  | "incomplete"
  | "syntax"
  | "undefined-symbol"
  | "unsupported"
  | "undefined-value"
  | "too-long"
  | "unavailable";

/** Why an expression has no answer, worded for the person who wrote it. */
export interface MathIssue {
  code: MathIssueCode;
  message: string;
}

export interface CalculationValue {
  /** Closed form or exact number, when the engine found one worth showing. */
  exact: string | null;
  /** Decimal form, when it adds something to the exact one. */
  decimal: { latex: string; relation: "=" | "≈" } | null;
  /** Something the reader should know about how the value was obtained. */
  note: string | null;
}

export type CalculationResult =
  | { status: "empty" }
  | { status: "value"; value: CalculationValue }
  | { status: "issue"; issue: MathIssue };

export type ParseResult =
  | { status: "empty" }
  | { status: "parsed"; json: MathJson }
  | { status: "issue"; issue: MathIssue };

export interface MathRequests {
  evaluate: { input: { latex: string; angleUnit: AngleUnit }; output: CalculationResult };
  parse: { input: { latex: string }; output: ParseResult };
  /** The structure exactly as written. `parse` works out derivatives and integrals for graphing. */
  read: { input: { latex: string }; output: ParseResult };
  operate: { input: Operation; output: OperationResult };
  /** Which candidates say the same as `latex`, as far as sample points can tell. */
  equivalent: { input: { latex: string; candidates: string[] }; output: boolean[] };
  series: { input: SeriesInput; output: SeriesResult };
  area: { input: RegionInput; output: AreaResult };
  revolution: { input: RevolutionInput; output: RevolutionResult };
  solid: { input: SolidInput; output: SolidResult };
  /** The paths a drawn shape is made from. */
  paths: { input: { latex: string[] }; output: PathsResult };
  /** The curves a drawing might be of. */
  reconstruct: { input: Drawing; output: DrawingResult };
}
export type MathOperation = keyof MathRequests;

export const issue = (code: MathIssueCode, message: string) =>
  ({ status: "issue", issue: { code, message } }) as const;
