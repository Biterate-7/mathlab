import { blockLabel, getBlockExpressions } from "@/lib/notebook/block-definitions";
import type { Block } from "@/lib/notebook/model";
import { originOf } from "@/lib/notebook/origin";
import type { ResultStore, Source, StoredResult } from "./results";

/** A request that can't be carried out, worded for Claude to put right or pass on. */
export class CommandIssue extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CommandIssue";
  }
}

/** What an id or a piece of LaTeX turned out to mean. */
export interface Reference {
  latex: string;
  sources: Source[];
  result: StoredResult | null;
  /** Set when it came from Claude rather than from the page or the engine. */
  isWritten: boolean;
}

export interface ReferenceScope {
  getBlock(id: string): Block | null;
  /** Blocks of other notebooks are out of reach. */
  isInNotebook(block: Block): boolean;
  results: ResultStore;
}

const BLOCK = /^(blk_[\w-]+?)(?:#(\d+))?$/;
const RESULT = /^(res_\d+)(?:\.(\d+))?$/;
const LONGEST_LATEX = 2000;

/** Expressions of a block as commands see them, with calculated blocks standing for their value. */
export function expressionsOf(block: Block): string[] {
  const operand = originOf(block)?.operand;
  if (operand && block.type === "equation") return [operand];
  return getBlockExpressions(block).map((e) => (block.type === "calculation" ? e.latex.replace(/=\s*$/, "") : e.latex));
}

export function findBlock(id: string, scope: ReferenceScope): Block {
  const block = scope.getBlock(id);
  if (!block || !scope.isInNotebook(block)) throw new CommandIssue(`There is no block ${id} on an open page of this notebook. It may have been deleted, or its page may need reading first.`);
  return block;
}

export function resolve(ref: string, scope: ReferenceScope): Reference {
  const text = ref.trim();
  const block = BLOCK.exec(text);
  if (block) return fromBlock(findBlock(block[1]!, scope), block[2]);
  const result = RESULT.exec(text);
  if (result) return fromResult(result[1]!, result[2], scope);
  if (/^(blk|res|pg|expr)_\w+/.test(text)) throw new CommandIssue(`${text} is not an id that can be used here.`);
  const latex = text.replace(/^\${1,2}([\s\S]*?)\${1,2}$/, "$1").trim();
  if (!latex) throw new CommandIssue("The expression is empty.");
  if (latex.length > LONGEST_LATEX) throw new CommandIssue("The expression is too long.");
  return { latex, sources: [], result: null, isWritten: true };
}

function fromBlock(block: Block, number: string | undefined): Reference {
  const label = blockLabel(block).toLowerCase();
  const expressions = expressionsOf(block);
  if (expressions.length === 0) throw new CommandIssue(`The ${label} ${block.id} contains no mathematics.`);
  // A visualisation is of its first expression. The others are built from it.
  if (number === undefined && expressions.length > 1 && block.type !== "visualisation") {
    throw new CommandIssue(`The ${label} ${block.id} holds several expressions. Say which: ${expressions.map((e, i) => `${block.id}#${i + 1} is ${e}`).join("; ")}.`);
  }
  const index = number === undefined ? 1 : Number(number);
  const latex = expressions[index - 1];
  if (latex === undefined) throw new CommandIssue(`${block.id} has only ${expressions.length} expression${expressions.length === 1 ? "" : "s"}.`);
  return { latex, sources: [{ blockId: block.id, index, latex }], result: null, isWritten: false };
}

export function findResult(id: string, scope: ReferenceScope): StoredResult {
  const result = scope.results.get(id);
  if (!result) throw new CommandIssue(`There is no result ${id}. Results are kept only while the notebook stays open, so work it out again.`);
  for (const source of result.sources) {
    const block = scope.getBlock(source.blockId);
    if (block && expressionsOf(block)[source.index - 1] !== source.latex) {
      throw new CommandIssue(`${id} is out of date: ${source.blockId} has been edited since. Work it out again from the block.`);
    }
  }
  return result;
}

function fromResult(id: string, part: string | undefined, scope: ReferenceScope): Reference {
  const result = findResult(id, scope);
  const { value } = result;
  if (part !== undefined) {
    const found = value.parts[Number(part) - 1];
    if (!found) throw new CommandIssue(`${id} has ${value.parts.length === 0 ? "no separate parts" : `only ${value.parts.length} parts`}.`);
    return { latex: found.latex, sources: result.sources, result, isWritten: false };
  }
  if (value.operand === null) {
    const parts = value.parts.map((p, i) => `${id}.${i + 1} is ${p.latex}`).join("; ");
    throw new CommandIssue(parts ? `${id} has several parts. Say which: ${parts}.` : `${id} can’t be used as an expression.`);
  }
  return { latex: value.operand, sources: result.sources, result, isWritten: false };
}
