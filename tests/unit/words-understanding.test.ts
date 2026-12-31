import { describe, expect, it } from "vitest";
import { interpret } from "@/lib/words/interpret";
import { isMark } from "@/lib/words/on-graph";
import { understand } from "@/lib/words/understanding/understand";
import { words } from "./words-kit";

const plain = (latex: string | null | undefined) => (latex ?? "").replace(/\\(?:left|right|[,;! ])|\s|\\quad/g, "");
/** Says each thing in turn, and gives the page as it is then. */
async function talk(...said: string[]) {
  const page = await words();
  for (const text of said) {
    await page.write(text);
    await page.settled();
  }
  return { ...page, lines: page.page().map(plain) };
}

describe("expressions in words", () => {
  it.each([
    ["x squared plus three x minus four", "x^2+3x-4"],
    ["two x cubed minus five", "2x^3-5"],
    ["open bracket x plus one close bracket squared", "(x+1)^2"],
    ["the square root of nine", "\\sqrt{9}"],
    ["the cube root of x", "\\sqrt[3]{x}"],
    ["sine of two x", "\\sin2x"],
    ["e to the power of negative x", "e^{-x}"],
    ["log base two of eight", "\\log_28"],
    ["natural log of x", "\\lnx"],
    ["pi r squared", "\\pir^2"],
    ["x to the fourth", "x^4"],
    ["three quarters", "\\frac{3}{4}"],
    ["x sub one plus x sub two", "x_1+x_2"],
    ["the absolute value of x minus three", "|x-3|"],
    ["y equals two x plus one", "y=2x+1"],
    ["x is greater than or equal to five", "x\\ge5"],
    ["cos squared x plus sin squared x equals one", "\\cos^2x+\\sin^2x=1"],
    ["the quantity x plus two all over three", "\\frac{x+2}{3}"],
    ["five factorial", "5!"],
    ["negative three times x", "-3x"],
    ["x y plus y z", "xy+yz"],
    ["half of x", "\\frac{1}{2}x"],
    ["one hundred and twenty three plus four", "123+4"],
    ["zero point five x", "0.5x"],
  ])("%s", (text, latex) => {
    const meaning = interpret(text);
    expect(meaning.intent).toBe("expression");
    expect("readings" in meaning ? meaning.readings.map((r) => plain(r.latex)) : []).toContain(latex);
  });
});

describe("expressions as they are typed", () => {
  it.each([
    ["sqrt(x+1)", "\\sqrt{x+1}"], ["sqrt x", "\\sqrt{x}"], ["cbrt(x)", "\\sqrt[3]{x}"], ["abs(x - 2)", "|x-2|"], ["exp(2x)", "e^{2x}"], ["x**2", "x^2"], ["asin(x)", "\\arcsinx"], ["log_2(x)", "\\log_2x"], ["log10(x)", "\\log_{10}x"], ["sinx", "\\sinx"],
    ["1/sqrt(x)", "\\frac{1}{\\sqrt{x}}"], ["int x^2 dx", "\\intx^2dx"], ["[1,2;3,4]", "\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}"], ["[[1,2],[3,4]]", "\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}"], ["<1,2>", "(1,2)"], ["f(x) = sqrt(x)", "f(x)=\\sqrt{x}"],
  ])("%s", (text, latex) => {
    const meaning = interpret(text);
    expect("readings" in meaning ? meaning.readings.map((r) => plain(r.latex)) : [meaning]).toEqual([latex]);
  });
});

describe("formulas from other subjects", () => {
  it.each([
    ["F = ma", "F=ma"], ["v = u + at", "v=u+at"], ["v^2 = u^2 + 2as", "v^2=u^2+2as"], ["PV = nRT", "PV=nRT"], ["A = lw", "A=lw"], ["V = IR", "V=IR"], ["E = mc^2", "E=mc^2"], ["y = mx + c", "y=mx+c"],
    // A capital M and a small m are different things.
    ["F = GMm/r^2", "F=\\frac{GMm}{r^2}"],
    // Phones start a sentence with a capital.
    ["Y = 2x + 1", "y=2x+1"], ["X = 5", "x=5"], ["Y = 2X + 1", "y=2x+1"], ["r = 5 cm", null],
    // Short words stay words.
    ["x = 2 or x = 3", "x=2\\text{or}x=3"], ["y = sin x", "y=\\sinx"], ["x = two", "x=2"],
  ])("%s", (text, latex) => {
    const meaning = interpret(text);
    // Units aren't letters to multiply.
    if (latex === null) expect(meaning.intent).not.toBe("expression");
    else expect("readings" in meaning ? meaning.readings.map((r) => plain(r.latex)) : [meaning]).toEqual([latex]);
  });
  it.each([
    [["v = u + at", "make t the subject"], "t=\\frac{v-u}{a}"], [["V = IR", "make r the subject"], "R=\\frac{V}{I}"], [["PV = nRT", "rearrange for v"], "V=\\frac{RTn}{P}"], [["find t if v = u + at"], "t=\\frac{v-u}{a}"], [["find t when v = u + at"], "t=\\frac{v-u}{a}"],
    [["y = 2x + 1", "find y when x = 3"], "7"],
  ])("%s", async (said, answer) => {
    const page = await words();
    for (const text of said) await page.write(text);
    await page.settled();
    expect(plain(page.page().at(-1)!)).toContain(answer);
  });
  it("asks what 1/2at^2 divides by", () => expect((interpret("s = ut + 1/2at^2") as { readings: unknown[] }).readings).toHaveLength(2));
});

describe("expected values", () => {
  it.each([
    ["the expected value of B(10, 0.3)", "E(X)=np=10\\times0.3=3"], ["find the variance of B(10, 0.3)", "=2.1"], ["standard deviation of N(5, 4)", "\\sigma=\\sqrt{4}=2"], ["what is the expected value of a binomial with 10 trials and probability 0.3", "=3"],
    // 0.2 + 1 + 0.9 = 2.1, and 0.2 + 2 + 2.7 − 2.1² = 0.49.
    ["find the expected value of 1, 2, 3 with probabilities 0.2, 0.5, 0.3", "=2.1"], ["variance of 1, 2, 3 with probabilities 0.2, 0.5, 0.3", "=0.49"],
  ])("%s", async (text, answer) => {
    const page = await words();
    await page.write(text);
    await page.settled();
    expect(plain(page.page().at(-1)!)).toContain(answer);
  });
  it("doesn’t take E(X) for e times x", async () => {
    const page = await words();
    await page.write("find E(X)");
    await page.settled();
    expect(page.state().notice?.message).toContain("Say what X can be");
    expect(page.page()).toEqual([]);
  });
  it("refuses probabilities that don’t add up to 1", async () => {
    const page = await words();
    await page.write("expected value of 1, 2 with probabilities 0.2, 0.5");
    await page.settled();
    expect(page.state().notice?.message).toContain("0.7");
    expect(page.page()).toEqual([]);
  });
});

describe("words with two meanings", () => {
  // Never one of them without asking.
  it.each([
    ["one over x plus one", ["\\frac{1}{x}+1", "\\frac{1}{x+1}"]],
    ["square root of x plus one", ["\\sqrt{x}+1", "\\sqrt{x+1}"]],
    ["x plus one over two", ["x+\\frac{1}{2}", "\\frac{x+1}{2}"]],
    ["e to the x plus one", ["e^x+1", "e^{x+1}"]],
    ["sine of x squared", ["\\sin(x^2)", "\\sin^2x"]],
    ["two over x minus three", ["\\frac{2}{x}-3", "\\frac{2}{x-3}"]],
    ["integrate one over x plus one", []],
    ["plot square root of x plus one", []],
    ["differentiate e to the x plus one", []],
  ])("asks which: %s", async (text, options) => {
    const page = await talk(text);
    expect(page.lines).toEqual([]);
    const [asked] = page.pending();
    expect(asked!.options.length).toBeGreaterThan(1);
    expect(asked!.chosen).toBeNull();
    for (const option of options) expect(asked!.options.map((o) => plain(o).replaceAll("{(", "(").replaceAll(")}", ")"))).toContainEqual(option);
  });
  it.each([
    "x squared plus one", "one over x", "square root of x", "1/(x+1)", "1/x + 1", "sqrt(x+1)", "one over open bracket x plus one close bracket", "x plus one all over two",
    "plot x squared", "integrate x squared from 0 to 3", "solve x squared equals 4", "differentiate sin x",
  ])("doesn’t ask: %s", async (text) => {
    const page = await talk(text);
    expect(page.pending()).toEqual([]);
    expect(page.lines.length).toBeGreaterThan(0);
  });
});

describe("what “it” is", () => {
  it.each<[string, string[], string]>([
    ["the brief’s own conversation", ["x squared plus three x minus four", "Plot it.", "Find where it crosses the x axis.", "Now differentiate it."], "\\frac{d}{dx}(x^2+3x-4)=2x+3"],
    ["and its tangent", ["x squared plus three x minus four", "Plot it.", "Find where it crosses the x axis.", "Now differentiate it.", "Show the tangent at x equals two."], "y=7x-8"],
    ["the result", ["expand (x+1)(x+2)", "differentiate the result"], "2x+3"],
    ["the derivative", ["x cubed", "differentiate it", "find where the derivative is zero"], "(0,0)"],
    ["the original", ["x cubed", "differentiate it", "integrate the original function"], "=\\frac{x^4}{4}+C"],
    ["the equation above", ["2x + 1 = 7", "solve the equation above"], "x=3"],
    ["the first one", ["x squared", "x cubed", "differentiate the first one"], "\\frac{d}{dx}(x^2)=2x"],
    ["the second function", ["x squared", "x cubed", "differentiate the second function"], "\\frac{d}{dx}(x^3)=3x^2"],
    ["both", ["x squared", "x plus 2", "find where both of them meet"], "(2,4)"],
    ["a function by name", ["f(x) = x^2 + 1", "g(x) = x^3", "differentiate f"], "2x"],
    ["its value", ["f(x) = x^2 + 1", "find f(3)"], "10"],
  ])("%s", async (_, said, line) => {
    expect((await talk(...said)).lines.some((l) => l.includes(line))).toBe(true);
  });

  it("is what is selected, before what came last", async () => {
    const page = await words();
    await page.write("x squared");
    await page.write("x cubed");
    page.select(page.only("equation")[0]!.id);
    await page.write("differentiate this");
    await page.settled();
    expect(page.page().map(plain)).toContain("\\frac{d}{dx}(x^2)=2x");
  });
  it("is what is named, before what is selected", async () => {
    const page = await words();
    await page.write("x squared");
    await page.write("x cubed");
    page.select(page.only("equation")[0]!.id);
    await page.write("differentiate the second function");
    await page.settled();
    expect(page.page().map(plain)).toContain("\\frac{d}{dx}(x^3)=3x^2");
  });
  it("still knows what it was about when the page is opened again", async () => {
    const page = await words();
    await page.write("x squared plus 3x");
    page.reopen();
    await page.write("differentiate it");
    await page.settled();
    expect(page.page().map(plain).some((l) => l.includes("2x+3"))).toBe(true);
  });
});

describe("several things at once", () => {
  it("plots, finds the roots and marks the turning point", async () => {
    const page = await talk("Plot x squared minus five x plus six, find its roots and mark its turning point.");
    const [graph] = page.only("graph");
    expect(page.only("graph")).toHaveLength(1);
    expect(graph!.content.items.some((e) => isMark(e) && e.type === "expression" && plain(e.latex).includes("\\frac{5}{2}"))).toBe(true);
    expect(page.lines.join(" ")).toMatch(/x=2.*x=3/);
  });
  it("expands, simplifies and differentiates the result", async () => {
    const page = await talk("(x+1)(x+2) + x", "Expand this, simplify it and then differentiate the result.");
    expect(page.lines.at(-1)).toContain("=2x+4");
  });
  it("finds the derivative, its zeros and the stationary points", async () => {
    const page = await talk("x cubed minus 3x", "Find the derivative, calculate where it equals zero and identify the stationary points.");
    expect(page.lines.join(" ")).toContain("3x^2-3");
    expect(page.lines.join(" ")).toContain("(1,-2)");
    expect(page.lines.join(" ")).toContain("(-1,2)");
  });
  it("compares two functions and shows where they meet", async () => {
    const page = await talk("x squared", "x plus 2", "Compare these two functions and highlight where they intersect.");
    expect(page.lines.join(" ")).toContain("(2,4)");
    expect(page.only("graph").at(-1)?.content.items.filter(isMark).length).toBeGreaterThanOrEqual(2);
  });
  it("integrates between limits and shows the area", async () => {
    const page = await talk("x squared", "Integrate this function between zero and three and show the area.");
    expect(page.lines.join(" ")).toContain("=9");
    expect(page.only("visualisation")).toHaveLength(1);
  });
  it("keeps what worked when a later step can’t be done", async () => {
    const page = await talk("x squared plus 1", "differentiate it, then find its inverse matrix");
    expect(page.lines.some((l) => l.includes("=2x"))).toBe(true);
    expect(page.state().notice?.kind).toBe("problem");
  });
  it("draws no second copy of a graph that is there", async () => {
    const page = await talk("plot x squared", "plot x squared", "plot it");
    expect(page.only("graph")).toHaveLength(1);
  });
  it("takes back what a request made, and puts it back", async () => {
    const page = await words();
    await page.write("x squared");
    await page.write("differentiate it");
    await page.settled();
    const made = page.page();
    await page.write("undo");
    expect(page.page()).toEqual(["x^2"]);
    await page.write("redo");
    await page.settled();
    expect(page.page()).toEqual(made);
  });
});

describe("what MathLab can’t do", () => {
  // It says so, and makes nothing up.
  it.each([
    "solve the differential equation dy/dx = 2y", "carry out a hypothesis test", "draw a histogram", "find the laplace transform of this", "what is the double integral of xy", "prove that root 2 is irrational",
    "find the maclaurin series of sin x", "use newton raphson to find a root", "use the sine rule to find the angle", "find the conditional probability of A given B", "plot the polar curve r = 2", "find the curl of this field", "where does the quadratic formula come from", "construct a perpendicular bisector",
  ])("%s", async (text) => {
    const page = await talk("x squared plus 1", text);
    expect(page.lines).toEqual(["x^2+1"]);
    expect(page.pending()).toEqual([]);
    expect(page.state().notice?.kind).toBe("problem");
    expect(page.state().notice?.message).not.toContain("didn’t understand");
  });
  it.each<[string, string, RegExp]>([
    ["x squared", "plot it from 5 to 1", /smaller value to a larger/],
    ["1/x", "integrate it from -1 to 1", /./],
    ["x squared + 1 = 0", "solve it over the reals", /./],
    ["matrix 1, 2; 2, 4", "find its inverse", /no inverse|singular|determinant/i],
    ["2, 4, 6", "find the quartiles", /four/],
    ["(0, 0)", "find the unit vector", /./],
  ])("of %s: %s", async (given, text, why) => {
    const page = await talk(given, text);
    const said = `${page.state().notice?.message ?? ""} ${page.lines.join(" ")}`;
    expect(said).toMatch(why);
    expect(said).not.toMatch(/undefined|NaN|\[object/);
  });
});

describe("what isn’t for MathLab", () => {
  it.each([
    "what time is it", "hello there", "how are you today", "make me a sandwich", "what's the weather like", "tell me a joke", "who won the football", "i have two dogs", "my sister is taller than me", "let's go to the shops", "play some music",
    "the bus was late again", "can you order me a pizza", "i am so tired of homework", "what should i have for dinner", "do you like cats", "this is boring", "asdf ghjkl qwerty", "i need to buy a new phone", "turn the lights off", "set an alarm for seven", "my friend shared her lunch", "where is the nearest station", "the film was really good",
  ])("%s", async (text) => {
    const page = await talk("x squared plus 1", text);
    expect(page.lines).toEqual(["x^2+1"]);
    expect(page.pending()).toEqual([]);
  });
});

describe("the plan", () => {
  it("is in order, and says what waits for what", () => {
    const { operations, problem } = understand("plot x squared, differentiate it and then find where the derivative is zero");
    expect(problem).toBeNull();
    expect(operations.length).toBe(3);
    const ids = operations.map((o) => o.record.id);
    for (const [i, { record }] of operations.entries()) for (const needed of record.dependsOn) expect(ids.indexOf(needed)).toBeLessThan(i);
  });
  it("is the same every time", () => {
    const text = "expand this, simplify it and then differentiate the result";
    expect(understand(text)).toEqual(understand(text));
  });
});
