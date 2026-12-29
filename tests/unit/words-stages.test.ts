import { describe, expect, it } from "vitest";
import { labelOffset } from "@/lib/graph/viewport";
import { dataOn, writeData } from "@/lib/words/data";
import { chanceIn } from "@/lib/words/understanding/chance";
import { clausesOf } from "@/lib/words/understanding/clauses";
import { LEXICON, matchAt, stem } from "@/lib/words/understanding/lexicon";
import { normalise, withoutManners } from "@/lib/words/understanding/normalise";
import { understand } from "@/lib/words/understanding/understand";
import { words } from "./words-kit";

/** Each stage between the words and the plan, on its own. */

describe("putting words into a regular form", () => {
  it.each([
    ["can you please differentiate this for me", "differentiate this"], ["I'd like you to factorise it, thanks", "factorise it"], ["could you maybe plot this", "plot this"], ["ok so now solve it please", "solve it"],
    ["diferentiate this", "differentiate this"], ["find the gradiant", "find the gradient"], ["turn the grid off", "turn off the grid"], ["what's d.p.", "what is decimal places"],
  ])("%s", (written, regular) => expect(withoutManners(normalise(written).text)).toBe(regular));

  it("says which words it had to guess", () => {
    expect(normalise("find the asymptotse").guesses).toEqual([{ from: "asymptotse", to: expect.stringMatching(/^asymptotes?$/) as string, isPlain: true }]);
    expect(normalise("find the asymptotes").guesses).toEqual([]);
  });
  it("leaves ordinary words alone", () => {
    for (const text of ["the weather is lovely", "my mother went shopping", "a horse in a field"]) expect(normalise(text).text).toBe(text);
  });
});

describe("the vocabulary", () => {
  it("gives every form of a word the same stem", () => {
    for (const [a, b] of [["made", "make"], ["written", "write"], ["given", "give"], ["taken", "take"], ["chosen", "choose"], ["factorizing", "factorise"], ["derivatives", "derivative"], ["crossed", "cross"], ["vertices", "vertex"]]) expect(stem(a!)).toBe(stem(b!));
  });
  it("finds every phrase it has", () => {
    for (const [concept, phrases] of Object.entries(LEXICON)) {
      for (const phrase of phrases.split("|").map((p) => p.trim()).filter(Boolean)) {
        const stems = phrase.toLowerCase().split(/[\s/-]+/).map(stem);
        expect(matchAt(stems, 0)?.concepts, `${concept}: ${phrase}`).toContain(concept);
      }
    }
  });
});

describe("telling several requests apart", () => {
  it.each<[string, string[]]>([
    ["expand this, simplify it and then differentiate the result", ["expand this", "simplify it", "differentiate the result"]],
    ["find the roots and mark them", ["find the roots", "mark them"]],
    ["after differentiating it, solve it", ["differentiating it", "solve it"]],
    ["differentiate it but first expand it", ["expand it", "differentiate it"]],
    // One request with an "and" in it.
    ["find the area between x squared and x plus 2", ["find the area between x squared and x plus 2"]],
    ["what does it get closer and closer to", ["what does it get closer and closer to"]],
    ["where x is 1, what is the tangent", ["where x is 1, what is the tangent"]],
  ])("%s", (text, parts) => expect(clausesOf(text)).toEqual(parts));
});

describe("questions about chance", () => {
  const seen = (text: string) => { const c = chanceIn(text); return c && { kind: c.distribution.kind, range: JSON.stringify(c.range) }; };
  it("reads the same question however it is put", () => {
    const [first, ...others] = ["the probability of exactly 3 successes in 10 trials with probability 0.5", "a coin is tossed 10 times, what is the chance of 3 heads", "X ~ B(10, 0.5), find P(X = 3)"].map(seen);
    expect(first?.kind).toBe("binomial");
    for (const other of others) expect(other).toEqual(first);
  });
  it("doesn’t lose what was asked in the word “than”", () => {
    expect(seen("the probability that a normal variable with mean 100 and standard deviation 15 is less than 120")?.range).toContain("120");
  });
  it("makes nothing of what gives no distribution", () => expect(chanceIn("what is the chance of rain")).toBeNull());
});

describe("the plan’s record", () => {
  const recordOf = (text: string) => understand(text).operations.map((o) => o.record);
  it("holds what is asked, of what, and how it is to be shown", () => {
    expect(recordOf("integrate x squared from 0 to 3")[0]).toMatchObject({ id: "op1", intent: "integrate", constraints: [{ kind: "from", value: "0" }, { kind: "to", value: "3" }], output: "line", clarification: null });
    expect(recordOf("plot x cubed")[0]).toMatchObject({ output: "graph", visualisation: "graph" });
    expect(recordOf("give the answer to 2 decimal places")[0]).toMatchObject({ format: { as: "decimal", places: 2 } });
  });
  it("asks when there is more than one way to take it", () => {
    expect(recordOf("integrate one over x plus one")[0]!.clarification?.options.length).toBeGreaterThan(1);
  });
  it("refuses a range that runs backwards before anything is drawn", async () => {
    const page = await words();
    await page.write("plot x squared from 5 to 1");
    await page.settled();
    expect(page.page()).toEqual([]);
    expect(page.state().notice?.kind).toBe("problem");
  });
});

describe("numbers kept to ask about", () => {
  it("are read back as they were written", async () => {
    const page = await words();
    await page.write("my numbers are 2, 4, 4, 7 and 8");
    expect(dataOn(page.blocks(), null)).toMatchObject({ isCurrent: true });
    expect(dataOn(page.blocks(), null)!.lists).toEqual([["2", "4", "4", "7", "8"]]);
    await page.write("what is the range");
    await page.settled();
    expect(page.page().at(-1)).toContain("6");
  });
  it("aren’t what is meant once something else is being worked on", async () => {
    const page = await words();
    await page.write("2, 4, 4, 7, 8");
    await page.write("x squared plus 1");
    await page.write("what is the range");
    await page.settled();
    expect(page.page().at(-1)).toContain("[1");
  });
  it("say what they are for", () => expect(writeData([["1", "2"]], "Data:")).toMatch(/^Data:/));
});

describe("labels on a graph", () => {
  const plot = (f: (x: number) => number) => [{ kind: "y-of-x", f }] as unknown as Parameters<typeof labelOffset>[1];
  it("go where the curve isn’t", () => {
    expect(labelOffset({ x: 0, y: 0 }, plot((x) => x * x), 6)[1]).toBeLessThan(0);
    expect(labelOffset({ x: 0, y: 0 }, plot((x) => -x * x), 6)[1]).toBeGreaterThan(0);
    expect(labelOffset({ x: 1, y: 1 }, plot((x) => x), 6)[0]).toBeGreaterThan(0);
  });
});
