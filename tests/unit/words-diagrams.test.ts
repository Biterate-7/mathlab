import { describe, expect, it } from "vitest";
import { findIn, titleOf } from "@/lib/diagram/describe";
import type { Diagram, DiagramObject } from "@/lib/diagram/model";
import { seenIn } from "@/lib/diagram/describe";
import { resolve } from "@/lib/diagram/resolve";
import { measured, corners } from "./diagram/kit";
import type { Chosen } from "@/lib/diagram/editors";
import { everyDiagramPhrase } from "@/lib/words/complete";
import { words } from "./words-kit";

/** A page with the drawing on it, and ways to look at what became of it. */
async function drawn(...said: string[]) {
  const page = await words();
  const write = async (...lines: string[]) => {
    for (const line of lines) await page.write(line);
    await page.settled();
  };
  await write(...said);
  const diagram = (): Diagram => page.only("diagram").at(-1)!.content;
  const object = (title: string): DiagramObject => {
    const found = diagram().objects.find((o) => titleOf(diagram(), o) === title);
    if (!found) throw new Error(`There is no ${title}, only ${titles().join(", ")}`);
    return found;
  };
  const titles = () => diagram().objects.filter((o) => o.kind !== "point" || o.isDot).map((o) => titleOf(diagram(), o));
  const editor = () => page.desk.of(page.only("diagram").at(-1)!.id);
  return {
    ...page, write, diagram, object, titles, editor,
    choose: (...refs: string[]) => editor().select(refs.map((ref) => { const [title, n] = ref.split("#"); return n === undefined ? object(title!).id : `${object(title!).id}#${n}`; })),
    size: (title: string, part: string) => Number(measured(diagram(), object(title).id, part).toFixed(6)),
    corners: (title: string) => corners(diagram(), object(title).id).map((p) => p.map((v) => Number(v.toFixed(6)))),
    notice: () => page.state().notice,
    labels: (title: string) => object(title).labels,
    /** Picks an answer to a question by what it says. */
    answer: async (label: string) => {
      const proposal = page.state().proposals.at(-1)!;
      const index = proposal.options.findIndex((o) => o.label === label);
      if (index < 0) throw new Error(`No answer ${label}, only ${proposal.options.map((o) => o.label).join(", ")}`);
      page.session.choose(proposal.id, index);
      await page.session.accept(proposal.id);
      await page.settled();
    },
    asked: () => { const p = page.state().proposals.at(-1); return p ? { question: p.summary, answers: p.options.map((o) => o.label) } : null; },
  };
}

describe("the instructions people are most likely to write", () => {
  it("draws a right-angled triangle", async () => {
    const page = await drawn("Draw a right-angled triangle");
    expect(page.titles()).toEqual(["triangle ABC"]);
    expect(page.size("triangle ABC", "angle:1")).toBe(90);
    expect(page.active).toBe(page.only("diagram")[0]!.id);
    expect(page.state().progress).toEqual([{ label: "Draw a right-angled triangle", status: "done" }]);
  });
  it("makes a triangle right-angled, asking where when it isn’t plain", async () => {
    const page = await drawn("Draw a triangle", "Make this a right-angled triangle");
    expect(page.asked()).toEqual({ question: "Where is the right angle?", answers: ["at A", "at B", "at C"] });
    expect(page.state().progress).toMatchObject([{ status: "asking" }]);
    await page.answer("at C");
    expect(page.size("triangle ABC", "angle:2")).toBe(90);
    expect(page.state().proposals).toEqual([]);
    expect(page.diagram().constraints).toMatchObject([{ kind: "angle", value: 90 }]);
  });
  it("adds a perpendicular from a point", async () => {
    const page = await drawn("Draw a triangle ABC", "Add a perpendicular from point A");
    const foot = page.diagram().objects.find((o) => o.kind === "point" && o.at.by === "foot");
    expect(foot).toBeDefined();
    expect(page.titles()).toContain("segment AD");
  });
  it("labels the side that is chosen", async () => {
    const page = await drawn("Draw a triangle");
    page.choose("triangle ABC#1");
    await page.write("Label this side as x");
    expect(page.labels("triangle ABC")).toMatchObject({ "side:1": { text: "x", hasValue: false } });
  });
  it("shows all the angles", async () => {
    const page = await drawn("Draw a triangle", "Show all the angles");
    expect(Object.keys(page.labels("triangle ABC"))).toEqual(["angle:0", "angle:1", "angle:2"]);
    await page.write("Hide the angles");
    expect(Object.values(page.labels("triangle ABC")).some((label) => label.hasValue)).toBe(false);
  });
  it("works out an area as a calculation that follows the diagram", async () => {
    const page = await drawn("Draw a right-angled triangle with base 4 and height 3", "Calculate the area");
    const [calculation] = page.only("calculation");
    expect(calculation).toMatchObject({ content: { latex: "A" }, links: [{ relation: "measures", blockId: page.only("diagram")[0]!.id }] });
    expect(page.notice()?.message).toBe("The area of triangle ABC is $6$. A calculation below the diagram follows it.");
    // Asking again doesn't put it there twice, and more go below it.
    await page.write("Calculate the area", "Calculate the perimeter");
    expect(page.blocks().map((b) => b.type)).toEqual(["diagram", "calculation", "calculation"]);
    expect(page.active).toBe(page.only("diagram")[0]!.id);
  });
  it("shades where two circles overlap", async () => {
    const page = await drawn("Draw two overlapping circles", "Shade the intersection");
    expect(page.titles().filter((t) => t.includes("region"))).toHaveLength(1);
    expect(page.diagram().objects.find((o) => o.kind === "region")).toMatchObject({ kind: "region", style: { fill: "blue" } });
  });
  it("reflects a shape across an axis", async () => {
    const page = await drawn("Draw a triangle with corners (1, 1), (4, 1) and (4, 3)", "Reflect this shape across the y-axis");
    expect(page.corners("image of triangle ABC")).toEqual([[-1, 1], [-4, 1], [-4, 3]]);
    expect(page.diagram().settings.hasAxes).toBe(true);
  });
  it("divides a rectangle into equal parts, and shades some", async () => {
    const page = await drawn("Draw a rectangle 8 by 5", "Divide this rectangle into four equal sections", "Shade 3 of the parts");
    expect(page.diagram().objects.find((o) => o.kind === "partition")).toMatchObject({ shaded: [0, 1, 2] });
  });
  it("makes two sides equal", async () => {
    const page = await drawn("Draw a triangle");
    page.choose("triangle ABC#0", "triangle ABC#1");
    await page.write("Make these two sides equal");
    expect(page.size("triangle ABC", "side:0")).toBeCloseTo(page.size("triangle ABC", "side:1"));
    expect(page.diagram().constraints).toMatchObject([{ kind: "equal" }]);
  });
});

describe("deciding what is meant", () => {
  it("asks which when there are several, and offers each by name", async () => {
    const page = await drawn("Draw a triangle", "Label this side as x");
    expect(page.asked()).toEqual({ question: "Which side?", answers: ["AB", "BC", "CA"] });
    await page.write("2");
    await page.settled();
    expect(page.labels("triangle ABC")).toMatchObject({ "side:1": { text: "x" } });
  });
  it("asks one thing after another", async () => {
    const page = await drawn("Draw a triangle", "Rotate it 90 degrees");
    expect(page.asked()?.answers).toEqual(["clockwise", "anticlockwise"]);
    await page.answer("anticlockwise");
    expect(page.asked()).toMatchObject({ question: "Rotate it about which point?", answers: ["about the origin", "about its own centre", "about A", "about B", "about C"] });
    await page.answer("about B");
    expect(page.diagram().objects.find((o) => o.kind === "image")).toMatchObject({ move: { by: "rotate", degrees: 90 } });
  });
  it("remembers what was chosen when it asked", async () => {
    const page = await drawn("Draw a triangle", "Draw a square");
    page.choose("triangle ABC");
    await page.write("Rotate it 90 degrees about the origin");
    page.choose();
    await page.answer("clockwise");
    expect(page.titles()).toContain("image of triangle ABC");
  });
  it("changes nothing when it can’t be done", async () => {
    const page = await drawn("Draw a triangle");
    const before = page.diagram();
    await page.write("Make point D red");
    expect(page.notice()).toMatchObject({ kind: "problem", message: "There is no point D on this diagram.", text: "Make point D red" });
    await page.write("Draw a triangle with sides 1, 2 and 9");
    expect(page.notice()?.message).toMatch(/don’t meet/);
    expect(page.diagram()).toEqual(before);
  });
  it("does all of an entry or none of it", async () => {
    const page = await drawn("Draw a triangle ABC, make AB 6 and shade it blue");
    expect(page.size("triangle ABC", "side:0")).toBe(6);
    expect(page.object("triangle ABC").style).toMatchObject({ fill: "blue" });
    const before = page.diagram();
    await page.write("Shade it red and delete circle Q");
    expect(page.diagram()).toEqual(before);
  });
});

describe("which diagram", () => {
  it("starts a new one when none is selected, and draws on the one that is", async () => {
    const page = await drawn("Draw a triangle", "Draw a circle with radius 2");
    expect(page.only("diagram")).toHaveLength(1);
    page.select(null);
    await page.write("Draw a square");
    expect(page.only("diagram")).toHaveLength(2);
  });
  it("finds the one that has what was named", async () => {
    const page = await drawn("Draw a triangle ABC");
    page.select(null);
    await page.write("Draw a square PQRS");
    page.select(null);
    await page.write("Shade triangle ABC");
    expect(page.only("diagram")[0]!.content.objects.find((o) => o.kind === "polygon")).toMatchObject({ style: { fill: "blue" } });
    page.select(null);
    await page.write("Delete point Z");
    expect(page.notice()?.kind).toBe("problem");
  });
  it("leaves ordinary mathematics alone", async () => {
    const page = await drawn("Draw a triangle", "x squared + 5x + 6", "factorise this", "plot x squared");
    expect(page.blocks().map((b) => b.type)).toEqual(["diagram", "equation", "equation", "graph"]);
    await page.write("make it bigger", "hide the grid");
    expect(page.only("graph")[0]!.content).toMatchObject({ settings: { showGrid: false } });
  });
  it("doesn’t take a word problem for an instruction", async () => {
    const page = await words();
    for (const problem of [
      "A ladder 5 m long leans against a wall. Its foot is 3 m from the wall. How high up the wall does it reach?",
      "Triangle ABC has AB = 5 cm and BC = 7 cm. Angle ABC is 60 degrees. Calculate the area of the triangle.",
      "The diagram shows a circle with centre O and radius 4 cm. Find the area of the shaded sector.",
    ]) await page.write(problem);
    await page.settled();
    expect(page.only("diagram")).toEqual([]);
  });
  it("never looks at what else is written on the page", async () => {
    const page = await words();
    page.ws.insertBlock(page.pageId, { type: "text", content: { doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Draw a triangle with sides 3, 4 and 5" }] }] } } });
    await page.write("Draw this");
    await page.settled();
    expect(page.only("diagram")).toEqual([]);
  });
  it("says so when there is no diagram to do it to", async () => {
    const page = await words();
    await page.write("Bisect angle ABC");
    expect(page.state().notice).toMatchObject({ kind: "problem", message: expect.stringContaining("no diagram on this page"), suggestions: ["Draw a right-angled triangle", "Draw a circle with radius 3"] });
  });
});

describe("taking it back", () => {
  it("undoes and redoes each instruction, and then the diagram itself", async () => {
    const page = await drawn("Draw a triangle", "Shade it red", "Calculate the area");
    page.session.undo();
    expect(page.blocks().map((b) => b.type)).toEqual(["diagram"]);
    page.session.undo();
    expect(page.object("triangle ABC").style?.fill).toBeUndefined();
    page.session.undo();
    expect(page.blocks()).toEqual([]);
    for (let i = 0; i < 3; i += 1) await page.session.redo();
    expect(page.object("triangle ABC").style?.fill).toBe("red");
    expect(page.blocks().map((b) => b.type)).toEqual(["diagram", "calculation"]);
  });
  it("undoes a change with Undo on the diagram, and knows that it has", async () => {
    const page = await drawn("Draw a triangle", "Shade it red");
    page.editor().undo();
    expect(page.object("triangle ABC").style?.fill).toBeUndefined();
    page.session.undo();
    expect(page.notice()?.message).toBe("Undone.");
    expect(page.only("diagram")).toHaveLength(1);
  });
  it("leaves alone what has been changed by hand since", async () => {
    const page = await drawn("Draw a triangle", "Shade it red");
    page.choose("triangle ABC");
    page.editor().setStyle({ color: "green" });
    page.session.undo();
    expect(page.notice()?.message).toMatch(/edited since/);
    expect(page.object("triangle ABC").style).toMatchObject({ fill: "red", color: "green" });
  });
  it("takes “undo” to mean the last thing done on the diagram, however it was done", async () => {
    const page = await drawn("Draw a triangle", "Shade it red");
    page.choose("triangle ABC");
    page.editor().setStyle({ color: "green" });
    await page.write("undo");
    await page.settled();
    expect(page.object("triangle ABC").style?.color).toBeUndefined();
    expect(page.object("triangle ABC").style?.fill).toBe("red");
    await page.write("undo");
    await page.settled();
    expect(page.object("triangle ABC").style?.fill).toBeUndefined();
  });
  it("undoes a new diagram even after its view has been moved", async () => {
    const page = await drawn("Draw a triangle");
    page.editor().zoomBy(2);
    page.editor().keepView();
    page.session.undo();
    expect(page.blocks()).toEqual([]);
  });
});

describe("while it is being typed", () => {
  it("says what it would do", async () => {
    const page = await drawn("Draw a triangle");
    const said = async (text: string) => (await page.session.consider(text)).preview?.steps.map((s) => s.label);
    expect(await said("reflect triangle ABC in the y-axis")).toEqual(["Reflect triangle ABC in the y-axis"]);
    expect(await said("draw a circle and shade it")).toEqual(["Draw a circle", "Shade this"]);
    expect(page.titles()).toEqual(["triangle ABC"]);
  });
  it("offers what can be done to what is chosen", async () => {
    const page = await drawn("Draw a triangle");
    const offered = async (text = "") => (await page.session.consider(text)).completions.map((c) => c.say);
    expect(await offered()).toContain("Calculate the area");
    page.choose("triangle ABC#0");
    expect((await offered())[0]).toBe("Label this side as x");
    page.choose("triangle ABC#0", "triangle ABC#1");
    expect((await offered())[0]).toBe("Make these two sides equal");
    page.select(null);
    expect(await offered("draw a right")).toContain("Draw a right-angled triangle");
  });
  it("puts right a slip of spelling, and checks it", async () => {
    const page = await drawn("Draw a trianlge");
    expect(page.state().proposals).toMatchObject([{ reason: "check", summary: "Draw a triangle" }]);
    await page.write("yes");
    await page.settled();
    expect(page.titles()).toEqual(["triangle ABC"]);
  });
});

it("keeps what it draws as objects that can be pulled about", async () => {
  const page = await drawn("Draw a square with side 4", "Draw its diagonals");
  const square = page.object("square ABCD");
  expect(square).toMatchObject({ kind: "polygon", points: expect.any(Array) });
  expect(findIn(page.diagram(), (square as { points: string[] }).points[0]!)).toMatchObject({ kind: "point", at: { by: "free" } });
  expect(page.titles()).toEqual(["square ABCD", "segment AC", "segment BD"]);
});

/** A diagram for each kind of thing that can be chosen, and what is chosen on it. */
const DIAGRAMS: Record<Chosen, { said: string[]; chosen: string[] }> = {
  empty: { said: [], chosen: [] },
  nothing: { said: ["Draw a triangle", "Draw a circle with radius 2"], chosen: [] },
  sides: { said: ["Draw an irregular polygon with corners (0, 0), (5, 1), (4, 4) and (0, 3)"], chosen: ["quadrilateral ABCD#0", "quadrilateral ABCD#2"] },
  corner: { said: ["Draw a triangle"], chosen: ["triangle ABC#0", "triangle ABC#2"] },
  shapes: { said: ["Draw two overlapping circles"], chosen: ["circle A", "circle B"] },
  several: { said: ["Draw a triangle", "Draw a circle", "Draw a Venn diagram"], chosen: ["triangle ABC", "circle D", "Venn diagram"] },
  triangle: { said: ["Draw a triangle"], chosen: ["triangle ABC"] },
  quadrilateral: { said: ["Draw an irregular polygon with corners (0, 0), (5, 1), (4, 4) and (0, 3)"], chosen: ["quadrilateral ABCD"] },
  polygon: { said: ["Draw an irregular pentagon"], chosen: ["pentagon ABCDE"] },
  image: { said: ["Draw a triangle", "Reflect it in the y-axis"], chosen: ["image of triangle ABC"] },
  circle: { said: ["Draw a circle"], chosen: ["circle A"] },
  side: { said: ["Draw a triangle with corners (0, 0), (4, 1) and (1, 3)"], chosen: ["triangle ABC#0"] },
  point: { said: ["Draw a triangle ABC", "Plot the point D(2, 6)"], chosen: ["point D"] },
  angle: { said: ["Draw an angle of 40 degrees"], chosen: ["angle ABC"] },
  divided: { said: ["Draw a rectangle 6 by 4", "Divide it into 4 equal parts", "Shade 3 parts"], chosen: ["parts of rectangle ABCD"] },
  "number-line": { said: ["Draw a number line from 0 to 10"], chosen: ["number line"] },
  other: { said: ["Draw a Venn diagram"], chosen: ["Venn diagram"] },
};
/** Settings that have to be the other way round first. */
const FIRST: Record<string, string> = { "Show the grid": "Hide the grid", "Hide the axes": "Show the axes", "Hide the measurements": "Show the lengths" };

describe("what is offered on a diagram", () => {
  // Offering something that then fails is worse than offering nothing.
  it.each(everyDiagramPhrase().map(({ chosen, phrase }) => [chosen, phrase] as const))("%s: %s", async (chosen, phrase) => {
    const page = await drawn(...DIAGRAMS[chosen].said, ...(FIRST[phrase] ? [FIRST[phrase]] : []));
    if (chosen !== "empty") {
      page.choose(...DIAGRAMS[chosen].chosen);
      expect(page.desk.chosenOn(page.only("diagram")[0]!.id)).toBe(chosen);
    }
    const before = JSON.stringify(page.blocks());
    const said = page.notice()?.id;
    await page.write(phrase.replace("…", "3"));
    const notice = page.notice();
    expect(notice?.kind === "problem" ? notice.message : null).toBeNull();
    expect(JSON.stringify(page.blocks()) !== before || page.state().proposals.length > 0 || notice?.id !== said).toBe(true);
  });
});

it("tells two images of one shape apart", async () => {
  const page = await drawn("Draw a triangle", "Reflect it in the y-axis", "Translate triangle ABC by (0, -4)", "Rotate triangle ABC 180 degrees about the origin");
  expect(page.titles()).toEqual(["triangle ABC", "image of triangle ABC", "image A′′B′′C′′", "image A′′′B′′′C′′′"]);
  await page.write("Join A to A''");
  expect(page.notice()?.message).toBeUndefined();
  await page.write("Compare triangle ABC with image A''B''C''");
  expect(page.notice()?.message).toMatch(/congruent/);
});

describe("the geometry of what is carried out", () => {
  const TRIANGLE = "Draw a triangle with corners (0, 0), (4, 0) and (4, 3)";
  /** Where a point is, by its letter. */
  const placed = (page: Awaited<ReturnType<typeof drawn>>, name: string) => {
    const shown = resolve(page.diagram().objects).get(page.diagram().objects.find((o) => o.name === name)!.id);
    return shown?.kind === "point" ? shown.at.map((v) => Number(v.toFixed(6)) + 0) : null;
  };
  it.each<[string[], string, unknown]>([
    [[TRIANGLE, "Mark the midpoint of AC"], "D", [2, 1.5]],
    [[TRIANGLE, "Draw a perpendicular from B to AC"], "D", [2.56, 1.92]],
    [[TRIANGLE, "Draw the median from B"], "D", [2, 1.5]],
    [[TRIANGLE, "Find the centroid"], "D", [2.666667, 1]],
    [[TRIANGLE, "Find the circumcentre"], "D", [2, 1.5]],
    [[TRIANGLE, "Find the incentre"], "D", [3, 1]],
    [["Draw a circle with centre (9, 9)", "Rename A to Z", "Plot A(0, 0), B(4, 4), C(0, 4) and D(4, 0)", "Join A to B", "Join C to D", "Mark where AB and CD cross"], "E", [2, 2]],
    [["Draw a circle", "Plot the point P at (-3, 2)"], "P", [-3, 2]],
    [[TRIANGLE, "Move it 2 left"], "C", [2, 3]],
    [[TRIANGLE, "Make AB 8"], "B", [8, 0]],
  ])("%j puts %s at %j", async (said, name, at) => expect(placed(await drawn(...said), name)).toEqual(at));

  it.each<[string, number[][]]>([
    ["Reflect it in the x-axis", [[0, 0], [4, 0], [4, -3]]], ["Reflect it in the line x = 1", [[2, 0], [-2, 0], [-2, 3]]], ["Reflect it in y = x", [[0, 0], [0, 4], [3, 4]]], ["Reflect it in BC", [[8, 0], [4, 0], [4, 3]]],
    ["Rotate it 90 degrees clockwise about the origin", [[0, 0], [0, -4], [3, -4]]], ["Rotate it 180 degrees about B", [[8, 0], [4, 0], [4, -3]]], ["Rotate it 90 degrees anticlockwise about (1, 1)", [[2, 0], [2, 4], [-1, 4]]],
    ["Translate it by (-1, 2)", [[-1, 2], [3, 2], [3, 5]]], ["Translate it 3 right and 1 down", [[3, -1], [7, -1], [7, 2]]],
    ["Enlarge it by scale factor 2 from the origin", [[0, 0], [8, 0], [8, 6]]], ["Enlarge it by scale factor -1 about B", [[8, 0], [4, 0], [4, -3]]], ["Reduce it by scale factor 1/2 about A", [[0, 0], [2, 0], [2, 1.5]]],
  ])("%s", async (said, points) => {
    const page = await drawn(TRIANGLE, said);
    expect(page.corners("image of triangle ABC").map((p) => p.map((v) => v + 0))).toEqual(points);
    // The original stays where it was, and the image goes on following it.
    expect(page.corners("triangle ABC")).toEqual([[0, 0], [4, 0], [4, 3]]);
  });

  it.each<[string, Record<string, number>]>([
    ["Draw a triangle with sides 3, 4 and 5", { area: 6, perimeter: 12 }], ["Draw a triangle with sides 5 and 8 and an angle of 60 degrees", { "side:0": 5 }], ["Draw an equilateral triangle with side 4", { "side:0": 4, "side:1": 4, "side:2": 4 }],
    ["Draw an isosceles triangle with base 6 and height 4", { "side:0": 6, area: 12 }], ["Draw a right-angled triangle with hypotenuse 13 and base 5", { perimeter: 30, area: 30 }],
  ])("%s", async (said, sizes) => {
    const page = await drawn(said);
    for (const [part, value] of Object.entries(sizes)) expect(page.size(page.titles()[0]!, part), part).toBeCloseTo(value);
  });
  it("sets a size, and fixes it when asked to", async () => {
    const page = await drawn(TRIANGLE, "Set the area to 24");
    expect(page.size("triangle ABC", "area")).toBeCloseTo(24);
    await page.write("Fix AB at 5", "Make angle ABC 60 degrees");
    expect([page.size("triangle ABC", "side:0"), page.size("triangle ABC", "angle:1")].map((v) => Number(v.toFixed(4)))).toEqual([5, 60]);
    expect(page.diagram().constraints).toMatchObject([{ kind: "length", value: 5 }]);
  });
  it("keeps a relation when a corner is pulled afterwards", async () => {
    const page = await drawn("Draw a triangle", "Make this isosceles");
    if (page.asked()) await page.answer(page.asked()!.answers[0]!);
    const editor = page.editor();
    const [corner] = (page.object("triangle ABC") as { points: string[] }).points;
    editor.select([corner!]);
    for (let i = 0; i < 3; i += 1) editor.key({ key: "ArrowRight", isCtrl: false, isShift: false });
    const sides = [0, 1, 2].map((n) => page.size("triangle ABC", `side:${n}`));
    expect(sides.some((side, i) => Math.abs(side - sides[(i + 1) % 3]!) < 1e-4)).toBe(true);
  });
  it("works through models", async () => {
    const page = await drawn("Draw a number line from 0 to 10", "Mark 3 and 7 on the number line", "Show x > 4 on the number line", "Add a jump from 2 to 5");
    expect(page.diagram().objects[0]).toMatchObject({ kind: "number-line", from: 0, to: 10, marks: [{ value: 3 }, { value: 7 }], ranges: [{ from: 4, to: null, isFromOpen: true }], jumps: [{ from: 2, to: 5 }] });
    page.select(null);
    await page.write("Draw a bar model showing 3/5");
    expect(page.diagram().objects[0]).toMatchObject({ kind: "bars", rows: [{ parts: [{ isShaded: true }, { isShaded: true }, { isShaded: true }, { isShaded: false }, { isShaded: false }] }] });
    page.select(null);
    await page.write("Factorise x^2 + 5x + 6 with an area model");
    expect(page.diagram().objects[0]).toMatchObject({ kind: "area-model", columns: [{ text: "x" }, { text: expect.stringMatching(/2|3/) }] });
  });
  it("hides a shape and brings it back", async () => {
    const page = await drawn(TRIANGLE, "Reflect it in the y-axis", "Hide triangle ABC");
    const seen = () => seenIn(page.diagram().objects).filter((o) => o.kind !== "point").map((o) => o.kind);
    expect(seen()).toEqual(["image"]);
    // What is out of sight isn't what "the triangle" means.
    await page.write("Shade the triangle");
    expect(page.diagram().objects.find((o) => o.kind === "image")).toMatchObject({ style: { fill: expect.any(String) } });
    await page.write("Show the triangle again");
    expect(seen()).toEqual(["polygon", "image"]);
    await page.write("Show everything that is hidden");
    expect(JSON.stringify(page.state())).toContain("Nothing on this diagram is hidden");
  });
  it("puts a graph and a construction on the same axes", async () => {
    const page = await drawn("Draw a line from (0, 0) to (2, 4)", "Draw the graph of y = x^2 on the diagram");
    expect(page.diagram().objects.map((o) => o.kind)).toContain("curve");
    expect(page.diagram().settings.hasAxes).toBe(true);
    expect(page.only("graph")).toEqual([]);
  });
});
