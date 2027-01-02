import { describe, expect, it } from "vitest";
import { searchNotation, suggestionsFor } from "@/lib/notation/search";
import { completed, withNames, type Place } from "@/lib/notation/typing";
import { structure } from "@/lib/notation/types";

const at = (place: Partial<Place> = {}): Place => ({ before: "nothing", isSpaced: false, ending: "space", ...place });
const becomes = (word: string, place: Partial<Place> = {}) => completed(word, at(place))?.latex ?? null;

describe("completing a word", () => {
  it.each([
    ["int", "\\int"], ["iint", "\\iint"], ["iiint", "\\iiint"], ["oint", "\\oint"], ["oiint", "\\oiint"], ["sum", "\\sum"], ["prod", "\\prod"],
    ["alpha", "\\alpha"], ["Delta", "\\Delta"], ["delta", "\\delta"], ["phi", "\\varphi"], ["epsilon", "\\varepsilon"], ["infty", "\\infty"], ["inf", "\\infty"],
    ["partial", "\\partial"], ["nabla", "\\nabla"], ["forall", "\\forall"], ["leq", "\\le"], ["sin", "\\sin"], ["sqrt", "\\sqrt{#?}"], ["pi", "\\pi"],
  ])("turns %s into its symbol", (word, latex) => expect(becomes(word)).toBe(latex));

  it.each("integral introduction integer intro summary sumo product production deltas partially summation pin pie pit that what using since taxi exit metal menu string x ab xy abc hello area value inside note android order".split(" "))("leaves the word %s alone", (word) => {
    for (const ending of ["space", "sign", "end", "script"] as const) expect(becomes(word, { ending })).toBeNull();
  });

  it("reads names with a letter beside them", () => {
    expect(becomes("sinx")).toBe("\\sin x");
    expect(becomes("xsinx")).toBe("x\\sin x");
    expect(becomes("sinxcosx")).toBe("\\sin x\\cos x");
    expect(becomes("dtheta")).toBe("d\\theta");
    expect(becomes("lnx")).toBe("\\ln x");
    expect(becomes("sintheta")).toBe("\\sin \\theta");
    expect(becomes("ipi")).toBe("i\\pi");
    expect(becomes("pir")).toBe("\\pi r");
    expect(becomes("pin")).toBeNull();
    expect(becomes("pin", { before: "number" })).toBe("\\pi n");
  });
  it("puts an accent on the letter before it", () => {
    expect(becomes("xbar")).toBe("\\bar{x}");
    expect(becomes("thetahat")).toBe("\\hat{\\theta}");
    expect(becomes("that")).toBeNull();
  });

  it("only takes an ordinary English word for a sign between two values", () => {
    expect(becomes("in")).toBeNull();
    expect(becomes("in", { before: "value", isSpaced: true })).toBe("\\in");
    expect(becomes("in", { before: "value", isSpaced: true, ending: "sign" })).toBeNull();
    expect(becomes("and", { before: "value" })).toBeNull();
    expect(becomes("and", { before: "value", isSpaced: true })).toBe("\\land");
    expect(becomes("or", { before: "sign", isSpaced: true })).toBeNull();
    expect(becomes("not")).toBe("\\neg");
    expect(becomes("not", { before: "value", isSpaced: true })).toBeNull();
  });
  it("only takes a unit for one after a number, and some names before a bracket", () => {
    expect(becomes("cm")).toBeNull();
    expect(becomes("cm", { before: "number" })).toBe("\\mathrm{cm}");
    expect(becomes("mean")).toBeNull();
    expect(becomes("mean", { ending: "open" })).toBe("\\operatorname{mean}");
  });
  it("knows names that only mean something where they are typed", () => {
    const wave = { ...structure("wave", "wave", "wave", "Defined here", "\\operatorname{wave}\\left(#?\\right)", { typed: "\\operatorname{wave}", words: "wave", when: "call" }), category: "functions" as const };
    const angle = { ...wave, id: "own-angle", typed: "\\operatorname{angle}", words: ["angle"] };
    const own = new Map([["wave", wave], ["angle", angle]]);
    expect(completed("wave", at({ ending: "open" }), own)?.latex).toBe("\\operatorname{wave}");
    expect(completed("wave", at(), own)).toBeNull();
    expect(completed("angle", at({ ending: "open" }), own)?.latex).toBe("\\operatorname{angle}");
    expect(completed("angle", at(), own)?.latex).toBe("\\angle");
  });
  it("reads the names in a calculation that is still being typed", () => {
    expect(withNames("2pi")).toBe("2\\pi ");
    expect(withNames("sin30")).toBe("\\sin 30");
    expect(withNames("\\sin\\left(2pi\\right)")).toBe("\\sin\\left(2\\pi \\right)");
    expect(withNames("\\operatorname{lcm}\\left(4,6\\right)")).toBe("\\operatorname{lcm}\\left(4,6\\right)");
    expect(withNames("abc+2x")).toBe("abc+2x");
  });
});

describe("suggestions while typing", () => {
  const names = (word: string) => suggestionsFor(word).found.map((n) => n.char);
  it("offers what the letters begin", () => {
    expect(names("iint")[0]).toBe("∬");
    expect(suggestionsFor("iint").found[0]!.name).toBe("Double integral");
    expect(names("partial")[0]).toBe("∂");
    expect(names("inte")).toContain("∫");
    expect(names("delt")[0]).toBe("δ");
    expect(names("Del")[0]).toBe("Δ");
    expect(names("lamb")[0]).toBe("λ");
    expect(names("infin")).toContain("∞");
  });
  it("says whether the word is already complete", () => {
    expect(suggestionsFor("int").isExact).toBe(true);
    expect(suggestionsFor("inte").isExact).toBe(false);
  });
  it("stays small, and quiet for letters that begin nothing", () => {
    expect(suggestionsFor("x").found).toEqual([]);
    expect(suggestionsFor("xy").found).toEqual([]);
    expect(suggestionsFor("si").found.length).toBeLessThanOrEqual(5);
  });
  it("offers nothing for the end of an integral", () => {
    for (const end of ["dx", "dA", "dt", "de"]) expect(suggestionsFor(end).found).toEqual([]);
  });
  it("finds a name after a letter that multiplies it", () => {
    expect(suggestionsFor("ythet")).toMatchObject({ typed: 4, found: [{ char: "θ" }, {}] });
  });
});

describe("searching for a symbol", () => {
  const first = (query: string) => searchNotation(query)[0]?.char;
  it.each([
    ["closed path", "∮"], ["double integral", "∬"], ["triple integral", "∭"], ["contour integral", "∮"], ["partial derivative", "∂"], ["infinity", "∞"], ["not equal", "≠"],
    ["\\oint", "∮"], ["\\alpha", "α"], ["∂", "∂"], ["for all", "∀"], ["there exists", "∃"], ["belongs to", "∈"], ["empty set", "∅"], ["real numbers", "ℝ"], ["nabla", "∇"],
    ["therefore", "∴"], ["perpendicular", "⊥"], ["golden ratio", "φ"], ["plus or minus", "±"], ["ALPHA", "α"],
  ])("finds %s", (query, char) => expect(searchNotation(query).slice(0, 3).map((n) => n.char)).toContain(char));

  it("puts the best match first", () => {
    expect(first("infinity")).toBe("∞");
    expect(first("double integral")).toBe("∬");
    expect(first("\\iint")).toBe("∬");
    expect(first("alpha")).toBe("α");
  });
  it("finds whole areas", () => {
    expect(searchNotation("set theory").length).toBeGreaterThan(20);
    expect(searchNotation("greek").length).toBeGreaterThan(40);
    expect(searchNotation("matrix").length).toBeGreaterThan(8);
  });
  it("finds nothing for nothing", () => {
    expect(searchNotation("  ")).toEqual([]);
    expect(searchNotation("qqqqzz")).toEqual([]);
  });
});

describe("finding every entry", () => {
  it("finds each by its name, its commands and its words", async () => {
    const { NOTATION } = await import("@/lib/notation/registry");
    const lost = NOTATION.flatMap((n) => [n.name, ...n.commands.map((c) => `\\${c}`), ...n.words].filter((query) => !searchNotation(query).includes(n)).map((query) => `${n.id}: ${query}`));
    expect(lost).toEqual([]);
  });
});
