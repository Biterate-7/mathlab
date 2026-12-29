import { answer, describe } from "./answer";
import { box, ce, isInexact, stop, toLatex, type Expr } from "./engine";
import { argsOf, headOf } from "./mathjson";
import { computed, verified } from "./numeric";
import type { Check, MatrixOperation, OperationValue } from "./operation-types";
import { jsonOf, readValue } from "./subject";
import type { MathJson } from "./types";

type Grid = Expr[][];

function gridOf(json: MathJson): Grid | null {
  const list = headOf(json) === "Matrix" ? argsOf(json)[0]! : json;
  if (headOf(list) !== "List") return null;
  const rows = argsOf(list).map((row) => (headOf(row) === "List" ? argsOf(row) : [row]).map(box));
  return rows.length > 0 && rows.every((r) => r.length === rows[0]!.length) ? rows : null;
}

const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;
const numbers = (grid: Grid): number[][] => grid.map((row) => row.map((cell) => (cell.unknowns.length > 0 ? NaN : cell.N().re)));
const write = (grid: Grid): string =>
  `\\begin{pmatrix}${grid.map((row) => row.map((cell) => (cell.unknowns.length > 0 ? toLatex(cell.simplify()) : describe(cell).latex)).join(" & ")).join(" \\\\ ")}\\end{pmatrix}`;
const multiply = (a: number[][], b: number[][]) => a.map((row) => b[0]!.map((_, j) => row.reduce((sum, v, k) => sum + v * b[k]![j]!, 0)));
const close = (a: number[][], b: number[][]) => a.every((row, i) => row.every((v, j) => Math.abs(v - b[i]![j]!) < 1e-7 * (1 + Math.abs(v))));

function determinant(matrix: number[][]): number {
  if (matrix.length === 1) return matrix[0]![0]!;
  return matrix[0]!.reduce((sum, v, j) => sum + (j % 2 ? -1 : 1) * v * determinant(matrix.slice(1).map((row) => row.filter((_, c) => c !== j))), 0);
}

export function operateOnMatrices(operation: MatrixOperation, latex: string[]): OperationValue {
  const pairwise = operation === "multiply" || operation === "add";
  if (latex.length !== (pairwise ? 2 : 1)) stop("incomplete", pairwise ? "This needs two matrices." : "This needs one matrix.");
  const grids = latex.map((text) => gridOf(jsonOf(readValue(text))) ?? stop("unsupported", "This isn’t a matrix."));
  if (grids.some((g) => g.length > 6 || g[0]!.length > 6)) stop("unsupported", "MathLab works with matrices up to 6 × 6.");
  const [a, b] = grids as [Grid, Grid];
  const [na, nb] = [numbers(a), b ? numbers(b) : []];
  const plain = grids.every((g) => numbers(g).flat().every(Number.isFinite));
  const square = a.length === a[0]!.length;
  if (["determinant", "inverse", "eigenvalues", "eigenvectors", "trace"].includes(operation) && !square) stop("unsupported", `Only a square matrix has ${operation === "eigenvalues" || operation === "eigenvectors" ? operation : operation === "inverse" ? "an inverse" : `a ${operation}`}.`);
  if (operation === "multiply" && a[0]!.length !== b.length) stop("unsupported", `These can’t be multiplied: the first has ${count(a[0]!.length, "column")} and the second has ${count(b.length, "row")}.`);
  if (operation === "add" && (a.length !== b.length || a[0]!.length !== b[0]!.length)) stop("unsupported", "Only matrices of the same size can be added.");

  const list = (g: Grid): MathJson => ["List", ...g.map((row): MathJson => ["List", ...row.map(jsonOf)])];
  const engine = (head: string) => box([head, ...grids.map(list)]).evaluate();
  const check = (test: () => boolean, how: string): Check => {
    if (!plain) return computed("Found by the symbolic engine.");
    if (!test()) stop("unsupported", "MathLab’s answer failed its own check, so it isn’t shown.");
    return verified(how);
  };
  const scalar = (head: string, left: string, test: (value: number) => boolean, how: string) => {
    const value = engine(head);
    if (value.unknowns.length > 0) {
      const text = toLatex(value.simplify());
      return answer(`${left}=${text}`, computed("Found by the symbolic engine."), { operand: text });
    }
    const d = describe(value);
    return answer(`${left}${d.exact ? "=" : "\\approx"}${d.latex}`, check(() => test(value.N().re), how), { operand: d.latex, exact: d.exact, decimal: d.decimal });
  };
  const matrix = (left: string, grid: Grid | null, test: (g: number[][]) => boolean, how: string) => {
    if (!grid) return stop("unsupported", "MathLab couldn’t work this out.");
    const text = write(grid);
    return answer(`${left}=${text}`, check(() => test(numbers(grid)), how), { operand: text, exact: !grid.flat().some((c) => isInexact(jsonOf(c))) });
  };
  const [A, B] = [write(a), b ? write(b) : ""];

  switch (operation) {
    case "determinant":
      return scalar("Determinant", `\\det${A}`, (v) => Math.abs(v - determinant(na)) < 1e-7 * (1 + Math.abs(v)), "Expanding by minors gives the same value.");
    case "trace": {
      const sum = a.reduce<Expr>((total, row, i) => ce.function("Add", [total, row[i]!]), ce.number(0)).simplify();
      const text = sum.unknowns.length ? toLatex(sum) : describe(sum).latex;
      return answer(`\\operatorname{tr}${A}=${text}`, computed("The sum of the diagonal."), { operand: text });
    }
    case "rank":
      return scalar("Rank", `\\operatorname{rank}${A}`, (v) => Number.isInteger(v) && v <= Math.min(a.length, a[0]!.length), "Its value is possible for a matrix of this size.");
    case "inverse":
      if (plain && Math.abs(determinant(na)) < 1e-12) stop("undefined-value", "This matrix has determinant 0, so it has no inverse.");
      return matrix(`${A}^{-1}`, gridOf(jsonOf(engine("Inverse"))), (g) => close(multiply(na, g), na.map((_, i) => na.map((__, j) => (i === j ? 1 : 0)))), "Multiplying it by the original gives the identity.");
    case "transpose": {
      const flipped = a[0]!.map((_, j) => a.map((row) => row[j]!));
      return matrix(`${A}^{T}`, flipped, () => true, "Rows and columns were exchanged directly.");
    }
    case "multiply": {
      const product = a.map((row) => b[0]!.map((_, j) => ce.function("Add", row.map((v, k) => ce.function("Multiply", [v, b[k]![j]!]))).simplify()));
      return matrix(`${A}${B}`, product, (g) => close(g, multiply(na, nb)), "Numerical multiplication gives the same entries.");
    }
    case "add": {
      const sum = a.map((row, i) => row.map((v, j) => ce.function("Add", [v, b[i]![j]!]).simplify()));
      return matrix(`${A}+${B}`, sum, (g) => close(g, na.map((row, i) => row.map((v, j) => v + nb[i]![j]!))), "Numerical addition gives the same entries.");
    }
    case "eigenvalues": {
      const values = argsOf(jsonOf(engine("Eigenvalues"))).map(box);
      if (!plain || values.length === 0) stop("unsupported", "MathLab couldn’t find the eigenvalues of this matrix.");
      const real = values.every((v) => Math.abs(v.N().im) < 1e-9);
      const parts = values.map((v) => { const d = describe(v); return { latex: `\\lambda${d.exact ? "=" : "\\approx"}${d.latex}`, label: null, exact: d.exact }; });
      const how = real
        ? check(() => values.every((v) => Math.abs(determinant(na.map((row, i) => row.map((x, j) => x - (i === j ? v.N().re : 0))))) < 1e-5 * (1 + Math.max(...na.flat().map(Math.abs)) ** na.length)), "Each makes the determinant of A − λI zero.")
        : computed("Found by the symbolic engine.");
      return answer(parts.map((p) => p.latex).join(",\\quad "), how, { parts: parts.map(({ latex: l, label }) => ({ latex: l, label })), exact: parts.every((p) => p.exact) });
    }
    case "eigenvectors": return eigenvectors(na, plain, argsOf(jsonOf(engine("Eigenvalues"))).map(box), argsOf(jsonOf(engine("Eigenvectors"))).map((row) => argsOf(row).map(box)));
  }
}

/** Each eigenvector beside its eigenvalue, shown only if the matrix really does no more than stretch it. */
function eigenvectors(matrix: number[][], isPlain: boolean, values: Expr[], vectors: Expr[][]): OperationValue {
  if (!isPlain || vectors.length === 0) return stop("unsupported", "MathLab couldn’t find the eigenvectors of this matrix.");
  if (values.some((v) => Math.abs(v.N().im || 0) > 1e-9)) return stop("unsupported", "The eigenvalues of this matrix aren’t real, and MathLab finds only real eigenvectors.");
  const seen: number[][] = [];
  const parts = vectors.flatMap((vector) => {
    const v = vector.map((c) => c.N().re);
    const longest = v.reduce((best, c, i) => (Math.abs(c) > Math.abs(v[best]!) ? i : best), 0);
    if (!(Math.abs(v[longest]!) > 1e-12)) return [];
    const image = matrix.map((row) => row.reduce((sum, x, k) => sum + x * v[k]!, 0));
    const stretch = image[longest]! / v[longest]!;
    if (!image.every((c, i) => Math.abs(c - stretch * v[i]!) < 1e-7 * (1 + Math.abs(c)))) return stop("unsupported", "MathLab’s answer failed its own check, so it isn’t shown.");
    const value = values.find((l) => Math.abs(l.N().re - stretch) < 1e-7 * (1 + Math.abs(stretch))) ?? stop("unsupported", "MathLab’s answer failed its own check, so it isn’t shown.");
    const unit = v.map((c) => c / v[longest]!);
    if (seen.some((other) => other.every((c, i) => Math.abs(c - unit[i]!) < 1e-9))) return [];
    seen.push(unit);
    const [d, column] = [describe(value), vector.map((c) => describe(c))];
    return [{ latex: `\\lambda${d.exact ? "=" : "\\approx "}${d.latex}:\\ \\begin{pmatrix}${column.map((c) => c.latex).join(" \\\\ ")}\\end{pmatrix}`, label: null, isExact: d.exact && column.every((c) => c.exact) }];
  });
  return answer(parts.map((p) => p.latex).join(",\\quad "), verified("The matrix only stretches each one, by its eigenvalue."), {
    parts: parts.map(({ latex, label }) => ({ latex, label })), exact: parts.every((p) => p.isExact),
    notes: ["Any multiple of an eigenvector is one too.", ...(parts.length < matrix.length ? ["This matrix has fewer independent eigenvectors than rows."] : [])],
  });
}
