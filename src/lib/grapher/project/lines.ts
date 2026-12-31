import type { LineInput, Options } from "../engine/engine";
import { headingOf } from "../language/parse";
import { tokenize } from "../language/tokens";
import type { Column, Graph, Item } from "./model";

/** The plain name a column goes by, such as x_1, or null if its header is a sum like 2x₁. */
export function columnName(header: string): string | null {
  try {
    const tokens = tokenize(header);
    const [only] = tokens;
    return tokens.length === 1 && only?.k === "id" ? (only.sub ? `${only.n}_${only.subText}` : only.n) : null;
  } catch {
    return null;
  }
}
/** Whether a column holds what was typed into it, as opposed to being worked out from others. */
export const isTyped = (column: Column): boolean => column.header.trim() === "" || columnName(column.header) !== null;

const cache = new WeakMap<Item, LineInput[]>();
/** What the engine needs to know about an item. The same item always gives the same answer. */
export function linesOf(item: Item): LineInput[] {
  const before = cache.get(item);
  if (before) return before;
  const lines = make(item);
  cache.set(item, lines);
  return lines;
}
function make(item: Item): LineInput[] {
  switch (item.type) {
    case "expression": return [
      { id: item.id, kind: "line", latex: item.latex, fields: item.fields },
      ...(item.onClick.trim() ? [{ id: `${item.id}:click`, kind: "line" as const, latex: item.onClick }] : []),
    ];
    case "table": return item.columns.map((column): LineInput => {
      const n = column.header.trim() === "" ? `#${column.id}` : columnName(column.header);
      if (n !== null) return { id: column.id, kind: "data", name: n, cells: column.cells };
      return { id: column.id, kind: "line", latex: column.header, isColumn: true };
    });
    case "study": return [{ id: item.id, kind: "study", study: item.study, of: item.of, with: item.with, option: item.option, fields: item.fields }];
    case "image": return [{ id: item.id, kind: "line", latex: "", fields: item.fields }];
    default: return [];
  }
}
export const optionsOf = (graph: Pick<Graph, "settings" | "seed">): Options => ({ dimension: graph.settings.dimension, degrees: graph.settings.isDegrees, complex: graph.settings.isComplex, seed: graph.seed });

/** The name a line gives something, read from its start. */
export function headingName(latex: string): string | null {
  try {
    const heading = headingOf(tokenize(latex));
    if (!heading) return null;
    return heading.is === "term" ? `${heading.name}_${heading.index}` : heading.name;
  } catch {
    return null;
  }
}
