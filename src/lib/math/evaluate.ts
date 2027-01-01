import type { AngleUnit } from "@/lib/notebook/model";
import { asJson, box, ce, isClosedForm, isInexact, limited, read, signed } from "./engine";
import { RELATIONS, argsOf, asEquation, hasHead, headOf, someNode } from "./mathjson";
import { definedParameter } from "./plot";
import { issue, type CalculationResult, type MathJson, type ParseResult } from "./types";

/** Evaluating calculations and parsing for graphs. Symbolic work is in `operations.ts`. */
const SIGNIFICANT_DIGITS = 12;
const LONGEST_INTEGER = 45;
const LONGEST_EXACT_FORM = 140;

const CALCULUS: ReadonlySet<string> = new Set(["D", "Derivative", "Integrate", "Limit"]);

/** Parses for graphing. Calculus is worked out here so the plot gets plain functions. */
export const parseExpression = ({ latex }: { latex: string }): ParseResult => limited(() => parseForGraph(latex));

function parseForGraph(latex: string): ParseResult {
  const written = read(latex);
  const parsed: ParseResult = written.status === "parsed" ? { status: "parsed", json: asEquation(written.json) } : written;
  if (parsed.status !== "parsed" || !hasHead(parsed.json, CALCULUS)) return parsed;
  // A calculation in degrees may have run last.
  ce.angularUnit = "rad";
  const resolve = (json: MathJson): MathJson =>
    CALCULUS.has(headOf(json) ?? "")
      ? asJson(box(json).evaluate().json)
      : Array.isArray(json)
        ? json.map((part, i) => (i === 0 && typeof part === "string" ? part : resolve(part)))
        : json;
  // In f'(x) = 2x the left side is a name, not something to work out.
  const [left, right] = argsOf(parsed.json);
  if (headOf(parsed.json) === "Equal" && right !== undefined && definedParameter(left!)) {
    const body = resolve(right);
    if (!hasHead(body, CALCULUS)) return { status: "parsed", json: ["Equal", left!, body] };
  }
  const json = resolve(parsed.json);
  if (hasHead(json, CALCULUS)) {
    return issue("unsupported", "MathLab couldn’t find a formula for this derivative, integral or limit.");
  }
  return { status: "parsed", json };
}

interface EvaluateInput {
  latex: string;
  angleUnit: AngleUnit;
}

export const evaluateExpression = (input: EvaluateInput): CalculationResult => limited(() => evaluate(input));

function evaluate(input: EvaluateInput): CalculationResult {
  // "2+2=" is a natural way to ask for a value.
  const latex = signed(input.latex.replace(/=\s*$/, ""), true);
  const parsed = read(latex);
  if (parsed.status !== "parsed") return parsed;
  ce.angularUnit = input.angleUnit === "degrees" ? "deg" : "rad";

  const problem = checkInput(parsed.json);
  if (problem) return problem;

  const expression = ce.parse(latex);
  const [unknown] = expression.unknowns;
  if (unknown !== undefined) {
    if (RELATIONS.has(headOf(parsed.json) ?? "")) {
      return issue("unsupported", "This is an equation, not a value. Calculations can’t solve equations yet, but you can graph it.");
    }
    return issue("undefined-symbol", `${unknown} has no value, so there’s no single answer.`);
  }
  if (!expression.isValid) {
    return issue("unsupported", "These values can’t be combined this way.");
  }

  const value = expression.evaluate();
  return present(asJson(value.json), latex, parsed.json);
}

function checkInput(json: MathJson): CalculationResult | null {
  const head = headOf(json);
  if (someNode(json, (n) => headOf(n) === "Tuple" && argsOf(n).length === 0)) {
    return issue("syntax", "This can’t be read as a mathematical expression.");
  }
  if (head === "Sequence" || head === "Tuple" || (head === "Delimiter" && String(argsOf(json)[1] ?? "").includes(","))) {
    return issue("syntax", "Commas separate items here. Write large numbers without them, such as 1000.");
  }
  if (typeof json === "string" && json.startsWith("'")) {
    return issue("syntax", "This is text, not a calculation.");
  }
  return null;
}

function present(json: MathJson, latex: string, input: MathJson): CalculationResult {
  const value = (exact: string | null, decimal: Decimal | null, note: string | null = null): CalculationResult => ({
    status: "value",
    value: { exact, decimal, note: note ?? divisionNote(latex, input) },
  });

  if (json === "True") return value("\\text{True}", null);
  if (json === "False") return value("\\text{False}", null);
  if (json === "PositiveInfinity") return value("\\infty", null, "This grows without bound.");
  if (json === "NegativeInfinity") return value("-\\infty", null, "This decreases without bound.");
  if (json === "ComplexInfinity") return issue("undefined-value", "Undefined: this divides by zero.");
  if (json === "Indeterminate" || json === "NaN" || json === "Undefined") {
    return issue("undefined-value", "Undefined: this is an indeterminate form, such as 0 ÷ 0.");
  }

  const matrix = matrixLatex(json);
  if (matrix) return value(matrix, null);

  const numeric = box(json).N();
  const decimal = formatNumber(numeric);
  if (!decimal) {
    const numericJson = asJson(numeric.json);
    if (numericJson === "NaN" || numericJson === "ComplexInfinity") {
      return issue("undefined-value", "This has no defined value.");
    }
    return issue("unsupported", "MathLab can’t evaluate this reliably, so it won’t guess.");
  }

  const integer = integerDigits(json);
  if (integer !== null) {
    const digits = integer.replace("-", "").length;
    if (digits <= LONGEST_INTEGER) return value(groupDigits(integer), null);
    return value(null, { latex: decimal.latex, relation: "≈" }, `The exact value has ${digits} digits.`);
  }
  if (isInexact(json)) return value(null, decimal);
  if (!isClosedForm(json)) {
    const estimated = hasHead(json, new Set([...CALCULUS, "Sum", "Product", "NIntegrate"]));
    return value(
      null,
      { latex: decimal.latex, relation: "≈" },
      estimated ? "Estimated numerically. No exact form was found." : null,
    );
  }
  const exact = box(json).latex;
  if (exact.length > LONGEST_EXACT_FORM) return value(null, { ...decimal, relation: "≈" });
  return value(exact, decimal.latex === exact ? null : decimal);
}

/** An integer's digits, or null if the value is not an integer literal. */
function integerDigits(json: MathJson): string | null {
  if (typeof json === "number") return Number.isInteger(json) ? BigInt(json).toString() : null;
  if (typeof json === "object" && !Array.isArray(json) && typeof json.num === "string") {
    return /^-?\d+$/.test(json.num) ? json.num : null;
  }
  return null;
}

// ------------------------------------------------------------- formatting

type Decimal = { latex: string; relation: "=" | "≈" };

const groupDigits = (digits: string) =>
  digits.replace(/^(-?)(\d+)$/, (_, sign: string, body: string) =>
    body.length > 4 ? sign + body.replace(/\B(?=(\d{3})+$)/g, "\\,") : sign + body,
  );

/** Rounds a decimal string of any size, keeping track of whether digits were lost. */
export function formatDecimal(text: string, limit = SIGNIFICANT_DIGITS): Decimal | null {
  const match = /^(-?)(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(text);
  if (!match) return null;
  const [, sign = "", whole = "", fraction = "", exponentText = "0"] = match;
  const all = (whole + fraction).replace(/^0+/, "");
  if (all === "") return { latex: "0", relation: "=" };
  // Value is 0.DIGITS × 10^point
  let point = whole.length + Number(exponentText) - ((whole + fraction).length - all.length);
  const significant = all.replace(/0+$/, "");
  let digits = significant;
  if (significant.length > limit) {
    digits = String(BigInt(significant.slice(0, limit + 1)) + 5n).slice(0, -1);
    if (digits.length > limit) point += 1;
    digits = digits.replace(/0+$/, "");
  }
  const relation = significant.length > limit ? "≈" : "=";
  const prefix = sign ? "-" : "";
  if (point > 15 || point < -5) {
    const mantissa = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    return { latex: `${prefix}${mantissa}\\times10^{${point - 1}}`, relation };
  }
  if (point <= 0) return { latex: `${prefix}0.${"0".repeat(-point)}${digits}`, relation };
  const padded = digits.padEnd(point, "0");
  const integerPart = groupDigits(padded.slice(0, point));
  const rest = padded.slice(point);
  return { latex: `${prefix}${integerPart}${rest ? `.${rest}` : ""}`, relation };
}

const numberText = (json: MathJson): string | null => {
  if (typeof json === "number") return Number.isFinite(json) ? String(json) : null;
  if (typeof json === "object" && !Array.isArray(json) && typeof json.num === "string") {
    // Estimates carry an uncertainty, such as "0.333±0.001".
    return json.num.replace(/±.*$/, "").replace(/\(\d+\)/, "");
  }
  return null;
};

export function formatNumber(numeric: { json: unknown; re: number; im: number }): Decimal | null {
  const json = asJson(numeric.json);
  if (headOf(json) === "Complex") {
    const [re, im] = argsOf(json).map((part) => formatDecimal(numberText(part) ?? ""));
    if (!re || !im) return null;
    const relation = re.relation === "≈" || im.relation === "≈" ? "≈" : "=";
    const magnitude = im.latex.replace(/^-/, "");
    const imaginary = `${magnitude === "1" ? "" : magnitude}i`;
    const negative = im.latex.startsWith("-");
    if (re.latex === "0") return { latex: `${negative ? "-" : ""}${imaginary}`, relation };
    return { latex: `${re.latex}${negative ? "-" : "+"}${imaginary}`, relation };
  }
  const text = numberText(json);
  if (text !== null) return formatDecimal(text);
  // An estimate can come back wrapped with its uncertainty.
  return Number.isFinite(numeric.re) && numeric.im === 0 ? formatDecimal(String(numeric.re)) : null;
}

function matrixLatex(json: MathJson): string | null {
  const unwrapped = headOf(json) === "Matrix" ? (argsOf(json)[0] ?? json) : json;
  if (headOf(unwrapped) !== "List") return null;
  const rows = argsOf(unwrapped).map((row) => (headOf(row) === "List" ? argsOf(row) : [row]));
  const cells = rows.map((row) =>
    row.map((cell) => {
      if (isInexact(cell)) return formatNumber(box(cell).N())?.latex ?? null;
      return isClosedForm(cell) ? box(cell).latex : null;
    }),
  );
  if (cells.some((row) => row.includes(null))) return null;
  return `\\begin{pmatrix}${cells.map((row) => row.join(" & ")).join(" \\\\ ")}\\end{pmatrix}`;
}

/**
 * "6 ÷ 2(1 + 2)" has two accepted readings. When a typed division is followed
 * by an implied product, say which reading was used.
 */
function divisionNote(latex: string, input: MathJson): string | null {
  if (!/\\div|\//.test(latex)) return null;
  const ambiguous = someNode(input, (node) => {
    const denominator = headOf(node) === "Divide" ? argsOf(node)[1] : undefined;
    return denominator !== undefined && headOf(denominator) === "InvisibleOperator";
  });
  return ambiguous ? "Everything multiplied after the ÷ was read as part of the divisor. Add brackets to change that." : null;
}
