import { describe, expect, it, vi } from "vitest";
import { shortened } from "@/lib/sketch/describe";
import { Pad, type Paper } from "@/lib/sketch/pad";
import { readDrawing } from "@/lib/sketch/propose";
import type { Candidate } from "@/lib/sketch/reconstruct";

const L = String.raw;
/** Two hundred pixels to four units, and how near the hand is for the third. */
const inSpace: Paper = { place: (at, nearer) => [at.left / 50, at.top / 50, nearer], unit: () => [0.02, 0.02, 0.02] };
const flat: Paper = { place: (at) => [at.left / 50, at.top / 50], unit: () => [0.02, 0.02] };

function padOn(paper: Paper, onKeep: (curves: Candidate[]) => boolean | void = () => {}) {
  const pad = new Pad((drawing) => Promise.resolve(readDrawing(drawing)), onKeep);
  pad.attach(paper);
  return pad;
}
const line = (pad: Pad, to = 200) => { for (let left = 0; left <= to; left += 5) pad.ink({ left, top: left / 2 }, left); };
const waiting = (pad: Pad) => vi.waitFor(() => expect(pad.store.getState().phase).toBe("waiting"));

describe("how near a drawing hand is", () => {
  const depths = (reach: (i: number) => number) => {
    const pad = padOn(inSpace);
    for (let i = 0; i < 90; i += 1) pad.ink({ left: i, top: 0 }, i * 33, reach(i));
    return pad.strokes[0]!.map((dot) => dot[2]!);
  };
  it("counts for nothing while the hand only trembles", () => {
    expect(depths((i) => 100 * (1 + 0.04 * Math.sin(i * 1.7))).every((z) => z === 0)).toBe(true);
  });
  it("follows a hand that comes nearer, without a jump", () => {
    const z = depths((i) => 100 * Math.exp((0.5 * i) / 89));
    expect(z.at(-1)).toBeGreaterThan(0.3);
    expect(z.at(-1)).toBeLessThan(0.5);
    expect(Math.max(...z.slice(1).map((v, i) => Math.abs(v - z[i]!)))).toBeLessThan(0.02);
  });
  it("is always nothing for a mouse", () => expect(depths(() => 0).every((z) => z === 0)).toBe(true));
  it("starts afresh with each line", () => {
    const pad = padOn(inSpace);
    for (let i = 0; i < 60; i += 1) pad.ink({ left: i, top: 0 }, i, 100 + i);
    pad.lift();
    pad.ink({ left: 0, top: 9 }, 100, 180);
    expect(pad.strokes[1]![0]![2]).toBe(0);
  });
});

describe("a drawing until it is decided on", () => {
  it("goes nowhere before it is kept, and is gone once it is", async () => {
    const kept: Candidate[][] = [];
    const pad = padOn(flat, (curves) => void kept.push(curves));
    line(pad);
    pad.finish();
    await waiting(pad);
    expect(kept).toEqual([]);
    pad.finish();
    expect(kept).toHaveLength(1);
    expect(pad.store.getState().phase).toBe("none");
  });
  it("stays if nothing can be made of it", async () => {
    const pad = padOn(flat, () => false);
    line(pad);
    pad.finish();
    await waiting(pad);
    pad.keep();
    expect(pad.store.getState().phase).toBe("waiting");
  });
  it("can’t be kept twice while something is being made of it", async () => {
    const onKeep = vi.fn(() => false);
    const pad = padOn(flat, onKeep);
    line(pad);
    pad.finish();
    await waiting(pad);
    let done = () => {};
    const making = pad.while(new Promise<void>((resolve) => { done = resolve; }));
    pad.keep();
    expect(onKeep).not.toHaveBeenCalled();
    done();
    await making;
    expect(pad.store.getState().isMaking).toBe(false);
  });
  it("is still thrown away if that is asked while it is being read", async () => {
    let answer = (_: ReturnType<typeof readDrawing>) => {};
    const pad = new Pad(() => new Promise((resolve) => { answer = resolve; }), () => {});
    pad.attach(flat);
    line(pad);
    pad.finish();
    const drawing = { strokes: pad.strokes, unit: [0.02, 0.02] };
    pad.clear();
    answer(readDrawing(drawing));
    await Promise.resolve();
    expect(pad.store.getState()).toMatchObject({ phase: "none", curves: [] });
  });
});

describe("a long equation on one line", () => {
  const pieces = (n: number, name = "t") => L`\begin{cases}${Array.from({ length: n }, (_, i) => `${i}${name} & ${i}\\le ${name}<${i + 1}`).join(L`\\ `)}\end{cases}`;
  it("is written out if it is short", () => {
    expect(shortened("y=x^2")).toEqual({ latex: "y=x^2", pieces: null });
    expect(shortened(`y=${pieces(2, "x")}`).pieces).toBeNull();
  });
  it("is named, with its number of pieces, if it isn’t", () => {
    expect(shortened(`y=${pieces(4, "x")}`)).toEqual({ latex: "y", pieces: 4 });
    expect(shortened(L`\left(${pieces(5)},\ ${pieces(5)}\right),\ 0\le t\le 5`)).toEqual({ latex: L`\left(x\left(t\right),\ y\left(t\right)\right)`, pieces: 5 });
    expect(shortened(L`\left(${pieces(5)},\ ${pieces(5)},\ ${pieces(5)}\right),\ 0\le t\le 5`).latex).toContain(L`z\left(t\right)`);
  });
});
