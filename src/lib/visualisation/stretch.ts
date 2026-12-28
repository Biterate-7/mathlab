import { pathLatex } from "@/lib/form/from-drawing";
import { placesAlong, pointsOf, type FormPath } from "@/lib/form/read";
import { compile } from "@/lib/math/compile";
import { latexOf, significant } from "@/lib/math/formula";
import type { MathJson } from "@/lib/math/types";
import { SIZE, type Form, type Revolution, type Surface } from "@/lib/notebook/figures";
import { opened } from "@/lib/shape/read";
import { enlarged, spread } from "@/lib/shape/grow";
import { readSurfaceForm, surfaceJson } from "@/lib/shape/surface";
import type { FormChange } from "./form-handles";
import { writtenAs } from "./profile";
import type { RevolutionChange, Turned } from "./revolution-handles";
import type { SurfaceChange } from "./surface-handles";

/**
 * Figures drawn out along their axes as if they were elastic. Nothing is
 * stretched but the mathematics: a curve y = f(x) that is k times as wide and k
 * times as tall is y = k·f(x ÷ k), and what is seen is drawn from that. Where a
 * short way of writing it can’t be trusted, it is written out in full.
 */
export const legal = (v: number, digits = 4) => Math.min(SIZE.max, Math.max(SIZE.min, significant(v, digits)));

const PLACES = [0, ...Array.from({ length: 23 }, (_, i) => (i + 0.5) / 23), 1];
/** Whether two formulas say the same all along a range, give or take what rounding does. */
function agrees(a: (t: number) => number, b: (t: number) => number, low: number, high: number): boolean {
  const pairs = PLACES.map((share) => low + (high - low) * share).map((t) => [a(t), b(t)] as const);
  const reach = Math.max(1e-9, ...pairs.map(([p]) => Math.abs(p)).filter(Number.isFinite));
  return pairs.every(([p, q]) => (Number.isFinite(p) && Number.isFinite(q) ? Math.abs(p - q) < reach * 0.004 : Number.isFinite(p) === Number.isFinite(q)));
}
/** Every x as x ÷ k. */
const plainly = (json: MathJson, variable: string, k: number): MathJson =>
  json === variable ? (k === 1 ? variable : ["Divide", variable, k]) : Array.isArray(json) ? ([json[0]!, ...json.slice(1).map((part) => plainly(part as MathJson, variable, k))] as MathJson) : json;

/** The fewest digits that still say the same. */
function shortest(write: (digits: number) => MathJson, isTrue: (json: MathJson) => boolean, otherwise: () => MathJson): MathJson {
  for (const digits of [4, 6]) {
    const json = write(digits);
    if (isTrue(json)) return json;
  }
  return otherwise();
}

export function stretchedRevolution(figure: Revolution, { json, variable, low, high }: Turned, across: number, up: number): RevolutionChange {
  const f = compile(json, [variable]);
  const made = shortest(
    (digits) => enlarged(json, variable, across, up, digits),
    (next) => agrees((t) => up * f(t / across), compile(next, [variable]), low * across, high * across),
    () => ["Multiply", up, ["Delimiter", plainly(json, variable, across)]],
  );
  const g = compile(made, [variable]);
  /** A root may stop a hair short of a rounded limit, and there would be no solid to speak of. */
  const limit = (v: number, inwards: 1 | -1) => {
    const to = significant(v * across, 5);
    return Number.isFinite(g(to)) || !Number.isFinite(f(v)) ? to : significant(to + inwards * (high - low) * across * 1e-4, 5);
  };
  const next = across === 1 ? { low, high } : { low: limit(low, 1), high: limit(high, -1) };
  return {
    patch: { expression: writtenAs(figure.expression, made), ...(across === 1 ? {} : { from: latexOf(next.low), to: latexOf(next.high) }) },
    region: { json: made, variable, ...next },
  };
}

type SurfaceKept = Pick<SurfaceChange, "json" | "stretch">;
export function stretchedSurface(figure: Surface, { json, stretch }: SurfaceKept, [east, north]: readonly [number, number], up: number): SurfaceChange {
  const form = readSurfaceForm(json);
  const f = compile(json, ["x", "y"]);
  const round = (v: number, digits = 4) => significant(v, digits);
  const spans = [figure.xRange, figure.yRange] as const;
  /** Along both diagonals, which cross every part of it. */
  const isTrue = (next: MathJson) => {
    const g = compile(next, ["x", "y"]);
    const along = (range: readonly [number, number], t: number) => range[0] + (range[1] - range[0]) * t;
    return [false, true].every((flip) => {
      const [x, y] = [(t: number) => along(spans[0], t), (t: number) => along(spans[1], flip ? 1 - t : t)];
      return agrees((t) => up * f(x(t), y(t)), (t) => g(x(t) * east, y(t) * north), 0, 1);
    });
  };
  const inFull = (): MathJson => ["Multiply", up, ["Delimiter", plainly(plainly(json, "x", east), "y", north)]];
  const made =
    // A round bump drawn out one way only is no longer round.
    form.bumps.length > 0 && east !== north
      ? inFull()
      : shortest(
          (digits) =>
            surfaceJson({
              plane: form.plane && { p: round((form.plane.p * up) / east, digits), q: round((form.plane.q * up) / north, digits) },
              base: form.plane ? form.base : enlarged(enlarged(form.base, "x", east, 1, digits), "y", north, 1, digits),
              a: round(form.a * up, digits), h: round(form.h * east, digits), k: round(form.k * north, digits), c: round(form.c * up, digits),
              bumps: form.bumps.map((b) => ({ x: round(b.x * east, digits), y: round(b.y * north, digits), height: round(b.height * up, digits), spread: round(b.spread * east, digits) })),
            }),
          isTrue,
          inFull,
        );
  const ranges = east === 1 && north === 1 ? {} : { xRange: figure.xRange.map((v) => round(v * east)) as [number, number], yRange: figure.yRange.map((v) => round(v * north)) as [number, number] };
  const slice = figure.slice && { ...figure.slice, at: round(figure.slice.at * { x: east, y: north, z: up }[figure.slice.axis], 6) };
  return { patch: { expression: writtenAs(figure.expression, made), ...ranges, ...(figure.slice ? { slice } : {}) }, json: made, stretch };
}

/** Which formulas of a path are functions of the other, as in (t, f(t)). */
const alongOf = ({ parts, parameter }: FormPath) => (parts.length === 2 ? parts.findIndex((part) => opened(part) === parameter) : -1);

/** Paths so many times as large each way, about a place that stays where it is. */
export function stretchedPaths(paths: FormPath[], by: readonly number[], about: readonly number[] = [0, 0, 0]): FormPath[] {
  return paths.map((path) => {
    const { parts, parameter, from, to } = path;
    const along = alongOf(path);
    const [k, still] = [by[along] ?? 1, about[along] ?? 0];
    if (along >= 0 && (still === 0 || k === 1)) {
      const up = 1 - along;
      const f = compile(parts[up]!, [parameter]);
      const taller = by[up]!;
      const higher = (1 - taller) * about[up]!;
      const [low, high] = [from, to].map((v) => significant(v * k, 6)) as [number, number];
      const next = shortest(
        (digits) => { const grown = enlarged(parts[up]!, parameter, k, taller, digits); return higher === 0 ? grown : spread(grown, 1, higher); },
        (json) => agrees((t) => taller * f(t / k) + higher, compile(json, [parameter]), low, high),
        () => ["Add", ["Multiply", taller, ["Delimiter", plainly(parts[up]!, parameter, k)]], higher],
      );
      return { ...path, parts: along === 0 ? [parameter, next] : [next, parameter], from: low, to: high };
    }
    return { ...path, parts: parts.map((part, i) => (by[i] === 1 ? part : spread(part, by[i]!, (1 - by[i]!) * about[i]!))) };
  });
}
export const formChange = (paths: FormPath[], patch: FormChange["patch"] = {}): FormChange => ({ patch: { paths: paths.map(pathLatex), ...patch }, paths });

/** The middle of what paths run through, for each of their coordinates. */
export function middleOfPaths(paths: FormPath[]): number[] {
  const dots = paths.flatMap((path) => placesAlong(path, 60).map(pointsOf(path)));
  return dots[0]!.map((_, i) => {
    const all = dots.map((dot) => dot[i]!);
    return significant((Math.min(...all) + Math.max(...all)) / 2, 3);
  });
}
export const grownForm = (figure: Form, paths: FormPath[], k: number): FormChange =>
  formChange(stretchedPaths(paths, [k, k, k]), { height: legal(figure.height * k), radius: legal(figure.radius * k) });
