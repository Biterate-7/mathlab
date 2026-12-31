import { tick } from "./guard";
import { MeaningProblem, cx, describeType, type Complex, type Kind, type Matrix, type Scalar, type Shape, type Type, type Value } from "./values";

/** Where letters that change from call to call are kept, such as x while a curve is sampled. */
export type Frame = unknown[];

/** An expression ready to be worked out: what kind of thing it gives, and how. No code is generated or eval’d. */
export interface Code extends Type {
  /** The same whatever happens, so that it is worked out only once. */
  fixed: boolean;
  run(s: Frame): Value;
}
export type NumberRun = (s: Frame) => number;

export const typeOf = ({ kind, list }: Type): Type => ({ kind, list });
export const constant = (kind: Kind, value: Value, list = false): Code => ({ kind, list, fixed: true, run: () => value });

export function settled(code: Code): Code {
  if (!code.fixed) return code;
  const value = code.run([]);
  return { ...code, run: () => value };
}

/** What stands for “no value here”, for each kind of thing. */
export function nothing(kind: Kind): Scalar {
  switch (kind) {
    case "num": return NaN;
    case "bool": return false;
    case "complex": return cx(NaN, NaN);
    case "point": return [NaN, NaN];
    case "point3": return [NaN, NaN, NaN];
    case "matrix": return [[NaN]];
    case "shape": return { s: "polygon", pts: [] };
    case "action": return [];
  }
}

/** The most a list may hold. */
export const MOST_MEMBERS = 100_000;

/** How much there is to go through in one value: the corners of a polygon, or the entries of a matrix. */
const sizeOf = (kind: Kind, value: Value): number => {
  if (kind === "matrix") return (value as Matrix).length * ((value as Matrix)[0]?.length ?? 0);
  return kind === "shape" && (value as Shape).s === "polygon" ? (value as Extract<Shape, { s: "polygon" }>).pts.length : 1;
};
const isLarge = (kind: Kind): boolean => kind === "shape" || kind === "matrix";
/** Reports what goes into a function and what comes out, where one value can hold very many numbers. */
function weighed(codes: readonly Code[], kind: Kind, f: (...values: Value[]) => Scalar): (...values: Value[]) => Scalar {
  if (!isLarge(kind) && !codes.some((code) => isLarge(code.kind))) return f;
  return (...values) => {
    let size = 0;
    for (let i = 0; i < codes.length; i += 1) size += sizeOf(codes[i]!.kind, values[i]!);
    tick(size);
    const out = f(...values);
    tick(sizeOf(kind, out));
    return out;
  };
}

/** Applies a function to each member of any lists, as far as the shortest goes, and otherwise just once. */
export function lift(codes: readonly Code[], kind: Kind, f: (...values: never[]) => Scalar): Code {
  const g = weighed(codes, kind, f as unknown as (...values: Value[]) => Scalar);
  const fixed = codes.every((c) => c.fixed);
  if (!codes.some((c) => c.list)) {
    const [a, b, c] = codes.map((code) => code.run) as [Code["run"], Code["run"], Code["run"]];
    const run: Code["run"] =
      codes.length === 1 ? (s) => g(a(s)) : codes.length === 2 ? (s) => g(a(s), b(s)) : codes.length === 3 ? (s) => g(a(s), b(s), c(s)) : (s) => g(...codes.map((code) => code.run(s)));
    return settled({ kind, list: false, fixed, run });
  }
  return settled({
    kind, list: true, fixed,
    run: (s) => {
      const values = codes.map((code) => code.run(s));
      let length = Infinity;
      codes.forEach((code, i) => {
        if (code.list) length = Math.min(length, (values[i] as Scalar[]).length);
      });
      const out = new Array<Scalar>(length);
      const args = [...values];
      for (let k = 0; k < length; k += 1) {
        tick();
        for (let i = 0; i < codes.length; i += 1) if (codes[i]!.list) args[i] = (values[i] as Scalar[])[k]!;
        out[k] = g(...args);
      }
      return out;
    },
  });
}

/** Two numbers into one, with nothing in the way when neither is a list. */
export function lift2(a: Code, b: Code, f: (a: number, b: number) => number): Code {
  if (a.list || b.list) return lift([a, b], "num", f as never);
  const [x, y] = [a.run as NumberRun, b.run as NumberRun];
  return settled({ kind: "num", list: false, fixed: a.fixed && b.fixed, run: (s) => f(x(s), y(s)) });
}
export function lift1(a: Code, f: (a: number) => number): Code {
  if (a.list) return lift([a], "num", f as never);
  const x = a.run as NumberRun;
  return settled({ kind: "num", list: false, fixed: a.fixed, run: (s) => f(x(s)) });
}

/** The same thing as another kind, where nothing is lost: a real number as a complex one. */
export function as(code: Code, kind: Kind, what: string): Code {
  if (code.kind === kind) return code;
  if (code.kind === "num" && kind === "complex") return lift([code], "complex", ((v: number): Complex => cx(v)) as never);
  throw new MeaningProblem(`${what} needs ${describeType({ kind, list: false })}, not ${describeType(code)}.`);
}

/** The members of a list as one value: mean(L), or mean(1, 2, 3). */
export function gathered(args: readonly Code[], kind: Kind, what: string): (s: Frame) => Scalar[] {
  for (const arg of args) if (arg.kind !== kind) throw new MeaningProblem(`${what} works on ${describeType({ kind, list: true })}, not ${describeType(arg)}.`);
  if (args.length === 1 && args[0]!.list) return args[0]!.run as (s: Frame) => Scalar[];
  return (s) => together(args, s);
}
/** What a list holds, or the one thing there is. A point is one thing, though it is kept as an array. */
export const membersOf = (code: Code, s: Frame): readonly Scalar[] => (code.list ? (code.run(s) as readonly Scalar[]) : [code.run(s) as Scalar]);
/** One list out of several, or out of single things. Lists put together again and again would soon fill the memory. */
export function together(codes: readonly Code[], s: Frame): Scalar[] {
  const parts = codes.map((code) => membersOf(code, s));
  const count = parts.reduce((sum, part) => sum + part.length, 0);
  if (count > MOST_MEMBERS) throw new MeaningProblem("This list would have more than 100 000 members.");
  tick(count);
  return parts.flat() as Scalar[];
}
