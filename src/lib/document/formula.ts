import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import type { LiteElement } from "mathjax-full/js/adaptors/lite/Element.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import "mathjax-full/js/input/tex/ams/AmsConfiguration.js";
import "mathjax-full/js/input/tex/configmacros/ConfigMacrosConfiguration.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { mathjax } from "mathjax-full/js/mathjax.js";
import { SVG } from "mathjax-full/js/output/svg.js";
import { times, type Matrix } from "./ops";

/** A typeset formula as outlines, measured in ems from the left end of its baseline. */
export interface Formula {
  width: number;
  /** Above and below the baseline. */
  height: number;
  depth: number;
  marks: Mark[];
}
export type Mark =
  | { kind: "outline"; d: string; matrix: Matrix; clip?: { x: number; y: number; width: number; height: number } }
  | { kind: "bar"; x: number; y: number; width: number; height: number }
  /** A character the maths font lacks. */
  | { kind: "text"; text: string; x: number; y: number; size: number };

const EM = 1000;
// What MathLive writes that isn't standard LaTeX.
const macros: Record<string, string | [string, number]> = {
  differentialD: "\\mathrm{d}", exponentialE: "\\mathrm{e}", imaginaryI: "\\mathrm{i}", imaginaryJ: "\\mathrm{j}", capitalDifferentialD: "\\mathrm{D}",
  mleft: "\\left", mright: "\\right", degree: "^{\\circ}", placeholder: ["\\square", 1],
  R: "\\mathbb{R}", N: "\\mathbb{N}", Z: "\\mathbb{Z}", Q: "\\mathbb{Q}", C: "\\mathbb{C}",
  arccot: "\\operatorname{arccot}", arcsec: "\\operatorname{arcsec}", arccsc: "\\operatorname{arccsc}", sech: "\\operatorname{sech}", csch: "\\operatorname{csch}",
  arsinh: "\\operatorname{arsinh}", arcosh: "\\operatorname{arcosh}", artanh: "\\operatorname{artanh}", sgn: "\\operatorname{sgn}", lcm: "\\operatorname{lcm}",
};

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const page = mathjax.document("", {
  InputJax: new TeX({ packages: ["base", "ams", "configmacros"], macros, formatError: (_: unknown, error: Error) => { throw error; } }),
  OutputJax: new SVG({ fontCache: "none" }),
});
const cache = new Map<string, Formula | null>();

/** Null if the LaTeX can't be typeset. */
export function typeset(latex: string, display: boolean): Formula | null {
  const key = `${display ? "d" : "i"}${latex}`;
  let formula = cache.get(key);
  if (formula === undefined) {
    try {
      const tidy = latex.replace(/\\mleft(?![a-zA-Z])/g, "\\left").replace(/\\mright(?![a-zA-Z])/g, "\\right").replace(/\\placeholder(?!\s*[[{])/g, "\\square ").replace(/\\placeholder\[[^\]]*\]/g, "\\placeholder");
      const container = page.convert(tidy, { display }) as LiteElement;
      formula = read(adaptor.firstChild(container) as LiteElement);
    } catch {
      formula = null;
    }
    if (cache.size > 4000) cache.clear();
    cache.set(key, formula);
  }
  return formula;
}

const numbers = (text: string | undefined) => (text ?? "").split(/[\s,]+/).filter(Boolean).map(Number);
function transformOf(text: string | undefined): Matrix {
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  for (const [, name, inside] of (text ?? "").matchAll(/(\w+)\(([^)]*)\)/g)) {
    const [a = 0, b] = numbers(inside);
    if (name === "translate") m = times(m, [1, 0, 0, 1, a, b ?? 0]);
    else if (name === "scale") m = times(m, [a, 0, 0, b ?? a, 0, 0]);
    else if (name === "matrix") m = times(m, numbers(inside) as Matrix);
  }
  return m;
}
const boxOf = (m: Matrix, x: number, y: number, width: number, height: number) => {
  const [x1, y1, x2, y2] = [m[0] * x + m[4], m[3] * y + m[5], m[0] * (x + width) + m[4], m[3] * (y + height) + m[5]];
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
};

/** Reads MathJax's drawing, which only ever moves and scales, into marks. */
function read(svg: LiteElement): Formula {
  const [, top = 0, width = 0, tall = 0] = numbers(String(svg.attributes.viewBox));
  const marks: Mark[] = [];
  const visit = (node: LiteElement, outer: Matrix, clip: { x: number; y: number; width: number; height: number } | undefined): void => {
    const at = (name: string, otherwise = 0) => (node.attributes[name] === undefined ? otherwise : parseFloat(String(node.attributes[name])));
    if (node.kind === "#text" || node.kind === "#comment") return;
    if (node.attributes["data-mml-node"] === "merror") throw new Error("Not valid LaTeX");
    const m = times(outer, transformOf(node.attributes.transform as string | undefined));
    switch (node.kind) {
      case "path":
        if (node.attributes.d) marks.push({ kind: "outline", d: String(node.attributes.d), matrix: m, ...(clip ? { clip } : {}) });
        return;
      case "rect":
        if (node.attributes.fill !== "none" && node.attributes["data-background"] === undefined) marks.push({ kind: "bar", ...boxOf(m, at("x"), at("y"), at("width"), at("height")) });
        else if (node.attributes["data-background"] === undefined) {
          const [x, y, w, h, t] = [at("x"), at("y"), at("width"), at("height"), 60];
          for (const side of [[x, y, w, t], [x, y + h - t, w, t], [x, y, t, h], [x + w - t, y, t, h]] as const) marks.push({ kind: "bar", ...boxOf(m, ...side) });
        }
        return;
      case "line": {
        const [x1, y1, x2, y2] = [at("x1"), at("y1"), at("x2"), at("y2")];
        const half = 25;
        marks.push({ kind: "bar", ...(x1 === x2 ? boxOf(m, x1 - half, Math.min(y1, y2), 2 * half, Math.abs(y2 - y1)) : boxOf(m, Math.min(x1, x2), y1 - half, Math.abs(x2 - x1), 2 * half)) });
        return;
      }
      case "text":
        marks.push({ kind: "text", text: adaptor.textContent(node), x: m[4], y: m[5], size: at("font-size", 884) * Math.abs(m[0]) });
        return;
      case "svg": {
        const [vx = 0, vy = 0, vw = 1, vh = 1] = numbers(String(node.attributes.viewBox));
        const [x, y, w, h] = [at("x"), at("y"), at("width", vw), at("height", vh)];
        const inner = times(m, [w / vw, 0, 0, h / vh, x - (vx * w) / vw, y - (vy * h) / vh]);
        for (const child of node.children) visit(child as LiteElement, inner, boxOf(m, x, y, w, h));
        return;
      }
      default:
        for (const child of node.children) visit(child as LiteElement, m, clip);
    }
  };
  const em: Matrix = [1 / EM, 0, 0, 1 / EM, 0, 0];
  for (const child of svg.children) visit(child as LiteElement, em, undefined);
  return { width: width / EM, height: -top / EM, depth: (top + tall) / EM, marks };
}

/** Places a long formula may be broken: before a sign that isn't inside anything. */
export function piecesOf(latex: string): string[] {
  const pieces: string[] = [];
  let [depth, start] = [0, 0];
  const token = /\\m?(?:left|right)(?![a-zA-Z])\s*(?:\\[a-zA-Z]+|\\.|.)|\\(?:begin|end)\{[^}]*\}|\\(?:[a-zA-Z]+|.)|[\s\S]/g;
  let before = "";
  for (const { 0: t, index } of latex.matchAll(token)) {
    if (depth === 0 && index > start && /^(=|<|>|\+|-|\\(le|leq|ge|geq|approx|ne|neq|equiv|implies|iff|Rightarrow|pm))$/.test(t)) {
      // A sign after another sign, or after an opening, belongs to what follows it.
      const joins = /^(=|<|>|\+|-|\(|,|\^|_|\\(le|leq|ge|geq|approx|ne|neq|equiv|times|cdot|div|pm|implies|iff|Rightarrow|sin|cos|tan|ln|log|exp))$/.test(before);
      if (!joins) {
        pieces.push(latex.slice(start, index));
        start = index;
      }
    }
    if (/^(\{|\(|\[|\\m?left[^a-zA-Z].*|\\m?left\\.*|\\begin.*|\\\{|\\lbrack|\\lparen)$/.test(t)) depth += 1;
    else if (/^(\}|\)|\]|\\m?right[^a-zA-Z].*|\\m?right\\.*|\\end.*|\\\}|\\rbrack|\\rparen)$/.test(t)) depth = Math.max(0, depth - 1);
    if (t.trim()) before = t;
  }
  pieces.push(latex.slice(start));
  return pieces.filter((p) => p.trim());
}
