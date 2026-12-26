import { describe, expect, it, vi } from "vitest";
import { spoken } from "./spoken-kit";

const auto = () => spoken({ autoInsert: true });

describe("adding what was said", () => {
  it("waits to be accepted unless automatic insertion is on", async () => {
    const s = await spoken();
    await s.say("x squared plus three x minus four equals zero");
    expect(s.page()).toEqual([]);
    expect(s.pending()).toEqual([{ options: ["x^2+3x-4=0"], chosen: 0, reason: "setting", summary: "Add this" }]);
    await s.session.accept(s.state().proposals[0]!.id);
    expect(s.page()).toEqual(["x^2+3x-4=0"]);
    expect(s.pending()).toEqual([]);
  });
  it("adds what is certain by itself when that is on", async () => {
    const s = await auto();
    await s.say("open bracket two x plus three close bracket squared");
    expect(s.page()).toEqual(["(2x+3)^2"]);
  });
  it("asks about what is ambiguous even then, and remembers the answer", async () => {
    const s = await auto();
    await s.say("One over x plus two");
    expect(s.page()).toEqual([]);
    const [proposal] = s.state().proposals;
    expect(proposal).toMatchObject({ chosen: null, reason: "choose" });
    expect(proposal!.options.map((o) => o.latex).sort()).toEqual(["\\frac{1}{x+2}", "\\frac{1}{x}+2"]);
    expect(await s.session.accept(proposal!.id)).toBe(false);
    s.session.choose(proposal!.id, proposal!.options.findIndex((o) => o.latex === "\\frac{1}{x+2}"));
    await s.session.accept(proposal!.id);
    expect(s.page()).toEqual(["\\frac{1}{x+2}"]);
    await s.say("four over y plus seven");
    expect(s.pending()[0]!.options[0]).toBe("\\frac{4}{y+7}");
  });
  it("never adds conversation, and stays quiet about it", async () => {
    const s = await auto();
    for (const line of ["I think we should get some lunch after this.", "Can you hear me?", "Thank you.", "[Music]"]) await s.say(line);
    expect(s.page()).toEqual([]);
    expect(s.state()).toMatchObject({ proposals: [], notice: null });
  });
  it("says so when someone pressed to speak and it wasn’t mathematics", async () => {
    const s = await spoken();
    await s.say("I think we should get some lunch after this.", "push");
    expect(s.state().notice).toMatchObject({ transcript: "I think we should get some lunch after this." });
  });
  it("holds something the recogniser was unsure of", async () => {
    const s = await auto();
    await s.session.hear({ transcript: "x squared plus one", source: "push", confidence: 0.2 });
    expect(s.pending()[0]).toMatchObject({ chosen: 0, reason: "check" });
  });
  it("adds typed mathematics straight away", async () => {
    const s = await spoken();
    expect(await s.type("x^2 + 1 = 0")).toBe("handled");
    expect(await s.type("\\frac{1}{2}")).toBe("handled");
    expect(s.page()).toEqual(["x^2+1=0", "\\frac{1}{2}"]);
  });
  it("passes on what it can’t do itself only when it was typed", async () => {
    const s = await spoken();
    expect(await s.type("Explain why the discriminant is negative")).toBe("not-understood");
    expect(await s.say("Explain why the discriminant is negative")).toBe("handled");
    expect(s.state().notice).toMatchObject({ canAsk: true });
  });
  it("rejects without touching the page", async () => {
    const s = await spoken();
    await s.say("x plus one");
    s.session.reject(s.state().proposals[0]!.id);
    expect([s.page(), s.pending()]).toEqual([[], []]);
  });
  it("takes a corrected version, and refuses a malformed one", async () => {
    const s = await spoken();
    await s.say("x plus one");
    const { id } = s.state().proposals[0]!;
    expect(await s.session.accept(id, "\\frac{x}{")).toBe(false);
    expect([s.page(), s.pending().length, s.state().notice?.kind]).toEqual([[], 1, "problem"]);
    expect(await s.session.accept(id, "x+2")).toBe(true);
    expect(s.page()).toEqual(["x+2"]);
  });
  it("ignores an echo, but not the same thing said again later", async () => {
    const s = await auto();
    await s.say("x plus one");
    await s.say("x plus one");
    expect(s.page()).toEqual(["x+1"]);
    s.wait(5000);
    await s.say("x plus one");
    expect(s.page()).toEqual(["x+1", "x+1"]);
  });
});

describe("a sentence said in pieces", () => {
  it("waits for the rest of something unfinished", async () => {
    const s = await auto();
    await s.say("x squared plus");
    expect(s.page()).toEqual([]);
    await s.say("three x");
    expect(s.page()).toEqual(["x^2+3x"]);
    await s.say("minus four equals zero");
    expect(s.page()).toEqual(["x^2+3x-4=0"]);
  });
  it("carries on in the proposal", async () => {
    const s = await spoken();
    await s.say("x squared plus three x");
    await s.say("minus four equals zero");
    expect(s.pending().map((p) => p.options)).toEqual([["x^2+3x-4=0"]]);
  });
  it("starts afresh after a while, or once the line has been edited", async () => {
    const s = await auto();
    await s.say("x equals minus two");
    s.wait(60_000);
    await s.say("or minus three");
    expect(s.page()[0]).toBe("x=-2");
  });
});

describe("derivations", () => {
  it("keeps the specification’s example as separate lines", async () => {
    const s = await auto();
    await s.say("First, we have x squared plus five x plus six equals zero.");
    await s.say("This becomes x plus two multiplied by x plus three equals zero.");
    await s.say("Therefore, x equals minus two or minus three.");
    expect(s.page()).toEqual(["x^2+5x+6=0", "(x+2)(x+3)=0", "x=-2\\quad\\text{or}\\quad x=-3"]);
  });
  it("factorises in context, and doesn’t write the answer twice", async () => {
    const s = await auto();
    await s.say("Start with x squared plus five x plus six equals zero.");
    await s.say("Now factorise it.");
    await s.say("This becomes x plus two multiplied by x plus three equals zero.");
    expect(s.page()).toEqual(["x^2+5x+6=0", "(x+2)(x+3)=0"]);
    expect(s.blocks()[1]!.links).toEqual([{ relation: "derived-from", blockId: s.blocks()[0]!.id }]);
  });
  it("differentiates the specification’s example", async () => {
    const s = await auto();
    await s.say("Differentiate x squared plus three x with respect to x");
    expect(s.page()).toEqual(["\\frac{d}{dx}\\left(x^2+3x\\right)=2x+3"]);
    await s.say("now calculate the second derivative");
    expect(s.page()[1]).toBe("\\frac{d}{dx}\\left(2x+3\\right)=2");
  });
  it("finds the second derivative of the function, not of its derivative", async () => {
    const s = await auto();
    for (const line of ["x cubed", "differentiate this", "now calculate the second derivative"]) await s.say(line);
    expect(s.page()[2]).toBe("\\frac{d^{2}}{dx^{2}}\\left(x^3\\right)=6x");
  });
  it("rearranges step by step", async () => {
    const s = await auto();
    for (const line of ["two x plus three equals seven", "move the three to the other side", "divide both sides by two"]) await s.say(line);
    expect(s.page()).toEqual(["2x+3=7", "2x=4", "x=2"]);
  });
  it("won’t divide by nothing", async () => {
    const s = await auto();
    await s.say("two x equals four");
    await s.say("divide both sides by zero");
    expect(s.page()).toEqual(["2x=4"]);
    expect(s.state().notice?.message).toMatch(/divided by 0/);
  });
  it("turns an inequality round when dividing by a negative", async () => {
    const s = await auto();
    await s.say("minus two x is less than four");
    await s.say("divide both sides by minus two");
    expect(s.page()[1]).toContain(">");
  });
  it("writes explanations as text between the lines", async () => {
    const s = await auto();
    await s.say("x squared plus three x");
    await s.say("The derivative of the expression is two x plus three.");
    expect(s.page()).toEqual(["x^2+3x", "The derivative of the expression is $2x+3$."]);
    await s.say("differentiate this");
    expect(s.page()[2]).toContain("=2x+3");
  });
  it("does two things said together", async () => {
    const s = await auto();
    await s.say("x squared minus four equals zero");
    await s.say("factorise this and then solve it");
    expect(s.page()).toEqual(["x^2-4=0", "(x-2)(x+2)=0", "x=-2,\\quad x=2"]);
  });
});

describe("references", () => {
  it("asks which expression when nothing says", async () => {
    const s = await auto();
    s.equation("x^2-1");
    s.equation("x^2-4");
    await s.say("factorise this");
    expect(s.pending()[0]).toMatchObject({ chosen: null, options: ["(x-2)(x+2)", "(x-1)(x+1)"] });
  });
  it("uses the selected equation, wherever it is", async () => {
    const s = await auto();
    const first = s.equation("x^2-1");
    s.equation("x^2-4");
    s.select(first);
    await s.say("factorise this");
    expect(s.page()).toEqual(["x^2-1", "(x-1)(x+1)", "x^2-4"]);
  });
  it("substitutes one named equation into another", async () => {
    const s = await auto();
    for (const line of ["y equals two x plus one", "call this equation one", "x plus y equals seven", "call this equation two", "substitute equation one into equation two"]) await s.say(line);
    expect(s.blocks().slice(0, 2).map((b) => b.metadata.name)).toEqual(["1", "2"]);
    expect(s.page()[2]).toBe("3x+1=7");
  });
  it("says so when nothing has the name", async () => {
    const s = await auto();
    await s.say("x plus one");
    await s.say("call this equation one");
    await s.say("differentiate equation four");
    expect(s.state().notice?.message).toBe("Nothing on this page is called (4).");
  });
  it("works on something still waiting, and links to it once both are added", async () => {
    const s = await spoken();
    await s.say("x squared plus five x plus six equals zero");
    await s.say("factorise this");
    await s.session.acceptAll();
    expect(s.page()).toEqual(["x^2+5x+6=0", "(x+2)(x+3)=0"]);
    expect(s.blocks()[1]!.links[0]?.blockId).toBe(s.blocks()[0]!.id);
  });
  it("keeps the order said when a later one is accepted first", async () => {
    const s = await spoken();
    await s.say("x equals one");
    await s.say("y equals two");
    const [a, b] = s.state().proposals;
    await s.session.accept(b!.id);
    await s.session.accept(a!.id);
    expect(s.page()).toEqual(["x=1", "y=2"]);
  });
  it("fills an empty line that was waiting", async () => {
    const s = await auto();
    s.select(s.equation(""));
    await s.say("x plus one");
    expect(s.page()).toEqual(["x+1"]);
    s.session.undo();
    expect(s.page()).toEqual([""]);
  });
});

describe("corrections", () => {
  it("changes only the three, and can be undone and redone", async () => {
    const s = await auto();
    await s.say("x squared plus three x plus two equals zero");
    await s.say("Actually, change the three to five");
    expect(s.page()).toEqual(["x^2+5x+2=0"]);
    await s.say("undo");
    expect(s.page()).toEqual(["x^2+3x+2=0"]);
    await s.say("redo");
    await s.settled();
    expect(s.page()).toEqual(["x^2+5x+2=0"]);
  });
  it("asks which three", async () => {
    const s = await auto();
    await s.say("three x plus three equals zero");
    await s.say("change the three to five");
    expect(s.page()).toEqual(["3x+3=0"]);
    expect(s.pending()[0]).toMatchObject({ chosen: null });
    expect(s.pending()[0]!.options).toEqual(expect.arrayContaining(["5x+3=0", "3x+5=0", "5x+5=0"]));
  });
  it("corrects something still waiting where it is", async () => {
    const s = await spoken();
    await s.say("sine of x");
    await s.say("I meant cosine, not sine");
    expect(s.pending().map((p) => p.options)).toEqual([["\\cos x"]]);
  });
  it("says when what was named isn’t there", async () => {
    const s = await auto();
    await s.say("x plus one");
    await s.say("change the nine to five");
    expect(s.page()).toEqual(["x+1"]);
    expect(s.state().notice?.message).toBe("There’s no $9$ in $x+1$.");
  });
  it("won’t undo over an edit made by hand", async () => {
    const s = await auto();
    await s.say("x plus one");
    await new Promise((r) => setTimeout(r, 5));
    s.ws.updateBlock(s.blocks()[0]!.id, "equation", { latex: "x+99" });
    s.session.undo();
    expect(s.page()).toEqual(["x+99"]);
  });
  it("always checks before removing", async () => {
    const s = await auto();
    await s.say("x plus one");
    await s.say("delete the last line");
    expect(s.page()).toEqual(["x+1"]);
    expect(s.pending()[0]).toMatchObject({ reason: "remove" });
    await s.session.accept(s.state().proposals[0]!.id);
    expect(s.page()).toEqual([]);
    s.session.undo();
    expect(s.page()).toEqual(["x+1"]);
  });
});

describe("other instructions", () => {
  it("offers to remove the selected block, whatever is in it", async () => {
    const s = await auto();
    s.equation("x+1");
    const text = s.ws.insertBlock(s.pageId, { type: "heading", content: { text: "Working", level: 2 } })!;
    s.select(text);
    await s.type("Delete this");
    expect(s.state().proposals[0]!.options[0]).toMatchObject({ label: "Working", step: { kind: "remove", id: text } });
    expect(s.blocks()).toHaveLength(2);
  });
  it("draws a graph linked to its equation", async () => {
    const s = await auto();
    await s.say("x squared");
    await s.say("plot this");
    expect(s.page()).toEqual(["x^2", "[graph]"]);
    expect(s.blocks()[1]!.links).toEqual([{ relation: "graphs", blockId: s.blocks()[0]!.id }]);
  });
  it("shows an area", async () => {
    const s = await auto();
    await s.say("x squared");
    await s.say("visualise the area under this from 0 to 2");
    expect(s.page()[1]).toBe("[visualisation]");
  });
  it("stops listening when told to", async () => {
    const s = await auto();
    await s.say("stop listening");
    expect(s.stops).toBe(1);
  });
  it("leaves the page alone when the engine fails", async () => {
    const s = await auto();
    await s.say("x squared");
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    (s.session as unknown as { options: { math: unknown } }).options.math = async () => { throw new Error("worker died"); };
    await s.say("factorise this");
    expect(s.page()).toEqual(["x^2"]);
    expect(s.state().notice).toMatchObject({ kind: "problem", transcript: "factorise this" });
    quiet.mockRestore();
  });
  it("keeps proposals with their own page", async () => {
    const s = await spoken();
    await s.say("x plus one");
    const other = s.ws.createPage(s.notebookId)!;
    s.session.open(s.notebookId, other);
    await s.say("factorise this");
    expect(s.state().notice?.message).toMatch(/no expression on this page/);
  });
});
