import { describe, expect, it } from "vitest";
import { buildContext } from "@/lib/commands/context";
import { ResultStore } from "@/lib/commands/results";
import type { FigureOf } from "@/lib/notebook/figures";
import { newVisualisation } from "@/lib/notebook/figure-definitions";
import { call, finish, lastResults, notebook, uses } from "./command-kit";

type Book = Awaited<ReturnType<typeof notebook>>;
const only = <K extends "summation" | "area" | "solid" | "revolution" | "surface">(nb: Book, kind: K) => {
  const found = nb.only("visualisation").filter((b) => b.content.figure.kind === kind);
  expect(found).toHaveLength(1);
  return { block: found[0]!, figure: found[0]!.content.figure as FigureOf<K> };
};
/** Runs one tool and hands back what Claude was told. */
async function tell(nb: Book, ...calls: ReturnType<typeof call>[]) {
  let told: ReturnType<typeof lastResults> = [];
  nb.script.add(uses(...calls), (request) => {
    told = lastResults(request);
    return uses(finish("Done."));
  });
  await nb.run("Do it");
  return told;
}

describe("creating visualisations", () => {
  it("shows a sum from an equation on the page and links back to it", async () => {
    const nb = await notebook();
    const id = nb.equation("\\sum_{k=1}^{10}k^2");
    const [told] = await tell(nb, call("create_summation", { sum: id }));
    const { block, figure } = only(nb, "summation");
    expect(figure).toMatchObject({ term: "k^2", index: "k", from: 1, to: 10, infinite: false, view: "terms", shown: null });
    expect(block.links).toEqual([{ relation: "visualises", blockId: id }]);
    expect(nb.blocks().map((b) => b.id)).toEqual([id, block.id]);
    expect(told).toMatchObject({ is_error: false, value: { added: block.id, worked_out: { total: "385", total_is_exact: true } } });
  });
  it("reports convergence as the engine settled it, never from partial sums", async () => {
    const nb = await notebook();
    const [harmonic] = await tell(nb, call("create_summation", { sum: "\\sum_{k=1}^{\\infty}\\frac{1}{k}" }));
    expect(harmonic!.value.worked_out.convergence).toMatchObject({ verdict: "diverges", sum_of_the_series: null });
    expect(harmonic!.value.worked_out).toHaveProperty("sum_of_the_terms_drawn_only");
  });
  it("shows an integral with the strips asked for, from a graph or a written function", async () => {
    const nb = await notebook();
    const id = nb.equation("\\int_{0}^{2}x^2\\,dx");
    const [told] = await tell(nb, call("create_integral", { function: id, method: "midpoint", strips: 20 }));
    expect(only(nb, "area").figure).toMatchObject({ expression: "x^2", from: "0", to: "2", method: "midpoint", strips: 20 });
    expect(told!.value.worked_out.signed_area).toMatchObject({ latex: "\\frac{8}{3}", exact: true });
    expect(told!.value.worked_out.approximations.sums.midpoint.sum).toBeCloseTo(8 / 3, 2);
  });
  it("asks for limits when there are none", async () => {
    const nb = await notebook();
    const [told] = await tell(nb, call("create_integral", { function: nb.equation("f(x)=x^2") }));
    expect(told).toMatchObject({ is_error: true, value: expect.stringContaining("Both limits") });
    expect(nb.only("visualisation")).toHaveLength(0);
  });
  it("creates a sphere of radius 4 with its volume and surface area from the engine", async () => {
    const nb = await notebook();
    const [told] = await tell(nb, call("create_solid", { shape: "sphere", radius: 4 }));
    expect(only(nb, "solid").figure).toMatchObject({ shape: "sphere", radius: 4 });
    expect(told!.value.worked_out).toMatchObject({ volume: { latex: "\\frac{256\\pi}{3}" }, surface_area: { latex: "64\\pi" }, equation: "x^2+y^2+z^2=16" });
  });
  it("asks for a missing size, and refuses impossible ones", async () => {
    const nb = await notebook();
    const told = await tell(nb, call("create_solid", { shape: "cylinder", radius: 2 }), call("create_solid", { shape: "sphere", radius: -1 }), call("create_solid", { shape: "sphere", radius: 2, cross_section: 9 }));
    expect(told.map((t) => t.is_error)).toEqual([true, true, true]);
    expect(told[0]!.value).toContain("height");
    expect(nb.blocks()).toHaveLength(0);
  });
  it("turns the region of an existing visualisation, keeping its function and limits", async () => {
    const nb = await notebook();
    await tell(nb, call("create_integral", { function: "\\sqrt{x}", from: "0", to: "4" }));
    const { block } = only(nb, "area");
    const [told] = await tell(nb, call("create_revolution", { function: block.id }));
    const made = only(nb, "revolution");
    expect(made.figure).toMatchObject({ expression: "\\sqrt{x}", from: "0", to: "4", axis: "x", angle: 360 });
    expect(made.block.links).toEqual([{ relation: "visualises", blockId: block.id }]);
    expect(told!.value.worked_out.volume).toMatchObject({ latex: "8\\pi", exact: true });
    expect(only(nb, "area").block.id).toBe(block.id);
  });
  it("draws a surface, and says plainly what it can’t draw", async () => {
    const nb = await notebook();
    const told = await tell(nb, call("create_surface", { function: "x^2-y^2", x_range: [-2, 2] }), call("create_surface", { function: "x^2+y^2+z^2=1" }));
    expect(only(nb, "surface").figure).toMatchObject({ expression: "x^2-y^2", xRange: [-2, 2], yRange: [-3, 3] });
    expect(told[1]).toMatchObject({ is_error: true, value: expect.stringContaining("Only surfaces") });
  });
  it("won’t add the same picture twice", async () => {
    const nb = await notebook();
    await tell(nb, call("create_solid", { shape: "cube", width: 3 }));
    const [told] = await tell(nb, call("create_solid", { shape: "cube", width: 3 }));
    expect(told).toMatchObject({ is_error: true, value: expect.stringContaining("already shows exactly this") });
    only(nb, "solid");
  });
  it("offers shapes only for sums that have them", async () => {
    const nb = await notebook();
    const told = await tell(nb, call("create_summation", { sum: "\\sum_{k=1}^{6}(2k-1)", view: "geometric" }), call("create_summation", { sum: "\\sum_{k=1}^{6}k^3", view: "geometric" }));
    expect(told.map((t) => t.is_error)).toEqual([false, true]);
    expect(only(nb, "summation").figure.view).toBe("geometric");
  });
});

describe("changing visualisations", () => {
  it("makes it 100 rectangles without touching the function, limits or method", async () => {
    const nb = await notebook();
    await tell(nb, call("create_integral", { function: "x^2", from: "0", to: "2", method: "left", strips: 10 }));
    const { block, figure } = only(nb, "area");
    await tell(nb, call("update_visualisation", { block_id: block.id, strips: 100 }));
    const after = only(nb, "area");
    expect(after.block.id).toBe(block.id);
    expect(after.figure).toEqual({ ...figure, strips: 100 });
  });
  it("changes a radius, keeps a cut in proportion, and can be undone", async () => {
    const nb = await notebook();
    await tell(nb, call("create_solid", { shape: "sphere", radius: 4, cross_section: 2 }));
    const { block, figure } = only(nb, "solid");
    const [told] = await tell(nb, call("update_visualisation", { block_id: block.id, radius: 6 }));
    expect(only(nb, "solid").figure).toEqual({ ...figure, radius: 6, section: 3 });
    expect(told!.value.worked_out.volume.latex).toBe("288\\pi");
    nb.center.undo(nb.last().id);
    expect(only(nb, "solid").figure).toEqual(figure);
  });
  it("increases an upper limit and shows the whole new sum", async () => {
    const nb = await notebook();
    await tell(nb, call("create_summation", { sum: "\\sum_{k=1}^{10}k", terms_added: 4 }));
    const { block } = only(nb, "summation");
    await tell(nb, call("update_visualisation", { block_id: block.id, to: "20" }));
    expect(only(nb, "summation").figure).toMatchObject({ from: 1, to: 20, shown: null, term: "k" });
    const told = await tell(nb, call("update_visualisation", { block_id: block.id, to: "\\pi" }), call("update_visualisation", { block_id: block.id, to: "900" }));
    expect(told.every((t) => t.is_error)).toBe(true);
    expect(only(nb, "summation").figure.to).toBe(20);
  });
  it("refuses a setting the figure doesn’t have", async () => {
    const nb = await notebook();
    await tell(nb, call("create_solid", { shape: "sphere", radius: 1 }));
    const { block } = only(nb, "solid");
    const told = await tell(nb, call("update_visualisation", { block_id: block.id, strips: 5 }), call("update_visualisation", { block_id: block.id, height: 5 }), call("update_visualisation", { block_id: block.id, radius: 1 }));
    expect(told.map((t) => String(t.value))).toEqual([expect.stringContaining("has no strips"), expect.stringContaining("no height"), expect.stringContaining("already like that")]);
  });
  it("leaves an integral that doesn’t exist unmade and the old one in place", async () => {
    const nb = await notebook();
    await tell(nb, call("create_integral", { function: "\\frac{1}{x}", from: "1", to: "2" }));
    const { block, figure } = only(nb, "area");
    const [told] = await tell(nb, call("update_visualisation", { block_id: block.id, from: "-1" }));
    expect(told!.is_error).toBe(true);
    expect(only(nb, "area").figure).toEqual(figure);
  });
});

describe("playing, reading and linking", () => {
  it("plays and pauses, and steps through a sum", async () => {
    const nb = await notebook();
    await tell(nb, call("create_summation", { sum: "\\sum_{k=1}^{5}k" }));
    const { block } = only(nb, "summation");
    const act = (action: "play" | "reset" | "step_forward" | "step_back") => call("control_visualisation", { block_id: block.id, action });
    await tell(nb, act("play"));
    expect(nb.played).toEqual([`play ${block.id}`]);
    await tell(nb, act("reset"), act("step_forward"), act("step_forward"));
    expect(only(nb, "summation").figure.shown).toBe(2);
    const [told] = await tell(nb, act("step_back"));
    expect(told!.value.worked_out.terms_added_so_far).toBe(1);
  });
  it("reads the settings and the error of every approximation", async () => {
    const nb = await notebook();
    await tell(nb, call("create_integral", { function: "x^2", from: "0", to: "1", strips: 10 }));
    const [told] = await tell(nb, call("read_visualisation", { block_id: only(nb, "area").block.id }));
    const { approximations, with_twice_the_strips } = told!.value.worked_out;
    expect(Object.keys(approximations.sums)).toEqual(["left", "right", "midpoint", "trapezium"]);
    expect(approximations.sums.midpoint.error / with_twice_the_strips.midpoint.error).toBeCloseTo(4, 3);
    expect(told!.value.settings.expression).toBe("x^2");
  });
  it("links a visualisation to a block, and undo takes the link away", async () => {
    const nb = await notebook();
    const id = nb.equation("V=\\frac{4}{3}\\pi r^3");
    await tell(nb, call("create_solid", { shape: "sphere", radius: 1 }));
    await tell(nb, call("link_visualisation", { block_id: only(nb, "solid").block.id, source_block_id: id }));
    expect(only(nb, "solid").block.links).toEqual([{ relation: "visualises", blockId: id }]);
    nb.center.undo(nb.last().id);
    expect(only(nb, "solid").block.links).toEqual([]);
  });
  it("uses a visualisation’s function in other mathematics", async () => {
    const nb = await notebook();
    await tell(nb, call("create_integral", { function: "x^3", from: "0", to: "1" }));
    const { block } = only(nb, "area");
    const [told] = await tell(nb, call("differentiate", { expression: block.id, variable: null, order: 1, at: null }));
    expect(told!.value.latex).toContain("3x^2");
    expect(told!.is_error).toBe(false);
  });
});

it("describes every visualisation to Claude with its settings", async () => {
  const nb = await notebook();
  for (const kind of ["summation", "area", "solid", "revolution", "surface"] as const) nb.ws.insertBlock(nb.pageId, { type: "visualisation", content: newVisualisation(kind) });
  const { notebook: book, pages } = nb.api.getNotebook(nb.notebookId)!;
  const { text } = buildContext({ notebook: book, pages, page: pages[0]!, blocks: nb.blocks(), selectedId: nb.blocks()[1]!.id, past: [], results: new ResultStore() });
  expect(text).toMatch(/1\. blk_\S+ summation visualisation of #1 \\sum_\{k=1\}\^\{10\}k; #2 k, 10 terms/);
  expect(text).toMatch(/2\. blk_\S+ integral visualisation of #1 x\^2; #2 \\int.*from 0 to 2, the region only.*\[SELECTED\]/);
  expect(text).toContain("3D solid, sphere with radius 2");
  expect(text).toContain("turned 360 degrees about the x-axis");
  expect(text).toContain("3D surface of #1 \\sin(x)\\cos(y)");
});
