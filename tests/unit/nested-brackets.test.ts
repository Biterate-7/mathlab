import { describe, expect, it } from "vitest";
import { withNestedBrackets } from "@/components/math/nested-brackets";

describe("brackets inside brackets", () => {
  it.each([
    ["\\sin((1+x)2)", "\\sin\\left((1+x)2\\right)"],
    ["\\operatorname{polygon}(P,(0,-2),Q)", "\\operatorname{polygon}\\left(P,(0,-2),Q\\right)"],
    ["((a)(b))+(c)", "\\left((a)(b)\\right)+(c)"],
    ["(1+\\left(x\\right))", "\\left(1+\\left(x\\right)\\right)"],
    ["(\\frac{(a)}{b})", "\\left(\\frac{(a)}{b}\\right)"],
    ["(((x)))", "\\left(\\left((x)\\right)\\right)"],
  ])("grow in %s", (given, wanted) => expect(withNestedBrackets(given)).toBe(wanted));
  it.each(["", "x+1", "f(x)", "\\left(\\left(x\\right)\\right)", "(a)(b)", "((x", "\\frac{(a}{(b)}", "\\{(a)\\}"])("leaves %s as it is", (latex) => expect(withNestedBrackets(latex)).toBe(latex));
});
