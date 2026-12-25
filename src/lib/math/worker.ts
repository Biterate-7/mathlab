import { operations } from "./dispatch";
import type { MathOperation } from "./types";

export interface WorkerRequest {
  id: number;
  operation: MathOperation;
  input: unknown;
}
export type WorkerReply = { ready: true } | { id: number; output: unknown } | { id: number; error: string };

const reply = (message: WorkerReply) => self.postMessage(message);

self.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    const run = operations[data.operation] as (input: unknown) => unknown;
    reply({ id: data.id, output: run(data.input) });
  } catch (error) {
    reply({ id: data.id, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) });
  }
};

reply({ ready: true });
