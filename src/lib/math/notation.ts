import { notationForCommand } from "@/lib/notation/registry";

/** Rewrites notation the engine misreads into the notation it knows for the same thing. */

const GROUP = String.raw`(?:\{(?:[^{}]|\{[^{}]*\})*\}|\\[a-zA-Z]+|[^\\{}\s_^])`;
const LIMITS = String.raw`\s*(?:\\limits)?\s*(?:_\s*(?<low>${GROUP})\s*\^\s*(?<high>${GROUP})|\^\s*(?<high2>${GROUP})\s*_\s*(?<low2>${GROUP}))`;
const MULTIPLE = new RegExp(String.raw`\\(?<sign>iint|iiint)(?![a-zA-Z])${LIMITS}`, "g");
const SQUARE = new RegExp(String.raw`\\(?:m?right)\](?<after>${LIMITS})`, "g");

/** ∬ₐᵇ means that every variable runs from a to b, which is one integral inside another. */
const nested = (latex: string): string =>
  latex.replace(MULTIPLE, (...parts) => {
    const { sign, low, high, low2, high2 } = parts.at(-1) as Record<string, string | undefined>;
    return `\\int_${low ?? low2}^${high ?? high2}`.repeat(sign === "iint" ? 2 : 3);
  });
export const hasSharedLimits = (latex: string): boolean => latex.search(MULTIPLE) !== -1;

/** [F]ₐᵇ means the same as F|ₐᵇ. */
function evaluated(latex: string): string {
  let text = latex;
  for (const match of [...latex.matchAll(SQUARE)].reverse()) {
    const open = openingOf(text, match.index);
    if (open === null) continue;
    text = `${text.slice(0, open.at)}\\left.${text.slice(open.at + open.length, match.index)}\\right|${match.groups!.after}${text.slice(match.index + match[0].length)}`;
  }
  return text;
}
/** The square bracket that the one at `close` belongs to. */
function openingOf(latex: string, close: number): { at: number; length: number } | null {
  let depth = 1;
  for (const match of [...latex.slice(0, close).matchAll(/\\m?(left|right)(?![a-zA-Z])\s*(\\[a-zA-Z]+|\\.|.)/g)].reverse()) {
    depth += match[1] === "right" ? 1 : -1;
    if (depth === 0) return match[2] === "[" || match[2] === "\\lbrack" ? { at: match.index, length: match[0].length } : null;
  }
  return null;
}

export function plainNotation(latex: string): string {
  if (!/\\iii?nt|right\]|\\therefore|\\because|P\s*(?:\\left)?\(/.test(latex)) return latex;
  return evaluated(nested(latex))
    // ∴ and ∵ say how lines follow from each other, and nothing about the values.
    .replace(/^\s*\\(?:therefore|because)(?![a-zA-Z])\s*/, "")
    .replace(/((?<![a-zA-Z\\])P\s*(?:\\left)?\([^()|]*)\|([^()|]*\))/g, "$1\\mid $2");
}

/** What to say about a command the engine doesn't know, if MathLab can at least write it. */
export function onlyWritten(command: string): string | null {
  const known = notationForCommand(command.replace(/^\\/, ""));
  return known && `MathLab can write ${known.char} (${known.name}), but can’t calculate with it.`;
}

/** The engine's name for a letter, such as alpha, as it is written. */
export const letterFor = (name: string): string => (name.length > 1 ? (notationForCommand(name) ?? notationForCommand(name.toLowerCase()))?.char : null) ?? name;

/** The two sides of u·v or u×v, when that is all there is. */
export function productOfTwo(latex: string): { sign: "Dot" | "Cross"; sides: [string, string] } | null {
  let depth = 0;
  const signs: { at: number; end: number; sign: "Dot" | "Cross" }[] = [];
  for (const { 0: token, index } of latex.matchAll(/\\(?:begin|end)\{[^}]*\}|\\(?:[a-zA-Z]+|.)|[\s\S]/g)) {
    if (/^(?:\{|\(|\[|\\begin.*|\\\{|\\langle)$/.test(token)) depth += 1;
    else if (/^(?:\}|\)|\]|\\end.*|\\\}|\\rangle)$/.test(token)) depth -= 1;
    else if (depth === 0 && (token === "\\cdot" || token === "\\times")) signs.push({ at: index, end: index + token.length, sign: token === "\\cdot" ? "Dot" : "Cross" });
  }
  const [only] = signs;
  return only && signs.length === 1 ? { sign: only.sign, sides: [latex.slice(0, only.at), latex.slice(only.end)] } : null;
}
