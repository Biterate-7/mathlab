import { describe, expect, it } from "vitest";
import { Engine } from "@/lib/grapher/engine/engine";
import { operations } from "@/lib/math/dispatch";
import { operate } from "@/lib/math/operations";
import { signsIn, withTimesSigns } from "@/lib/math/times-sign";
import { parseWords } from "@/lib/words/grammar";
import { words } from "./words-kit";

const outcomeOf = (text: string) => {
  const outcome = parseWords(text);
  return outcome.status === "read" ? outcome.readings : [];
};
const readings = (text: string) => outcomeOf(text).map((r) => r.latex);
const jsonOf = (text: string) => outcomeOf(text).map((r) => r.json);
const value = (latex: string) => {
  const result = operations.evaluate({ latex, angleUnit: "radians" });
  return result.status === "value" ? (result.value.exact ?? result.value.decimal!.latex) : result.status === "issue" ? result.issue.code : result.status;
};
const parsed = (latex: string) => {
  const result = operations.read({ latex });
  return result.status === "parsed" ? result.json : result.status;
};

describe("telling the letter x from a times sign", () => {
  it.each([
    ["5 x 4", "5 × 4"], ["5x4", "5×4"], ["5 x4", "5 ×4"], ["5x 4", "5× 4"], ["5 X 4", "5 × 4"],
    ["5 x (2+3)", "5 × (2+3)"], ["(2+3) x 4", "(2+3) × 4"], ["(1+2) x (3+4)", "(1+2) × (3+4)"],
    ["2.5 x 1.5", "2.5 × 1.5"], ["-2.5 x 3", "-2.5 × 3"], ["2 x 3 x 4", "2 × 3 × 4"], ["2x3x4", "2×3×4"],
    ["2^3 x 4", "2^3 × 4"], ["5! x 2", "5! × 2"], ["y x 4", "y × 4"], ["x x 4", "x × 4"], ["x x x", "x × x"],
    ["3 x 2 + x", "3 × 2 + x"], ["\\frac{1}{2} x 4", "\\frac{1}{2} × 4"], ["5\\ x\\ 4", "5\\ ×\\ 4"],
    ["\\sqrt{2 x 3}", "\\sqrt{2 × 3}"], ["5 x \\left(2+3\\right)", "5 × \\left(2+3\\right)"],
  ])("takes the x of %s for a sign", (text, signed) => expect(withTimesSigns(text)).toBe(signed));

  it.each([
    "5x", "x", "x + 5", "x²", "x^2", "2x + 3", "x2", "5x(2+3)", "xy", "xyz", "2xy", "3x^2 + 2x + 1", "5 x", "x 4 y", "x(x+1)", "f(x) = 2x", "5 x + 4", "5 x - 4", "5 x = 4",
    // Either could be meant, so it stays the letter.
    "5 x y", "5 x -4", "y x (2+3)", "5 x sin(2)",
    // There is certainly a letter x elsewhere, or the numbers are labels.
    "2x3 + x", "3x1 + 2x2 = 10", "2x3y", "a x1",
    "\\frac{d}{dx} x (x+1)", "\\int_0^1 x (x+1) dx", "\\sin x (2)", "x_1 + x_2", "max x 4", "\\max(1,2)", "\\exp x",
  ])("leaves every letter of %s", (text) => expect(withTimesSigns(text)).toBe(text));

  it("is readier to see a sign where letters have no values", () => {
    for (const text of ["5 x -4", "5 x \\pi", "5 x \\sin(2)"]) {
      expect(signsIn(text).size).toBe(0);
      expect(signsIn(text, { isNumeric: true }).size).toBe(1);
    }
    expect(signsIn("5 x - 4", { isNumeric: true }).size).toBe(0);
  });
  it("never changes the length of what it reads", () => {
    for (const text of ["5 x 4", "\\frac{5 x 4}{x}", "{{5 x 4", "5 x 4}}", "\\", "x 4 \\"]) expect(withTimesSigns(text)).toHaveLength(text.length);
  });
});

describe("multiplication in words", () => {
  it.each([
    ["5 into 4", "5\\cdot 4"], ["12 into 3", "12\\cdot 3"], ["five into four", "5\\cdot 4"], ["x into 5", "5x"], ["5 into x", "5x"],
    ["3 into (x + 2)", "3(x+2)"], ["2 into x squared", "2x^2"], ["5 into 2x + 3", "5\\cdot 2x+3"], ["x into x", "x^2"],
    ["5 x 4", "5\\cdot 4"], ["5x4", "5\\cdot 4"], ["5 x4", "5\\cdot 4"], ["5x 4", "5\\cdot 4"], ["5 x (2+3)", "5(2+3)"],
    ["5 × 4", "5\\cdot 4"], ["3 × (x + 2)", "3(x+2)"], ["x × 4", "4x"], ["5 * 4", "5\\cdot 4"],
    ["2 into 3 into 4", "2\\cdot 3\\cdot 4"], ["2.5 into 4", "2.5\\cdot 4"], ["5 into -4", "5(-4)"], ["-5 into 4", "-5\\cdot 4"],
    ["2 + 3 into 4", "2+3\\cdot 4"], ["2 + 3 x 4", "2+3\\cdot 4"], ["2 into 3 - 4", "2\\cdot 3-4"], ["x^2 into 3", "3x^2"],
  ])("reads %s", (text, latex) => expect(readings(text)).toEqual([latex]));

  it.each([["5x", "5x"], ["x + 5", "x+5"], ["x²", "x^2"], ["2x + 3", "2x+3"], ["xy", "xy"], ["2xy", "2xy"], ["3x^2 + 2x + 1", "3x^2+2x+1"], ["5x(2+3)", "5x(2+3)"], ["5 x - 4", "5x-4"]])(
    "still reads the letter in %s", (text, latex) => expect(readings(text)).toEqual([latex]));

  it("takes into in capitals", () => {
    for (const text of ["5 INTO 4", "5 Into 4", "5 into 4"]) expect(readings(text)).toEqual(["5\\cdot 4"]);
  });
  it("reads every way of writing it as the same thing", () => {
    for (const [a, b] of [["5", "4"], ["x", "5"], ["5", "x"], ["3", "(x + 2)"], ["2.5", "-4"], ["x", "x"], ["2x", "5"], ["x^2", "3"], ["2 + 3", "4 - 1"]]) {
      const starred = jsonOf(`${a} * ${b}`);
      expect(starred).toHaveLength(1);
      for (const sign of ["×", "into", "times"]) expect(jsonOf(`${a} ${sign} ${b}`), `${a} ${sign} ${b}`).toEqual(starred);
    }
  });
  it("asks which is meant when a minus follows", () => expect(readings("5 x -4").sort()).toEqual(["5(-4)", "5x-4"]));
});

describe("multiplication on a page", () => {
  const written = async (text: string) => {
    const w = await words();
    await w.write(text);
    return w.page();
  };
  it.each([
    ["5 into 4", "5\\cdot 4=20"], ["12 into 3", "12\\cdot 3=36"], ["5 × 4", "5\\cdot 4=20"], ["5 x 4", "5\\cdot 4=20"], ["2 + 3 into 4", "2+3\\cdot 4=14"],
    ["0.1 into 3", "0.1\\cdot 3=0.3"], ["what is 5 into 4", "5\\cdot 4=20"], ["multiply 5 into 4", "5\\cdot 4=20"], ["multiply 3 by (x + 2)", "3(x+2)"], ["3 into (x + 2)", "3(x+2)"],
    ["2 into sqrt(3)", "2\\sqrt{3}"],
  ])("writes %s", async (text, latex) => expect(await written(text)).toEqual([latex]));

  it.each([["solve 3 into x = 12", "x=4"], ["solve 3 × x = 12", "x=4"], ["solve 2 x 3 + x = 10", "x=4"], ["simplify 2x into 3x", "6x^{2}"], ["expand 3 into (x+2)", "3x+6"]])(
    "works out %s", async (text, answer) => expect((await written(text)).join(" ").replace(/\^2(?!\d)/g, "^{2}")).toContain(answer));

  it("draws it", async () => {
    const w = await words();
    await w.write("plot y = 2 into x");
    expect(w.page()).toEqual(["[graph]"]);
  });
  it.each(["he ran into the house", "divide the cake into 4 pieces", "we turn 12 into 3 groups", "put 5 into the box"])("leaves “%s” as English", async (text) => {
    const page = await written(text);
    expect(page.join(" ")).not.toMatch(/\\cdot|\\times|=/);
  });
});

describe("multiplication everywhere else", () => {
  it.each([
    ["5 x 4", "20"], ["5x4", "20"], ["5×4", "20"], ["5\\times4", "20"], ["5*4", "20"], ["5\\cdot4", "20"], ["5 x (2+3)", "25"], ["5 x -4", "-20"], ["2 + 3 x 4", "14"],
    ["-2.5 x 4", "-10"], ["2^3 x 4", "32"], ["12 x 3 \\div 4", "9"], ["5 x \\pi", "5\\pi"], ["5x", "undefined-symbol"], ["2x3+x", "undefined-symbol"],
  ])("calculates %s", (latex, answer) => expect(value(latex)).toBe(answer));

  it("gives the engine the same expression for × and for x", () => {
    for (const [x, times] of [["5 x 4", "5\\times 4"], ["5 x (2+3)", "5\\times (2+3)"], ["5×4", "5\\times4"], ["x x 4", "x\\times 4"]]) expect(parsed(x!)).toEqual(parsed(times!));
  });
  it("solves with it", () => {
    for (const equation of ["3\\times x=12", "3×x=12", "3*x=12", "2 x 2 + x = 8"]) {
      const result = operate({ op: "solve", equations: [equation], variables: [] });
      expect(JSON.stringify(result), equation).toMatch(/x=4/);
    }
  });
  it("graphs with it", () => {
    const engine = new Engine();
    for (const [text, answer] of [["5 x 4", 20], ["5x4", 20], ["5 × 4", 20], ["5*4", 20], ["5 x (2+3)", 25], ["2 + 3 × 4", 14]] as const) expect(engine.calculate(text).run(), text).toBeCloseTo(answer, 9);
    expect(engine.tidied(["y=2x × 5", "y=3 x 4"])).toEqual(["y=2x\\times 5", "y=3\\times 4"]);
    expect(engine.tidied(["y=2x+3"])).toEqual(["y=2x+3"]);
  });
});
