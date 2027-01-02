/** Matrices of any size, for the library, the picker and what is typed. */
export type MatrixBrackets = "round" | "square" | "bars" | "double" | "curly" | "none";
export const MATRIX_BRACKETS: readonly { id: MatrixBrackets; environment: string; name: string; shows: string }[] = [
  { id: "round", environment: "pmatrix", name: "Round brackets", shows: "(\\;)" },
  { id: "square", environment: "bmatrix", name: "Square brackets", shows: "[\\;]" },
  { id: "bars", environment: "vmatrix", name: "Determinant", shows: "|\\;|" },
  { id: "double", environment: "Vmatrix", name: "Double bars", shows: "\\|\\;\\|" },
  { id: "curly", environment: "Bmatrix", name: "Curly brackets", shows: "\\{\\;\\}" },
  { id: "none", environment: "matrix", name: "No brackets", shows: "\\cdot\\cdot" },
];
export const LARGEST_MATRIX = 10;

const size = (n: number) => Math.min(LARGEST_MATRIX, Math.max(1, Math.round(n)));
/** Every cell is a slot unless `cell` says what goes in it. */
export function matrixLatex(rows: number, columns: number, brackets: MatrixBrackets = "round", cell: (row: number, column: number) => string = () => "#?"): string {
  const { environment } = MATRIX_BRACKETS.find((b) => b.id === brackets)!;
  return `\\begin{${environment}}${cells(rows, columns, cell)}\\end{${environment}}`;
}

/** A matrix with its last column behind a line, for solving a system of equations. */
export function augmentedLatex(rows: number, columns: number, cell: (row: number, column: number) => string = () => "#?"): string {
  const left = "c".repeat(size(columns) - 1 || 1);
  return `\\left[\\begin{array}{${left}|c}${cells(rows, left.length + 1, cell)}\\end{array}\\right]`;
}

const cells = (rows: number, columns: number, cell: (row: number, column: number) => string) =>
  Array.from({ length: size(rows) }, (_, r) => Array.from({ length: size(columns) }, (_, c) => cell(r, c)).join("&")).join("\\\\");

/** The brackets that a name such as bmatrix stands for. */
const bracketsOf = (word: string): MatrixBrackets | undefined => (word === "matrix" ? "round" : MATRIX_BRACKETS.find((b) => b.environment === word)?.id);
export const isMatrixWord = (word: string): boolean => bracketsOf(word) !== undefined;
/** A matrix with its size in its name, such as matrix3x4 or bmatrix23. */
export function sizedMatrix(text: string): { name: string; latex: string } | null {
  const [, word = "", rows, columns] = /^([a-zA-Z]+)([1-9])(?:x|×|\\times)?([1-9])$/.exec(text) ?? [];
  const brackets = bracketsOf(word);
  return brackets ? { name: `${rows} by ${columns} matrix`, latex: matrixLatex(Number(rows), Number(columns), brackets) } : null;
}
