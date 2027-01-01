import { numberLatex } from "../language/latex";
import type { Complex, Matrix, Pt, Scalar, Shape, Type, Value } from "./values";

/** A number to some significant figures, without trailing zeros. */
export function rounded(v: number, figures: number): number {
  if (!Number.isFinite(v) || v === 0) return v === 0 ? 0 : v;
  return Number(v.toPrecision(figures));
}
/** A point that can be read back in. */
export const pointLatex = (p: Pt): string => `\\left(${p.map(numberLatex).join(",")}\\right)`;
/** For reading: very large and very small numbers as a power of ten, and others in full. */
export function shownNumber(v: number, figures: number): string {
  if (Number.isNaN(v)) return "\\text{undefined}";
  if (!Number.isFinite(v)) return numberLatex(v);
  const r = rounded(v, figures);
  const size = Math.abs(r);
  if (size !== 0 && (size >= 10 ** Math.max(figures, 7) || size < 1e-5)) {
    const [lead, power] = r.toExponential().split("e") as [string, string];
    return lead === "1" ? `10^{${Number(power)}}` : `${lead}\\times 10^{${Number(power)}}`;
  }
  return String(r);
}
/** The same in ordinary characters, for places that aren't typeset. */
export function plainNumber(v: number, figures: number): string {
  if (Number.isNaN(v)) return "undefined";
  if (!Number.isFinite(v)) return v > 0 ? "∞" : "−∞";
  const r = rounded(v, figures);
  const size = Math.abs(r);
  if (size !== 0 && (size >= 10 ** Math.max(figures, 7) || size < 1e-5)) {
    const [lead, power] = r.toExponential().split("e") as [string, string];
    return `${lead} × 10${[...String(Number(power))].map((c) => SUPERSCRIPTS[c] ?? c).join("")}`.replace(/^-/, "−");
  }
  return String(r).replace("-", "−");
}
/** Short enough for a small field, with multiples of π written as such. */
export function typedNumber(v: number): string {
  if (!Number.isFinite(v)) return Number.isNaN(v) ? "" : v > 0 ? "∞" : "−∞";
  for (let q = 1; q <= 12; q += 1) {
    const p = (v / Math.PI) * q;
    if (Math.abs(p) > 0.5 && Math.abs(p - Math.round(p)) < 1e-9) return `${Math.round(p) === 1 ? "" : Math.round(p) === -1 ? "−" : Math.round(p)}π${q === 1 ? "" : `/${q}`}`.replace("-", "−");
  }
  return String(rounded(v, 5)).replace("-", "−");
}
const SUPERSCRIPTS: Record<string, string> = { "-": "⁻", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };

const LONGEST = 24;
type Write = (v: number) => string;

/** Writes any value. Exactly, so that it can be read back in, or rounded and cut short for reading. */
export function valueLatex(value: Value, type: Type, figures: number | null = null): string {
  const write: Write = figures === null ? numberLatex : (v) => shownNumber(v, figures);
  if (!type.list) return one(value as Scalar, type.kind, write);
  const items = value as readonly Scalar[];
  const isCut = figures !== null && items.length > LONGEST;
  return `\\left[${items.slice(0, isCut ? LONGEST : undefined).map((item) => one(item, type.kind, write)).join(",")}${isCut ? ",\\ldots " : ""}\\right]`;
}
function one(value: Scalar, kind: Type["kind"], write: Write): string {
  switch (kind) {
    case "num": return write(value as number);
    case "bool": return value ? "\\text{true}" : "\\text{false}";
    case "complex": return complexLatex(value as Complex, write);
    case "point": case "point3": return `\\left(${(value as Pt).map(write).join(",")}\\right)`;
    case "matrix": return `\\begin{pmatrix}${(value as Matrix).map((row) => row.map(write).join(" & ")).join("\\\\")}\\end{pmatrix}`;
    case "shape": return shapeLatex(value as Shape, write);
    case "action": return "";
  }
}
function complexLatex({ re, im }: Complex, write: Write): string {
  const [a, b] = [write(re), write(Math.abs(im))];
  if (b === "0") return a;
  const imaginary = b === "1" ? "i" : `${b}i`;
  if (a === "0") return im < 0 ? `-${imaginary}` : imaginary;
  return `${a}${im < 0 ? "-" : "+"}${imaginary}`;
}
function shapeLatex(shape: Shape, write: Write): string {
  const at = (p: Pt) => `\\left(${p.map(write).join(",")}\\right)`;
  switch (shape.s) {
    case "circle": case "sphere": return `\\operatorname{${shape.s}}\\left(${at(shape.c)},${write(shape.r)}\\right)`;
    case "polygon": return `\\operatorname{polygon}\\left(${shape.pts.slice(0, 12).map(at).join(",")}\\right)`;
    case "arc": {
      const place = (turn: number): Pt => [shape.c[0]! + shape.r * Math.cos(turn), shape.c[1]! + shape.r * Math.sin(turn)];
      return `\\operatorname{arc}\\left(${[place(shape.from), place(shape.from + shape.by / 2), place(shape.from + shape.by)].map(at).join(",")}\\right)`;
    }
    default: return `\\operatorname{${shape.s}}\\left(${at(shape.a)},${at(shape.b)}\\right)`;
  }
}

/** A decimal recognised as a fraction, a multiple of π or a root, or null. Only when it agrees to about fourteen figures. */
export function exactly(v: number): string | null {
  if (!Number.isFinite(v) || Number.isInteger(v) || Math.abs(v) > 1e6 || Math.abs(v) < 1e-6) return null;
  const sign = v < 0 ? "-" : "";
  const size = Math.abs(v);
  const plain = fraction(size, 1000);
  if (plain) return `${sign}\\frac{${plain[0]}}{${plain[1]}}`;
  const over = (p: number, q: number, symbol: string) => `${sign}${q === 1 ? "" : "\\frac{"}${p === 1 ? "" : p}${symbol}${q === 1 ? "" : `}{${q}}`}`;
  const turn = fraction(size / Math.PI, 60, true);
  if (turn) return over(...turn, "\\pi ");
  const square = fraction(size * size, 400, true);
  if (square) {
    const [p, q] = square;
    // √(p/q) = √(pq)/q, with square factors taken out.
    let [out, inside] = [1, p * q];
    for (let k = 2; k * k <= inside; k += 1) while (inside % (k * k) === 0) [out, inside] = [out * k, inside / (k * k)];
    const shared = divisor(out, q);
    if (inside > 1 && inside < 10_000) return over(out / shared, q / shared, `\\sqrt{${inside}}`);
  }
  return null;
}
const divisor = (a: number, b: number): number => (b === 0 ? a : divisor(b, a % b));
/** By continued fractions. */
function fraction(v: number, most: number, allowsWhole = false): [number, number] | null {
  let [p0, q0, p1, q1] = [1, 0, Math.floor(v), 1];
  let rest = v - Math.floor(v);
  for (let k = 0; k < 24; k += 1) {
    if (p1 > 0 && Math.abs(v - p1 / q1) <= 4e-14 * Math.max(1, v) + 4e-16) return q1 === 1 && !allowsWhole ? null : [p1, q1];
    if (rest < 1e-12) return null;
    const next = Math.floor(1 / rest);
    rest = 1 / rest - next;
    [p0, q0, p1, q1] = [p1, q1, next * p1 + p0, next * q1 + q0];
    if (q1 > most) return null;
  }
  return null;
}
