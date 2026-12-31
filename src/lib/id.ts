const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

export type IdPrefix = "nb" | "pg" | "blk" | "expr" | "tab" | "cmd" | "job" | "cmt" | "gr" | "gi";

/**
 * Stable, unique identifiers. `getRandomValues` is used instead of
 * `randomUUID` because the latter is unavailable on plain-HTTP origins.
 */
export function createId(prefix: IdPrefix): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  let id = "";
  for (const byte of bytes) id += ALPHABET[byte % ALPHABET.length];
  return `${prefix}_${id}`;
}
