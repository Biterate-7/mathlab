import { describe, expect, it } from "vitest";
import { markdownToRichText } from "@/lib/notebook/markdown";

describe("Markdown", () => {
  it("becomes the editor's own document", () => {
    const doc = JSON.stringify(markdownToRichText("Some **bold $x$** text\n\n1. one\n2. *two*\n\n- a\n- `b`\n\n$$x^2$$"));
    for (const part of ["orderedList", "bulletList", "inlineMath", '"bold"', '"italic"', '"code"', "x^2"]) expect(doc).toContain(part);
    expect(doc).not.toContain("**");
  });
  it("leaves money and unmatched signs as text", () => {
    expect(JSON.stringify(markdownToRichText("It costs $5 and that is it"))).not.toContain("inlineMath");
  });
});
