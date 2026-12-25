import type { Shape, Solid } from "@/lib/notebook/figures";
import { describe } from "./answer";
import { OperationError, ce, limited } from "./engine";
import { quadrature } from "./numeric";
import type { Check } from "./operation-types";
import { fromNumber, minus, over, plus, same, times, toLatex, whole, type Rational } from "./rational";
import { readValue } from "./subject";
import type { MathIssue } from "./types";

/** Measurements of the standard solids. */
export interface SolidInput {
  shape: Shape;
  radius: number;
  height: number;
  width: number;
  length: number;
  /** Height of a cut above the base, or null for none. */
  section: number | null;
}

export type Dimension = "radius" | "height" | "width" | "length";
/** The dimensions that matter to each shape. A cube's side is its width. */
export const DIMENSIONS: Record<Shape, { key: Dimension; symbol: string; label: string }[]> = {
  cube: [{ key: "width", symbol: "a", label: "Side" }],
  cuboid: [{ key: "length", symbol: "l", label: "Length" }, { key: "width", symbol: "w", label: "Width" }, { key: "height", symbol: "h", label: "Height" }],
  sphere: [{ key: "radius", symbol: "r", label: "Radius" }],
  cylinder: [{ key: "radius", symbol: "r", label: "Radius" }, { key: "height", symbol: "h", label: "Height" }],
  cone: [{ key: "radius", symbol: "r", label: "Radius" }, { key: "height", symbol: "h", label: "Height" }],
  plane: [{ key: "length", symbol: "l", label: "Length" }, { key: "width", symbol: "w", label: "Width" }],
};

export const topOf = (s: Omit<SolidInput, "section">): number =>
  s.shape === "sphere" ? 2 * s.radius : s.shape === "cube" ? s.width : s.shape === "plane" ? 0 : s.height;

export interface Measurement {
  name: "Volume" | "Surface area" | "Area";
  symbol: string;
  formula: string;
  latex: string;
  value: number;
  exact: boolean;
  decimal: string | null;
  check: Check;
}

export interface SolidValue {
  measurements: Measurement[];
  section: { shape: string; height: number; dimensions: string; formula: string; latex: string; value: number; exact: boolean; decimal: string | null } | null;
}
export type SolidResult = { status: "done"; value: SolidValue } | { status: "issue"; issue: MathIssue };

const FORMULAS: Record<Shape, { volume: string | null; surface: string }> = {
  cube: { volume: "a^{3}", surface: "6a^{2}" },
  cuboid: { volume: "l w h", surface: "2\\left(l w+l h+w h\\right)" },
  sphere: { volume: "\\frac{4}{3}\\pi r^{3}", surface: "4\\pi r^{2}" },
  cylinder: { volume: "\\pi r^{2}h", surface: "2\\pi r\\left(r+h\\right)" },
  cone: { volume: "\\frac{1}{3}\\pi r^{2}h", surface: "\\pi r\\left(r+\\sqrt{r^{2}+h^{2}}\\right)" },
  plane: { volume: null, surface: "l w" },
};

/** Cuts parallel to the base. `z` is the height of the cut. */
const SECTIONS: Record<Exclude<Shape, "plane">, { shape: string; formula: string; dimensions: string }> = {
  cube: { shape: "Square", formula: "a^{2}", dimensions: "\\text{side }a" },
  cuboid: { shape: "Rectangle", formula: "l w", dimensions: "l\\times w" },
  sphere: { shape: "Circle", formula: "\\pi z\\left(2r-z\\right)", dimensions: "\\text{radius }\\sqrt{z\\left(2r-z\\right)}" },
  cylinder: { shape: "Circle", formula: "\\pi r^{2}", dimensions: "\\text{radius }r" },
  cone: { shape: "Circle", formula: "\\pi r^{2}\\left(1-\\frac{z}{h}\\right)^{2}", dimensions: "\\text{radius }r\\left(1-\\frac{z}{h}\\right)" },
};

export function sectionArea(s: Omit<SolidInput, "section">, z: number): number {
  switch (s.shape) {
    case "cube": return s.width ** 2;
    case "cuboid": return s.length * s.width;
    case "sphere": return Math.PI * z * (2 * s.radius - z);
    case "cylinder": return Math.PI * s.radius ** 2;
    case "cone": return Math.PI * (s.radius * (1 - z / s.height)) ** 2;
    case "plane": return 0;
  }
}

/** Written exactly: as a decimal if it has a short one, and otherwise as a fraction. */
function exactly(value: Rational): string {
  const near = Number((Number(value.top) / Number(value.bottom)).toPrecision(9));
  const decimal = fromNumber(near);
  return decimal && same(decimal, value) && !/e/.test(String(near)) ? String(near) : toLatex(value);
}
const exact = (n: number): Rational => fromNumber(n)!;
/** x, or (x − 2) when the centre has moved. */
const shifted = (name: string, by: number) => (by === 0 ? name : `\\left(${name}${by > 0 ? "-" : "+"}${exactly(exact(Math.abs(by)))}\\right)`);

/** The equation of the surface, for those whose equation is worth writing down. */
export function equationOf({ shape, radius, height, position: [a, b, c], rotation }: Solid): string | null {
  const [x, y, z] = [shifted("x", a), shifted("y", b), shifted("z", c)];
  if (shape === "sphere") return `${x}^2+${y}^2+${z}^2=${exactly(times(exact(radius), exact(radius)))}`;
  if (rotation.some((d) => d % 360 !== 0)) return null;
  const half = over(exact(height), whole(2));
  const [low, high] = [exactly(minus(exact(c), half)), exactly(plus(exact(c), half))];
  const slope = over(exact(radius), exact(height));
  if (shape === "cylinder") return `${x}^2+${y}^2=${exactly(times(exact(radius), exact(radius)))},\\quad ${low}\\le z\\le ${high}`;
  if (shape === "cone") return `${x}^2+${y}^2=${same(slope, whole(1)) ? "" : exactly(times(slope, slope))}\\left(${high}-z\\right)^2,\\quad ${low}\\le z\\le ${high}`;
  return shape === "plane" ? `z=${exactly(exact(c))}` : null;
}

/** A formula with its letters replaced by exact values, worked out by the engine. */
function work(formula: string, values: Record<string, number>) {
  const letters = Object.fromEntries(Object.entries(values).map(([name, value]) => {
    const exact = fromNumber(value)!;
    return [name, readValue(toLatex(exact))];
  }));
  const value = readValue(formula).subs(letters);
  return { ...describe(value), value: value.N().re };
}

export function measureSolid(input: SolidInput): SolidResult {
  ce.angularUnit = "rad";
  try {
    const outcome = limited(() => measure(input));
    return "status" in outcome ? outcome : { status: "done", value: outcome };
  } catch (error) {
    if (error instanceof OperationError) return { status: "issue", issue: error.issue };
    throw error;
  }
}

function measure(input: SolidInput): SolidValue {
  const { shape } = input;
  const values = Object.fromEntries(DIMENSIONS[shape].map(({ key, symbol }) => [symbol, input[key]]));
  const { volume, surface } = FORMULAS[shape];
  const measurements: Measurement[] = [];
  if (volume) {
    const found = work(volume, values);
    const stacked = quadrature((z) => sectionArea(input, z!), 0, topOf(input));
    const agrees = stacked !== null && Math.abs(stacked - found.value) <= 1e-8 * (1 + found.value);
    measurements.push({
      name: "Volume", symbol: "V", formula: volume, ...found,
      check: agrees ? { status: "verified", how: "Adding up the areas of its cross-sections gives the same volume." } : { status: "computed", how: "Worked out from the formula." },
    });
  }
  measurements.push({
    name: shape === "plane" ? "Area" : "Surface area", symbol: shape === "plane" ? "A" : "S", formula: surface, ...work(surface, values),
    check: { status: "computed", how: "Worked out from the formula." },
  });
  const { section } = input;
  if (section === null || shape === "plane" || section < 0 || section > topOf(input)) return { measurements, section: null };
  const cut = SECTIONS[shape];
  return { measurements, section: { shape: cut.shape, height: section, dimensions: cut.dimensions, formula: cut.formula, ...work(cut.formula, { ...values, z: section }) } };
}
