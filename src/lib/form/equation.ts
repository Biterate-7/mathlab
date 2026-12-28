import { headOf, someNode } from "@/lib/math/mathjson";
import { canWrite, latexOf, times } from "@/lib/math/formula";
import type { MathJson } from "@/lib/math/types";
import type { FormSizes } from "./build";
import type { FormPath } from "./read";

const LETTERS = ["x", "y", "z"] as const;
/** More than this doesn't fit on a line of a page, or on one over the graph. */
const LONG = { page: 60, panel: 10 };
type Room = keyof typeof LONG;

const isShort = (part: MathJson, room: Room) => !someNode(part, (node) => headOf(node) === "Which") && canWrite(part) && latexOf(part).length <= LONG[room];
/** The coordinate itself if it is short enough to be read in place, and otherwise its name, such as x(t). */
const named = (part: MathJson, i: number, parameter: string, room: Room): MathJson => (isShort(part, room) ? part : ["InvisibleOperator", LETTERS[i]!, ["Delimiter", parameter]]);

const PATH_NAMES: Record<FormSizes["made"], string> = { curve: "Path", tube: "Curve", extrude: "Outline", revolve: "Profile", blend: "Outline" };
/** What the path at `i` out of `count` is called. */
export const pathName = (made: FormSizes["made"], i: number, count: number): string => (count > 1 ? `Outline ${i + 1}` : PATH_NAMES[made]);

/** Whether the equation only names the paths, or parts of them, so that it says nothing until they are given beside it. */
export const onlyNames = ({ made }: Pick<FormSizes, "made">, paths: FormPath[], room: Room = "page"): boolean =>
  made === "tube" || made === "blend" || paths.some(({ parts }) => parts.some((part) => !isShort(part, room)));
const product = (a: MathJson, b: MathJson): MathJson => (a === 0 ? 0 : a === 1 ? b : typeof a === "number" ? times(a, b) : ["Multiply", a, b]);

/** Every place on a shape made from one path, as r(t, s) = (…, …, …). The places are those of `build`. */
export function equationJson({ made, axis }: Pick<FormSizes, "made" | "axis">, { parts, parameter }: FormPath, second: string, room: Room = "page"): MathJson | null {
  const [x, y, z = 0] = parts.map((part, i) => named(part, i, parameter, room)) as [MathJson, MathJson, MathJson?];
  switch (made) {
    case "curve": return ["Tuple", x, y, z];
    case "extrude": return ["Tuple", x, y, second];
    case "revolve":
      return axis === "x"
        ? ["Tuple", x, product(y, ["Cos", second]), product(y, ["Sin", second])]
        : ["Tuple", product(x, ["Cos", second]), y, times(-1, product(x, ["Sin", second]))];
    default: return null;
  }
}

/** The equation of a whole shape, with what its letters stand for where that isn't plain. */
export function equationOf(sizes: FormSizes, paths: FormPath[], room: Room = "page"): { latex: string; where: string | null } {
  const path = paths[0]!;
  const t = path.parameter;
  const s = t === "s" ? "u" : "s";
  const [low, high] = [path.from, path.to].map((v) => latexOf(multipleOfPi(v)));
  const range = `${low}\\le ${t}\\le ${high}`;
  const r = `\\mathbf{r}\\left(${t},${s}\\right)`;
  if (sizes.made === "tube") {
    return {
      latex: `${r}=\\mathbf{c}\\left(${t}\\right)+${latexOf(sizes.radius)}\\left(\\cos ${s}\\,\\mathbf{n}\\left(${t}\\right)+\\sin ${s}\\,\\mathbf{b}\\left(${t}\\right)\\right),\\quad ${range}`,
      where: "c is the curve, and n and b are unit vectors at right angles to it and to each other.",
    };
  }
  if (sizes.made === "blend") {
    const isMore = paths.length > 2;
    const step = isMore ? "each outline and the next" : "the first outline and the second";
    const rise = Number((sizes.height / (paths.length - 1)).toPrecision(4));
    return {
      latex: `${r}=\\left(1-${s}\\right)\\mathbf{a}\\left(${t}\\right)+${s}\\,\\mathbf{b}\\left(${t}\\right),\\quad 0\\le ${s}\\le 1`,
      where: `a and b are ${step}, both gone round the same way, ${isMore ? `each ${rise} above the last` : `the second ${rise} above the first`}.`,
    };
  }
  const json = equationJson(sizes, path, s, room)!;
  if (sizes.made === "curve") return { latex: `\\mathbf{r}\\left(${t}\\right)=${latexOf(json)},\\quad ${range}`, where: null };
  const end = sizes.made === "extrude" ? latexOf(sizes.height) : sizes.angle >= 360 ? "2\\pi" : `${latexOf(sizes.angle)}^{\\circ}`;
  return { latex: `${r}=${latexOf(json)},\\quad ${range},\\ 0\\le ${s}\\le ${end}`, where: null };
}

/** 6.28… as 2π. */
function multipleOfPi(v: number): MathJson {
  const share = v / Math.PI;
  const twice = Math.round(share * 2);
  if (twice === 0 || Math.abs(share * 2 - twice) > 1e-9) return Number(v.toPrecision(6));
  return twice % 2 === 0 ? (twice === 2 ? "Pi" : ["Multiply", twice / 2, "Pi"]) : ["Divide", twice === 1 ? "Pi" : ["Multiply", twice, "Pi"], 2];
}
