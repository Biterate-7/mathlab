import type { NewBlock } from "@/lib/notebook/factory";
import type { Block, BlockContent } from "@/lib/notebook/model";
import type { CalculationResult } from "@/lib/math/types";
import { degrees, distance, heading, positive, TURN } from "./geometry";
import { findIn, titleOf } from "./describe";
import { engineLatex, measuresOf, valueLatex, type Measure } from "./measure";
import type { Diagram, DiagramObject } from "./model";
import { cleanNumber, closedForm, tidyNumber } from "./numbers";
import { placeOf, resolve, type Resolved } from "./resolve";

/**
 * Lets a calculation use what is measured on a diagram. The calculation keeps
 * only which measurement each letter stands for. The value is read from the
 * diagram whenever it is worked out, so the answer changes as the shape does.
 */
export interface NamedMeasure {
  /** As it is written in the calculation, in LaTeX. */
  symbol: string;
  id: string;
  part: string;
}

export interface Measured {
  blockId: string;
  names: NamedMeasure[];
}
/** Which diagram a calculation reads, and what its letters stand for there. */
export function measuredBy(block: Pick<Block, "links" | "metadata">): Measured | null {
  const link = block.links.find(({ relation }) => relation === "measures");
  if (!link) return null;
  const { measures } = block.metadata;
  const names = Array.isArray(measures) ? measures.filter((m): m is NamedMeasure => typeof m === "object" && m !== null && ["symbol", "id", "part"].every((key) => typeof (m as Record<string, unknown>)[key] === "string")) : [];
  return { blockId: link.blockId, names };
}

export interface Used {
  symbol: string;
  /** With its unit, for the line that says what each letter is. */
  latex: string;
  /** "Area of triangle ABC". */
  name: string;
}
interface FilledIn {
  latex: string;
  used: Used[];
  /** Letters whose measurement is no longer on the diagram. */
  missing: string[];
  /** Some length couldn't be put in exactly, so neither can the answer be exact. */
  isRounded: boolean;
}
/** The answer to a calculation some of whose values were rounded, marked as such. */
export function answerTo<T extends CalculationResult | null>(result: T, isRounded: boolean): T {
  if (!isRounded || result?.status !== "value") return result;
  const { exact, decimal, note } = result.value;
  return { ...result, value: { exact: null, decimal: { latex: decimal?.latex ?? exact ?? "", relation: "≈" }, note } };
}

/** Puts the values a calculation uses in place of their letters. */
export function filledIn(latex: string, diagram: Diagram, names: readonly NamedMeasure[]): FilledIn {
  const resolved = resolve(diagram.objects);
  const used = new Map<string, Used>();
  const missing = new Set<string>();
  const points = new Map(diagram.objects.flatMap((object): [string, string][] => (object.kind === "point" && object.name ? [[object.name, object.id]] : [])));
  const known = names.toSorted((a, b) => b.symbol.length - a.symbol.length);
  // A = ½ × AB × h names what is worked out, which isn’t part of the sum.
  let rest = latex.replace(/^\s*[A-Za-z](?:_(?:\{\w+\}|\w))?\s*=(?=.*\S)/, "");
  let done = "";
  const put = (symbol: string, value: string, shown: string, name: string, taken: number) => {
    used.set(symbol, { symbol, latex: shown, name });
    done += `\\left(${value}\\right)`;
    rest = rest.slice(taken);
  };
  while (rest !== "") {
    const between = between_(rest, points, diagram, resolved);
    const named = known.map((name) => ({ name, taken: startsWith(rest, name.symbol) })).find(({ taken }) => taken > 0);
    if (named && named.taken >= (between?.taken ?? 0)) {
      const { symbol, id, part } = named.name;
      const measure = measuresOf(diagram, resolved, id).find((m) => m.part === part);
      const object = findIn(diagram, id);
      if (measure && object && !isWritten(measure)) put(symbol, engineLatex(measure), valueLatex(measure, diagram.settings), nameOf(diagram, object, measure), named.taken);
      else {
        missing.add(symbol);
        done += rest.slice(0, named.taken);
        rest = rest.slice(named.taken);
      }
      continue;
    }
    if (between) {
      put(between.symbol, between.value, between.shown, between.name, between.taken);
      continue;
    }
    // A command such as \sin is one thing, and none of its letters stand for anything.
    const [token] = /^(?:\\[a-zA-Z]+\s*|\\.|[\s\S])/.exec(rest)!;
    done += token;
    rest = rest.slice(token.length);
  }
  return { latex: done, used: [...used.values()], missing: [...missing], isRounded: [...used.values()].some(({ latex: value }) => value.startsWith("\\approx")) };
}
/** Coordinates and equations aren’t numbers to calculate with. */
const isWritten = (measure: Measure) => measure.latex !== undefined && ["coordinates", "equation", "components", "midpoint", "centroid", "centre"].includes(measure.part);
export const canCalculateWith = (measure: Measure): boolean => !isWritten(measure) && Number.isFinite(measure.value);

export function nameOf(diagram: Diagram, object: DiagramObject, measure: Measure): string {
  const name = measure.name.startsWith("∠") || measure.part.startsWith("side:") ? measure.name : `${measure.name} of ${titleOf(diagram, object)}`;
  return name[0] === "∠" ? `angle ${name.slice(1)}` : name;
}

/** How much of some LaTeX is this symbol, however it is spaced. 0 if it doesn’t start with it. */
function startsWith(latex: string, symbol: string): number {
  let i = 0;
  for (const char of symbol.replace(/[\s{}]/g, "")) {
    while (i > 0 && /[\s{}]/.test(latex[i] ?? "")) i += 1;
    if (latex[i] !== char) return 0;
    i += 1;
  }
  // The A of A_1 and the \theta of \thetaa aren’t the whole symbol.
  if (/^\s*_/.test(latex.slice(i)) || (symbol.startsWith("\\") && /^\\[a-zA-Z]+$/.test(symbol) && /[a-zA-Z]/.test(latex[i] ?? ""))) return 0;
  if (symbol.includes("_{") || /_\w$/.test(symbol)) while (latex[i] === "}") i += 1;
  return i;
}

interface Between {
  symbol: string;
  value: string;
  shown: string;
  name: string;
  taken: number;
}
/** Lengths, angles and coordinates that need no naming, since the letters of the points say it all: AB, ∠ABC, x_A. */
function between_(latex: string, points: ReadonlyMap<string, string>, diagram: Diagram, resolved: Resolved): Between | null {
  const { unit } = diagram.settings;
  const name = String.raw`([A-Z]\d*)`;
  const place = (letter: string | undefined) => { const id = letter && points.get(letter); return id ? placeOf(resolved.get, id) : null; };
  const angle = new RegExp(String.raw`^\\angle\s*\{?\s*${name}\s*${name}\s*${name}\s*\}?`).exec(latex);
  if (angle) {
    const [a, v, b] = [place(angle[1]), place(angle[2]), place(angle[3])];
    if (!a || !v || !b || distance(a, v) === 0 || distance(b, v) === 0) return null;
    const turn = positive(heading(v, b) - heading(v, a));
    const size = cleanNumber(degrees(Math.min(turn, TURN - turn)));
    return { symbol: `\\angle ${angle[1]}${angle[2]}${angle[3]}`, value: String(size), shown: `${tidyNumber(size)}^{\\circ}`, name: `angle ${angle[1]}${angle[2]}${angle[3]}`, taken: angle[0].length };
  }
  const coordinate = new RegExp(String.raw`^([xy])_(?:\{\s*${name}\s*\}|([A-Z]))`).exec(latex);
  if (coordinate) {
    const letter = coordinate[2] ?? coordinate[3]!;
    const at = place(letter);
    if (!at) return null;
    const value = at[coordinate[1] === "x" ? 0 : 1];
    return { symbol: `${coordinate[1]}_{${letter}}`, value: closedForm(value) ?? String(cleanNumber(value)), shown: tidyNumber(value), name: `${coordinate[1]}-coordinate of ${letter}`, taken: coordinate[0].length };
  }
  const length = new RegExp(String.raw`^${name}\s*${name}(?!\s*_)`).exec(latex);
  if (!length || length[1] === length[2]) return null;
  const [a, b] = [place(length[1]), place(length[2])];
  if (!a || !b) return null;
  const long = distance(a, b);
  const exact = closedForm(long);
  const short = Number(long.toFixed(diagram.settings.decimals));
  return {
    symbol: `${length[1]}${length[2]}`, value: exact ?? String(cleanNumber(long)),
    shown: `${exact ?? `\\approx ${short}`}${unit === "none" ? "" : `\\,\\mathrm{${unit}}`}`, name: `${length[1]}${length[2]}`, taken: length[0].length,
  };
}

/** A letter for a measurement that a calculation doesn’t use for something else already. */
export function freeSymbol(measure: Measure, taken: readonly NamedMeasure[]): string {
  const { symbol } = measure;
  if (!taken.some((name) => name.symbol === symbol)) return symbol;
  for (let i = 2; ; i += 1) if (!taken.some((name) => name.symbol === `${symbol}_${i}`)) return `${symbol}_${i}`;
}

/** Side AB and angle ABC say which they are. Any other letter has to be told. */
export const saysItself = ({ symbol }: Measure): boolean => /^(?:[A-Z]\d*){2}$/.test(symbol) || /^\\angle (?:[A-Z]\d*){3}$/.test(symbol);

/** A calculation that starts with one measurement of a diagram. Angles are measured in degrees, so it works in them too. */
export function calculationWith(diagramId: string, id: string, measure: Measure): Extract<NewBlock, { type: "calculation" }> & { content: BlockContent<"calculation"> } {
  return { type: "calculation", content: { latex: measure.symbol, angleUnit: "degrees" }, links: [{ relation: "measures", blockId: diagramId }], metadata: saysItself(measure) ? {} : { measures: [{ symbol: measure.symbol, id, part: measure.part } satisfies NamedMeasure] } };
}
