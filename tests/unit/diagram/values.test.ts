import { describe, expect, it } from "vitest";
import { Draft, named } from "@/lib/diagram/edit";
import { measuresOf } from "@/lib/diagram/measure";
import { newDiagram, type Diagram } from "@/lib/diagram/model";
import { resolve } from "@/lib/diagram/resolve";
import { answerTo, calculationWith, canCalculateWith, filledIn, freeSymbol, measuredBy } from "@/lib/diagram/values";
import type { CalculationResult } from "@/lib/math/types";
import { math } from "../words-kit";
import { none } from "./kit";

/** Triangle ABC with a right angle at B, 4 along and 3 up, and a slanted segment DE. */
function sample() {
  const draft = new Draft(none);
  const triangle = draft.polygon([[0, 0], [4, 0], [4, 3]]);
  draft.segment(draft.point([1, 1]), draft.point([2, 2]));
  const diagram: Diagram = { ...newDiagram(), objects: draft.objects, constraints: draft.constraints };
  const measure = (part: string) => measuresOf(diagram, resolve(diagram.objects), triangle).find((m) => m.part === part)!;
  return { diagram, triangle, measure };
}
const worked = async (latex: string) => {
  const result = (await math("evaluate", { latex, angleUnit: "degrees" })) as CalculationResult;
  return result.status === "value" ? (result.value.exact ?? result.value.decimal?.latex) : result.status;
};

describe("a calculation that reads a diagram", () => {
  it("knows sides, angles and coordinates by their letters", async () => {
    const { diagram } = sample();
    const { latex, used, isRounded } = filledIn("\\frac{1}{2}\\times AB\\times BC", diagram, []);
    expect(used.map((u) => [u.symbol, u.latex])).toEqual([["AB", "4"], ["BC", "3"]]);
    expect(isRounded).toBe(false);
    expect(await worked(latex)).toBe("6");
    expect(await worked(filledIn("\\angle ABC+\\angle BCA+\\angle CAB", diagram, []).latex)).toMatch(/^180/);
    expect(filledIn("x_{C}+y_C", diagram, []).used.map((u) => u.name)).toEqual(["x-coordinate of C", "y-coordinate of C"]);
  });
  it("keeps roots exact", async () => expect(await worked(filledIn("DE^2", sample().diagram, []).latex)).toBe("2"));
  it("uses the letters it was given, and leaves what is being worked out alone", async () => {
    const { diagram, triangle } = sample();
    const names = [{ symbol: "A", id: triangle, part: "area" }];
    expect(await worked(filledIn("2A", diagram, names).latex)).toBe("12");
    expect(filledIn("A=\\frac{1}{2}AB", diagram, names).used.map((u) => u.symbol)).toEqual(["AB"]);
    expect(filledIn("\\sin A_1", diagram, names).used).toEqual([]);
  });
  it("follows the shape, and says when what it read has gone", () => {
    const { diagram, triangle } = sample();
    const names = [{ symbol: "A", id: triangle, part: "area" }];
    const bigger = { ...diagram, objects: diagram.objects.map((o) => (o.kind === "point" && o.name === "C" ? { ...o, at: { by: "free" as const, x: 4, y: 6 } } : o)) };
    expect(filledIn("A", bigger, names).latex).toContain("12");
    expect(filledIn("A", { ...diagram, objects: [] }, names)).toMatchObject({ missing: ["A"], used: [] });
  });
  it("starts from a measurement, which it names only if its letters don’t", () => {
    const { triangle, measure } = sample();
    expect(calculationWith("d", triangle, measure("side:0"))).toMatchObject({ content: { latex: "AB", angleUnit: "degrees" }, metadata: {} });
    const area = calculationWith("d", triangle, measure("area"));
    expect(measuredBy({ links: area.links!, metadata: area.metadata! })).toEqual({ blockId: "d", names: [{ symbol: "A", id: triangle, part: "area" }] });
    expect(freeSymbol(measure("area"), [{ symbol: "A", id: "", part: "" }, { symbol: "A_2", id: "", part: "" }])).toBe("A_3");
    expect(measuredBy({ links: [], metadata: {} })).toBeNull();
    expect(measuredBy({ links: [{ relation: "measures", blockId: "d" }], metadata: { measures: "nonsense" } })).toEqual({ blockId: "d", names: [] });
  });
  it("marks an answer that came from a rounded length, and never calls it exact", () => {
    const exact = { status: "value" as const, value: { exact: "\\frac{1}{3}", decimal: { latex: "0.333", relation: "≈" as const }, note: null } };
    expect(answerTo(exact as never, true)).toMatchObject({ value: { exact: null, decimal: { latex: "0.333", relation: "≈" } } });
    expect(answerTo(exact as never, false)).toBe(exact);
  });
  it("goes on by letter after a point is renamed", () => {
    const { diagram } = sample();
    const c = diagram.objects.find((o) => o.name === "C")!.id;
    const next = named(diagram, c, "P");
    expect(filledIn("BP", { ...diagram, ...next }, []).used).toMatchObject([{ symbol: "BP", latex: "3" }]);
  });
  it("won’t calculate with a pair of coordinates or an upright line’s gradient", () => {
    const { diagram } = sample();
    const all = measuresOf(diagram, resolve(diagram.objects), diagram.objects.find((o) => o.kind === "line")!.id);
    expect(all.filter(canCalculateWith).map((m) => m.part)).toEqual(["length", "gradient", "direction"]);
  });
});
