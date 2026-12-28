import { getBlockExpressions } from "@/lib/notebook/block-definitions";
import type { Block } from "@/lib/notebook/model";
import { nameOf } from "@/lib/notebook/names";
import { originOf, type Origin } from "@/lib/notebook/origin";
import type { Target } from "./interpret";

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

/** `isPicked` when the person has moved to `activeId` since the last proposal was made. */
export function sceneOf(blocks: Block[], pending: PendingEntry[], activeId: string | null, lastMade: string | null, isPicked = false): Scene {
  const ids = blocks.map((b) => b.id);
  const waiting = (after: string | null) =>
    pending.filter((p) => isBelow(p, ids, after)).map(({ after: _, ...p }): Entry => ({ ...p, isPending: true }));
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
    // Text being written below an equation is still about that equation.
    if (block.id === activeId && entries.length > 0) above = entries.length - 1;
    entries.push(...waiting(block.id));
  }

  const latest = lastMade === null ? -1 : entries.findIndex((e) => e.id === lastMade);
  const pendingLast = entries.findLastIndex((e) => e.isPending);
  const current = pendingLast >= 0 && !(isPicked && above !== null) ? pendingLast : above ?? (activeId === null && latest >= 0 ? latest : entries.length === 1 ? 0 : null);
  return { entries, current, isFresh: current !== null && (entries[current]!.isPending || current === latest) };
}

export type Resolved = { found: Entry[]; /** Set when `found` are alternatives, to ask about. */ isUnsure: boolean } | { missing: string };

const only = (...found: Entry[]): Resolved => ({ found, isUnsure: false });
const isEquation = (entry: Entry) => /(?<![<>!\\])=/.test(entry.operand);

/** Finds what a reference points at. Never picks one of several by guesswork. */
export function resolveTarget(target: Exclude<Target, { ref: "math" }>, { entries, current, isFresh }: Scene): Resolved {
  if (entries.length === 0) return { missing: "There’s no expression on this page to work on yet." };
  const now = current === null ? undefined : entries[current];
  switch (target.ref) {
    case "current": return now ? only(now) : { found: entries.slice(-4).reverse(), isUnsure: true };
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
