import type { OperationValue } from "@/lib/math/operation-types";
import type { ToolName } from "./tools";

/** An expression as it stood in a block when it was used. */
export interface Source {
  blockId: string;
  /** Which of the block's expressions, from 1. */
  index: number;
  latex: string;
}

/** Something MathLab worked out, which later requests can refer to by id. */
export interface StoredResult {
  id: string;
  operation: ToolName;
  value: OperationValue;
  /** Blocks it rests on, directly or through other results. */
  sources: Source[];
  /** The block it was added to the page as. */
  blockId: string | null;
}

/** Results of the commands run in one notebook since it was opened. */
export class ResultStore {
  private readonly results = new Map<string, StoredResult>();
  private count = 0;

  add(operation: ToolName, value: OperationValue, sources: Source[]): StoredResult {
    this.count += 1;
    const result: StoredResult = { id: `res_${this.count}`, operation, value, sources: unique(sources), blockId: null };
    this.results.set(result.id, result);
    return result;
  }
  get(id: string): StoredResult | undefined {
    return this.results.get(id);
  }
  placed(id: string, blockId: string): void {
    const result = this.results.get(id);
    if (result) result.blockId = blockId;
  }
}

export const unique = (sources: Source[]): Source[] =>
  sources.filter((s, i) => sources.findIndex((other) => other.blockId === s.blockId && other.index === s.index) === i);
