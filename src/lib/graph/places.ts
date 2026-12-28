import type { Plot } from "@/lib/math/plot";
import type { Viewport } from "@/lib/notebook/model";

interface Size {
  width: number;
  height: number;
}
interface Place {
  left: number;
  top: number;
}

const STEPS = 16;

/** Where a point of the plane is on screen, in pixels from the top left of the graph. */
export const placeOf = (p: { x: number; y: number }, v: Viewport, { width, height }: Size): Place => ({
  left: ((p.x - v.xMin) / (v.xMax - v.xMin)) * width,
  top: ((v.yMax - p.y) / (v.yMax - v.yMin)) * height,
});
/** And back. */
export const pointAt = ({ left, top }: Place, v: Viewport, { width, height }: Size) => ({
  x: v.xMin + ((v.xMax - v.xMin) * left) / width,
  y: v.yMax - ((v.yMax - v.yMin) * top) / height,
});

type Line = Extract<Plot, { kind: "y-of-x" | "x-of-y" }>;
export const isLine = (plot: Plot): plot is Line => plot.kind === "y-of-x" || plot.kind === "x-of-y";

/** Where two curves meet, within `reach` pixels along the first of them from a spot. */
export function meetings(line: Line, other: Plot, v: Viewport, size: Size, at: Place, reach: number): { x: number; y: number }[] {
  const on = (t: number) => (line.kind === "y-of-x" ? { x: t, y: line.f(t) } : { x: line.f(t), y: t });
  /** Zero where the line meets the other curve, with a different sign on either side of it. */
  const gap = (t: number) => {
    const { x, y } = on(t);
    if (other.kind === "y-of-x") return y - other.f(x);
    if (other.kind === "x-of-y") return x - other.f(y);
    return other.kind === "implicit" ? other.f(x, y) : NaN;
  };
  const here = pointAt(at, v, size);
  const [middle, half] = line.kind === "y-of-x" ? [here.x, (reach / size.width) * (v.xMax - v.xMin)] : [here.y, (reach / size.height) * (v.yMax - v.yMin)];
  const ts = Array.from({ length: STEPS + 1 }, (_, i) => middle - half + (2 * half * i) / STEPS);
  const gaps = ts.map(gap);
  // Two curves that run together meet everywhere, which is no crossing.
  if (gaps.filter((g) => g === 0).length > 2) return [];

  const found: number[] = [];
  for (let i = 0; i < STEPS; i += 1) {
    const [a, b] = [gaps[i]!, gaps[i + 1]!];
    if (a === 0) found.push(ts[i]!);
    else if (a * b < 0) {
      const t = bisect(gap, ts[i]!, ts[i + 1]!, a);
      // At a pole or a jump the sign changes too, but the gap doesn't close.
      if (Math.abs(gap(t)) < 1e-3 * Math.min(Math.abs(a), Math.abs(b)) || Math.abs(gap(t)) < 1e-12) found.push(t);
    } else if (i > 0 && a * b > 0 && a * gaps[i - 1]! > 0 && Math.abs(a) <= Math.abs(b) && Math.abs(a) <= Math.abs(gaps[i - 1]!)) {
      // Curves that touch without crossing, as a tangent does.
      const t = lowest((s) => Math.abs(gap(s)), ts[i - 1]!, ts[i + 1]!);
      if (Math.abs(gap(t)) < 1e-9 * Math.max(Math.abs(b), Math.abs(gaps[i - 1]!))) found.push(t);
    }
  }
  return found.map(on).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
}

function bisect(f: (t: number) => number, low: number, high: number, atLow: number): number {
  for (let i = 0; i < 60; i += 1) {
    const middle = (low + high) / 2;
    if (middle === low || middle === high) break;
    if (f(middle) * atLow > 0) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

/** Where a function with one dip is lowest, by golden section. */
function lowest(f: (t: number) => number, low: number, high: number): number {
  const ratio = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 80; i += 1) {
    const [a, b] = [high - ratio * (high - low), low + ratio * (high - low)];
    if (f(a) < f(b)) high = b;
    else low = a;
  }
  return (low + high) / 2;
}
