import { describe, expect, it } from "vitest";
import { rowsOf } from "@/lib/words/plan-results";
import { words } from "./words-kit";

/** Writes several lines, one after another, and gives back the session. */
async function after(...lines: string[]) {
  const s = await words();
  for (const line of lines) await s.write(line);
  return s;
}
type Session = Awaited<ReturnType<typeof after>>;
const last = (s: Session) => s.page().at(-1);
const problem = (s: Session) => (s.state().notice?.kind === "problem" ? s.state().notice!.message : null);

describe("tables asked for in words", () => {
  it("makes one for a function, linked to its equation", async () => {
    const s = await after("x squared", "Make a table of this from 0 to 3");
    const [table] = s.only("table");
    expect(table!.content).toEqual({ columns: ["x", "x^2"], rows: [["0", "0"], ["1", "1"], ["2", "4"], ["3", "9"]] });
    expect(table!.links).toEqual([{ relation: "derived-from", blockId: s.blocks()[0]!.id }]);
    s.session.undo();
    expect(s.page()).toEqual(["x^2"]);
  });
  it("shows several functions side by side, without noise from rounding", async () => {
    const s = await after("table of sine x and cosine x for x from 0 to 2 pi with 5 rows");
    const { columns, rows } = s.only("table")[0]!.content;
    expect(columns).toHaveLength(3);
    expect(rows.map((r) => r.slice(1))).toEqual([["0", "1"], ["1", "0"], ["0", "-1"], ["-1", "0"], ["0", "1"]]);
  });
  it("chooses sensible values when none are given", () => {
    expect(rowsOf([-5, 5], null, null)).toEqual({ to: 5, rows: 11 });
    expect(rowsOf([0, 100], null, null)).toEqual({ to: 100, rows: 11 });
    expect(rowsOf([0, 1], null, null)).toEqual({ to: 1, rows: 11 });
    expect(rowsOf([0, 2], 0.5, null)).toEqual({ to: 2, rows: 5 });
    expect(() => rowsOf([0, 1000], 1, null)).toThrow("1001 rows");
    expect(() => rowsOf([3, 1], null, null)).toThrow("smaller value to a larger one");
  });
});

describe("worked steps", () => {
  it("shows the rules above the answer", async () => {
    const s = await after("Show the steps for differentiating x squared times sine x");
    expect(s.page()).toHaveLength(2);
    expect(s.page()[0]).toMatch(/Product rule.*Power rule/s);
    expect(last(s)).toContain("x^2\\cos(x)+2x\\sin(x)");
    s.session.undo();
    expect(s.page()).toEqual([]);
  });
  it("explains a derivative that is already there, from what it was the derivative of", async () => {
    const s = await after("x cubed", "differentiate this", "show the steps");
    expect(s.page()).toHaveLength(3);
    expect(last(s)).toMatch(/Differentiating \$x\^3\$.*Power rule/s);
  });
  it("says which steps it can’t show", async () => {
    const s = await after("x squared", "show me the steps for integrating this");
    expect(problem(s)).toMatch(/derivatives only.*integrating/);
    expect(s.page()).toEqual(["x^2"]);
  });
});

describe("comparisons", () => {
  it("says how two functions differ and where they meet", async () => {
    const s = await after("Compare x squared and x cubed");
    expect(s.page()[0]).toContain("They meet at $\\left(0,0\\right)$ and $\\left(1,1\\right)$");
    expect(s.blocks().slice(-2).map((block) => block.type)).toEqual(["equation", "graph"]);
    expect(s.page().at(-2)).toBe("x^2\\neq x^3");
    expect(s.drawn()).toEqual(["x^2", "x^3"]);
  });
  it("recognises the same function written two ways", async () => {
    const s = await after("is x squared plus 2 x the same as x times open bracket x plus 2 close bracket");
    expect(s.page()[0]).toContain("They are the same.");
  });
  it("finds where the last two lines meet", async () => {
    const s = await after("x squared", "x plus 6", "where do they meet");
    expect(last(s)).toBe("\\left(-2,4\\right),\\quad \\left(3,9\\right)");
    expect(s.blocks().at(-1)!.links).toHaveLength(2);
  });
  it("needs two things", async () => {
    expect(problem(await after("x squared", "compare these"))).toMatch(/needs two things/);
  });
});

describe("matrices", () => {
  it("works on the one written last, and goes back to it after an answer", async () => {
    const s = await after("matrix 1 2 3 4", "find the determinant of this matrix", "find the inverse");
    expect(s.page()[1]).toMatch(/=-2$/);
    expect(last(s)).toMatch(/^\\begin\{pmatrix\}1 & 2 .*\^\{-1\}=/);
  });
  it("multiplies two of them, and one by itself", async () => {
    const s = await after("matrix 1 2 3 4", "matrix 2 0 0 2", "multiply these matrices");
    expect(last(s)).toMatch(/=\\begin\{pmatrix\}2 & 4 \\\\ 6 & 8\\end\{pmatrix\}$/);
    expect((await after("matrix 1 1 0 1", "square this matrix")).page().at(-1)).toMatch(/=\\begin\{pmatrix\}1 & 2 \\\\ 0 & 1\\end\{pmatrix\}$/);
  });
  it("says when there is none", async () => {
    expect(problem(await after("x squared", "find the determinant"))).toMatch(/no matrix on this page/);
  });
});

describe("tangents and normals", () => {
  it("are to the curve, even after its derivative", async () => {
    const s = await after("x squared", "differentiate this", "what is the tangent at x equals 2", "find the normal at x equals 1");
    expect(s.page().slice(2)).toEqual(["y=4x-4", "y=-\\frac{1}{2}x+\\frac{3}{2}"]);
    expect(s.blocks()[2]!.links).toEqual([{ relation: "derived-from", blockId: s.blocks()[0]!.id }]);
  });
  it("need a point", async () => {
    expect(problem(await after("find the tangent to x squared at"))).not.toBeNull();
    expect(problem(await after("find the tangent to x squared"))).toMatch(/Say where/);
  });
  it("don’t exist at a corner", async () => {
    const s = await after("find the tangent to the absolute value of x at x equals 0");
    expect([s.page(), problem(s)]).toEqual([[], expect.stringMatching(/no (?:single slope|derivative)/)]);
  });
});

describe("areas between curves", () => {
  it("go from one meeting point to the other", async () => {
    expect(last(await after("find the area between x squared and x"))).toBe("A=\\int_{0}^{1}\\left(x-x^2\\right)\\,dx=\\frac{1}{6}");
  });
  it("add up both sides when the curves cross in between", async () => {
    const s = await after("find the area between x cubed and x");
    expect(s.page()[0]).toContain("cross in between");
    expect(last(s)).toBe("A=\\frac{1}{2}");
  });
  it("can be under one curve", async () => {
    expect(last(await after("x squared", "find the area under this from 0 to 3"))).toBe("A=\\int_{0}^{3}x^2\\,dx=9");
  });
  it("need limits when the curves keep meeting, or never do", async () => {
    expect(problem(await after("find the area between sine x and cosine x"))).toMatch(/again and again/);
    expect(problem(await after("find the area between x squared and x squared plus 1"))).toMatch(/say where/);
  });
});

describe("completing the square", () => {
  it("does it, and says when it is done already", async () => {
    const s = await after("x squared plus 6 x plus 5", "complete the square");
    expect(last(s)).toBe("\\left(x+3\\right)^2-4");
    await s.write("complete the square");
    expect(problem(s)).toMatch(/already complete/);
  });
  it("needs a quadratic", async () => {
    expect(problem(await after("x cubed", "complete the square"))).toMatch(/quadratic/);
  });
});

describe("graphs of several things", () => {
  it("draws them together, and adds more to the same graph", async () => {
    const s = await after("Plot x squared and x cubed", "add x plus 1 to the graph");
    const [graph, ...others] = s.only("graph");
    expect(others).toEqual([]);
    expect(s.drawn()).toEqual(["x^2", "x^3", "x+1"]);
    expect(new Set(graph!.content.items.map((e) => e.type === "expression" && e.color)).size).toBe(3);
  });
  it("draws the last two lines together", async () => {
    const s = await after("x squared", "x cubed", "plot these together");
    expect(s.drawn()).toEqual(["x^2", "x^3"]);
  });
  it("shows the part asked for", async () => {
    const s = await after("plot x squared from 0 to 5");
    expect(s.only("graph")[0]!.content.view.x).toEqual([0, 5]);
    await s.write("make it from -1 to 2");
    expect(s.only("graph")[0]!.content.view.x).toEqual([-1, 2]);
  });
  it("can be worked on, though nothing is written on a line", async () => {
    const s = await after("plot x squared", "differentiate it");
    expect(last(s)).toBe("\\frac{d}{dx}\\left(x^2\\right)=2x");
    s.select(s.blocks()[0]!.id);
    await s.write("change it to x cubed");
    expect(s.only("graph")[0]!.content.items).toMatchObject([{ latex: "x^3" }]);
  });
  it("plots a derivative that hasn’t been worked out, and never another one instead", async () => {
    const s = await after("x squared", "differentiate this", "x cubed", "plot the derivative");
    expect(s.only("graph")[0]!.content.items).toMatchObject([{ latex: "3x^2" }]);
  });
});

describe("a graph asked for with something wrong in it", () => {
  it.each([
    ["plot y = foo(x)", "“y = foo(x)” can’t be drawn, because MathLab doesn’t know a function called foo."],
    ["plot y = sin(", "“y = sin(” can’t be drawn, because one of its brackets isn’t closed."],
    ["plot x^2 + + )", "“x^2 + + )” can’t be drawn, because it has a closing bracket too many."],
    ["draw the graph of x^2 +", "“x^2 +” can’t be drawn, because it stops part way."],
    ["graph x^^2", "“x^^2” can’t be drawn as it is written. Something is missing, or there is a sign too many."],
  ])("says what is wrong with %s, and draws nothing", async (asked, message) => {
    const s = await after(asked);
    expect(problem(s)).toBe(message);
    expect(s.blocks()).toEqual([]);
    // What was written is kept, to be put right.
    expect(s.state().notice!.text).toBe(asked);
  });
  it("isn’t troubled by remarks in brackets", async () => {
    const s = await after("plot sin(x) (from 0 to 5)");
    expect(s.drawn()).toEqual(["\\sin x"]);
  });
});

describe("what “it” means after a question", () => {
  it("is still the function", async () => {
    const s = await after("x squared minus 4", "where does it cross the x axis", "is it even or odd", "differentiate it");
    expect(last(s)).toBe("\\frac{d}{dx}\\left(x^2-4\\right)=2x");
  });
  it("tells the rest of the answer, when there is more to it", async () => {
    const s = await after("sine x", "where does it cross the x axis");
    expect(s.state().notice).toMatchObject({ kind: "info", message: "These repeat every $\\pi$." });
  });
  it("solves for when it comes to something", async () => {
    const s = await after("x squared", "when is this equal to 9", "what is it when x is 5");
    expect(s.page().slice(1)).toEqual(["x=-3,\\quad x=3", "25"]);
  });
});
