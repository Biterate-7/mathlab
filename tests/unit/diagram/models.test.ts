import { describe, expect, it } from "vitest";
import { MODELS, areaEquation, branchChanged, drawModel, gripPulled, modelMeasures, outcomesOf, slotShaded, slotWritten, tableTotals, withBarParts, withDepth, withEdges, withEvenParts, withTableSize, withWays, type ModelName } from "@/lib/diagram/models";
import type { AreaModel, Bars, Model, NumberLine, Tree, TwoWayTable, Venn } from "@/lib/diagram/model";

const model = <T extends Model>(name: ModelName, ...rest: unknown[]): T => ({ id: "m", name: "", labels: {}, ...(MODELS[name] as (...a: unknown[]) => object)([0, 0], ...rest) }) as unknown as T;
const facts = (one: Model) => Object.fromEntries(modelMeasures(one).map((m) => [m.part, m.latex]));
const textIn = (one: Model) => drawModel(one, 40).items.flatMap((item) => (item.kind === "text" ? [item.text] : []));
const written = <T extends Model>(one: T, entries: Record<string, string>): T => Object.entries(entries).reduce((m, [key, text]) => slotWritten(m, key, text) as T, one);

describe("every model", () => {
  it.each(Object.keys(MODELS) as ModelName[])("%s draws itself, with places to write that lie where it is", (name) => {
    const one = model(name);
    const { items, slots, grips } = drawModel(one, 40);
    expect(items.length).toBeGreaterThan(1);
    expect(new Set(slots.map((slot) => slot.key)).size).toBe(slots.length);
    for (const { outline } of slots) for (const [x, y] of outline) expect(Math.abs(x) < 400 && Math.abs(y) < 400).toBe(true);
    // Whatever can be written in keeps what is written, and nothing else changes size or place.
    for (const slot of slots.filter((s) => s.text !== null)) {
      const next = slotWritten(one, slot.key, " 7 ");
      expect(drawModel(next, 40).slots.find((s) => s.key === slot.key)?.text, slot.key).toBe("7");
      expect([next.x, next.y, next.width, next.height]).toEqual([one.x, one.y, one.width, one.height]);
    }
    for (const grip of grips) expect(gripPulled(one, grip.key, [grip.at[0], grip.at[1]], 40).kind).toBe(one.kind);
  });
});

describe("bar models", () => {
  it("are as long as the numbers in them", () => {
    const bars = model<Bars>("comparison-bars", [5, 3]);
    const next = written(bars, { "part:0:0": "10" });
    expect(next.rows.map((row) => row.parts[0]!.size)).toEqual([5, 3]);
    const whole = written(model<Bars>("part-whole-bars", [6, 4]), { "part:1:0": "12" });
    expect(whole.rows[1]!.parts.map((p) => p.size)).toEqual([12, 4]);
  });
  it("say what is shaded, and what they come to", () => {
    expect(facts(model("fraction-bar", [3, 4]))).toMatchObject({ "shaded:0": "\\frac{3}{4}=75\\%" });
    expect(facts(slotShaded(model("fraction-bar", [3, 4]), "part:0:3"))).toMatchObject({ "shaded:0": "\\frac{4}{4}=100\\%" });
    expect(facts(model("part-whole-bars", [6, 4]))).toMatchObject({ "total:1": "10" });
    expect(facts(written(model("part-whole-bars"), { "part:1:0": "x", "part:1:1": "2x" }))).toMatchObject({ "total:1": "3x" });
  });
  it("can have more parts, and even ones", () => {
    const bar = withBarParts(model<Bars>("fraction-bar", [1, 3]), 0, 5);
    expect(bar.rows[0]!.parts).toHaveLength(5);
    const pulled = gripPulled(bar, "part:0:0", [-100, 0], 40) as Bars;
    expect(pulled.rows[0]!.parts[0]!.size + pulled.rows[0]!.parts[1]!.size).toBeCloseTo(2);
    expect(new Set(withEvenParts(pulled, 0).rows[0]!.parts.map((p) => p.size.toFixed(6))).size).toBe(1);
  });
});

describe("area models", () => {
  it("multiply out what is along their sides", () => {
    const area = model<AreaModel>("area-model", [], [["x", "3"], ["x", "2"]]);
    expect(textIn(area)).toEqual(expect.arrayContaining(["x²", "3x", "2x", "6"]));
    expect(areaEquation(area)).toBe("\\left(x+3\\right)\\left(x+2\\right)=x^{2}+5x+6");
    expect(facts(area)).toEqual({ sum: "x^{2}+5x+6" });
    expect(areaEquation(withEdges(area, "columns", "2x - 1")!)).toBe("\\left(2x-1\\right)\\left(x+2\\right)=2x^{2}+3x-2");
    expect(withEdges(area, "columns", "sin x")).toBeNull();
  });
  it("multiply numbers in parts", () => {
    const area = model<AreaModel>("area-model", [], [["20", "3"], ["10", "4"]]);
    expect(textIn(area)).toEqual(expect.arrayContaining(["200", "30", "80", "12"]));
    expect(facts(area)).toEqual({ sum: "322" });
  });
  it("show a fraction of a fraction", () => expect(facts(model("fraction-product", [2, 3, 3, 4]))).toEqual({ overlap: "\\frac{2}{3}\\times\\frac{3}{4}=\\frac{6}{12}=\\frac{1}{2}" }));
});

describe("number lines", () => {
  it("catch a mark on the divisions", () => {
    const line: NumberLine = { ...model<NumberLine>("number-line", [0, 10, 1]), marks: [{ value: 3, text: "" }] } as NumberLine;
    const [from, to] = [drawModel(line, 40).grips[0]!.at, drawModel({ ...line, marks: [{ ...line.marks[0]!, value: 7 }] }, 40).grips[0]!.at];
    expect((gripPulled(line, "mark:0", [to[0] + 2, from[1]], 40) as NumberLine).marks[0]!.value).toBe(7);
    expect((gripPulled(line, "mark:0", [9999, from[1]], 40) as NumberLine).marks[0]!.value).toBe(10);
  });
  it("say how far a jump goes", () => {
    const line = { ...model<NumberLine>("number-line", [-5, 5, 1]), jumps: [{ from: 2, to: -1, text: "" }] };
    expect(textIn(line)).toContain("−3");
  });
});

describe("sets, tables and trees", () => {
  it("count what is in a Venn diagram", () => {
    const venn = written(model<Venn>("venn"), { "entry:0": "12", "entry:01": "5", "entry:1": "8", "entry:": "3" });
    expect(facts(venn)).toMatchObject({ "set:0": "17", "set:1": "13", union: "25", total: "28" });
    expect(facts(written(venn, { "entry:0": "x" }))).toEqual({});
    expect((slotShaded(venn, "entry:01") as Venn).shaded).toEqual(["01"]);
  });
  it("add up a table, and work with gaps in it", () => {
    const table = written(model<TwoWayTable>("two-way-table"), { "cell:0:0": "12", "cell:0:1": "8", "cell:1:0": "5", "cell:1:1": "15" });
    expect(tableTotals(table)).toEqual({ rows: ["20", "20"], columns: ["17", "23"], all: "40" });
    expect(tableTotals(written(table, { "cell:0:0": "" })).all).toBe("");
    const wider = withTableSize(table, 2, 3);
    expect(wider.cells).toEqual([["12", "8", ""], ["5", "15", ""]]);
    expect(withTableSize(wider, 1, 2).cells).toEqual([["12", "8"]]);
  });
  it("multiply along a tree and check each split", () => {
    const tree = model<Tree>("tree", [2, 2]);
    const branches = branchChanged(branchChanged(tree.branches, "0", (b) => ({ ...b, chance: "3/5" })), "1", (b) => ({ ...b, chance: "2/5" }));
    expect(outcomesOf(branches)).toHaveLength(4);
    expect(outcomesOf(branches).map((o) => o.chance)).toEqual(["3/10", "3/10", "1/5", "1/5"]);
    expect(outcomesOf(branchChanged(withDepth(branches, 1), "0", (b) => ({ ...b, chance: "0.6" })))[0]!.chance).toBe("0.6");
    expect(facts({ ...tree, branches })).toEqual({ sums: "\\text{adds up to }1" });
    expect(facts({ ...tree, branches: branchChanged(branches, "0", (b) => ({ ...b, chance: "1/2" })) }).sums).toMatch(/one adds up to .*9.*10/);
  });
  it("can have more stages and more branches", () => {
    const tree = model<Tree>("tree", [1, 2]);
    expect(outcomesOf(withDepth(tree.branches, 3))).toHaveLength(8);
    expect(outcomesOf(withWays(withDepth(tree.branches, 2), 3))).toHaveLength(9);
    expect(withDepth(tree.branches, 0)).toEqual([]);
  });
});
