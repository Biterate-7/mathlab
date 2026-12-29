import { getBlockPlainText } from "@/lib/notebook/block-definitions";
import type { Block } from "@/lib/notebook/model";
import { originOf } from "@/lib/notebook/origin";

/**
 * The numbers a page is about. They are written out as text, either on their own
 * ("Data: 2, 4, 7") or above what was worked out from them ("For 2, 4, 7"), so
 * "now find the median" can go on using them, and still can after a reload.
 */
const SEPARATOR = ",\\ ";

export const writeData = (lists: string[][], lead: "For" | "Data:"): string =>
  lists.length === 2 ? `${lead} $x$: $${lists[0]!.join(SEPARATOR)}$ and $y$: $${lists[1]!.join(SEPARATOR)}$` : `${lead} $${lists[0]!.join(SEPARATOR)}$`;

function readData(text: string): string[][] | null {
  const m = /^(?:For|Data:) (?:\$x\$: \$([^$]+)\$ and \$y\$: \$([^$]+)\$|\$([^$]+)\$)$/.exec(text.trim());
  if (!m) return null;
  const lists = [m[3] ?? m[1]!, ...(m[2] ? [m[2]] : [])].map((list) => list.split(SEPARATOR));
  return lists.every((list) => list.length > 1 && list.every((value) => value !== "" && !/[=<>a-z](?![a-z]*\{)/i.test(value.replace(/\\[a-z]+/gi, "")))) ? lists : null;
}

export interface PageData {
  id: string;
  lists: string[][];
  /** Nothing else has been written since, so "the range" is the range of these. */
  isCurrent: boolean;
}

/** The numbers that were selected, or else the latest. Null when there are none. */
export function dataOn(blocks: readonly Block[], selectedId: string | null): PageData | null {
  const found = blocks.flatMap((block, at) => {
    const lists = block.type === "text" ? readData(getBlockPlainText(block)) : null;
    return lists ? [{ id: block.id, at, lists }] : [];
  });
  const chosen = blocks.findIndex((b) => b.id === selectedId);
  const isWorked = (block: Block): boolean => ["measure_data", "fit_line"].includes(originOf(block)?.operation ?? "");
  const last = found.findLast((d) => chosen < 0 || d.at <= chosen) ?? found.at(-1);
  if (!last) return null;
  const upTo = chosen < 0 ? blocks.length : Math.max(chosen, last.at) + 1;
  const since = blocks.slice(last.at + 1, upTo);
  return { id: last.id, lists: last.lists, isCurrent: chosen >= 0 && chosen < last.at ? false : since.every((b) => b.type === "text" || isWorked(b) || (b.type === "equation" && !b.content.latex.trim())) };
}
