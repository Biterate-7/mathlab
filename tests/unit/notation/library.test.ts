import fontkit from "@pdf-lib/fontkit";
import fs from "node:fs";
import { convertLatexToMarkup, validateLatex } from "mathlive/ssr";
import { describe, expect, it } from "vitest";
import { typeset } from "@/lib/document/formula";
import { spelledOut } from "@/lib/notation/macros";
import { FREQUENTLY_USED, NOTATION, notationForCommand, notationForWord, notationIn } from "@/lib/notation/registry";
import { CATEGORIES, filled } from "@/lib/notation/types";

/** Everything an entry can put on a page. */
const forms = NOTATION.flatMap((n) => [...new Set([n.shows, filled(n.insert), filled(n.typed), ...(n.limits ? [filled(n.limits)] : [])])].map((latex) => [n.id, latex] as const));

/** Lists what is wrong, so that one failure shows every entry with the same trouble. */
const wrong = (all: readonly (readonly [string, string])[], test: (a: string, b: string) => boolean) => all.filter((args) => !test(...args)).map((args) => args.join("  "));

describe("the library of notation", () => {
  it("has every family, and something in each", () => {
    expect(NOTATION.length).toBeGreaterThan(600);
    for (const { id } of CATEGORIES) expect(notationIn(id).length, id).toBeGreaterThan(5);
    expect(FREQUENTLY_USED.length).toBeGreaterThan(15);
  });

  it("gives every entry its own id, and every command and word one meaning", () => {
    const repeated = (keys: string[]) => keys.filter((key, i) => keys.indexOf(key) !== i);
    expect(repeated(NOTATION.map((n) => n.id))).toEqual([]);
    expect(repeated(NOTATION.flatMap((n) => n.commands))).toEqual([]);
    expect(repeated(NOTATION.flatMap((n) => n.words))).toEqual([]);
  });

  it("names and explains every entry", () => {
    expect(NOTATION.filter((n) => !n.char || !n.name || !n.means || !n.insert || !n.shows).map((n) => n.id)).toEqual([]);
  });

  it("holds every symbol that was asked for", () => {
    const asked = "− × ÷ = ≠ ≈ ≡ ≅ ≃ ± ∓ · ⋅ ∙ ∗ % > < ≥ ≤ ≫ ≪ ∝ ∞ √ ∛ ! ∑ ∏ ∘ ⊕ ⊗ ⊙ ⊘ ⊞ ⊟ ⊠ ⊡ ∣ ∥ ∤ ∦ ∴ ∵ ∫ ∬ ∭ ∮ ∯ ∰ ∱ ∲ ∳ ∂ ∇ ∠ ∡ ⊥ △ □ ◇ ○ ⌒ ∈ ∉ ∋ ∌ ⊂ ⊃ ⊆ ⊇ ⊄ ⊅ ∪ ∩ ∅ ∁ ∖ ℕ ℤ ℚ ℝ ℂ ℍ ¬ ∧ ∨ ⊻ ⇒ ⇐ ⇔ ↔ → ← ↦ ∀ ∃ ∄ ⊤ ⊢ ⊨ ⟶ ⟹ ⟺ ℘ ℯ ϵ ϑ ϕ ϱ ς ϖ α β γ δ ε ζ η θ ι κ λ μ ν ξ ο π ρ σ τ υ φ χ ψ ω Α Β Γ Δ Ε Ζ Η Θ Ι Κ Λ Μ Ν Ξ Ο Π Ρ Σ Τ Υ Φ Χ Ψ Ω".split(" ");
    const held = new Set(NOTATION.flatMap((n) => [n.char, ...n.also]));
    expect(asked.filter((char) => !held.has(char))).toEqual([]);
  });

  it("turns every word that was asked for into its symbol", () => {
    const asked = "int:∫ iint:∬ iiint:∭ oint:∮ oiint:∯ oiiint:∰ sum:∑ prod:∏ sqrt:√ infty:∞ inf:∞ partial:∂ nabla:∇ grad:∇ delta:δ Delta:Δ alpha:α beta:β gamma:γ theta:θ lambda:λ pi:π sigma:σ omega:ω phi:φ epsilon:ε forall:∀ exists:∃ in:∈ notin:∉ subset:⊂ supset:⊃ subseteq:⊆ supseteq:⊇ union:∪ intersect:∩ emptyset:∅ and:∧ or:∨ not:¬ implies:⇒ iff:⇔ approx:≈ neq:≠ leq:≤ geq:≥ pm:± mp:∓ times:× cdot:· div:÷ propto:∝ equiv:≡ cong:≅ perp:⊥ parallel:∥ degree:° angle:∠ triangle:△ therefore:∴ because:∵".split(" ");
    expect(wrong(asked.map((pair) => pair.split(":") as [string, string]), (word, char) => notationForWord(word)?.char === char)).toEqual([]);
  });

  it("knows the usual LaTeX commands", () => {
    const asked = "int:∫ iint:∬ iiint:∭ oint:∮ oiint:∯ sum:∑ prod:∏ partial:∂ nabla:∇ alpha:α infty:∞ leq:≤ le:≤ geq:≥ ge:≥ neq:≠ ne:≠ to:→ rightarrow:→ Rightarrow:⇒ implies:⇒ iff:⇔ forall:∀ exists:∃ nexists:∄ in:∈ notin:∉ cup:∪ cap:∩ emptyset:∅ varnothing:∅ land:∧ wedge:∧ lor:∨ neg:¬ times:× cdot:· div:÷ pm:± mp:∓ approx:≈ equiv:≡ cong:≅ sim:∼ propto:∝ perp:⊥ parallel:∥ angle:∠ therefore:∴ because:∵ hbar:ℏ ell:ℓ aleph:ℵ".split(" ");
    expect(wrong(asked.map((pair) => pair.split(":") as [string, string]), (name, char) => notationForCommand(name)?.char === char)).toEqual([]);
  });
});

describe("typesetting the library", () => {
  it("is understood by MathLive, which draws the page", () => {
    expect(wrong(forms, (_, latex) => validateLatex(spelledOut(latex)).length === 0)).toEqual([]);
  });

  it("has a glyph for every sign on the page", () => {
    const fonts = "node_modules/mathlive/fonts/";
    const files = [...fs.readdirSync(fonts).filter((name) => name.endsWith(".woff2")).map((name) => fonts + name), "src/app/fonts/mathlab-symbols.woff2"];
    const create = (fontkit as unknown as { create(bytes: Buffer): { characterSet: number[] } }).create;
    const covered = new Set(files.flatMap((file) => create(fs.readFileSync(file)).characterSet).filter((code) => code !== undefined));
    const written = (latex: string) =>
      convertLatexToMarkup(spelledOut(latex)).replace(/<svg[^]*?<\/svg>/g, "").replace(/<[^>]*>/g, "").replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16))).replace(/&[a-z]+;/g, "");
    const isCovered = (char: string) => covered.has(char.codePointAt(0)!) || /[\s\u200b\u2061-\u2063]/.test(char);
    expect(wrong(forms, (_, latex) => [...written(latex)].every(isCovered))).toEqual([]);
  });

  it("asks its own font only for signs that it has", () => {
    const css = fs.readFileSync("src/app/globals.css", "utf8");
    const ranges = /unicode-range:([^;]*);/.exec(css)?.[1]?.match(/[0-9A-F]+(?:-[0-9A-F]+)?(?=,|\s*$)/g) ?? [];
    const asked = ranges.flatMap((range) => { const [low, high = low] = range.split("-").map((hex) => parseInt(hex, 16)) as [number, number?]; return Array.from({ length: high! - low + 1 }, (_, i) => low + i); });
    const font = (fontkit as unknown as { create(bytes: Buffer): { characterSet: number[] } }).create(fs.readFileSync("src/app/fonts/mathlab-symbols.woff2"));
    const has = new Set(font.characterSet);
    // Three small script letters were given places of their own among the letter-like signs.
    const elsewhere = new Set([0x1d4ba, 0x1d4bc, 0x1d4c4]);
    expect(asked.length).toBeGreaterThan(100);
    expect(asked.filter((code) => !has.has(code) && !elsewhere.has(code)).map((code) => code.toString(16))).toEqual([]);
  });

  it("is understood by MathJax, which draws the PDF, down to the last sign", () => {
    expect(wrong(forms, (_, latex) => { const formula = typeset(latex, true); return formula !== null && formula.marks.every((mark) => mark.kind !== "text" || mark.text.trim() === ""); })).toEqual([]);
  });
});
