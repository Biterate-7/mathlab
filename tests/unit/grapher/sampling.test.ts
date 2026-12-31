import { describe, expect, it } from "vitest";
import { clipped, contour } from "@/lib/grapher/sampling/contour";
import { sampleExplicit, sampleMoving, type Piece, type Window } from "@/lib/grapher/sampling/curve";

const view: Window = { x: [-10, 10], y: [-10, 10], width: 1000, height: 1000 };
/** Pixels per unit. */
const SCALE = 50;
const pairs = (piece: Piece): [number, number][] => Array.from({ length: piece.points.length / 2 }, (_, i) => [piece.points[2 * i]!, piece.points[2 * i + 1]!]);
/** How far, in pixels, the drawn line strays from the curve between its points, where it can be seen. */
function worst(pieces: readonly Piece[], f: (x: number) => number): number {
  let off = 0;
  for (const piece of pieces) {
    const p = pairs(piece);
    for (let i = 1; i < p.length; i += 1) {
      const [[a, u], [b, v]] = [p[i - 1]!, p[i]!];
      if (Math.min(Math.abs(u), Math.abs(v)) > 10) continue;
      for (const share of [0.25, 0.5, 0.75]) {
        const x = a + (b - a) * share;
        const steep = (v - u) / (b - a || 1e-300);
        off = Math.max(off, (Math.abs(f(x) - (u + (v - u) * share)) * SCALE) / Math.hypot(1, steep));
      }
    }
  }
  return off;
}

describe("drawing y = f(x)", () => {
  it.each<[string, (x: number) => number]>([
    ["x²", (x) => x * x], ["2x + 3", (x) => 2 * x + 3], ["sin x", Math.sin], ["eˣ", Math.exp], ["|x|", Math.abs], ["x³ − 5x", (x) => x ** 3 - 5 * x], ["sin 20x", (x) => Math.sin(20 * x)], ["cube root", Math.cbrt], ["e^(−100x²)", (x) => Math.exp(-100 * x * x)],
  ])("%s in one piece, within a pixel", (_, f) => {
    const { pieces, breaks } = sampleExplicit(f, view);
    expect(pieces).toHaveLength(1);
    expect(breaks).toHaveLength(0);
    expect(worst(pieces, f)).toBeLessThan(0.6);
    expect([pieces[0]!.at[0], pieces[0]!.at.at(-1)]).toEqual([-10, 10]);
  });

  it("never joins across a pole", () => {
    const { pieces, breaks } = sampleExplicit((x) => 1 / x, view);
    expect(pieces).toHaveLength(2);
    expect(breaks[0]!.at).toBeCloseTo(0, 9);
    expect(pieces[0]!.points.at(-1)).toBeLessThan(-100);
    expect(pieces[1]!.points[1]).toBeGreaterThan(100);
    const tan = sampleExplicit(Math.tan, view);
    expect(tan.pieces).toHaveLength(7);
    tan.breaks.forEach((b, k) => expect(b.at).toBeCloseTo((k - 2.5) * Math.PI, 8));
    expect(sampleExplicit((x) => 1 / (x - 1) ** 2, view).pieces.every((p) => Math.min(...p.points.filter((_, i) => i % 2 === 1)) > 0)).toBe(true);
  });

  it("breaks at jumps, and at the exact place", () => {
    const { pieces, breaks } = sampleExplicit(Math.floor, { ...view, x: [-10, 9.99] });
    expect(pieces).toHaveLength(20);
    expect(breaks.map((b) => Math.round(b.at))).toEqual(Array.from({ length: 19 }, (_, k) => k - 9));
    for (const b of breaks) expect(Math.abs(b.at - Math.round(b.at))).toBeLessThan(1e-9);
    const halves = sampleExplicit((x) => (x < 0 ? -x : x * x + 1), view);
    expect(halves.pieces).toHaveLength(2);
    expect([halves.breaks[0]!.before, halves.breaks[0]!.after]).toEqual([expect.closeTo(0, 6), expect.closeTo(1, 6)]);
  });

  it("starts and stops where the function does", () => {
    const root = sampleExplicit(Math.sqrt, view);
    expect(root.pieces).toHaveLength(1);
    expect(Math.abs(root.pieces[0]!.at[0]!)).toBeLessThan(1e-8);
    expect(worst(root.pieces, Math.sqrt)).toBeLessThan(1);
    const log = sampleExplicit(Math.log, view);
    expect(log.pieces[0]!.points[1]).toBeLessThan(-10);
    const part = sampleExplicit((x) => (x > 1 && x < 3 ? x : NaN), view);
    expect([part.pieces[0]!.at[0], part.pieces[0]!.at.at(-1)]).toEqual([expect.closeTo(1, 6), expect.closeTo(3, 6)]);
    const limited = sampleExplicit((x) => x, view, [-2, 5]);
    expect([limited.pieces[0]!.at[0], limited.pieces[0]!.at.at(-1)]).toEqual([-2, 5]);
  });

  it("draws straight over a single missing point", () => {
    const { pieces } = sampleExplicit((x) => (x * x - 1) / (x - 1), { ...view, x: [-9, 11] });
    expect(pieces).toHaveLength(1);
  });

  it("copes with waves faster than the screen, and with nothing at all", () => {
    const { pieces } = sampleExplicit((x) => Math.sin(5000 * x), view);
    const heights = pieces.flatMap((p) => pairs(p).map(([, y]) => y));
    expect(Math.max(...heights)).toBeGreaterThan(0.99);
    expect(Math.min(...heights)).toBeLessThan(-0.99);
    expect(sampleExplicit(() => NaN, view).pieces).toEqual([]);
    expect(sampleExplicit((x) => 10 ** (300 * x), view).pieces.length).toBeGreaterThan(0);
    const wild = sampleExplicit((x) => Math.sin(1 / x), view);
    expect(worst(wild.pieces.map((p) => ({ ...p, points: p.points.filter((_, i) => Math.abs(p.at[i >> 1]!) > 0.2) })), (x) => Math.sin(1 / x))).toBeLessThan(0.6);
  });

  it("draws x = f(y) the other way round", () => {
    const { pieces } = sampleExplicit((y) => y * y, view, null, true);
    for (const [x, y] of pairs(pieces[0]!)) if (Math.abs(x) < 100) expect(x).toBeCloseTo(y * y, 9);
  });
});

describe("drawing moving points", () => {
  it("goes all the way round a circle", () => {
    const { pieces } = sampleMoving((t) => [5 * Math.cos(t), 5 * Math.sin(t)], view, [0, 2 * Math.PI]);
    expect(pieces).toHaveLength(1);
    const p = pairs(pieces[0]!);
    for (let i = 1; i < p.length; i += 1) expect(Math.hypot((p[i]![0] + p[i - 1]![0]) / 2, (p[i]![1] + p[i - 1]![1]) / 2)).toBeCloseTo(5, 2);
    expect(p.at(-1)![0]).toBeCloseTo(5, 12);
  });
  it("breaks where the path does", () => {
    const { pieces } = sampleMoving((t) => [t, Math.tan(t)], view, [-4, 4]);
    expect(pieces).toHaveLength(3);
    expect(sampleMoving((t) => [Math.cos(t), t < 1 ? NaN : Math.sin(t)], view, [0, 3]).pieces).toHaveLength(1);
  });
  it("follows the cusps of a cycloid", () => {
    const { pieces } = sampleMoving((t) => [t - Math.sin(t), 1 - Math.cos(t)], view, [-10, 10]);
    expect(pieces).toHaveLength(1);
    const lowest = Math.min(...pairs(pieces[0]!).filter(([x]) => Math.abs(x) < 0.2).map(([, y]) => y));
    expect(lowest).toBeLessThan(0.02);
  });
});

describe("drawing where a field is zero", () => {
  const loops = (pieces: readonly Piece[]) => pieces.filter((p) => Math.hypot(p.points[0]! - p.points.at(-2)!, p.points[1]! - p.points.at(-1)!) < 1e-9);
  it("closes a circle, with every point on it", () => {
    const pieces = contour((x, y) => x * x + y * y - 25, view);
    expect(pieces).toHaveLength(1);
    expect(loops(pieces)).toHaveLength(1);
    for (const [x, y] of pairs(pieces[0]!)) expect(Math.hypot(x, y)).toBeCloseTo(5, 7);
    const round = pairs(pieces[0]!).reduce((sum, [x, y], i, all) => (i === 0 ? 0 : sum + Math.hypot(x - all[i - 1]![0], y - all[i - 1]![1])), 0);
    expect(round).toBeCloseTo(10 * Math.PI, 2);
  });
  it("finds an ellipse, a small loop and both arms of a hyperbola", () => {
    expect(loops(contour((x, y) => (x * x) / 9 + (y * y) / 4 - 1, view))).toHaveLength(1);
    expect(loops(contour((x, y) => (x - 3.21) ** 2 + (y - 1.17) ** 2 - 0.01, view))).toHaveLength(1);
    expect(contour((x, y) => x * x - y * y - 1, view)).toHaveLength(2);
  });
  it("doesn't take a pole for a curve", () => {
    expect(contour((x, y) => 1 / (x - y), view)).toHaveLength(0);
    const tan = contour((x, y) => y - Math.tan(x), view);
    for (const [x, y] of tan.flatMap(pairs)) if (Math.abs(y) < 9) expect(Math.abs(y - Math.tan(x))).toBeLessThan(1e-3 * (1 + y * y));
  });
  it("keeps corners sharp and crossings joined", () => {
    const square = contour((x, y) => Math.abs(x) + Math.abs(y) - 4, view);
    expect(Math.max(...square.flatMap(pairs).map(([x]) => x))).toBeGreaterThan(3.985);
    const cross = contour((x, y) => (x - 0.013) * (y - 0.021), view);
    const near = cross.flatMap(pairs).filter(([x, y]) => Math.hypot(x, y) < 0.2);
    expect(near.length).toBeGreaterThan(3);
    for (const [x, y] of cross.flatMap(pairs)) expect(Math.min(Math.abs(x - 0.013), Math.abs(y - 0.021))).toBeLessThan(1e-6);
  });
  it("closes the edge of a region, whatever the window cuts off", () => {
    const area = (pieces: Piece[]) => Math.abs(pieces.reduce((total, piece) => total + pairs(piece).reduce((s, [x, y], i, all) => { const [u, v] = all[(i + 1) % all.length]!; return s + (x * v - u * y) / 2; }, 0), 0));
    expect(area(contour((x, y) => 25 - x * x - y * y, view, { isFilled: true }))).toBeCloseTo(25 * Math.PI, 1);
    expect(area(contour((x, y) => Math.min(y - x * x, x - y), view, { isFilled: true }))).toBeCloseTo(1 / 6, 2);
    expect(area(contour((x, y) => y - x, view, { isFilled: true }))).toBeGreaterThan(195);
    expect(area(contour((x, y) => Math.min(y - Math.log(x), 5 - y), view, { isFilled: true }))).toBeCloseTo(60 - 10 * Math.log(10), 0);
  });
  it("cuts a line where a condition stops holding", () => {
    const half = clipped(contour((x, y) => x * x + y * y - 25, view), (x) => x >= 1);
    expect(half).toHaveLength(1);
    expect(half[0]!.points[0]).toBeCloseTo(1, 6);
    expect(half[0]!.points.at(-2)).toBeCloseTo(1, 6);
  });
});
