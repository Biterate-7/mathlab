/**
 * Plain text such as int_0^3 x^2 dx, u_(n-1), x^10 or d/dx sin(x) in the form
 * the reader of LaTeX knows. In LaTeX a power or a subscript is one character
 * unless it is in braces, but nobody who types x^10 means x¹0.
 */
export function fromPlain(text: string): string {
  const marked = text
    .replace(/\band\b/g, "\\land ")
    .replace(/\bor\b/g, "\\lor ")
    .replace(/\b(int|sum|prod|lim)(?=\s*_)/g, "\\$1 ")
    .replace(/\bd(?:\^(\d))?\/d([a-z])(?:\^\1)?(?![a-z])\s*/g, (_, order: string | undefined, letter: string) => (order ? `\\frac{d^{${order}}}{d${letter}^{${order}}}` : `\\frac{d}{d${letter}}`));
  let out = "";
  for (let i = 0; i < marked.length; i += 1) {
    out += marked[i];
    if (marked[i] !== "_" && marked[i] !== "^") continue;
    const digits = /^-?\d+(\.\d+)?/.exec(marked.slice(i + 1));
    if (digits) {
      out += `{${digits[0]}}`;
      i += digits[0].length;
    } else if (marked[i + 1] === "(") {
      let depth = 0;
      let end = i + 1;
      for (; end < marked.length; end += 1) {
        if (marked[end] === "(") depth += 1;
        if (marked[end] === ")" && (depth -= 1) === 0) break;
      }
      if (end === marked.length) return text;
      out += `{${fromPlain(marked.slice(i + 2, end))}}`;
      i = end;
    }
  }
  return out;
}
