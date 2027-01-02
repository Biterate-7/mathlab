import { describe, expect, it } from "vitest";
import { interpret } from "@/lib/words/interpret";
import { previewFor } from "@/lib/words/preview";
import { words } from "./words-kit";

const read = (text: string) => {
  const meaning = interpret(text);
  return meaning.intent === "expression" ? meaning.readings[0]!.latex : meaning.intent;
};

describe("symbols in the line for words", () => {
  it.each([
    ["∬ f(x,y) dx dy", "\\iint f(x,y)\\,dx\\,dy"],
    ["iint_D f(x,y) dx dy", "\\iint_Df(x,y)\\,dx\\,dy"],
    ["∀x ∈ ℝ, x² ≥ 0", "\\forall x\\in\\mathbb{R},x^{2}\\ge0"],
    ["x ∈ A", "x\\in A"],
    ["λ = h/p", "\\lambda=\\frac{h}{p}"],
    ["double integral of xy", "\\iint xy\\,dx\\,dy"],
    ["the double integral of f(x,y) over the region D", "\\iint_{D} f(x,y)\\,dA"],
    ["triple integral of xyz", "\\iiint xyz\\,dx\\,dy\\,dz"],
    ["contour integral of f(z) around C", "\\oint_{C} f(z)\\,dz"],
    ["double integral from 0 to 1 of x + y", "\\iint_{0}^{1} \\left(x+y\\right)\\,dx\\,dy"],
  ])("reads %s", (text, latex) => expect(read(text)).toBe(latex));
  it("still reads what it read before", () => {
    expect(read("double the integral of x")).toBe("2\\int x\\,dx");
    expect(read("integral of x squared")).toBe("\\int x^2\\,dx");
    expect(read("the integral is useful")).toBe("explanation");
    expect(read("p implies q")).toBe("explanation");
  });
  it("shows how symbols are taken before they are sent", async () => {
    const page = await words();
    const scene = { entries: [], drawn: [], line: null, current: null } as unknown as Parameters<typeof previewFor>[1];
    expect(previewFor("∮ f(z) dz", scene)?.steps).toEqual([{ label: "", latex: "\\oint f(z)\\,dz" }]);
    await page.write("∮ f(z) dz");
    expect(page.only("equation").map((b) => b.content.latex)).toEqual(["\\oint f(z)\\,dz"]);
  });
  it("works out a double integral between limits", async () => {
    const page = await words();
    await page.write("find the double integral from 0 to 1 of xy");
    expect(page.only("equation").at(-1)?.content.latex).toBe("\\iint_{0}^{1} xy\\,dx\\,dy=\\frac{1}{4}");
    await page.write("evaluate ∫_0^1 x² dx");
    expect(page.only("equation").at(-1)?.content.latex).toBe("\\int_0^1x^{2}\\,dx=\\frac{1}{3}");
    await page.write("find ∑_(k=1)^10 k²");
    expect(page.only("equation").at(-1)?.content.latex).toContain("385");
    await page.write("double integral of xy");
    expect(page.only("equation").at(-1)?.content.latex).toBe("\\iint xy\\,dx\\,dy");
  });
});
