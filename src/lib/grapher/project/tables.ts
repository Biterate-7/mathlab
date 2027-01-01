import * as S from "../analysis/summary";
import { nameLatex } from "../language/latex";
import type { Session } from "../runtime/session";
import { columnValues } from "../runtime/layers";
import { columnName, isTyped } from "./lines";
import type { Column, TableItem } from "./model";

/** Editing a table, always giving back a new one. */
export const rowsOf = (table: TableItem): number => Math.max(0, ...table.columns.map((c) => c.cells.length));

export function withCell(table: TableItem, column: number, row: number, text: string): Partial<TableItem> {
  return withBlock(table, column, row, [[text]]);
}
/** Fills cells from a place onwards. Columns that are worked out are passed over. */
export function withBlock(table: TableItem, column: number, row: number, block: readonly (readonly string[])[]): Partial<TableItem> {
  return {
    columns: table.columns.map((c, i) => {
      if (i < column || i - column >= Math.max(...block.map((r) => r.length)) || !isTyped(c)) return c;
      const cells = [...c.cells];
      while (cells.length < row + block.length) cells.push("");
      block.forEach((r, k) => {
        const text = r[i - column];
        if (text !== undefined) cells[row + k] = text;
      });
      return { ...c, cells };
    }),
  };
}
export const withoutRow = (table: TableItem, row: number): Partial<TableItem> => ({ columns: table.columns.map((c) => ({ ...c, cells: c.cells.filter((_, i) => i !== row) })) });
export const withRowAt = (table: TableItem, row: number): Partial<TableItem> => ({ columns: table.columns.map((c) => ({ ...c, cells: [...c.cells.slice(0, row), ...Array<string>(Math.max(0, row - c.cells.length)).fill(""), "", ...c.cells.slice(row)] })) });

/** Rows put in order of one column. Empty ones go last. */
export function sortedBy(table: TableItem, values: readonly number[], isDown: boolean): Partial<TableItem> {
  const count = rowsOf(table);
  const key = (i: number) => (Number.isFinite(values[i]) ? (isDown ? -values[i]! : values[i]!) : Infinity);
  const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => (key(a) === key(b) ? a - b : key(a) - key(b)));
  return { columns: table.columns.map((c) => ({ ...c, cells: order.map((i) => c.cells[i] ?? "") })) };
}

export interface Summary {
  id: string;
  header: string;
  rows: { label: string; value: number | string }[];
}
/** Everything usually asked about a column of numbers. */
export function summaryOf(values: readonly number[]): Summary["rows"] {
  const v = values.filter(Number.isFinite);
  if (v.length === 0) return [];
  const modes = S.modes(v);
  return [
    { label: "Count", value: v.length }, { label: "Mean", value: S.mean(v) }, { label: "Median", value: S.median(v) },
    { label: "Mode", value: modes.length === 0 || modes.length === v.length ? "none" : modes.length > 3 ? `${modes.length} values` : modes.map((m) => String(Number(m.toPrecision(6)))).join(", ") },
    { label: "Smallest", value: S.smallest(v) }, { label: "Lower quartile", value: S.quartile(v, 1) }, { label: "Upper quartile", value: S.quartile(v, 3) }, { label: "Largest", value: S.largest(v) },
    { label: "Range", value: S.range(v) }, { label: "IQR", value: S.quartile(v, 3) - S.quartile(v, 1) },
    { label: "Variance s²", value: S.variance(v) }, { label: "Std deviation s", value: Math.sqrt(S.variance(v)) }, { label: "Std deviation σ", value: Math.sqrt(S.variancePopulation(v)) },
  ];
}
/** r between the first column and another, over the rows that have both. */
export function correlationOf(xs: readonly number[], ys: readonly number[]): number {
  const rows = xs.flatMap((x, i) => (Number.isFinite(x) && Number.isFinite(ys[i]) ? [i] : []));
  return S.correlation(rows.map((i) => xs[i]!), rows.map((i) => ys[i]!));
}

// ------------------------------------------------------------ best fit

export const MODELS = [
  { id: "linear", label: "Linear", shape: "y=mx+b", letters: ["m", "b"], write: ([m, b]: string[], x: string) => `${m}${x}+${b}` },
  { id: "quadratic", label: "Quadratic", shape: "y=ax^2+bx+c", letters: ["a", "b", "c"], write: ([a, b, c]: string[], x: string) => `${a}${x}^{2}+${b}${x}+${c}` },
  { id: "cubic", label: "Cubic", shape: "y=ax^3+bx^2+cx+d", letters: ["a", "b", "c", "d"], write: ([a, b, c, d]: string[], x: string) => `${a}${x}^{3}+${b}${x}^{2}+${c}${x}+${d}` },
  { id: "quartic", label: "Quartic", shape: "y=ax^4+\\ldots ", letters: ["a", "b", "c", "d", "g"], write: ([a, b, c, d, g]: string[], x: string) => `${a}${x}^{4}+${b}${x}^{3}+${c}${x}^{2}+${d}${x}+${g}` },
  { id: "exponential", label: "Exponential", shape: "y=ab^x", letters: ["a", "b"], write: ([a, b]: string[], x: string) => `${a}\\cdot ${b}^{${x}}` },
  { id: "logarithmic", label: "Logarithmic", shape: "y=a+b\\ln x", letters: ["a", "b"], write: ([a, b]: string[], x: string) => `${a}+${b}\\ln\\left(${x}\\right)` },
  { id: "power", label: "Power", shape: "y=ax^b", letters: ["a", "b"], write: ([a, b]: string[], x: string) => `${a}${x}^{${b}}` },
  { id: "sinusoidal", label: "Sinusoidal", shape: "y=a\\sin(bx+c)+d", letters: ["a", "b", "c", "d"], write: ([a, b, c, d]: string[], x: string) => `${a}\\sin\\left(${b}${x}+${c}\\right)+${d}` },
  { id: "logistic", label: "Logistic", shape: "y=\\frac{c}{1+ae^{-bx}}", letters: ["a", "b", "c"], write: ([a, b, c]: string[], x: string) => `\\frac{${c}}{1+${a}e^{-${b}${x}}}` },
] as const;
export type ModelId = (typeof MODELS)[number]["id"] | "polynomial" | "custom";

/** A line of best fit between two columns, with letters that nothing else uses. */
export function fitLatex(session: Session, model: ModelId, x: Column, y: Column, degree = 5): string {
  const [left, right] = [y.header, x.header].map((header) => (columnName(header) ? nameLatex(columnName(header)!).trim() : `\\left(${header}\\right)`)) as [string, string];
  if (model === "custom") return `${left}\\sim `;
  const taken: string[] = [];
  const letter = (from: string): string => {
    const candidates = [from, ...Array.from({ length: 50 }, (_, k) => `${from}_${k + 1}`)].filter((n) => !taken.includes(n));
    const n = session.engine.freeName(candidates);
    taken.push(n);
    return nameLatex(n).trim();
  };
  if (model === "polynomial") {
    const names = Array.from({ length: degree + 1 }, (_, k) => letter(`a_${k}`));
    return `${left}\\sim ${names.map((n, k) => (k === 0 ? n : `${n}${right}${k === 1 ? "" : `^{${k}}`}`)).reverse().join("+")}`;
  }
  const found = MODELS.find((m) => m.id === model)!;
  return `${left}\\sim ${(found.write as (names: string[], x: string) => string)(found.letters.map(letter), right)}`;
}

// ------------------------------------------------------------- as text

/** A number, or words with nothing in them that means something to a spreadsheet. */
const PLAIN = /^(-?\d+(\.\d+)?(e[+-]?\d+)?|[\p{L}\p{N}_. ]*)$/iu;
/**
 * One cell. A spreadsheet would carry out text that starts like a formula, and a
 * graph's tables may be someone else's. Many of them split cells at semicolons
 * or tabs and not at commas, and then pay no attention to quotes in the middle of
 * a line, so what comes after one of those counts as a start too.
 */
function quoted(text: string): string {
  if (PLAIN.test(text)) return text;
  const safe = text.replace(/(^|[;|\t\r\n])([\s"]*)(?=[=+\-@＝＋－＠])/g, "$1$2'");
  return `"${safe.replaceAll('"', '""')}"`;
}
/** Comma-separated values, for spreadsheets. Columns that are worked out come out as numbers. */
export function tableCsv(session: Session, table: TableItem): string {
  const columns = table.columns.map((c) => {
    const values = columnValues(session, c.id);
    return { header: c.header.replace(/[{}\\]/g, "") || "column", cells: isTyped(c) ? c.cells.map((cell, i) => (cell.trim() === "" ? "" : Number.isFinite(values?.[i]) ? String(values![i]) : cell)) : (values ?? []).map((v) => (Number.isFinite(v) ? String(v) : "")) };
  });
  const height = Math.max(0, ...columns.map((c) => c.cells.length));
  const lines = Array.from({ length: height }, (_, row) => columns.map((c) => quoted(c.cells[row] ?? "")).join(","));
  while (lines.length > 0 && /^,*$/.test(lines.at(-1)!)) lines.pop();
  return [columns.map((c) => quoted(c.header)).join(","), ...lines].join("\r\n");
}
