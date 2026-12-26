import type { Block } from "./model";

/** What an equation has been called, as in "call this equation one". Shown beside it as (1). */
export function nameOf(block: Block): string | null {
  const { name } = block.metadata;
  return typeof name === "string" && /^[\p{L}\p{N}]{1,12}$/u.test(name) ? name : null;
}
/** The equation with its name beside it, for where nothing can be edited. */
export const named = (latex: string, name: string | null) => (name ? `${latex}\\qquad(\\text{${name}})` : latex);
export const nameMetadata = (name: string | null) => ({ name: name ?? undefined });
