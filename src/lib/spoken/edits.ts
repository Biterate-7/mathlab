import { argsOf, headOf } from "@/lib/math/mathjson";
import type { MathJson } from "@/lib/math/types";

/**
 * Corrections to an expression as changes to its structure. Each edit says what
 * to look for, and applying it gives every place it could mean, so that nothing
 * is changed by guesswork.
 */
export type Slot = "exponent" | "denominator" | "numerator" | "coefficient" | "constant" | "right side" | "left side" | "upper limit" | "lower limit" | "first term" | "last term";

export type Edit =
  | { kind: "replace"; from: MathJson; to: MathJson }
  | { kind: "function"; from: string | null; to: string }
  | { kind: "slot"; slot: Slot; to: MathJson; of?: MathJson }
  | { kind: "sign"; to: "plus" | "minus" }
  /** "That should be x cubed", without saying what "that" was. */
  | { kind: "similar"; to: MathJson }
  | { kind: "remove"; what: MathJson }
  | { kind: "unbracket"; which: "first" | "last" | "all" }
  | { kind: "bracket"; what: MathJson };

export interface Edited {
  json: MathJson;
  /** What was changed, for telling several candidates apart. */
  place: string;
}

/** One flat list of signed terms and one of factors, however the source nested them. */
export function flatten(json: MathJson): MathJson {
  if (!Array.isArray(json)) return json;
  const head = headOf(json);
  if (head === null) return json;
  const args = argsOf(json).map(flatten);
  const negate = (x: MathJson): MathJson => (headOf(x) === "Negate" ? argsOf(x)[0]! : typeof x === "number" && x < 0 ? -x : ["Negate", x]);
  switch (head) {
    case "Add": return ["Add", ...args.flatMap((a) => (headOf(a) === "Add" ? argsOf(a) : [a]))];
    case "Subtract": {
      const [a, b] = args as [MathJson, MathJson];
      // As read from LaTeX, x² + 3x − 4 is x² + (3x − 4), and a − (b + c) keeps its brackets.
      return ["Add", ...(headOf(a) === "Add" ? argsOf(a) : [a]), negate(b)];
    }
    case "InvisibleOperator": {
      const [first, ...rest] = args.filter((a) => headOf(a) !== "HorizontalSpacing");
      if (first === undefined) return json;
      if (rest.length === 0) return first;
      const flat = [first, ...rest].flatMap((a) => (headOf(a) === "InvisibleOperator" && !isCall(a) ? argsOf(a) : [a]));
      // −3x is read as (−3)x.
      const lead = flat[0]!;
      if (headOf(lead) === "Negate") return ["Negate", ["InvisibleOperator", argsOf(lead)[0]!, ...flat.slice(1)]];
      if (typeof lead === "number" && lead < 0) return ["Negate", ["InvisibleOperator", -lead, ...flat.slice(1)]];
      return ["InvisibleOperator", ...flat];
    }
    default: return typeof json[0] === "string" ? [json[0], ...args] : json;
  }
}
const isCall = (json: MathJson) => argsOf(json).length === 2 && headOf(argsOf(json)[1]!) === "Delimiter" && typeof argsOf(json)[0] === "string";

const bare = (json: MathJson): MathJson => {
  if (!Array.isArray(json)) return json;
  if (headOf(json) === "Delimiter" && argsOf(json).length === 1) return bare(argsOf(json)[0]!);
  return json.map((x, i) => (i === 0 ? x : bare(x)));
};
const same = (a: MathJson, b: MathJson) => JSON.stringify(bare(flatten(a))) === JSON.stringify(bare(flatten(b)));

type Path = number[];
/** Every node with where it is, in the order it is read. */
function nodes(json: MathJson, path: Path = []): { node: MathJson; path: Path }[] {
  return [{ node: json, path }, ...argsOf(json).flatMap((arg, i) => nodes(arg, [...path, i + 1]))];
}
function put(json: MathJson, path: Path, value: MathJson): MathJson {
  const [step, ...rest] = path;
  if (step === undefined) return value;
  return (json as MathJson[]).map((child, i) => (i === step ? put(child, rest, value) : child));
}
const at = (json: MathJson, path: Path): MathJson => path.reduce<MathJson>((node, step) => (node as MathJson[])[step]!, json);

/** A sum put where a power's base or a factor stood needs its brackets back, which the writer adds. */
const changed = (json: MathJson, paths: Path[], value: (node: MathJson) => MathJson): MathJson =>
  paths.reduce((result, path) => put(result, path, value(at(result, path))), json);

const each = (json: MathJson, paths: Path[], value: (node: MathJson) => MathJson, place: (path: Path) => string): Edited[] =>
  paths.map((path) => ({ json: flatten(changed(json, [path], value)), place: place(path) }));

const positiveTerms = (json: MathJson) =>
  nodes(json).filter(({ node }) => headOf(node) === "Add").flatMap(({ node, path }) => argsOf(node).map((term, i) => ({ term, path: [...path, i + 1], i })));

export function applyEdit(source: MathJson, edit: Edit): Edited[] {
  const json = flatten(source);
  const all = nodes(json);
  const paths = (test: (node: MathJson, path: Path) => boolean) => all.filter(({ node, path }) => test(node, path)).map((n) => n.path);
  const numbered = (path: Path) => `place ${paths(() => true).findIndex((p) => p.join() === path.join()) + 1}`;

  switch (edit.kind) {
    case "replace": {
      const from = flatten(edit.from);
      let found = paths((node) => same(node, from));
      // "Change x plus two to …" may be said of part of a longer sum.
      if (found.length === 0 && headOf(from) === "Add") return partOfSum(json, argsOf(from), edit.to);
      // −3 is a 3 with a sign. "Change the three" means the 3, "change minus three" the whole.
      found = found.filter((p) => !found.some((other) => other !== p && other.length < p.length && other.every((s, i) => s === p[i])));
      const several = each(json, found, () => edit.to, numbered);
      // A letter stands for one thing throughout.
      if (typeof from === "string" && found.length > 1) return [{ json: flatten(changed(json, found, () => edit.to)), place: "everywhere" }];
      return found.length > 1 ? [...several, { json: flatten(changed(json, found, () => edit.to)), place: "everywhere" }] : several;
    }
    case "function": {
      const isFunction = (head: string | null) => head !== null && /^(Arc)?(Sin|Cos|Tan|Sec|Csc|Cot)h?$|^(Ln|Log|Exp|Sqrt)$/.test(head);
      const found = paths((node) => (edit.from ? headOf(node) === edit.from : isFunction(headOf(node)) && headOf(node) !== edit.to));
      const swap = (node: MathJson): MathJson => [edit.to, argsOf(node)[0]!];
      const several = each(json, found, swap, numbered);
      return found.length > 1 ? [...several, { json: changed(json, found, swap), place: "everywhere" }] : several;
    }
    case "slot": return each(json, slotPaths(json, edit.slot, edit.of), () => edit.to, numbered);
    case "sign": {
      const terms = positiveTerms(json);
      const wanted = terms.filter(({ term, i }) => (edit.to === "minus" ? i > 0 && headOf(term) !== "Negate" : headOf(term) === "Negate"));
      const several = each(json, wanted.map((t) => t.path), (term) => (edit.to === "minus" ? ["Negate", term] : argsOf(term)[0]!), numbered);
      if (several.length > 0) return several;
      const lone = paths((node) => (edit.to === "plus" ? headOf(node) === "Negate" : false));
      return each(json, lone, (node) => argsOf(node)[0]!, numbered);
    }
    case "similar": return similar(json, flatten(edit.to), numbered);
    case "remove": {
      const found = all.filter(({ node, path }) => path.length > 0 && same(node, edit.what)).map((n) => n.path);
      return found.flatMap((path): Edited[] => {
        // The sign of a term goes with it.
        let own = path;
        if (headOf(at(json, own.slice(0, -1))) === "Negate") own = own.slice(0, -1);
        const parent = at(json, own.slice(0, -1)) as MathJson[];
        if (own.length === 0 || !["Add", "InvisibleOperator", "Multiply"].includes(headOf(parent) ?? "")) return [];
        const rest = parent.filter((_, i) => i !== own.at(-1)!);
        return [{ json: flatten(put(json, own.slice(0, -1), rest.length === 2 ? rest[1]! : rest)), place: numbered(path) }];
      });
    }
    case "unbracket": {
      const found = paths((node) => headOf(node) === "Delimiter");
      const chosen = edit.which === "all" ? found : edit.which === "last" ? found.slice(-1) : found.slice(0, 1);
      return chosen.length === 0 ? [] : [{ json: changed(json, [...chosen].reverse(), (node) => ["Bare", argsOf(node)[0]!]), place: edit.which }];
    }
    case "bracket": {
      const what = flatten(edit.what);
      const found = paths((node) => same(node, what));
      if (found.length > 0) return each(json, found, (node) => ["Delimiter", node], numbered);
      return headOf(what) === "Add" ? partOfSum(json, argsOf(what), ["Delimiter", edit.what]) : [];
    }
  }
}

/** Replaces neighbouring terms inside a longer sum. */
function partOfSum(json: MathJson, wanted: MathJson[], to: MathJson): Edited[] {
  return nodes(json).filter(({ node }) => headOf(node) === "Add").flatMap(({ node, path }) => {
    const terms = argsOf(node);
    return terms.flatMap((_, i): Edited[] => {
      if (!wanted.every((w, k) => terms[i + k] !== undefined && same(terms[i + k]!, w))) return [];
      const next = [...terms.slice(0, i), to, ...terms.slice(i + wanted.length)];
      return [{ json: flatten(put(json, path, next.length === 1 ? next[0]! : ["Add", ...next])), place: `place ${i + 1}` }];
    });
  });
}

function slotPaths(json: MathJson, slot: Slot, of?: MathJson): Path[] {
  const all = nodes(json);
  const child = (heads: string[], index: number) => all.filter(({ node }) => heads.includes(headOf(node) ?? "") && argsOf(node)[index] !== undefined).map(({ path }) => [...path, index + 1]);
  switch (slot) {
    case "exponent": return all.filter(({ node }) => headOf(node) === "Power" && (of === undefined || same(argsOf(node)[0]!, of))).map(({ path }) => [...path, 2]);
    case "denominator": return child(["Divide"], 1);
    case "numerator": return child(["Divide"], 0);
    case "right side": return headOf(json) && argsOf(json).length >= 2 && /Equal|Less|Greater/.test(headOf(json)!) ? [[argsOf(json).length]] : [];
    case "left side": return headOf(json) && argsOf(json).length >= 2 && /Equal|Less|Greater/.test(headOf(json)!) ? [[1]] : [];
    case "lower limit": case "upper limit":
      return all.filter(({ node }) => ["Integrate", "Sum", "Product"].includes(headOf(node) ?? "") && argsOf(argsOf(node)[1]!).length === 3).map(({ path }) => [...path, 2, slot === "lower limit" ? 2 : 3]);
    case "coefficient":
      return all.filter(({ node }) => headOf(node) === "InvisibleOperator" && typeof argsOf(node)[0] === "number" && (of === undefined || same(["InvisibleOperator", ...argsOf(node).slice(1)], of))).map(({ path }) => [...path, 1]);
    case "constant":
      return positiveTerms(json).filter(({ term }) => typeof term === "number" || (headOf(term) === "Negate" && typeof argsOf(term)[0] === "number")).map(({ path }) => path);
    case "first term": case "last term": {
      const sum = all.find(({ node }) => headOf(node) === "Add");
      return sum ? [[...sum.path, slot === "first term" ? 1 : argsOf(sum.node).length]] : [[]];
    }
  }
}

/** Parts of the same shape as what was said, differing in one respect. */
function similar(json: MathJson, to: MathJson, place: (path: Path) => string): Edited[] {
  const near = (node: MathJson): number => {
    if (same(node, to)) return 0;
    if (typeof to === "number") return typeof node === "number" ? 1 : 0;
    if (typeof to === "string") return typeof node === "string" ? 1 : 0;
    const [head, other] = [headOf(to), headOf(node)];
    if (head !== other) return 0;
    const [a, b] = [argsOf(to), argsOf(node)];
    if (a.length !== b.length) return 0;
    const differing = a.filter((x, i) => !same(x, b[i]!)).length;
    // x² against x³ shares its base, and f(x) = 2x against f(x) = 3x its left side.
    return differing < a.length ? 2 : a.length === 1 ? 1 : 0;
  };
  const ranked = nodes(json).map(({ node, path }) => ({ path, score: near(node) })).filter((n) => n.score > 0);
  const best = Math.max(0, ...ranked.map((n) => n.score));
  return each(json, ranked.filter((n) => n.score === best).map((n) => n.path), () => to, place);
}
