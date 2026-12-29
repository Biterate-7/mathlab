import { answer } from "./answer";
import { ce, read, stop, type Expr } from "./engine";
import { argsOf, headOf, numberValue, someNode } from "./mathjson";
import { computed } from "./numeric";
import type { NumberStyle, OperationValue } from "./operation-types";
import { fromNumber, toLatex as rationalLatex } from "./rational";
import { boxRaw } from "./subject";
import type { MathJson } from "./types";
import { UnwritableError, writeLatex } from "./write-latex";

/**
 * Writes the numbers in an answer another way: as decimals, to so many places,
 * or as fractions. It never makes digits up. A value that was itself rounded
 * can be rounded further, and that is all.
 */
const MOST_PLACES = 15;

/** Between answers that stand side by side. */
const BETWEEN = /(,\\quad |,\\ |\\quad\\text\{or\}\\quad )/;
const RELATIONS = ["\\approx", "\\le", "\\ge", "\\ne", "=", "<", ">"] as const;

interface Segment {
  text: string;
  /** What comes before it. Null for the first. */
  relation: string | null;
}

/** Cuts a line at each relation that isn't inside brackets of any kind. */
function segmentsOf(line: string): Segment[] {
  const found: Segment[] = [];
  let depth = 0;
  let from = 0;
  let relation: string | null = null;
  for (let i = 0; i < line.length; i += 1) {
    const rest = line.slice(i);
    if (/^\\begin\{/.test(rest)) depth += 1;
    else if (/^\\end\{/.test(rest)) depth -= 1;
    else if (line[i] === "{" || line[i] === "(" || line[i] === "[") depth += 1;
    else if (line[i] === "}" || line[i] === ")" || line[i] === "]") depth -= 1;
    const next = depth === 0 ? RELATIONS.find((r) => rest.startsWith(r) && !(r.startsWith("\\") && /[a-zA-Z]/.test(rest[r.length] ?? ""))) : undefined;
    if (next) {
      found.push({ text: line.slice(from, i).trim(), relation });
      relation = next;
      i += next.length - 1;
      from = i + 1;
    } else if (line[i] === "\\") {
      // A command's name isn't to be read letter by letter.
      const name = /^\\[a-zA-Z]+/.exec(rest)?.[0];
      if (name && !/^\\(?:begin|end|left|right)$/.test(name)) i += name.length - 1;
    }
  }
  return [...found, { text: line.slice(from).trim(), relation }];
}

/** A decimal, however long, rounded to so many places. */
function toPlaces(value: Expr, places: number): { text: string; isRounded: boolean } {
  const json = value.N().json as MathJson;
  const written = typeof json === "number" ? json : (numberText(json) ?? stop("undefined-value", "This has no decimal value."));
  const [, sign = "", whole = "", fraction = "", power = "0"] = /^(-?)(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(String(written)) ?? stop("undefined-value", "This has no decimal value.");
  const shift = Number(power);
  const digits = whole + fraction;
  const point = whole.length + shift;
  const padded = point <= 0 ? "0".repeat(1 - point) + digits : digits.padEnd(point, "0");
  const at = Math.max(point, 1);
  const [units, rest] = [padded.slice(0, at), padded.slice(at)];
  const kept = rest.slice(0, places).padEnd(places, "0");
  const isUp = Number(rest[places] ?? "0") >= 5;
  const scaled = (BigInt(units + kept) + (isUp ? 1n : 0n)).toString().padStart(places + 1, "0");
  const isRounded = /[1-9]/.test(rest.slice(places));
  const [head, tail] = [scaled.slice(0, scaled.length - places), places === 0 ? "" : scaled.slice(scaled.length - places)];
  const shown = isRounded ? tail : tail.replace(/0+$/, "");
  const text = `${head}${shown ? `.${shown}` : ""}`;
  return { text: `${sign && /[1-9]/.test(text) ? "-" : ""}${text}`, isRounded };
}
const numberText = (json: MathJson): string | null => (typeof json === "object" && !Array.isArray(json) && typeof json.num === "string" ? json.num.replace(/±.*$/, "").replace(/\(\d+\)/, "") : null);

/** As many places as show seven figures. */
const usualPlaces = (value: number) => Math.min(MOST_PLACES, Math.max(0, 6 - Math.floor(Math.log10(Math.abs(value) || 1))));

/** How many places show so many significant figures. Fewer than none means rounding to tens, hundreds and so on. */
function placesFor(value: number, figures: number): number {
  if (value === 0) return figures - 1;
  const size = (x: number) => Math.floor(Math.log10(Math.abs(x)) + 1e-12);
  const places = figures - 1 - size(value);
  // 0.9996 to three figures is 1.00, not 1.000.
  return size(Number(value.toFixed(Math.min(100, Math.max(0, places))))) > size(value) ? places - 1 : places;
}
const wantedPlaces = (style: NumberStyle, value: number): number => (style.figures === undefined ? style.places ?? usualPlaces(value) : placesFor(value, style.figures));

interface Written {
  latex: string;
  isRounded: boolean;
}

function number(value: Expr, style: NumberStyle): Written {
  const real = value.N();
  if (!Number.isFinite(real.re)) return stop("undefined-value", "This has no value to write another way.");
  if (Math.abs(real.im || 0) > 1e-12) {
    const [re, im] = [ce.function("Real", [value]).evaluate(), ce.function("Imaginary", [value]).evaluate()].map((part) => number(part, style)) as [Written, Written];
    const size = im.latex.replace(/^-/, "");
    return { latex: `${re.latex === "0" ? "" : re.latex}${im.latex.startsWith("-") ? "-" : re.latex === "0" ? "" : "+"}${size === "1" ? "" : size}i`, isRounded: re.isRounded || im.isRounded };
  }
  if (style.as === "percent") {
    const share = number(ce.function("Multiply", [value, ce.number(100)]).evaluate(), { ...style, as: "decimal" });
    return { ...share, latex: `${share.latex}\\%` };
  }
  if (style.as === "decimal") {
    const places = wantedPlaces(style, real.re);
    if (places < 0) {
      const unit = 10 ** -places;
      const rounded = Math.round(real.re / unit) * unit;
      return { latex: String(rounded), isRounded: rounded !== real.re };
    }
    const { text, isRounded } = toPlaces(value, places);
    return { latex: text, isRounded };
  }
  const json = value.simplify().evaluate().json as MathJson;
  if (headOf(json) === "Rational" || (typeof json === "number" && Number.isInteger(json))) return { latex: ce.box(json as never).toLatex({ fractionStyle: () => "quotient" }), isRounded: false };
  const plain = numberValue(json);
  const exact = plain === null ? null : fromNumber(plain);
  return exact ? { latex: rationalLatex(exact), isRounded: false } : stop("unsupported", "This is irrational, so it can’t be written exactly as a fraction.");
}

const CONTAINERS = new Set(["Matrix", "List", "Sequence", "Tuple", "Delimiter", "Set"]);
const isConstant = (json: MathJson) => !someNode(json, (node) => (typeof node === "string" && !["Pi", "e", "i", "ExponentialE", "ImaginaryUnit"].includes(node) && !node.startsWith("'")) || CONTAINERS.has(headOf(node) ?? ""));
const isWhole = (json: MathJson) => typeof json === "number" && Number.isInteger(json);

/** Changes the numbers within an expression that has letters in it too. Powers are left alone. */
function within(json: MathJson, style: NumberStyle, note: (written: Written) => void): MathJson {
  if (isWhole(json) || (typeof json === "string" && !isConstant(json))) return json;
  if (isConstant(json)) {
    if (headOf(json) === "Negate" && isWhole(argsOf(json)[0]!)) return json;
    const written = number(boxRaw(json), style);
    note(written);
    const parsed = read(written.latex);
    return parsed.status === "parsed" ? parsed.json : json;
  }
  if (!Array.isArray(json)) return json;
  const isPower = headOf(json) === "Power";
  return json.map((part, i) => (i === 0 || (isPower && i === 2) || typeof part === "string" ? part : within(part, style, note)));
}

function rewritten(text: string, relation: string | null, style: NumberStyle): Written | null {
  const parsed = read(text);
  if (parsed.status !== "parsed") return null;
  const { json } = parsed;
  if ((isWhole(json) && style.as !== "percent") || (typeof json === "string" && !isConstant(json))) return null;
  if (style.as === "percent" && !isConstant(json)) return stop("unsupported", "Only a number can be written as a percentage.");
  const decimals = /^-?\d+\.(\d+)$/.exec(text)?.[1]?.length;
  if (relation === "\\approx" && decimals !== undefined) {
    if (style.as === "fraction") return stop("unsupported", "This value was found numerically, so MathLab can’t give it as an exact fraction.");
    if ((style.figures === undefined ? style.places ?? 0 : placesFor(Number(text), style.figures)) > decimals) return stop("unsupported", `This value was found numerically to ${decimals} decimal places, so there are no more digits to show.`);
  }
  if (isConstant(json)) {
    if (headOf(json) === "Negate" && isWhole(argsOf(json)[0]!)) return null;
    const written = number(boxRaw(json), style);
    return { ...written, isRounded: written.isRounded || relation === "\\approx" };
  }
  let isRounded = relation === "\\approx";
  const next = within(json, style, (w) => (isRounded ||= w.isRounded));
  try {
    return { latex: writeLatex(next), isRounded };
  } catch (error) {
    if (error instanceof UnwritableError) return null;
    throw error;
  }
}

function rewriteLine(line: string, style: NumberStyle): string {
  let segments = segmentsOf(line);
  // √2 ≈ 1.414 holds the same value twice. The exact one is what the rest is worked out from.
  if (segments.length > 2 && segments.at(-1)!.relation === "\\approx") segments = segments.slice(0, -1);
  const isEquation = segments.some((s) => s.relation === "=" || s.relation === "\\approx");
  return segments.map(({ text, relation }, i) => {
    const written = isEquation && i === 0 ? null : rewritten(text, relation, style);
    const sign = written && relation === "=" && written.isRounded ? "\\approx" : relation === "\\approx" && written && !written.isRounded ? "=" : relation;
    const body = written?.latex ?? text;
    return `${sign === null ? "" : `${sign}${sign.startsWith("\\") && /^[a-zA-Z0-9]/.test(body) ? " " : ""}`}${body}`;
  }).join("");
}

/** Each line comes back as one of the parts, in the order they were given. */
export function present(lines: string[], style: NumberStyle): OperationValue {
  if (style.figures !== undefined && (!Number.isInteger(style.figures) || style.figures < 1 || style.figures > MOST_PLACES)) stop("unsupported", `MathLab shows from 1 to ${MOST_PLACES} significant figures.`);
  if (style.places !== null && (!Number.isInteger(style.places) || style.places < 0 || style.places > MOST_PLACES)) stop("unsupported", `MathLab shows from 0 to ${MOST_PLACES} decimal places.`);
  const parts = lines.map((line) => ({ latex: line.split(BETWEEN).map((piece, i) => (i % 2 || piece === "" ? piece : rewriteLine(piece, style))).join(""), label: null }));
  if (parts.every((part, i) => part.latex.replace(/\s/g, "") === lines[i]!.replace(/\s/g, ""))) stop("unsupported", style.as === "decimal" ? "Its numbers are already written like that." : "There’s no decimal here to write as a fraction.");
  const isRounded = parts.some((p) => p.latex.includes("\\approx"));
  return answer(parts.map((p) => p.latex).join(",\\quad "), computed("The same numbers, written another way."), { parts, exact: !isRounded });
}

