import { getBlockExpressions } from "@/lib/notebook/block-definitions";
import { figureExpressions } from "@/lib/notebook/figure-definitions";
import type { Block, BlockOf } from "@/lib/notebook/model";
import { nameOf } from "@/lib/notebook/names";
import { originOf, type Origin } from "@/lib/notebook/origin";
import type { Target } from "./interpret";
import { compact, curvesOf } from "./on-graph";

/** One expression that can be referred to: a block on the page, or something written in words and not yet accepted. */
export interface Entry {
  id: string;
  isPending: boolean;
  /** As it is written. */
  latex: string;
  /** What it stands for in further work: the answer, for d/dx(x²) = 2x. */
  operand: string;
  name: string | null;
  origin: Origin | null;
  /** Ids it was derived from. */
  from: string[];
  /** It is only in a picture, and isn't written on a line of its own. */
  isDrawn?: boolean;
  /**
   * It is what a block was made from, or used to say, or one curve of several on
   * a graph. The block itself says something else, so it can't be followed there.
   */
  isApart?: boolean;
}

/** Answers that say something about an expression, and that nobody means by "it" just afterwards. */
const FACTS = new Set(["analyse_function", "compare_functions", "area_between", "measure_data", "find_probability", "count_ways", "find_extreme", "describe_polynomial"]);
export function isFact({ origin, operand }: Pick<Entry, "origin" | "operand">): boolean {
  const letters = new Set(operand.replace(/\\[a-zA-Z]+/g, "").match(/[a-zA-Z]/g)).size;
  switch (origin?.operation) {
    // The value at a point.
    case "substitute": case "integrate": case "find_limit": case "vector_operation": case "complex_operation": return letters === 0;
    case "matrix_operation": return !operand.includes("matrix}");
    // x = 3 is an answer, while y = 2x + 1 is a new equation to work on.
    case "solve": return letters < 2;
    default: return FACTS.has(origin?.operation ?? "");
  }
}

/** The functions on a graph, without the points marked on them. */
export const curvesOn = (graph: BlockOf<"graph">) => curvesOf(graph.content);
const curvesIn = (graph: BlockOf<"graph">): string[] => curvesOn(graph).map((e) => e.latex);

/** What a picture is of, when no line on the page says it. */
function drawnIn(block: Block): string | null {
  if (block.links.length > 0) return null;
  if (block.type === "graph") {
    const drawn = curvesIn(block);
    return drawn.length === 1 ? drawn[0]! : null;
  }
  return block.type === "visualisation" ? (figureExpressions(block.content.figure)[0] ?? null) : null;
}

/** The expressions "this" can mean in a block. A result stands for its answer, and a calculation for what is worked out in it. */
export function expressionsOf(block: Block): string[] {
  const operand = originOf(block)?.operand;
  if (operand && block.type === "equation") return [operand];
  return getBlockExpressions(block).map((e) => (block.type === "calculation" ? e.latex.replace(/=\s*$/, "") : e.latex));
}

export interface Scene {
  /** In the order they are read. */
  entries: Entry[];
  /** What is being worked on. Null when nothing on the page makes that plain. */
  current: number | null;
  /** Whether the current one was made just now rather than picked out by the person. */
  isFresh: boolean;
  /**
   * The line itself, where `current` is what it is about: after "x = 2 or x = 3",
   * "it" is the equation those solve, but "write it as a decimal" is not.
   */
  line: number | null;
  /** The curves on the graph being worked on, or on the only one there is. */
  drawn: Entry[];
  /** Whether that graph is what is selected. */
  isOnGraph: boolean;
  /** What changed lines said before they were changed, by the block. */
  originals: ReadonlyMap<string, string>;
}

export interface PendingEntry {
  id: string;
  latex: string;
  operand: string;
  name: string | null;
  from: string[];
  origin: Origin | null;
  /** The block it will go below. Null for the top of the page. */
  after: string | null;
}

/** Where a proposal shows: below its block, or at the end once that is gone. */
export const isBelow = (proposal: { after: string | null }, blockIds: string[], blockId: string | null): boolean =>
  proposal.after === blockId || (blockId === (blockIds.at(-1) ?? null) && proposal.after !== null && !blockIds.includes(proposal.after));

/**
 * `isPicked` when the person has moved to `activeId` since the last proposal was
 * made. `chosenLine` is the line of a graph that is chosen, if one is.
 */
export function sceneOf(blocks: Block[], pending: PendingEntry[], activeId: string | null, lastMade: string | null, isPicked = false, originals: ReadonlyMap<string, string> = new Map(), chosenLine: string | null = null): Scene {
  const ids = blocks.map((b) => b.id);
  const waiting = (after: string | null) =>
    pending.filter((p) => isBelow(p, ids, after)).map(({ after: _, ...p }): Entry => ({ ...p, isPending: true }));
  // A picture counts while it is being worked on, and for whatever has been worked out from it.
  const used = new Set(blocks.flatMap((b) => b.links.filter((l) => l.relation === "derived-from").map((l) => l.blockId)));
  // So does the only thing on the page, when nothing is written on it.
  const isWritten = (b: Block) => (b.type === "equation" || b.type === "calculation") && b.content.latex.trim() !== "";
  const pictures = activeId === null && !blocks.some(isWritten) ? blocks.filter((b) => drawnIn(b)) : [];
  const alone = pictures.length === 1 ? pictures[0]!.id : null;
  const entries: Entry[] = waiting(null);
  let above: number | null = null;
  for (const block of blocks) {
    if (block.type === "equation" || block.type === "calculation") {
      const latex = block.content.latex.trim();
      const [operand] = expressionsOf(block);
      if (latex && operand) {
        entries.push({
          id: block.id, isPending: false, latex: latex.replace(/=\s*$/, ""), operand, name: nameOf(block), origin: originOf(block),
          from: block.links.filter((l) => l.relation === "derived-from").map((l) => l.blockId),
        });
      }
    }
    const drawn = block.id === activeId || block.id === alone || used.has(block.id) ? drawnIn(block) : null;
    if (drawn) entries.push({ id: block.id, isPending: false, latex: drawn, operand: drawn, name: nameOf(block), origin: null, from: [], isDrawn: true });
    // Text being written below an equation is still about that equation.
    if (block.id === activeId && entries.length > 0) {
      // A graph is about what it was drawn from, wherever that is.
      const source = block.type === "graph" || block.type === "visualisation" ? entries.findIndex((e) => block.links.some((l) => l.blockId === e.id)) : -1;
      above = source >= 0 ? source : entries.length - 1;
    }
    entries.push(...waiting(block.id));
  }

  const latest = lastMade === null ? -1 : entries.findIndex((e) => e.id === lastMade);
  const pendingLast = entries.findLastIndex((e) => e.isPending);
  let current = pendingLast >= 0 && !(isPicked && above !== null) ? pendingLast : above ?? (activeId === null && latest >= 0 ? latest : entries.length === 1 ? 0 : null);
  let line = current;
  // On a page that was just opened, one thing and what was found out about it leave no doubt about what is meant.
  if (current === null && activeId === null) {
    const isAbout = (e: Entry) => isFact(e) && e.from.some((id) => entries.some((o) => o.id === id));
    const [subject, ...others] = entries.filter((e) => !isAbout(e));
    if (subject && others.length === 0) {
      current = entries.indexOf(subject);
      line = entries.length === 2 ? 1 - current : current;
    }
  }
  // After asking where a function crosses the axis, "it" is still the function.
  if (activeId === null || activeId === lastMade) {
    for (let seen = 0; current !== null && isFact(entries[current]!) && seen < entries.length; seen += 1) {
      const fact: Entry = entries[current]!;
      const source = entries.findIndex((e) => fact.from.includes(e.id));
      if (source < 0) {
        const given = givenTo(fact);
        // It was asked about without being written on a line of its own.
        if (given) entries.push(given);
        if (given) current = entries.length - 1;
        break;
      }
      current = source;
    }
  }
  // A table on its own is about the function in it.
  const table = blocks.find((b) => b.type === "table" && (b.id === activeId || (activeId === null && entries.length === 0)));
  const tabled = table ? (originOf(table)?.given ?? []) : [];
  if (table && tabled.length === 1 && !entries.some((e) => table.links.some((l) => l.blockId === e.id))) {
    entries.push({ id: `${table.id}:given`, isPending: false, latex: tabled[0]!, operand: tabled[0]!, name: null, origin: null, from: [], isDrawn: true, isApart: true });
    current = entries.length - 1;
  }
  const graphs = blocks.filter((b): b is BlockOf<"graph"> => b.type === "graph");
  const graph = graphs.find((b) => b.id === activeId) ?? (graphs.length === 1 ? graphs[0] : undefined);
  const drawn = graph ? curvesIn(graph).map((latex): Entry => ({ id: graph.id, isPending: false, latex, operand: latex, name: null, origin: null, from: [], isDrawn: true, isApart: true })) : [];
  const isOnGraph = graph !== undefined && graph.id === activeId;
  // Of several curves on a graph, the one that is chosen is what is being worked on.
  const chosen = isOnGraph && drawn.length > 1 ? drawn[curvesOn(graph).findIndex((e) => e.id === chosenLine)] : undefined;
  if (chosen) {
    entries.push(chosen);
    current = line = entries.length - 1;
  }
  return { entries, current, isFresh: current !== null && (entries[current]!.isPending || current === latest || line === latest), line, drawn, isOnGraph, originals };
}

export type Resolved = { found: Entry[]; /** Set when `found` are alternatives, to ask about. */ isUnsure: boolean } | { missing: string };

/** d/dx(…), dy/dx or f'(x), worked out or written down. */
const isDerivative = ({ latex, origin }: Entry): boolean => origin?.operation === "differentiate" || /^\s*(?:\\frac\{(?:\\mathrm\{d\}|d)|[a-zA-Z]'|[a-zA-Z]\^\{?\\prime)/.test(latex);
/** The derivative of what is being worked on, if there is one. */
export function derivativeIn({ entries, current }: Scene): Entry | undefined {
  const now = current === null ? undefined : entries[current];
  return now && isDerivative(now) ? now : entries.findLast((e) => isDerivative(e) && (!now || e.from.includes(now.id)));
}
/** What was differentiated: the x³ in d/dx(x³) = 3x². */
const insideOf = (latex: string): string | null => /^\s*\\frac\{d(?:\^\{?\d+\}?)?\}\{d[a-zA-Z](?:\^\{?\d+\}?)?\}\s*\\left\((.+)\\right\)\s*=/.exec(latex)?.[1] ?? null;
/** The function something was worked out from, whether or not that has a line of its own. */
export function sourceOf(entry: Entry, { entries }: Pick<Scene, "entries">): Entry | null {
  if (!["differentiate", "tangent", "normal"].includes(entry.origin?.operation ?? "")) return null;
  return entries.find((e) => entry.from.includes(e.id)) ?? givenTo(entry);
}
/** The two things a line is about, when it compares them or measures between them. */
export function pairIn({ entries, line }: Pick<Scene, "entries" | "line">): Entry[] | null {
  const entry = line === null ? undefined : entries[line];
  if (!entry || !["compare_functions", "area_between"].includes(entry.origin?.operation ?? "")) return null;
  const found = entry.from.map((id) => entries.find((e) => e.id === id)).filter((e) => e !== undefined);
  const given = (entry.origin?.given ?? []).map((latex, i): Entry => ({ id: `${entry.id}:given${i}`, isPending: false, latex, operand: latex, name: null, origin: null, from: [], isDrawn: true, isApart: true }));
  const pair = given.length === 2 ? given : found;
  return pair.length === 2 ? pair : null;
}
/** Follows what something was made from back to where it began. */
function beginningOf(entry: Entry, { entries, originals }: Scene): Entry {
  let at = entry;
  for (let seen = 0; seen < entries.length; seen += 1) {
    const before = originals.get(at.id);
    if (before !== undefined && compact(before) !== compact(at.latex)) return { ...at, latex: before, operand: before, origin: null, isApart: true };
    const next = entries.find((e) => at.from.includes(e.id));
    if (!next) break;
    at = next;
  }
  return at;
}
/** The one expression a result was worked out from, when that has no line of its own. */
function givenTo(entry: Entry): Entry | null {
  const given = entry.origin?.given;
  const inside = given?.length === 1 ? given[0]! : entry.origin?.operation === "differentiate" ? insideOf(entry.latex) : null;
  return inside ? { id: `${entry.id}:given`, isPending: false, latex: inside, operand: inside, name: null, origin: null, from: [], isDrawn: true, isApart: true } : null;
}

const only = (...found: Entry[]): Resolved => ({ found, isUnsure: false });
const isEquation = (entry: Entry) => /(?<![<>!\\])=/.test(entry.operand);

/** Finds what a reference points at. Never picks one of several by guesswork. */
export function resolveTarget(target: Exclude<Target, { ref: "math" }>, scene: Scene): Resolved {
  const now = scene.current === null ? undefined : scene.entries[scene.current];
  if (target.ref === "current" && target.as === "derivative") {
    const derivative = derivativeIn(scene);
    return derivative ? only(derivative) : { missing: "That hasn’t been differentiated yet. Write “differentiate this” first." };
  }
  if (target.ref === "current" && now) return only((target.as === "source" && scene.isFresh ? sourceOf(now, scene) : null) ?? now);
  if (target.ref === "original" || target.ref === "modified") {
    if (!now) return { missing: "Nothing on this page has been changed yet." };
    if (target.ref === "modified") return only(now);
    const first = beginningOf(now, scene);
    return first === now ? { missing: "This hasn’t been changed, so there is no original to go back to." } : only(first);
  }
  if (target.ref === "nth" && target.of === "curve" && scene.drawn.length >= 2) {
    const curve = scene.drawn[target.n - 1];
    return curve ? only(curve) : { missing: `There are only ${scene.drawn.length} curves on this graph.` };
  }
  // Only what is written on a line is counted.
  const entries = scene.entries.filter((e) => !e.isDrawn);
  const { isFresh } = scene;
  const current = now ? entries.indexOf(now) : null;
  if (entries.length === 0) return { missing: "There’s no expression on this page to work on yet." };
  switch (target.ref) {
    case "current": return { found: entries.slice(-4).reverse(), isUnsure: true };
    case "last": return only(entries.at(-1)!);
    case "previous": {
      const before = current === null ? undefined : entries[current - 1];
      if (!now) return only(entries.at(-1)!);
      if (!before) return only(now);
      // Just after writing something, "the previous expression" is as often that as the one before.
      return isFresh ? { found: [now, before], isUnsure: true } : only(before);
    }
    case "nth": {
      const entry = entries[target.n - 1];
      return entry ? only(entry) : { missing: `There ${entries.length === 1 ? "is only one expression" : `are only ${entries.length} expressions`} on this page.` };
    }
    case "named": {
      const named = entries.filter((e) => e.name?.toLowerCase() === target.name);
      if (named.length > 0) return only(named.at(-1)!);
      if (/^\d+$/.test(target.name)) {
        const nth = entries[Number(target.name) - 1];
        // Once some have names, a number that isn't one of them is a slip rather than a position.
        return nth && !entries.some((e) => e.name) ? only(nth) : { missing: `Nothing on this page is called (${target.name}).` };
      }
      const defined = entries.filter((e) => new RegExp(`^${target.name}(?:\\\\left)?\\(`).test(e.latex) || new RegExp(`^${target.name}\\s*=`).test(e.latex));
      return defined.length > 0 ? only(defined.at(-1)!) : { missing: `Nothing on this page is called ${target.name}.` };
    }
    case "all": {
      const equations = entries.filter(isEquation);
      return equations.length > 0 ? only(...equations.slice(-2)) : { missing: "There are no equations on this page yet." };
    }
  }
}
