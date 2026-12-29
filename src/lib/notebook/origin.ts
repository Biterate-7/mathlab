import { z } from "zod";
import type { Block, BlockContent, BlockType } from "./model";

/**
 * Where a block that wasn't typed in came from, kept in its metadata. It describes
 * the content as it was made, so it no longer counts once the block is edited.
 */
const originSchema = z.object({
  /** "engine" for something MathLab worked out. Older notebooks also hold writing that it didn't, whatever they call its author. */
  author: z.enum(["engine", "unchecked"]).catch("unchecked"),
  operation: z.string().nullable().catch(null),
  check: z.object({ status: z.enum(["verified", "computed"]), how: z.string() }).nullable().catch(null),
  /** What the block stands for when it is graphed or operated on. */
  operand: z.string().nullable().catch(null),
  /** What it was worked out from, where no block on the page says it: the functions in a table, or something only ever written in words. */
  given: z.array(z.string()).optional().catch(undefined),
  /** The answer as it was first given, before its numbers were written another way. */
  first: z.string().optional().catch(undefined),
  /** Where on a curve it is about: the 2 in the tangent at x = 2. */
  at: z.string().optional().catch(undefined),
  fingerprint: z.string(),
});
export type Origin = z.infer<typeof originSchema>;

/** Identifies content by what a person can change about it. */
const fingerprintOf = (type: BlockType, content: BlockContent): string => {
  const text = type === "equation" || type === "calculation" ? (content as BlockContent<"equation">).latex : JSON.stringify(content);
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${text.length}.${hash.toString(36)}`;
};

export const originMetadata = <T extends BlockType>(type: T, content: BlockContent<T>, origin: Omit<Origin, "fingerprint">) => ({
  origin: { ...origin, fingerprint: fingerprintOf(type, content) },
});

/** Null for blocks written or since edited by a person. */
export function originOf(block: Block): Origin | null {
  if (block.type === "unreadable") return null;
  const parsed = originSchema.safeParse(block.metadata.origin);
  return parsed.success && parsed.data.fingerprint === fingerprintOf(block.type, block.content) ? parsed.data : null;
}
