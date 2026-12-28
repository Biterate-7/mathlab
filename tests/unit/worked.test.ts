import { describe, expect, it } from "vitest";
import { fitGraph } from "@/lib/graph/fit";
import { figureDefinitions } from "@/lib/notebook/figure-definitions";
import type { FigureKind, FigureOf } from "@/lib/notebook/figures";
import { workOut } from "@/lib/visualisation/worked";
import { areaOf, graphOf } from "@/lib/words/drawings";
import { math } from "./words-kit";

const worked = <K extends FigureKind>(kind: K, patch: Partial<FigureOf<K>>) => workOut({ ...figureDefinitions[kind].create(), ...patch } as FigureOf<K>, math);
const facts = async (work: ReturnType<typeof workOut>) => Object.fromEntries((await work).facts.map((f) => [f.name, f.latex]));

describe("what figures say about themselves", () => {
  it("adds up a sum", async () => {
    expect(await facts(worked("summation", { term: "k^2" }))).toMatchObject({ Total: "\\sum_{k=1}^{10}k^2=385" });
  });
  it("reports convergence as the engine settled it, never from partial sums", async () => {
    const harmonic = await worked("summation", { term: "\\frac{1}{k}", to: 20, infinite: true, view: "partial-sums" });
    expect(harmonic.notes[0]).toMatch(/^The series diverges\./);
    expect(harmonic.facts.map((f) => f.name)).toEqual(["Sum of the terms drawn"]);
  });
  it("compares strips with the exact integral", async () => {
    const found = await facts(worked("area", { expression: "x^2", from: "0", to: "2", method: "midpoint", strips: 20 }));
    expect(found.Integral).toContain("\\frac{8}{3}");
    expect(found["20 midpoint rectangles"]).toMatch(/2\.665.*off by/);
  });
  it("counts area below the axis both ways", async () => {
    const below = await worked("area", { expression: "x", from: "-1", to: "1" });
    expect(below.facts.map((f) => f.name)).toEqual(["Integral", "Total area"]);
  });
  it("measures a sphere of radius 4", async () => {
    const found = await facts(worked("solid", { shape: "sphere", radius: 4 }));
    expect(found.Volume).toContain("\\frac{256\\pi}{3}");
    expect(found["Surface area"]).toContain("64\\pi");
    expect(found.Equation).toBe("x^2+y^2+z^2=16");
  });
  it("measures the solid a region makes", async () => {
    expect((await facts(worked("revolution", { expression: "\\sqrt{x}", from: "0", to: "4" }))).Volume).toContain("8\\pi");
  });
  it("says what it can’t draw", async () => {
    expect((await worked("surface", { expression: "x^2+y^2+z^2=1" })).issue?.message).toContain("Only surfaces");
  });
});

describe("pictures asked for in words", () => {
  it("takes the function out of an integral", async () => {
    expect(await areaOf("\\int_{0}^{1}x^3\\,dx", "0", "2", math)).toMatchObject({ expression: "x^3", from: "0", to: "2" });
  });
  it("refuses what can’t be graphed, showing it as mathematics", async () => {
    await expect(graphOf("\\int_0^x", math)).rejects.toThrow(/^\$\\int_0\^x\$ can’t be graphed: /);
  });
  it("chooses a view that can be used even with nothing to go on", () => {
    const { viewport } = fitGraph([], null);
    expect(viewport.xMax).toBeGreaterThan(viewport.xMin);
    expect(viewport.yMax).toBeGreaterThan(viewport.yMin);
  });
});
