import { looksGraphable } from "@/lib/math/plot";
import { figureDefinitions, readIntegral, readSum } from "@/lib/notebook/figure-definitions";
import type { Figure } from "@/lib/notebook/figures";
import type { Block } from "@/lib/notebook/model";
import { originOf } from "@/lib/notebook/origin";

/** The formula of y = … or f(x) = …, or null for anything else with an equals sign. */
const functionIn = (latex: string): string | null => {
  const [left, ...rest] = latex.split("=");
  if (rest.length === 0) return latex.trim() || null;
  return rest.length === 1 && /^\s*(y|[a-zA-Z]\s*(\\left)?\(\s*[a-zA-Z]\s*(\\right)?\))\s*$/.test(left!) ? rest[0]!.trim() : null;
};

/** The figures a block's mathematics can be shown as. */
export function figuresFor(block: Block): { label: string; figure: Figure }[] {
  let latex = "";
  if (block.type === "equation" || block.type === "calculation") ({ latex } = block.content);
  else if (block.type === "graph") latex = block.content.items.flatMap((item) => (item.type === "expression" && !item.isHidden ? [item.latex] : [])).find((written) => written.trim() !== "" && looksGraphable(written)) ?? "";
  if (!latex.trim()) return [];
  const sum = readSum(latex);
  if (sum) return [{ label: "Visualise this sum", figure: { ...figureDefinitions.summation.create(), ...sum } }];
  const integral = readIntegral(latex);
  if (integral) {
    return [
      { label: "Visualise this integral", figure: { ...figureDefinitions.area.create(), ...integral } },
      { label: "Turn it into a solid", figure: { ...figureDefinitions.revolution.create(), ...integral } },
    ];
  }
  const written = block.type === "equation" ? (originOf(block)?.operand ?? latex) : latex;
  const formula = block.type === "calculation" ? null : functionIn(written);
  if (!formula || !looksGraphable(written)) return [];
  if (/y/.test(formula.replace(/\\[a-zA-Z]+/g, ""))) return [{ label: "Show as a surface", figure: { ...figureDefinitions.surface.create(), expression: formula } }];
  return [{ label: "Explore the area under it", figure: { ...figureDefinitions.area.create(), expression: formula } }];
}
