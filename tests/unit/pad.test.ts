import { describe, expect, it, vi } from "vitest";
import { shortened } from "@/lib/sketch/describe";
import { Pad, type Paper } from "@/lib/sketch/pad";
import { readDrawing, type DrawingResult } from "@/lib/sketch/propose";
import type { Candidate, Drawing, Manner } from "@/lib/sketch/reconstruct";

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

describe("a drawing that goes straight on the graph", () => {
  function quickPad(read = (drawing: Drawing) => Promise.resolve(readDrawing(drawing))) {
    const put: { latex: string[]; isAgain: boolean }[] = [];
    const takeBack = vi.fn();
    let manner: Manner = "smart";
    const pad = new Pad(read, () => {}, { manner: () => manner, quick: { isOn: () => true, put: (curves, isAgain) => void put.push({ latex: curves.map((c) => c.latex), isAgain }), takeBack } });
    pad.attach(flat);
    return { pad, put, takeBack, choose: (next: Manner) => { manner = next; pad.readAgain(); } };
  }
  const kept = (pad: Pad) => vi.waitFor(() => expect(pad.store.getState().phase).toBe("kept"));

  it("is read by itself once the finger has been lifted for a moment", async () => {
    const { pad, put } = quickPad();
    line(pad);
    expect(pad.isQuick).toBe(true);
    pad.lift();
    expect(put).toEqual([]);
    await kept(pad);
    expect(put).toEqual([{ latex: [expect.stringContaining("0.5x")], isAgain: false }]);
    expect(pad.strokes).toEqual([]);
    // The next line can be drawn at once.
    expect(pad.state).toBe("none");
  });
  it("shows a straight line only as far as it was drawn, and all of it when asked", async () => {
    const { pad, put } = quickPad();
    line(pad);
    pad.finish();
    await kept(pad);
    expect(put[0]!.latex[0]).toContain("cases");
    pad.cut(false);
    expect(put[1]).toEqual({ latex: ["y=0.5x"], isAgain: true });
  });
  it("goes on as one line if the finger is lost and found again", async () => {
    const { pad, put } = quickPad();
    for (let left = 0; left <= 200; left += 5) {
      pad.ink({ left, top: left / 2 }, left * 5);
      if (left === 100) pad.lift();
    }
    expect(pad.strokes).toHaveLength(1);
    pad.lift();
    await kept(pad);
    expect(put).toHaveLength(1);
  });
  it("gives back the drawing as it was, and then waits to be told", async () => {
    const { pad, put, takeBack } = quickPad();
    for (let left = 0; left <= 200; left += 5) pad.ink({ left, top: left / 2 + 6 * Math.sin(left / 25) }, left);
    const drawn = pad.strokes;
    pad.finish();
    await kept(pad);
    pad.revert();
    expect(takeBack).toHaveBeenCalledOnce();
    expect(pad.strokes).toEqual(drawn);
    expect(pad).toMatchObject({ state: "inked", isQuick: false });
    pad.finish("smooth");
    await kept(pad);
    expect(put).toHaveLength(2);
    expect(pad.shown[0]!.id).toBe("spline");
  });
  it("is read again when another manner is chosen, in the same place", async () => {
    const { pad, put, choose } = quickPad();
    line(pad);
    pad.finish();
    await kept(pad);
    choose("smooth");
    await vi.waitFor(() => expect(put).toHaveLength(2));
    expect(put[1]!.isAgain).toBe(true);
    pad.choose(0, 1);
    expect(put[2]).toMatchObject({ isAgain: true });
  });
  it("loses neither of two lines drawn right after one another", async () => {
    const answers: (() => void)[] = [];
    const { pad, put } = quickPad((drawing) => new Promise((resolve) => answers.push(() => resolve(readDrawing(drawing)))));
    line(pad);
    pad.finish();
    line(pad, 120);
    pad.finish();
    answers.forEach((answer) => answer());
    await kept(pad);
    expect(put.map((p) => p.isAgain)).toEqual([false, false]);
  });
  it("forgets a slip of the finger", async () => {
    const { pad, put } = quickPad(() => Promise.resolve({ status: "issue", issue: { code: "unsupported", message: "Too short" } } as DrawingResult));
    line(pad, 10);
    pad.finish();
    await vi.waitFor(() => expect(pad.store.getState().phase).toBe("none"));
    line(pad, 200);
    pad.finish();
    // What was drawn on purpose isn’t thrown away.
    await vi.waitFor(() => expect(pad.store.getState()).toMatchObject({ phase: "inked", problem: "Too short" }));
    expect(put).toEqual([]);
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
