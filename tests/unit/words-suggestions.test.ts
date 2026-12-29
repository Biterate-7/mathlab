import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { completionsFor, everyPhrase, type Kind } from "@/lib/words/complete";
import { readDiagram } from "@/lib/words/diagram-words";
import { understand } from "@/lib/words/understanding/understand";
import { words } from "./words-kit";

/** A page where each kind of thing is what is being worked on. */
const PAGES: Record<Kind, string[]> = {
  function: ["(x+1)(x-3)"], equation: ["(x+1)(x-3) = 0"], relation: ["x^2 + y = 9"], inequality: ["2x + 1 < 7"], number: ["1/3 + 0.25"], matrix: ["matrix 2, 1; 1, 2"], vector: ["(1, 2)", "(4, 6)"], complex: ["3 + 4i"],
  derivative: ["x cubed minus 3x", "differentiate it"], integral: ["integrate x squared from 0 to 3"], tangent: ["x squared", "find the tangent at x = 1"], pair: ["x squared", "x plus 2"],
  graph: ["plot x squared minus 4"], curves: ["plot x squared and x plus 2"], marked: ["plot x squared minus 4", "mark the roots"], table: ["make a table of x squared from 0 to 10"], data: ["2, 4, 4, 7, 8"],
  area: ["show the area under x squared from 0 to 3"], solid: ["draw a sphere with radius 4"], empty: [],
};
/** Those that ask for something its own page can't have. */
const GIVEN: Record<string, string[]> = {
  "Split it into partial fractions": ["1/((x+1)(x+2))"], "Find the points of inflection": ["x cubed"], "Factorise this": ["x squared + 5x + 6"], "Simplify this": ["3x + 5x"], "Complete the square": ["x squared + 6x + 1"], "Show it as a fraction": ["0.75"], "Give the exact answer": ["1/3 + 1/4", "to 3 decimal places"],
  "Show the grid": ["plot x squared", "hide the grid"], "Show the axes": ["plot x squared", "hide the axes"], "Find the asymptotes": ["1/(x-2)"], "Find where they meet": ["x squared", "x plus 2"], "Solve these simultaneously": ["x + y = 5", "x - y = 1"], "Cut it in half": ["draw a cone with radius 3 and height 5"],
  "Rotate it about the x axis from 0 to …": ["square root of x"], "Show more decimal places": ["2/3", "to 2 decimal places"], "Round it to 2 decimal places": ["2/3"], "Round it to 3 significant figures": ["2/3"], "Fit the graph": ["plot x squared minus 4", "zoom in"], "Round the values to 2 decimal places": ["make a table of sin x from 0 to 5"], "Show it as a decimal": ["integrate x squared from 0 to 1"], "Find the shaded area": ["x squared", "show the area under it from 0 to 3"],
};

describe("what MathLab offers as you type", () => {
  // Offering something that then fails is worse than offering nothing.
  it.each(everyPhrase().map(({ kind, phrase }) => [kind, phrase] as const))("%s: %s", { timeout: 30_000 }, async (kind, phrase) => {
    const page = await words();
    for (const said of GIVEN[phrase] ?? PAGES[kind]) await page.write(said);
    await page.settled();
    const before = JSON.stringify(page.blocks());
    await page.write(phrase.replace("…", /tangent|normal|gradient|limit|Substitute|Evaluate/i.test(phrase) ? "1" : "2"));
    await page.settled();
    const { notice } = page.state();
    expect(notice?.kind === "problem" ? notice.message : null).toBeNull();
    // It did something, or said why there was nothing to do.
    expect(JSON.stringify(page.blocks()) !== before || page.pending().length > 0 || notice !== null).toBe(true);
  });
  it("changes with what is being worked on", () => {
    const say = (typed: string, kinds: Kind[], latex = "x^2") => completionsFor(typed, { kinds, latex }).map((c) => c.say);
    expect(say("", ["matrix"])).toContain("Find the determinant");
    expect(say("find the d", ["matrix"])).toEqual(["Find the determinant"]);
    expect(say("find the d", ["function"])).not.toContain("Find the determinant");
    // Nothing to write another way.
    expect(say("show it as", ["number"], "9")).not.toContain("Show it as a decimal");
    expect(say("show it as", ["number"], "\\frac{1}{3}")).toContain("Show it as a decimal");
  });
});

describe("what MathLab suggests when it can’t do something", () => {
  const folder = "src/lib/words";
  const files = [folder, `${folder}/understanding`].flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith(".ts")).map((f) => `${dir}/${f}`));
  const suggested = new Set(files.flatMap((file) => [...readFileSync(file, "utf8").matchAll(/(?:instead: |["`], )\[((?:"[A-Z][^"]*"(?:, )?)+)\]/g)].flatMap((m) => [...m[1]!.matchAll(/"([^"]*)"/g)].map((q) => q[1]!)).filter((s) => / /.test(s) && !/“/.test(s))));

  it("finds them in the code", () => expect(suggested.size).toBeGreaterThan(20));
  it.each([...suggested])("%s", (text) => {
    if (readDiagram(text)) return;
    const { operations, missed, problem } = understand(text);
    expect(problem).toBeNull();
    expect(missed).toEqual([]);
    for (const { meaning } of operations) {
      expect(["instruction", "expression", "correction", "reference"]).toContain(meaning.intent);
      expect(meaning.confidence).toBeGreaterThan(0.85);
      if ("action" in meaning) expect(["unsupported", "incomplete", "either"]).not.toContain(meaning.action.do);
    }
  });
});
