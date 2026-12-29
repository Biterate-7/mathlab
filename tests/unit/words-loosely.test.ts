import { describe, expect, it } from "vitest";
import { readDiagram } from "@/lib/words/diagram-words";
import { interpret } from "@/lib/words/interpret";
import { slips, suggestionsFor } from "@/lib/words/suggest";
import { words } from "./words-kit";

const actionIn = (text: string) => {
  const meaning = interpret(text);
  return "action" in meaning ? meaning.action : null;
};
const HERE = { target: { ref: "current" } };

describe("everyday ways of asking", () => {
  it.each([
    ["Where does it cross the x axis", { do: "analyse", aspect: "intercepts", ...HERE }],
    ["Is this function even or odd?", { do: "analyse", aspect: "symmetry", ...HERE }],
    ["where is it flat", { do: "analyse", aspect: "stationary_points", ...HERE }],
    ["what is the biggest it can be", { do: "analyse", aspect: "stationary_points", ...HERE }],
    ["is it increasing or decreasing", { do: "analyse", aspect: "monotonicity", ...HERE }],
    ["what values can x take", { do: "analyse", aspect: "domain", ...HERE }],
    ["what values can it take", { do: "analyse", aspect: "range", ...HERE }],
    ["How fast does this change", { do: "differentiate", order: 1, at: null, ...HERE }],
    ["what is the slope at x equals 2", { do: "differentiate", at: [{ latex: "2" }] }],
    ["what happens as x gets very large", { do: "limit", variable: "x", approaches: "PositiveInfinity" }],
    ["break it into factors", { do: "transform", into: "factorised" }],
    ["open the brackets", { do: "transform", into: "expanded" }],
    ["can you make this neater", { do: "transform", into: "simplified" }],
    ["what's x", { do: "solve", variables: ["x"] }],
    ["get y by itself", { do: "solve", variables: ["y"] }],
    ["what is it worth when x is 2", { do: "substitute", symbol: "x", value: [{ latex: "2" }] }],
    ["what does it look like", { do: "graph", ...HERE }],
    ["walk me through it", { do: "steps", of: null }],
    ["find the values of x squared for x from 1 to 10", { do: "table", range: [1, 10] }],
    ["draw the graph of its derivative", { do: "graph", target: { ref: "current", as: "derivative" } }],
  ])("%s", (text, expected) => {
    expect(actionIn(text)).toMatchObject(expected);
  });
  it.each([
    ["sum the first 10 square numbers", "\\sum_{k=1}^{10}k^2"],
    ["add up the first 12 cubes", "\\sum_{k=1}^{12}k^3"],
    ["what is the sum of the first 20 odd numbers", "\\sum_{k=1}^{20}(2k-1)"],
    ["find the sum of the first 100 numbers", "\\sum_{k=1}^{100}k"],
  ])("%s", (text, latex) => {
    expect(actionIn(text)).toMatchObject({ do: "evaluate", target: { readings: [{ latex }] } });
  });
  it("won’t add up numbers it doesn’t know", () => {
    for (const text of ["add up the first 10 prime numbers", "sum of the first 5 odd squares"]) expect(actionIn(text)).toBeNull();
  });
});

describe("what isn’t for MathLab", () => {
  it.each([
    "what time is it", "make me a sandwich", "turn the page", "play some music", "stop talking", "draw a dog", "cut the grass", "use the car", "what is the point", "where is the station", "how fast can you run",
    "the ball rolled down the hill", "make it quick", "double the money", "I need a plane ticket", "the table is on the left", "give me a ring tomorrow", "how do I get to the station", "Zoom out", "Explain why the derivative is 2x",
  ])("%s", (text) => {
    expect(["conversation", "unclear"]).toContain(interpret(text).intent);
  });
  it.each(["the area under the curve is 4", "the sphere has radius 4", "the tangent touches the curve"])("%s is only something written down", (text) => {
    expect(interpret(text).intent).toBe("explanation");
  });
});

describe("suggestions", () => {
  const page = { expressions: 1, hasFigure: false };
  it("offers what may have been meant", () => {
    expect(suggestionsFor("Explain why the derivative is 2x", page)).toEqual(["Show the steps for differentiating this", "Differentiate this"]);
    expect(suggestionsFor("tell me about the area of x squared plus 1", { expressions: 0, hasFigure: false })[0]).toBe("Show the area under x squared plus 1 from 0 to 2");
  });
  it("offers nothing for conversation, or without anything to work on", () => {
    expect(suggestionsFor("What time is it", page)).toEqual([]);
    expect(suggestionsFor("explain the derivative", { expressions: 0, hasFigure: false })).toEqual([]);
  });
  it("doesn’t hold up the page over a long entry", () => {
    const long = `tell me about the table of ${"x and x from 1 to 3 ".repeat(100)}`;
    const started = performance.now();
    suggestionsFor(long, { expressions: 2, hasFigure: true });
    expect(performance.now() - started).toBeLessThan(1000);
  });
  it("only ever offers what MathLab can carry out", () => {
    const asked = "tangent area rectangles rotate sphere cylinder cone cube box radius table compare meet highest axis zero square factor bracket simple limit domain range asymptote even inverse matrix series graph".split(" ");
    for (const word of asked) {
      const found = suggestionsFor(`something about the ${word}`, { expressions: 2, hasFigure: true });
      expect(found.length, word).toBeGreaterThan(0);
      for (const idea of found) if (!readDiagram(idea)) expect(interpret(idea), idea).toMatchObject({ intent: "instruction" });
    }
  });
  it("counts slips", () => {
    expect([slips("spere", "sphere"), slips("tabel", "table"), slips("with", "width"), slips("cone", "cone")]).toEqual([1, 1, 1, 0]);
  });
  it("reads a common misspelling as what it can only be", async () => {
    const s = await words();
    await s.write("differntiate x squared");
    expect(s.page()).toEqual(["\\frac{d}{dx}\\left(x^2\\right)=2x"]);
  });
  it("puts any other misspelt instruction right, but asks first", async () => {
    const s = await words();
    await s.write("differentxate x squared");
    expect(s.page()).toEqual([]);
    expect(s.pending()).toMatchObject([{ reason: "check", summary: "Differentiate" }]);
    await s.write("yes");
    await s.settled();
    expect(s.page()).toEqual(["\\frac{d}{dx}\\left(x^2\\right)=2x"]);
  });
  it("gives examples to someone who asks for help", async () => {
    const s = await words();
    await s.write("what can I write");
    const { kind, suggestions } = s.state().notice!;
    expect([kind, suggestions.length]).toEqual(["info", 5]);
    for (const example of suggestions) if (!readDiagram(example)) expect(interpret(example)).toMatchObject({ intent: "instruction" });
  });
});

describe("two things asked for together", () => {
  it("does one and then the other", async () => {
    const s = await words();
    await s.write("x squared");
    await s.write("Differentiate this and then plot it");
    expect(s.page()).toEqual(["x^2", "\\frac{d}{dx}\\left(x^2\\right)=2x", "[graph]"]);
    expect(s.only("graph")[0]!.content.expressions).toMatchObject([{ latex: "2x" }]);
  });
});
