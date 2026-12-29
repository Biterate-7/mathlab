import { answer, describe, type Described } from "./answer";
import { box, ce, stop, type Expr } from "./engine";
import { computed, verified } from "./numeric";
import type { OperationValue, StatisticsMeasure } from "./operation-types";
import { jsonOf, readValue } from "./subject";

/** Summaries of a list of numbers, kept exact, and each checked against ordinary arithmetic. */

const MOST = 500;
const LABEL: Record<Exclude<StatisticsMeasure, "summary" | "correlation" | "regression">, string> = {
  mean: "\\bar{x}", median: "\\text{Median}", mode: "\\text{Mode}", range: "\\text{Range}", variance: "\\sigma^2", "standard-deviation": "\\sigma",
  quartiles: "Q_1", "interquartile-range": "\\text{IQR}", sum: "\\sum x", count: "n", maximum: "\\text{Maximum}", minimum: "\\text{Minimum}",
};

const refuse = () => stop("unsupported", "MathLab worked out an answer, but it failed a numerical check, so it isn’t shown.");
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * (1 + Math.abs(a) + Math.abs(b));
const relation = (d: Described) => (d.exact ? "=" : "\\approx ");

interface Data {
  exact: Expr[];
  plain: number[];
  /** Smallest first. */
  sorted: Expr[];
}
function dataOf(values: string[]): Data {
  if (values.length > MOST) stop("too-long", `MathLab works with up to ${MOST} numbers at a time.`);
  const exact = values.map(readValue);
  const plain = exact.map((e) => (e.unknowns.length > 0 ? NaN : e.N().re));
  if (!plain.every(Number.isFinite)) stop("undefined-symbol", "Every value in the list has to be a number.");
  return { exact, plain, sorted: [...exact].sort((a, b) => a.N().re - b.N().re) };
}

const add = (parts: Expr[]) => ce.function("Add", parts).evaluate();
const over = (a: Expr, b: Expr | number) => ce.function("Divide", [a, typeof b === "number" ? ce.number(b) : b]).evaluate();
const times = (a: Expr, b: Expr) => ce.function("Multiply", [a, b]).evaluate();
const minus = (a: Expr, b: Expr) => ce.function("Subtract", [a, b]).evaluate();
const meanOf = (values: Expr[]) => over(add(values), values.length);
const averageOf = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
const middleOf = (sorted: Expr[]): Expr => {
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half]! : over(add([sorted[half - 1]!, sorted[half]!]), 2);
};
/** The middles of the lower and upper halves, leaving out the middle value when there is one. */
const quartilesOf = (sorted: Expr[]): [Expr, Expr] => {
  const half = Math.floor(sorted.length / 2);
  return [middleOf(sorted.slice(0, half)), middleOf(sorted.slice(sorted.length - half))];
};
const spreadOf = (values: Expr[], other = values): Expr => {
  const [a, b] = [meanOf(values), meanOf(other)];
  return add(values.map((v, i) => times(minus(v, a), minus(other[i]!, b))));
};
const plainSpread = (values: number[], other = values) => {
  const [a, b] = [averageOf(values), averageOf(other)];
  return values.reduce((sum, v, i) => sum + (v - a) * (other[i]! - b), 0);
};
const modesOf = ({ sorted, plain }: Data): Expr[] => {
  const counts = new Map<number, number>();
  for (const v of plain) counts.set(v, (counts.get(v) ?? 0) + 1);
  const most = Math.max(...counts.values());
  if (most === 1 || counts.size === [...counts.values()].filter((n) => n === most).length && counts.size > 1) return [];
  return sorted.filter((v, i) => counts.get(v.N().re) === most && (i === 0 || sorted[i - 1]!.N().re !== v.N().re));
};

const QUARTILES = "The quartiles are the medians of the lower and upper halves, leaving out the middle value. Other methods can differ slightly.";
const SPREAD = "This treats the numbers as the whole population, dividing by $n$. As a sample, dividing by $n-1$, ";

function single(measure: Exclude<StatisticsMeasure, "summary" | "correlation" | "regression">, data: Data): OperationValue {
  const { exact, plain, sorted } = data;
  const n = exact.length;
  const one = (value: Expr, expected: number, how: string, notes: string[] = []): OperationValue => {
    if (!close(value.N().re, expected)) refuse();
    const d = describe(value);
    return answer(`${LABEL[measure]}${relation(d)}${d.latex}${beside(d)}`, verified(how), { operand: d.latex, exact: d.exact, decimal: d.decimal, notes });
  };
  switch (measure) {
    case "count": return one(ce.number(n), plain.length, "The numbers were counted.");
    case "sum": return one(add(exact), plain.reduce((s, v) => s + v, 0), "Adding them numerically gives the same total.");
    case "mean": return one(meanOf(exact), averageOf(plain), "Adding them numerically and dividing by how many there are gives the same value.");
    case "maximum": return one(sorted.at(-1)!, Math.max(...plain), "No number in the list is larger.");
    case "minimum": return one(sorted[0]!, Math.min(...plain), "No number in the list is smaller.");
    case "range": return one(minus(sorted.at(-1)!, sorted[0]!), Math.max(...plain) - Math.min(...plain), "It is the largest number less the smallest.");
    case "median": {
      const value = middleOf(sorted);
      const [below, above] = [plain.filter((v) => v < value.N().re - 1e-12).length, plain.filter((v) => v > value.N().re + 1e-12).length];
      if (below > n / 2 || above > n / 2) refuse();
      return one(value, value.N().re, "No more than half of the numbers lie on either side of it.", n % 2 ? [] : ["There are two middle numbers, so this is halfway between them."]);
    }
    case "mode": {
      const modes = modesOf(data);
      if (modes.length === 0) return answer("\\text{No mode}", verified("Every number appears equally often."), { notes: ["Every number appears equally often."] });
      const parts = modes.map((m) => ({ latex: describe(m).latex, label: null }));
      return answer(`\\text{Mode}=${parts.map((p) => p.latex).join(",\\ ")}`, verified("The number of times each appears was counted."), { parts, operand: parts.length === 1 ? parts[0]!.latex : null });
    }
    case "variance": case "standard-deviation": {
      const isRoot = measure === "standard-deviation";
      const root = (e: Expr) => (isRoot ? ce.function("Sqrt", [e]).simplify() : e);
      const whole = plainSpread(plain) / n;
      const sample = n > 1 ? describe(root(over(spreadOf(exact), n - 1))) : null;
      const [symbol, plainly] = isRoot ? ["s", Math.sqrt(whole)] : ["s^2", whole];
      return one(root(over(spreadOf(exact), n)), plainly, "Working from the numbers directly gives the same value.", sample ? [`${SPREAD}$${symbol}${relation(sample)}${sample.latex}${beside(sample)}$.`] : []);
    }
    case "quartiles": case "interquartile-range": {
      if (n < 4) stop("unsupported", "Quartiles need at least four numbers.");
      const [low, high] = quartilesOf(sorted);
      if (measure === "interquartile-range") return one(minus(high, low), high.N().re - low.N().re, "It is the upper quartile less the lower one.", [QUARTILES]);
      const parts = [["Q_1", low], ["Q_2", middleOf(sorted)], ["Q_3", high]].map(([name, value]) => ({ latex: `${name as string}=${describe(value as Expr).latex}`, label: null }));
      return answer(parts.map((p) => p.latex).join(",\\quad "), computed("Read off from the numbers in order."), { parts, notes: [QUARTILES] });
    }
  }
}

/** A decimal beside an exact value is only there to give a feel for it. */
/**
 * A closed form with its decimal after it. 11/2 is 5.5 exactly, where 1/3 is
 * only about 0.3333.
 */
const beside = ({ latex, exact, decimal }: Described): string => {
  if (!decimal) return "";
  const written = short(decimal);
  const fraction = /^(-?)\\frac\{(\d+)\}\{(\d+)\}$/.exec(latex);
  const places = /\.(\d+)$/.exec(written)?.[1]?.length ?? 0;
  const [top, bottom] = [Number(fraction?.[2]), Number(fraction?.[3])];
  // Compared as whole numbers, so that nothing is lost to rounding.
  const isWhole = exact && fraction !== null && Number.isSafeInteger(top * 10 ** places) && top * 10 ** places === Math.round(Math.abs(Number(written)) * 10 ** places) * bottom;
  return `${isWhole ? "=" : "\\approx "}${written}`;
};
const short = (decimal: string): string => {
  const value = Number(decimal.replace(/\\,/g, ""));
  return Number.isFinite(value) ? String(Number(value.toPrecision(5))) : decimal;
};

function summary(data: Data): OperationValue {
  const { sorted, exact } = data;
  const n = exact.length;
  const [low, high] = n >= 4 ? quartilesOf(sorted) : [null, null];
  const modes = modesOf(data);
  const show = (e: Expr) => { const d = describe(e); return `${d.latex}${beside(d)}`; };
  const mean = meanOf(exact);
  if (!close(mean.N().re, averageOf(data.plain))) refuse();
  const rows: [string, string][] = [
    ["\\text{Count}", String(n)], ["\\text{Mean}", show(mean)], ["\\text{Median}", show(middleOf(sorted))], ["\\text{Mode}", modes.length ? modes.map((m) => describe(m).latex).join(",\\ ") : "\\text{none}"],
    ["\\text{Range}", show(minus(sorted.at(-1)!, sorted[0]!))], ["\\text{Standard deviation }\\sigma", show(ce.function("Sqrt", [over(spreadOf(exact), n)]).simplify())],
    ...(low && high ? ([["\\text{Lower quartile}", show(low)], ["\\text{Upper quartile}", show(high)]] as [string, string][]) : []),
  ];
  return answer(`\\bar{x}=${show(mean)}`, computed("Each value was worked out directly from the numbers."), { table: { columns: ["\\text{Measure}", "\\text{Value}"], rows }, notes: low ? [QUARTILES] : [] });
}

/** How two lists go together: Pearson’s correlation, or the line that fits them best. */
function paired(measure: "correlation" | "regression", first: Data, second: Data): OperationValue {
  if (first.exact.length !== second.exact.length) stop("incomplete", `The two lists need the same number of values. There are ${first.exact.length} and ${second.exact.length}.`);
  if (first.exact.length < 3) stop("incomplete", "This needs at least three pairs of values.");
  const [xy, xx, yy] = [spreadOf(first.exact, second.exact), spreadOf(first.exact), spreadOf(second.exact)];
  if (xx.isSame(0)) stop("undefined-value", "Every value in the first list is the same, so there is no line or correlation to find.");
  if (measure === "correlation") {
    if (yy.isSame(0)) stop("undefined-value", "Every value in the second list is the same, so there is no correlation to find.");
    const value = over(xy, ce.function("Sqrt", [times(xx, yy)]).evaluate()).simplify();
    const expected = plainSpread(first.plain, second.plain) / Math.sqrt(plainSpread(first.plain) * plainSpread(second.plain));
    if (!close(value.N().re, expected)) refuse();
    const d = describe(value);
    const size = Math.abs(expected);
    const strength = size > 0.999999 ? "perfect" : size >= 0.7 ? "strong" : size >= 0.4 ? "moderate" : size >= 0.1 ? "weak" : null;
    return answer(`r${relation(d)}${d.latex}${beside(d)}`, verified("Working from the numbers directly gives the same value."), {
      operand: d.latex, exact: d.exact, decimal: d.decimal, notes: [strength ? `This is a ${strength} ${expected > 0 ? "positive" : "negative"} correlation.` : "There is almost no linear correlation."],
    });
  }
  const slope = over(xy, xx);
  const start = minus(meanOf(second.exact), times(slope, meanOf(first.exact)));
  const [m, c] = [slope.N().re, start.N().re];
  // The best line leaves gaps that add up to nothing, and so do they times x.
  const gaps = second.plain.map((y, i) => y - (m * first.plain[i]! + c));
  const scale = 1 + Math.max(...second.plain.map(Math.abs)) * Math.max(1, ...first.plain.map(Math.abs)) * gaps.length;
  if (Math.abs(gaps.reduce((s, g) => s + g, 0)) > 1e-8 * scale || Math.abs(gaps.reduce((s, g, i) => s + g * first.plain[i]!, 0)) > 1e-8 * scale) refuse();
  const line = box(["Add", ["Multiply", jsonOf(slope), "x"], jsonOf(start)]).evaluate();
  const [d, e] = [describe(slope), describe(start)];
  const text = `${d.latex === "1" ? "" : d.latex === "-1" ? "-" : d.latex}x${start.isSame(0) ? "" : e.latex.startsWith("-") ? e.latex : `+${e.latex}`}`;
  return answer(`y=${slope.isSame(0) ? e.latex : text}`, verified("The gaps between the line and the points balance, which only the best line manages."), {
    operand: `y=${slope.isSame(0) ? e.latex : text}`, exact: d.exact && e.exact && line.isValid, notes: ["This is the least squares line of $y$ on $x$."],
  });
}

export function measureData(measure: StatisticsMeasure, data: string[][]): OperationValue {
  const lists = data.filter((list) => list.length > 0).map(dataOf);
  const [first, second] = lists;
  if (!first) return stop("incomplete", "There are no numbers to work with. Write them out, such as “the mean of 2, 4, 6 and 8”.");
  if (measure === "correlation" || measure === "regression") return second ? paired(measure, first, second) : stop("incomplete", "This needs two lists of the same length, such as “the correlation between 1, 2, 3 and 2, 4, 5”.");
  return measure === "summary" ? summary(first) : single(measure, first);
}
