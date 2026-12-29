import { describe, expect, it, vi } from "vitest";
import { words } from "./words-kit";

describe("adding what was written", () => {
  it("adds what is certain by itself", async () => {
    const s = await words();
    await s.write("open bracket two x plus three close bracket squared");
    expect(s.page()).toEqual(["(2x+3)^2"]);
  });
  it("asks about what is ambiguous, and remembers the answer", async () => {
    const s = await words();
    await s.write("One over x plus two");
    expect(s.page()).toEqual([]);
    const [proposal] = s.state().proposals;
    expect(proposal).toMatchObject({ chosen: null, reason: "choose" });
    expect(proposal!.options.map((o) => o.latex).sort()).toEqual(["\\frac{1}{x+2}", "\\frac{1}{x}+2"]);
    expect(await s.session.accept(proposal!.id)).toBe(false);
    s.session.choose(proposal!.id, proposal!.options.findIndex((o) => o.latex === "\\frac{1}{x+2}"));
    await s.session.accept(proposal!.id);
    expect(s.page()).toEqual(["\\frac{1}{x+2}"]);
    await s.write("four over y plus seven");
    expect(s.pending()[0]!.options[0]).toBe("\\frac{4}{y+7}");
  });
  it("says it didn’t understand conversation, and adds none of it", async () => {
    const s = await words();
    for (const line of ["I think we should get some lunch after this.", "Can you help me?", "Thank you."]) {
      await s.write(line);
      expect(s.state().notice).toMatchObject({ kind: "problem", message: expect.stringContaining("didn’t understand"), text: line });
    }
    expect([s.page(), s.pending()]).toEqual([[], []]);
    await s.write("x squared");
    expect(s.state().notice).toBeNull();
  });
  it("holds something it is unsure of", async () => {
    const s = await words();
    await s.write("five");
    expect(s.page()).toEqual([]);
    expect(s.pending()).toEqual([{ options: ["5"], chosen: 0, reason: "check", summary: "Add this" }]);
    await s.session.accept(s.state().proposals[0]!.id);
    expect([s.page(), s.pending()]).toEqual([["5"], []]);
  });
  it("offers something unfinished back to be edited", async () => {
    const s = await words();
    await s.write("x squared plus");
    expect(s.page()).toEqual([]);
    expect(s.state().notice).toMatchObject({ kind: "info", text: "x squared plus" });
  });
  it("adds symbols and LaTeX straight away", async () => {
    const s = await words();
    await s.write("x^2 + 1 = 0");
    await s.write("\\frac{1}{2}");
    expect(s.page()).toEqual(["x^2+1=0", "\\frac{1}{2}"]);
  });
  it("offers back an instruction it can’t carry out", async () => {
    const s = await words();
    for (const line of ["Explain why the discriminant is negative", "Draw me a cylinder with a hole in it"]) {
      await s.write(line);
      expect(s.state().notice).toMatchObject({ kind: "problem", text: line });
    }
    expect([s.page(), s.pending()]).toEqual([[], []]);
  });
  it("rejects without touching the page", async () => {
    const s = await words();
    await s.write("five");
    s.session.reject(s.state().proposals[0]!.id);
    expect([s.page(), s.pending()]).toEqual([[], []]);
  });
  it("takes a corrected version, and refuses a malformed one", async () => {
    const s = await words();
    await s.write("five");
    const { id } = s.state().proposals[0]!;
    expect(await s.session.accept(id, "\\frac{x}{")).toBe(false);
    expect([s.page(), s.pending().length, s.state().notice?.kind]).toEqual([[], 1, "problem"]);
    expect(await s.session.accept(id, "x+2")).toBe(true);
    expect(s.page()).toEqual(["x+2"]);
  });
});

describe("derivations", () => {
  it("keeps the specification’s example as separate lines", async () => {
    const s = await words();
    await s.write("First, we have x squared plus five x plus six equals zero.");
    await s.write("This becomes x plus two multiplied by x plus three equals zero.");
    await s.write("Therefore, x equals minus two or minus three.");
    expect(s.page()).toEqual(["x^2+5x+6=0", "(x+2)(x+3)=0", "x=-2\\quad\\text{or}\\quad x=-3"]);
  });
  it("factorises in context, and doesn’t write the answer twice", async () => {
    const s = await words();
    await s.write("Start with x squared plus five x plus six equals zero.");
    await s.write("Now factorise it.");
    await s.write("This becomes x plus two multiplied by x plus three equals zero.");
    expect(s.page()).toEqual(["x^2+5x+6=0", "(x+2)(x+3)=0"]);
    expect(s.blocks()[1]!.links).toEqual([{ relation: "derived-from", blockId: s.blocks()[0]!.id }]);
  });
  it("differentiates the specification’s example", async () => {
    const s = await words();
    await s.write("Differentiate x squared plus three x with respect to x");
    expect(s.page()).toEqual(["\\frac{d}{dx}\\left(x^2+3x\\right)=2x+3"]);
    await s.write("now calculate the second derivative");
    expect(s.page()[1]).toBe("\\frac{d}{dx}\\left(2x+3\\right)=2");
  });
  it("finds the second derivative of the function, not of its derivative", async () => {
    const s = await words();
    for (const line of ["x cubed", "differentiate this", "now calculate the second derivative"]) await s.write(line);
    expect(s.page()[2]).toBe("\\frac{d^{2}}{dx^{2}}\\left(x^3\\right)=6x");
  });
  it("rearranges step by step", async () => {
    const s = await words();
    for (const line of ["two x plus three equals seven", "move the three to the other side", "divide both sides by two"]) await s.write(line);
    expect(s.page()).toEqual(["2x+3=7", "2x=4", "x=2"]);
  });
  it("won’t divide by nothing", async () => {
    const s = await words();
    await s.write("two x equals four");
    await s.write("divide both sides by zero");
    expect(s.page()).toEqual(["2x=4"]);
    expect(s.state().notice?.message).toMatch(/divided by 0/);
  });
  it("turns an inequality round when dividing by a negative", async () => {
    const s = await words();
    await s.write("minus two x is less than four");
    await s.write("divide both sides by minus two");
    expect(s.page()[1]).toContain(">");
  });
  it("writes explanations as text between the lines", async () => {
    const s = await words();
    await s.write("x squared plus three x");
    await s.write("The derivative of the expression is two x plus three.");
    expect(s.page()).toEqual(["x^2+3x", "The derivative of the expression is $2x+3$."]);
    await s.write("differentiate this");
    expect(s.page()[2]).toContain("=2x+3");
  });
  it("does two things asked for together", async () => {
    const s = await words();
    await s.write("x squared minus four equals zero");
    await s.write("factorise this and then solve it");
    expect(s.page()).toEqual(["x^2-4=0", "(x-2)(x+2)=0", "x=-2,\\quad x=2"]);
  });
});

describe("references", () => {
  it("asks which expression when nothing makes that plain", async () => {
    const s = await words();
    s.equation("x^2-1");
    s.equation("x^2-4");
    await s.write("factorise this");
    expect(s.pending()[0]).toMatchObject({ chosen: null, options: ["(x-2)(x+2)", "(x-1)(x+1)"] });
  });
  it("uses the selected equation, wherever it is", async () => {
    const s = await words();
    const first = s.equation("x^2-1");
    s.equation("x^2-4");
    s.select(first);
    await s.write("factorise this");
    expect(s.page()).toEqual(["x^2-1", "(x-1)(x+1)", "x^2-4"]);
  });
  it("substitutes one named equation into another", async () => {
    const s = await words();
    for (const line of ["y equals two x plus one", "call this equation one", "x plus y equals seven", "call this equation two", "substitute equation one into equation two"]) await s.write(line);
    expect(s.blocks().slice(0, 2).map((b) => b.metadata.name)).toEqual(["1", "2"]);
    expect(s.page()[2]).toBe("3x+1=7");
  });
  it("says so when nothing has the name", async () => {
    const s = await words();
    await s.write("x plus one");
    await s.write("call this equation one");
    await s.write("differentiate equation four");
    expect(s.state().notice?.message).toBe("Nothing on this page is called (4).");
  });
  it("works on something still waiting, and links to it once both are added", async () => {
    const s = await words();
    await s.write("sign of x equals pie");
    await s.write("divide both sides by one over x plus two");
    expect(s.pending().map((p) => p.reason)).toEqual(["check", "choose"]);
    s.session.choose(s.state().proposals[1]!.id, 0);
    await s.session.acceptAll();
    expect(s.blocks()[1]!.links[0]?.blockId).toBe(s.blocks()[0]!.id);
  });
  it("keeps the order written when a later one is accepted first", async () => {
    const s = await words();
    await s.write("one");
    await s.write("two");
    const [a, b] = s.state().proposals;
    await s.session.accept(b!.id);
    await s.session.accept(a!.id);
    expect(s.page()).toEqual(["1", "2"]);
  });
  it("fills an empty line that was waiting", async () => {
    const s = await words();
    s.select(s.equation(""));
    await s.write("x plus one");
    expect(s.page()).toEqual(["x+1"]);
    s.session.undo();
    expect(s.page()).toEqual([""]);
  });
});

describe("corrections", () => {
  it("changes only the three, and can be undone and redone", async () => {
    const s = await words();
    await s.write("x squared plus three x plus two equals zero");
    await s.write("Actually, change the three to five");
    expect(s.page()).toEqual(["x^2+5x+2=0"]);
    await s.write("undo");
    expect(s.page()).toEqual(["x^2+3x+2=0"]);
    await s.write("redo");
    await s.settled();
    expect(s.page()).toEqual(["x^2+5x+2=0"]);
  });
  it("takes back one change after another, then puts them all back", async () => {
    const s = await words();
    await s.write("x squared");
    await s.write("call this f");
    await s.write("change the exponent to 3");
    await s.write("change the exponent to 4");
    const [block] = s.blocks();
    const seen = [];
    for (let i = 0; i < 4; i += 1) {
      s.session.undo();
      seen.push([s.page()[0], s.blocks()[0]?.metadata.name]);
    }
    expect(seen).toEqual([["x^3", "f"], ["x^2", "f"], ["x^2", undefined], [undefined, undefined]]);
    for (let i = 0; i < 4; i += 1) await s.session.redo();
    expect(s.page()).toEqual(["x^4"]);
    expect(s.blocks()[0]).toMatchObject({ id: block!.id, metadata: { name: "f" } });
    s.session.undo();
    expect(s.page()).toEqual(["x^3"]);
  });
  it("won’t take back what was made once it has been edited by hand, however much was undone before", async () => {
    const s = await words();
    await s.write("x squared");
    await s.write("change the exponent to 3");
    s.session.undo();
    await new Promise((r) => setTimeout(r, 5));
    s.ws.updateBlock(s.blocks()[0]!.id, "equation", { latex: "x+99" });
    await s.session.redo();
    s.session.undo();
    expect(s.page()).toEqual(["x+99"]);
  });
  it("asks which three", async () => {
    const s = await words();
    await s.write("three x plus three equals zero");
    await s.write("change the three to five");
    expect(s.page()).toEqual(["3x+3=0"]);
    expect(s.pending()[0]).toMatchObject({ chosen: null });
    expect(s.pending()[0]!.options).toEqual(expect.arrayContaining(["5x+3=0", "3x+5=0", "5x+5=0"]));
  });
  it("corrects something still waiting where it is", async () => {
    const s = await words();
    await s.write("sign of pie");
    await s.write("I meant cosine, not sine");
    expect(s.pending().map((p) => p.options)).toEqual([["\\cos \\pi"]]);
  });
  it("says when what was named isn’t there", async () => {
    const s = await words();
    await s.write("x plus one");
    await s.write("change the nine to five");
    expect(s.page()).toEqual(["x+1"]);
    expect(s.state().notice?.message).toBe("There’s no $9$ in $x+1$.");
  });
  it("won’t undo over an edit made by hand", async () => {
    const s = await words();
    await s.write("x plus one");
    await new Promise((r) => setTimeout(r, 5));
    s.ws.updateBlock(s.blocks()[0]!.id, "equation", { latex: "x+99" });
    s.session.undo();
    expect(s.page()).toEqual(["x+99"]);
  });
  it("always checks before removing", async () => {
    const s = await words();
    await s.write("x plus one");
    await s.write("delete the last line");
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
    const s = await words();
    s.equation("x+1");
    const text = s.ws.insertBlock(s.pageId, { type: "heading", content: { text: "Working", level: 2 } })!;
    s.select(text);
    await s.write("Delete this");
    expect(s.state().proposals[0]!.options[0]).toMatchObject({ label: "Working", step: { kind: "remove", id: text } });
    expect(s.blocks()).toHaveLength(2);
  });
  it("draws a graph linked to its equation", async () => {
    const s = await words();
    await s.write("x squared");
    await s.write("plot this");
    expect(s.page()).toEqual(["x^2", "[graph]"]);
    expect(s.blocks()[1]!.links).toEqual([{ relation: "graphs", blockId: s.blocks()[0]!.id }]);
    expect(s.only("graph")[0]!.content.expressions).toMatchObject([{ latex: "x^2", visible: true }]);
    s.session.undo();
    expect(s.page()).toEqual(["x^2"]);
  });
  it("graphs the derivative rather than the line that states it", async () => {
    const s = await words();
    await s.write("x squared");
    await s.write("differentiate this");
    await s.write("plot this");
    expect(s.only("graph")[0]!.content.expressions).toMatchObject([{ latex: "2x" }]);
    expect(s.blocks()[2]!.links).toEqual([{ relation: "graphs", blockId: s.blocks()[1]!.id }]);
  });
  it("shows an area once, linked to its equation", async () => {
    const s = await words();
    await s.write("x squared");
    await s.write("visualise the area under this from 0 to 2");
    const [area] = s.only("visualisation");
    expect(area!.content.figure).toMatchObject({ kind: "area", expression: "x^2", from: "0", to: "2", method: "none" });
    expect(area!.links).toEqual([{ relation: "visualises", blockId: s.blocks()[0]!.id }]);
    s.select(s.blocks()[0]!.id);
    await s.write("visualise the area under this from 0 to 2");
    expect(s.state().notice).toMatchObject({ kind: "problem", message: "That area is already on the page." });
    expect(s.page()).toEqual(["x^2", "[visualisation]"]);
  });
  it("adds no area that doesn’t exist", async () => {
    const s = await words();
    await s.write("one divided by x");
    await s.write("visualise the area under this from 0 to 2");
    expect(s.page()).toHaveLength(1);
    expect(s.state().notice?.kind).toBe("problem");
  });
  it("leaves the page alone when the engine fails", async () => {
    const s = await words();
    await s.write("x squared");
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    (s.session as unknown as { options: { math: unknown } }).options.math = async () => { throw new Error("worker died"); };
    await s.write("factorise this");
    expect(s.page()).toEqual(["x^2"]);
    expect(s.state().notice).toMatchObject({ kind: "problem", text: "factorise this" });
    quiet.mockRestore();
  });
  it("keeps proposals with their own page", async () => {
    const s = await words();
    await s.write("x plus one");
    const other = s.ws.createPage(s.notebookId)!;
    s.session.open(s.notebookId, other);
    await s.write("factorise this");
    expect(s.state().notice?.message).toMatch(/no expression on this page/);
  });
});
