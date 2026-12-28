import type { Candidate } from "./reconstruct";

/** What each way of describing a curve is called. */
export const FORM_NAMES: Record<Candidate["form"], string> = {
  formula: "One formula",
  pieces: "Formulas in pieces",
  path: "Path, with x and y in t",
  equation: "Equation in x and y",
};
export const formName = ({ form, json }: Pick<Candidate, "form" | "json">): string =>
  form === "path" && Array.isArray(json) && json[0] === "Path" && Array.isArray(json[1]) && json[1].length === 4 ? "Path in space, in t" : FORM_NAMES[form];

const percent = (share: number) => `${(share * 100).toFixed(share < 0.0095 ? 1 : 0)}%`;
/** How well it follows the drawing, in words that say what the numbers are of. */
export const accuracyOf = ({ error, worst, isClose }: Pick<Candidate, "error" | "worst" | "isClose">): string =>
  `${isClose ? "" : "Follows the drawing loosely. "}Off by ${percent(error)} of its size, ${percent(worst)} at most.`;

/** How many coordinates (…, …, …) has, or none if it isn't one of these. */
function partsIn(latex: string): number {
  if (!latex.startsWith("\\left(")) return 0;
  let [depth, count] = [0, 1];
  for (const [token] of latex.matchAll(/\\(?:left|right|begin|end)(?![a-zA-Z])|,/g)) {
    if (token === ",") count += depth === 1 ? 1 : 0;
    else depth += token === "\\left" || token === "\\begin" ? 1 : -1;
    if (depth === 0) break;
  }
  return count;
}

/** Equations in many pieces don’t fit on a line. This many still do. */
const SHORT = 2;
/** The equation, or, if it has too many pieces for one line, only its beginning and how many there are. */
export function shortened(latex: string): { latex: string; pieces: number | null } {
  const start = latex.indexOf("\\begin{cases}");
  if (start < 0) return { latex, pieces: null };
  const inside = latex.slice(start, latex.indexOf("\\end{cases}", start));
  const pieces = inside.split("\\\\").length;
  if (pieces <= SHORT) return { latex, pieces: null };
  const letters = ["x", "y", "z"].slice(0, partsIn(latex));
  const before = latex.slice(0, start).replace(/\\left\($/, "");
  return { latex: letters.length > 1 ? `\\left(${letters.map((name) => `${name}\\left(t\\right)`).join(",\\ ")}\\right)` : before.trim() === "" ? "f\\left(x\\right)" : before.replace(/=$/, ""), pieces };
}
