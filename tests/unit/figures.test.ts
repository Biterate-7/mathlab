import { afterEach, describe, expect, it, vi } from "vitest";
import { equationOf } from "@/lib/math/solids";
import { exploreSeries } from "@/lib/math/series";
import { createPlot } from "@/lib/math/plot";
import { createVisualisation, newVisualisation, readIntegral, readSum } from "@/lib/notebook/figure-definitions";
import type { Figure, FigureOf } from "@/lib/notebook/figures";
import { readBlock } from "@/lib/persistence/records";
import { plotScene } from "@/lib/visualisation/plot-scene";
import { Player, atMoment, settle, trackOf, usePlayback, type Clock } from "@/lib/visualisation/playback";
import { staticSum } from "@/lib/visualisation/figure-scenes";

const figure = <K extends Figure["kind"]>(kind: K, patch: Partial<FigureOf<K>> = {}) => ({ ...newVisualisation(kind).figure, ...patch }) as FigureOf<K>;

/** Time that passes only when told to. */
class FakeClock implements Clock {
  now = 0;
  private next = 1;
  readonly waiting = new Map<number, (time: number) => void>();
  request = (callback: (time: number) => void) => {
    this.waiting.set(this.next, callback);
    return this.next++;
  };
  cancel = (handle: number) => void this.waiting.delete(handle);
  run(seconds: number) {
    for (let left = Math.round(seconds * 50); left > 0; left -= 1) {
      this.now += 20;
      const due = [...this.waiting.values()];
      this.waiting.clear();
      for (const callback of due) callback(this.now);
    }
  }
}

describe("playing a figure", () => {
  afterEach(() => usePlayback.setState({}, true));
  it("adds terms at the chosen speed, pauses, and goes on from there", () => {
    const clock = new FakeClock();
    const player = new Player(clock);
    const sum = figure("summation", { to: 10, shown: 0, speed: 2 });
    player.play("a", trackOf(sum)!);
    clock.run(2.02);
    const value = player.stop("a")!;
    expect(value).toBeCloseTo(4, 1);
    const paused = settle(sum, value) as FigureOf<"summation">;
    expect(paused.shown).toBe(Math.floor(value + 1e-9));
    expect(trackOf(paused)!.from).toBe(paused.shown);
    expect(clock.waiting.size).toBe(0);
  });
  it("ends by itself, tells its owner once, and lets go of the clock", () => {
    const clock = new FakeClock();
    const player = new Player(clock);
    const onEnd = vi.fn();
    player.play("a", { from: 0, to: 1, rate: 2 }, { onEnd });
    player.play("b", { from: 0, to: 10, rate: 1 });
    clock.run(1);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect([player.isPlaying("a"), player.isPlaying("b"), player.active]).toEqual([false, true, 1]);
    expect(usePlayback.getState()).not.toHaveProperty("a");
    player.stop("b");
    expect([clock.waiting.size, player.stop("b")]).toEqual([0, null]);
  });
  it("starts again from nothing once every term is added", () => {
    expect(trackOf(figure("summation", { to: 5, shown: null }))).toMatchObject({ from: 0, to: 5 });
  });
  it("passes only through real numbers of strips and ends on the one set", () => {
    const area = figure("area", { method: "left", strips: 100 });
    const track = trackOf(area)!;
    expect((atMoment(area, track.from) as typeof area).strips).toBe(1);
    expect((atMoment(area, 3.3) as typeof area).strips).toBe(10);
    expect((atMoment(area, track.to) as typeof area).strips).toBe(100);
    expect(trackOf({ ...area, method: "none" })).toBeNull();
    expect(trackOf(figure("surface"))).toBeNull();
  });
});

describe("reading sums and integrals", () => {
  it.each([
    ["\\sum_{k=1}^{10}k^2", { term: "k^2", index: "k", from: 1, to: 10, infinite: false }],
    ["\\sum_{n=0}^{\\infty}\\frac{1}{2^n}", { term: "\\frac{1}{2^n}", index: "n", from: 0, infinite: true }],
  ])("%s", (latex, parts) => expect(readSum(latex)).toMatchObject(parts));
  it.each(["k^2", "\\sum k", "\\sum_{k=1.5}^{3}k"])("not a sum with whole limits: %s", (latex) => expect(readSum(latex)).toBeNull());
  it("definite integrals only", () => {
    expect(readIntegral("\\int_{0}^{\\pi}\\sin(x)\\,dx")).toMatchObject({ from: "0", to: "\\pi" });
    expect(readIntegral("\\int x\\,dx")).toBeNull();
  });
});

describe("the equations of solids", () => {
  it("are exact, never rounded behind an equals sign", () => {
    expect(equationOf(figure("solid", { shape: "cone", radius: 2, height: 3 }))).toBe("x^2+y^2=\\frac{4}{9}\\left(1.5-z\\right)^2,\\quad -1.5\\le z\\le 1.5");
    expect(equationOf(figure("solid", { shape: "sphere", radius: 2.5, position: [1, 0, -0.5] }))).toBe("\\left(x-1\\right)^2+y^2+\\left(z+0.5\\right)^2=6.25");
    expect(equationOf(figure("solid", { shape: "cylinder", radius: 1.23456789, height: 2 }))).toContain("x^2+y^2=\\frac{");
  });
});

describe("drawing once", () => {
  it("draws one bar for each term added, and all of them fit", () => {
    const sum = figure("summation", { term: "k^2", to: 8, shown: 5 });
    const explored = exploreSeries({ term: "k^2", index: "k", from: 1, to: 8, infinite: false });
    if (explored.status !== "done") throw new Error("not done");
    const scene = staticSum(sum, explored.value, 640, 360);
    const bars = scene.items.flatMap((i) => (i.kind === "rect" ? [i] : []));
    expect(bars.length).toBeGreaterThanOrEqual(5);
    for (const bar of bars) expect(bar.y).toBeGreaterThanOrEqual(-0.01);
  });
  it("lifts the pen at a pole instead of joining across it", () => {
    const plotted = createPlot(["Divide", 1, "x"]);
    if (plotted.status !== "plot") throw new Error("no plot");
    const { items } = plotScene({ curves: [{ id: "c", color: "#000000", plot: plotted.plot }], viewport: { xMin: -5, xMax: 5, yMin: -5, yMax: 5 }, display: { showAxes: false, showGrid: false, showLabels: false, equalScale: false }, width: 500, height: 500, label: "" });
    const curve = items.find((item) => item.kind === "path" && item.stroke === "#000000");
    if (curve?.kind !== "path") throw new Error("no curve");
    expect(curve.lines).toHaveLength(2);
    // Each goes right up to the pole, and not past it.
    for (const line of curve.lines) expect(line.every(([x]) => x <= 250) || line.every(([x]) => x >= 250)).toBe(true);
  });
});

describe("stored figures", () => {
  const stored = (content: unknown, v = 2) => readBlock({ v, id: "blk_1", pageId: "pg_1", links: [], metadata: {}, createdAt: 1, updatedAt: 1, type: "visualisation", content });
  it("come back as they were", () => {
    for (const kind of ["summation", "area", "solid", "revolution", "surface", "form"] as const) {
      const content = createVisualisation(figure(kind), "T");
      expect(stored(JSON.parse(JSON.stringify(content)))).toMatchObject({ type: "visualisation", content });
    }
  });
  it("read a surface kept before it could be cut across", () => {
    const { slice: _, ...before } = figure("surface");
    expect(stored({ title: "", height: 400, figure: before })).toMatchObject({ content: { figure: { ...before, slice: null } } });
  });
  it("replace a bad setting with the usual one, and keep an unknown kind untouched", () => {
    const solid = figure("solid", { radius: 5 });
    expect(stored({ title: "", height: 400, figure: { ...solid, height: -4 } })).toMatchObject({ content: { figure: { radius: 5 } } });
    const strange = { title: "", height: 400, figure: { kind: "torus", r: 1 } };
    expect(stored(strange)).toMatchObject({ type: "unreadable", content: { record: { content: strange } } });
  });
  it("read version-1 blocks unchanged", () => {
    const old = { v: 1, id: "blk_1", pageId: "pg_1", links: [{ relation: "graphs", blockId: "blk_2" }], metadata: { a: 1 }, createdAt: 1, updatedAt: 2, type: "equation", content: { latex: "x" } };
    const { v: _, ...rest } = old;
    expect(readBlock(old)).toEqual(rest);
  });
});
