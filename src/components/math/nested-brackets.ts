/**
 * MathLive loses the inner brackets of a function such as \sin((1+x)2) as soon
 * as it is edited, unless the outer ones are written with \left and \right. This
 * writes them so wherever one pair of round brackets holds another.
 */
export function withNestedBrackets(latex: string): string {
  if (!/\([^)]*\(/.test(latex)) return latex;
  type Open = { at: number; isPlain: boolean; holds: boolean } | null;
  const open: Open[] = [];
  const outer: [number, number][] = [];
  for (let i = 0; i < latex.length; i += 1) {
    const c = latex[i]!;
    let isPlain = true;
    let at = i;
    if (c === "\\") {
      const word = /^\\([a-zA-Z]+|.)/s.exec(latex.slice(i))?.[0] ?? c;
      i += word.length - 1;
      if (!/^\\(left|right|[bB]ig+[lrm]?)$/.test(word)) continue;
      i += 1;
      at = i;
      isPlain = false;
    }
    const sign = latex[at];
    // What is inside braces is matched on its own.
    if (sign === "{" && isPlain) open.push(null);
    else if (sign === "}" && isPlain) {
      while (open.length > 0 && open.pop() !== null);
    } else if (sign === "(") {
      for (const pair of open) if (pair) pair.holds = true;
      open.push({ at, isPlain, holds: false });
    } else if (sign === ")") {
      const pair = open.at(-1);
      if (!pair) continue;
      open.pop();
      if (pair.isPlain && isPlain && pair.holds) outer.push([pair.at, at]);
    }
  }
  const words = new Map(outer.flatMap(([from, to]) => [[from, "\\left("], [to, "\\right)"]] as [number, string][]));
  return latex.split("").map((c, i) => words.get(i) ?? c).join("");
}
