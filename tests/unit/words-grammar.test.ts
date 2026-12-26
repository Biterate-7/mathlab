import { describe, expect, it } from "vitest";
import { operations } from "@/lib/math/dispatch";
import { writeLatex } from "@/lib/math/write-latex";
import type { MathJson } from "@/lib/math/types";
import { applyEdit, flatten, type Edit } from "@/lib/words/edits";
import { isAmbiguous, parseWords, type AmbiguityKind } from "@/lib/words/grammar";

const latexOf = (phrase: string) => {
  const outcome = parseWords(phrase);
  return outcome.status === "read" ? outcome.readings.map((r) => r.latex) : outcome.reason;
};
const isReadable = (latex: string) => operations.read({ latex }).status === "parsed";

describe("mathematics in words with one meaning", () => {
  it.each([
    ["x squared plus three x minus four equals zero", "x^2+3x-4=0"],
    ["x squared plus 3x minus 4 equals 0", "x^2+3x-4=0"],
    ["open bracket two x plus three close bracket squared", "(2x+3)^2"],
    ["one half plus three quarters", "\\frac{1}{2}+\\frac{3}{4}"],
    ["twenty five times four", "25\\cdot 4"],
    ["two point five", "2.5"],
    ["x to the power of n", "x^n"],
    ["the square root of x", "\\sqrt{x}"],
    ["the cube root of eight", "\\sqrt[3]{8}"],
    ["sine of x", "\\sin x"],
    ["sine squared x plus cosine squared x equals one", "\\sin^2 x+\\cos^2 x=1"],
    ["the natural log of x", "\\ln x"],
    ["log base two of eight", "\\log_2 8"],
    ["f of x equals x squared", "f(x)=x^2"],
    ["the derivative of x squared with respect to x", "\\frac{d}{dx}(x^2)"],
    ["d y by d x equals two x", "\\frac{dy}{dx}=2x"],
    ["the integral from zero to one of x squared d x", "\\int_0^1x^2\\,dx"],
    ["the sum from n equals one to infinity of one over n squared", "\\sum_{n=1}^{\\infty}\\frac{1}{n^2}"],
    ["the limit as x approaches zero of sine x over x", "\\lim_{x\\to 0}\\frac{\\sin x}{x}"],
    ["alpha plus beta equals gamma", "\\alpha+\\beta=\\gamma"],
    ["x sub one plus x sub two", "x_1+x_2"],
    ["x is greater than or equal to five", "x\\ge 5"],
    ["the absolute value of x", "|x|"],
    ["n factorial", "n!"],
    ["determinant of A", "\\det A"],
    ["A union B", "A\\cup B"],
    ["x equals minus two or minus three", "x=-2\\quad\\text{or}\\quad x=-3"],
    ["pi r squared", "\\pi r^2"],
  ])("%s", (phrase, expected) => {
    const outcome = parseWords(phrase);
    if (outcome.status !== "read") throw new Error(outcome.reason);
    expect(outcome.readings[0]!.latex.replace(/\\(?:le|ge)q/g, (m) => m.slice(0, -1))).toBe(expected);
    expect(isAmbiguous(outcome.readings)).toBe(false);
    expect(isReadable(outcome.readings[0]!.latex)).toBe(true);
  });
});

describe("mathematics in words with several meanings", () => {
  it.each([
    ["one over x plus two", ["\\frac{1}{x}+2", "\\frac{1}{x+2}"]],
    ["the square root of x plus three", ["\\sqrt{x}+3", "\\sqrt{x+3}"]],
    ["e to the x plus one", ["e^x+1", "e^{x+1}"]],
  ])("asks about “%s”", (phrase, expected) => {
    const outcome = parseWords(phrase);
    if (outcome.status !== "read") throw new Error(outcome.reason);
    expect(isAmbiguous(outcome.readings)).toBe(true);
    expect(outcome.readings.map((r) => r.latex).sort()).toEqual([...expected].sort());
    for (const { latex } of outcome.readings) expect(isReadable(latex)).toBe(true);
  });
  it("puts the meaning picked before first", () => {
    const first = parseWords("one over x plus two");
    if (first.status !== "read") throw new Error("unread");
    const wanted = first.readings.find((r) => r.latex === "\\frac{1}{x+2}")!;
    const preferences = new Map<AmbiguityKind, { pick: number; times: number }>(wanted.choices.map((c) => [c.kind, { pick: c.pick, times: 1 }]));
    const again = parseWords("three over y plus five", preferences);
    expect(again.status === "read" && again.readings[0]!.latex).toBe("\\frac{3}{y+5}");
  });
  it("takes symbols by the usual rules, without asking", () => {
    expect(latexOf("1/x+2")).toEqual(["\\frac{1}{x}+2"]);
    expect(latexOf("1/(x+2)")).toEqual(["\\frac{1}{x+2}"]);
  });
});

describe("words often written for others", () => {
  it.each([["pie r squared", "\\pi r^2"], ["sign of x", "\\sin x"], ["zed squared", "z^2"], ["the square route of x", "\\sqrt{x}"], ["intergral of x squared d x", "\\int x^2\\,dx"]])("“%s”", (phrase, latex) => {
    expect(latexOf(phrase)).toEqual([latex]);
  });
});

describe("what isn’t finished or isn’t mathematics", () => {
  it.each([["x squared plus", "unfinished"], ["", "empty"], ["can you help me", "unknown"]])("“%s” is %s", (phrase, reason) => {
    expect(latexOf(phrase)).toBe(reason);
  });
});

describe("corrections to the structure", () => {
  const raw = (latex: string): MathJson => {
    const parsed = operations.read({ latex });
    if (parsed.status !== "parsed") throw new Error(latex);
    return parsed.json;
  };
  const edited = (latex: string, edit: Edit) => applyEdit(raw(latex), edit).map((e) => writeLatex(e.json));
  it.each<[string, string, Edit, string[]]>([
    ["one number", "x^2+3x+2=0", { kind: "replace", from: 3, to: 5 }, ["x^2+5x+2=0"]],
    ["every place it could be", "3x+3", { kind: "replace", from: 3, to: 5 }, ["5x+3", "3x+5", "5x+5"]],
    ["a letter throughout", "x^2+x", { kind: "replace", from: "x", to: "y" }, ["y^2+y"]],
    ["a function", "\\sin(2x)+1", { kind: "function", from: "Sin", to: "Cos" }, ["\\cos 2x+1"]],
    ["a denominator", "\\frac{1}{x}", { kind: "slot", slot: "denominator", to: ["Add", "x", 2] }, ["\\frac{1}{x+2}"]],
    ["an exponent", "x^2+1", { kind: "slot", slot: "exponent", to: 3 }, ["x^3+1"]],
    ["a sign", "x^2+3x", { kind: "sign", to: "minus" }, ["x^2-3x"]],
    ["the right-hand side", "x+1=4", { kind: "slot", slot: "right side", to: 7 }, ["x+1=7"]],
    ["a power named again", "x^2+3x=1", { kind: "similar", to: ["Power", "x", 3] }, ["x^3+3x=1"]],
    ["a term taken out", "x^2-3x+2", { kind: "remove", what: ["InvisibleOperator", 3, "x"] }, ["x^2+2"]],
    ["the last brackets", "(x+1)(x+2)", { kind: "unbracket", which: "last" }, ["(x+1)x+2"]],
    ["brackets added", "2x+3", { kind: "bracket", what: ["Add", "x", 3] }, []],
    ["something that isn’t there", "x+1", { kind: "replace", from: 9, to: 5 }, []],
  ])("%s", (_, before, edit, after) => {
    expect(edited(before, edit)).toEqual(after);
    for (const latex of after) expect(isReadable(latex)).toBe(true);
  });
  it.each(["x^2+3x-4=0", "\\frac{x+1}{2x}", "\\sqrt{x^2+1}", "2(x+3)", "\\sin(2x)", "e^{-x}", "(x+1)^2", "-3x", "\\int_0^1 x^2\\,dx", "f(x)=x^2", "x_1+x_2", "a-(b+c)"])("leaves %s meaning the same when nothing is changed", (latex) => {
    const written = writeLatex(flatten(raw(latex)));
    expect(operations.read({ latex: written })).toMatchObject({ status: "parsed" });
    if (!/int|f\(/.test(latex)) expect(operations.equivalent({ latex, candidates: [written] })).toEqual([true]);
  });
});

describe("equivalence", () => {
  it("knows an equation in another form", () => {
    expect(operations.equivalent({ latex: "x^2+5x+6=0", candidates: ["(x+2)(x+3)=0", "x+2x+3=0", "2x^2+10x+12=0", "x^2+5x+6", "x^2+"] })).toEqual([true, false, true, false, false]);
  });
});
