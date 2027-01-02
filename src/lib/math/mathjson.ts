import { onlyWritten } from "./notation";
import type { MathIssue, MathJson } from "./types";

/** Small helpers for reading MathJSON without depending on the engine. */
export const headOf = (json: MathJson): string | null =>
  Array.isArray(json) && typeof json[0] === "string" ? json[0] : null;

export const argsOf = (json: MathJson): MathJson[] => (Array.isArray(json) ? json.slice(1) : []);

export function someNode(json: MathJson, test: (node: MathJson) => boolean): boolean {
  return test(json) || argsOf(json).some((arg) => someNode(arg, test));
}

export const hasHead = (json: MathJson, heads: ReadonlySet<string>): boolean =>
  someNode(json, (node) => heads.has(headOf(node) ?? ""));

export const RELATIONS: ReadonlySet<string> = new Set([
  "Equal", "NotEqual", "Less", "LessEqual", "Greater", "GreaterEqual",
]);

/** A rounded answer, x ≈ 0.739, used again as the equation x = 0.739. */
export const asEquation = (json: MathJson): MathJson =>
  headOf(json) === "Approx" ? ["Equal", ...argsOf(json)] : json;

export function numberValue(json: MathJson): number | null {
  if (typeof json === "number") return json;
  if (typeof json === "object" && !Array.isArray(json) && typeof json.num === "string") return Number(json.num);
  return null;
}

/** Strings appear in MathJSON wrapped in single quotes. */
const unquote = (json: MathJson | undefined): string =>
  typeof json === "string" ? json.replace(/^'|'$/g, "") : "";

function findError(json: MathJson): MathJson[] | null {
  if (headOf(json) === "Error") return json as MathJson[];
  for (const arg of argsOf(json)) {
    const found = findError(arg);
    if (found) return found;
  }
  return null;
}

/** Turns the parser's error node, if any, into something readable. */
export function describeParseError(json: MathJson): MathIssue | null {
  const error = findError(json);
  if (!error) return null;
  const code = unquote(error[1]);
  const detail = Array.isArray(error[2]) ? unquote(error[2][1]).trim() : "";
  if (code === "missing") {
    return { code: "incomplete", message: "Part of this expression is still empty." };
  }
  if (code.includes("delimiter")) {
    return { code: "syntax", message: "A bracket is missing its partner." };
  }
  if (code === "unexpected-command") {
    const written = onlyWritten(detail);
    if (written) return { code: "unsupported", message: written };
    return { code: "syntax", message: `${detail || "A command"} isn’t recognised.` };
  }
  if (code === "unexpected-operator") {
    return { code: "incomplete", message: "An operator is missing a value beside it." };
  }
  return { code: "syntax", message: "This can’t be read as a mathematical expression." };
}

/** True when a template slot such as an empty numerator has not been filled in. */
export const hasEmptySlot = (latex: string): boolean =>
  /\\placeholder(\[[^\]]*\])?\{\s*\}|\\placeholder(?![{[a-zA-Z])|▢/.test(latex);
