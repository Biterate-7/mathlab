import { describe, expect, it } from "vitest";
import { CONFIDENCE, interpret, proseWithMaths, sentences, type Interpretation } from "@/lib/spoken/interpret";

const intentOf = (text: string) => interpret(text).intent;
const actionOf = (text: string) => {
  const meaning: Interpretation = interpret(text);
  return "action" in meaning ? meaning.action : null;
};

describe("intent", () => {
  it.each([
    // The specification's own examples of each kind.
    ["x squared plus three", "expression"],
    ["Differentiate this", "instruction"],
    ["The derivative is positive", "explanation"],
    ["Actually, change the exponent to three", "correction"],
    ["Substitute two into that equation", "instruction"],
    ["Can you hear me?", "conversation"],
    ["I think we should get some lunch after this.", "conversation"],
    ["Are you hungry?", "conversation"],
    ["He told me about the football yesterday", "conversation"],
    ["what time is it", "conversation"],
    ["I have two dogs", "conversation"],
    ["Thank you.", "noise"],
    ["[Music]", "noise"],
    ["you", "noise"],
    ["go back to equation one", "reference"],
    ["the first equation", "reference"],
    ["Now I need to factorise.", "explanation"],
    ["Because the discriminant is negative there are no real roots.", "explanation"],
    ["The derivative of the expression is two x.", "explanation"],
    ["so the gradient at x equals 2 is 4", "explanation"],
    ["we multiply both sides by two", "explanation"],
    ["x squared plus", "unfinished"],
    ["yes", "control"],
    ["stop listening", "control"],
    ["why is the discriminant negative?", "unclear"],
    ["the derivative of x cubed", "expression"],
    ["find the derivative of x cubed", "instruction"],
  ])("“%s” is %s", (text, intent) => expect(intentOf(text)).toBe(intent));

  it.each([
    ["Let x squared plus three x minus four equal zero.", "x^2+3x-4=0"],
    ["First, we have x squared plus five x plus six equals zero.", "x^2+5x+6=0"],
    ["This becomes x plus two multiplied by x plus three equals zero.", "(x+2)(x+3)=0"],
    ["Therefore, x equals minus two or minus three.", "x=-2\\quad\\text{or}\\quad x=-3"],
    ["factorising gives x plus one times x plus two", "(x+1)(x+2)"],
  ])("finds the mathematics in “%s”", (text, latex) => {
    const meaning = interpret(text);
    expect(meaning.intent === "expression" && meaning.readings[0]!.latex).toBe(latex);
    expect(meaning.confidence).toBeGreaterThanOrEqual(CONFIDENCE.act);
  });
  it("is less sure of a lone letter or number", () => {
    expect(interpret("a").confidence).toBeLessThan(CONFIDENCE.act);
    expect(interpret("five").confidence).toBeLessThan(CONFIDENCE.act);
  });
  it("is less sure where words had to be mended", () => {
    expect(actionOf("Facto Rhys the equation.")).toMatchObject({ do: "transform", into: "factorised" });
    expect(interpret("Facto Rhys the equation.").confidence).toBeLessThan(interpret("Expand the equation.").confidence);
  });
});

describe("instructions", () => {
  it.each([
    ["Can you factorise the equation please", { do: "transform", into: "factorised", target: { ref: "current" } }],
    ["Expand the brackets", { do: "transform", into: "expanded", target: { ref: "current" } }],
    ["Integrate the previous expression", { do: "integrate", target: { ref: "previous" } }],
    ["integrate this between 0 and 2", { do: "integrate", from: 0, to: 2, target: { ref: "current" } }],
    ["Now calculate the second derivative", { do: "differentiate", order: 2, target: { ref: "current" } }],
    ["Substitute two for x", { do: "substitute", symbol: "x", target: { ref: "current" } }],
    ["substitute equation two into equation one", { do: "substitute", from: { ref: "named", name: "2" }, target: { ref: "named", name: "1" } }],
    ["evaluate this at x equals 2", { do: "substitute", symbol: "x" }],
    ["Move the three to the other side", { do: "move", target: { ref: "current" } }],
    ["Square both sides", { do: "both-sides", operation: "square" }],
    ["divide both sides by two", { do: "both-sides", operation: "divide" }],
    ["Call this equation one", { do: "name", name: "1" }],
    ["Use the same variable as before", { do: "same-variable" }],
    ["make x the subject", { do: "solve", variables: ["x"] }],
    ["solve equations one and two", { do: "solve", target: { ref: "all" } }],
    ["find the turning points", { do: "analyse", aspect: "stationary_points" }],
    ["plot this", { do: "graph", target: { ref: "current" } }],
    ["visualise the area under this from 0 to 2", { do: "area", from: 0, to: 2 }],
    ["find the limit as x approaches zero of sine x over x", { do: "limit", variable: "x", approaches: 0 }],
  ])("“%s”", (text, action) => expect(actionOf(text)).toMatchObject(action));
  it("leaves an instruction it can’t follow alone", () => {
    expect(interpret("differentiate the thing with the wiggly bit")).toMatchObject({ intent: "unclear", isInstruction: true });
  });
});

describe("corrections", () => {
  it.each([
    ["Change the three to five.", [{ kind: "replace", from: 3, to: 5 }]],
    ["Actually, change the 3 to 5.", [{ kind: "replace", from: 3, to: 5 }]],
    ["Replace five with seven.", [{ kind: "replace", from: 5, to: 7 }]],
    ["I meant cosine, not sine.", [{ kind: "function", from: "Sin", to: "Cos" }]],
    ["five, not seven", [{ kind: "replace", from: 7, to: 5 }]],
    ["The denominator should be x plus two.", [{ kind: "slot", slot: "denominator", to: ["Add", "x", 2] }]],
    ["Remove the final bracket.", [{ kind: "unbracket", which: "last" }]],
    ["Actually, that should be x cubed.", [{ kind: "similar", to: ["Power", "x", 3] }]],
    ["Change the positive sign to a negative.", [{ kind: "sign", to: "minus" }]],
  ])("“%s”", (text, edits) => expect(interpret(text)).toMatchObject({ intent: "correction", edits }));
  it("tells describing from correcting", () => {
    expect(intentOf("the denominator is positive")).toBe("explanation");
  });
});

describe("prose", () => {
  it("sets the mathematics in it", () => {
    expect(proseWithMaths("the derivative of the expression is two x")).toEqual({ markdown: "The derivative of the expression is $2x$.", spans: 1 });
  });
  it("keeps sentences apart but not decimals", () => {
    expect(sentences("x equals 3.5. Now square both sides.")).toEqual(["x equals 3.5.", "Now square both sides."]);
  });
});
