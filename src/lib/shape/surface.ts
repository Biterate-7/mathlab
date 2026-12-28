import { compile } from "@/lib/math/compile";
import { add, less, power, significant, times } from "@/lib/math/formula";
import { argsOf, headOf, numberValue, someNode } from "@/lib/math/mathjson";
import type { MathJson } from "@/lib/math/types";
import { constantOf, moved, opened, shiftOf } from "./read";

/**
 * A surface z = f(x, y) as something that can be moved, stretched and pulled.
 * What the person wrote stays as it is in the middle, and only what is around it
 * changes: a·f(x − h, y − k) + c. A place pulled up or down adds a smooth bump,
 * which is a formula like any other, so the equation still says all there is.
 */
export interface Bump {
  x: number;
  y: number;
  height: number;
  /** How far it spreads: at this distance it has fallen to about a third. */
  spread: number;
}
export interface SurfaceForm {
  /** Set for a flat surface, z = px + qy + c, which has no other base. */
  plane: { p: number; q: number } | null;
  base: MathJson;
  a: number;
  h: number;
  k: number;
  c: number;
  bumps: Bump[];
}

const isConstant = (json: MathJson) => !someNode(json, (node) => node === "x" || node === "y");
const PLACES = [[0.3, 1.7], [-2.1, 0.4], [1.3, -0.9], [4.2, 3.1], [-3.3, -2.7]] as const;

/** The terms of a sum, however it was written. */
function termsOf(json: MathJson, sign = 1): { sign: number; term: MathJson }[] {
  const node = opened(json);
  const args = argsOf(node);
  switch (headOf(node)) {
    case "Add": return args.flatMap((arg) => termsOf(arg, sign));
    case "Subtract": return args.flatMap((arg, i) => termsOf(arg, i === 0 ? sign : -sign));
    case "Negate": return termsOf(args[0]!, -sign);
    default: return [{ sign, term: node }];
  }
}
/** Takes the numbers out of a product. */
function scaleOf(json: MathJson): { by: number; core: MathJson } {
  const node = opened(json);
  if (headOf(node) === "Divide") {
    const [top, bottom] = argsOf(node).map((arg) => (isConstant(arg) ? constantOf(arg) : null));
    if (typeof bottom === "number" && top === null) {
      const inner = scaleOf(argsOf(node)[0]!);
      return { by: inner.by / bottom, core: inner.core };
    }
  }
  if (headOf(node) !== "Multiply" && headOf(node) !== "InvisibleOperator") return { by: 1, core: node };
  let by = 1;
  const rest: MathJson[] = [];
  for (const arg of argsOf(node)) {
    const value = isConstant(arg) ? constantOf(arg) : null;
    if (value === null) rest.push(arg);
    else by *= value;
  }
  return { by, core: rest.length === 1 ? opened(rest[0]!) : ["Multiply", ...rest] };
}

const bumpJson = ({ x, y, height, spread }: Bump): MathJson => {
  const away: MathJson = ["Add", power(less("x", x), 2), power(less("y", y), 2)];
  const square = significant(spread * spread, 8);
  return times(height, ["Power", "e", ["Negate", square === 1 ? away : ["Divide", away, square]]]);
};
/** Recognises a bump by its form, as it was written here. */
function bumpOf(json: MathJson, sign: number): Bump | null {
  const { by, core } = scaleOf(json);
  const [base, exponent] = argsOf(core);
  if (headOf(core) !== "Power" || !["e", "ExponentialE"].includes(String(base)) || headOf(opened(exponent!)) !== "Negate") return null;
  const inside = opened(argsOf(opened(exponent!))[0]!);
  const [above, below] = headOf(inside) === "Divide" ? [opened(argsOf(inside)[0]!), numberValue(argsOf(inside)[1]!)] : [inside, 1];
  if (headOf(above) !== "Add" || argsOf(above).length !== 2 || below === null || !(below > 0)) return null;
  const places = argsOf(above).map((term, i) => {
    const [what, square] = argsOf(term);
    const letter = i === 0 ? "x" : "y";
    if (headOf(term) !== "Power" || square !== 2) return null;
    const { base: core, by: at } = shiftOf(opened(what!), letter);
    return core === letter ? at : null;
  });
  return places[0] === null || places[1] === null ? null : { x: places[0]!, y: places[1]!, height: sign * by, spread: Math.sqrt(below) };
}

export function readSurfaceForm(json: MathJson): SurfaceForm {
  let c = 0;
  const bumps: Bump[] = [];
  const rest: { sign: number; term: MathJson }[] = [];
  for (const { sign, term } of termsOf(json)) {
    const value = isConstant(term) ? constantOf(term) : null;
    const bump = value === null ? bumpOf(term, sign) : null;
    if (value !== null) c += sign * value;
    else if (bump) bumps.push(bump);
    else rest.push({ sign, term });
  }
  const whole = add(...rest.map(({ sign, term }) => times(sign, term)));
  const f = compile(whole, ["x", "y"]);
  const [at0, p, q] = [f(0, 0), f(1, 0) - f(0, 0), f(0, 1) - f(0, 0)];
  if (PLACES.every(([x, y]) => Math.abs(f(x, y) - (at0 + p * x + q * y)) < 1e-9 * (1 + Math.abs(at0) + Math.abs(p) + Math.abs(q)))) {
    const nice = (v: number) => (Math.abs(v) < 1e-12 ? 0 : significant(v, 10));
    return { plane: { p: nice(p), q: nice(q) }, base: 0, a: 1, h: 0, k: 0, c: nice(c + at0), bumps };
  }
  const { by, core } = rest.length === 1 ? scaleOf(rest[0]!.term) : { by: 1, core: whole };
  const acrossX = shiftOf(core, "x");
  const acrossY = shiftOf(acrossX.base, "y");
  return { plane: null, base: acrossY.base, a: rest.length === 1 ? by * rest[0]!.sign : 1, h: acrossX.by, k: acrossY.by, c, bumps };
}

export function surfaceJson({ plane, base, a, h, k, c, bumps }: SurfaceForm): MathJson {
  const main = plane ? add(times(plane.p, "x"), times(plane.q, "y")) : times(a, moved(moved(base, "x", h), "y", k));
  return add(main, c, ...bumps.map(bumpJson));
}

/** The flat surface through three places. Null if they stand in a line. */
export function planeThrough(places: readonly (readonly [number, number, number])[]): { p: number; q: number; c: number } | null {
  const [[x0, y0, z0], [x1, y1, z1], [x2, y2, z2]] = places as [[number, number, number], [number, number, number], [number, number, number]];
  const size = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  if (size === 0) return null;
  const p = ((z1 - z0) * (y2 - y0) - (z2 - z0) * (y1 - y0)) / size;
  const q = ((x1 - x0) * (z2 - z0) - (x2 - x0) * (z1 - z0)) / size;
  const nice = (v: number) => (Math.abs(v) < 1e-9 ? 0 : significant(v, 5));
  return { p: nice(p), q: nice(q), c: nice(z0 - nice(p) * x0 - nice(q) * y0) };
}
