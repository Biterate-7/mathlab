import "fake-indexeddb/auto";
import type { Transport } from "@/lib/commands/agent";
import { CommandCenter } from "@/lib/commands/center";
import type { MathRunner } from "@/lib/commands/executor";
import type { CommandReply, CommandRequest } from "@/lib/commands/protocol";
import type { ToolInput, ToolName } from "@/lib/commands/tools";
import { operations } from "@/lib/math/dispatch";
import type { Block, BlockOf, BlockType } from "@/lib/notebook/model";
import { createWorkspaceApi } from "@/lib/notebook/workspace-api";
import { IndexedDbRepository } from "@/lib/persistence/repository";
import { Workspace } from "@/lib/store/workspace";

/** The real engine, on the same thread. */
export const math: MathRunner = async (operation, input) => operations[operation](input);

type Reply = Extract<CommandReply, { status: "ok" }>;
const usage = { input: 10, output: 5, cacheRead: 100, cacheWrite: 0 };
let calls = 0;

export const call = <N extends ToolName>(name: N, input: ToolInput<N>) => ({ type: "tool_use" as const, id: `toolu_${(calls += 1)}`, name, input });
export const uses = (...reply: Reply["reply"]): Reply => ({ status: "ok", stop: "tool_use", model: "claude-test", usage, reply });
export const says = (text: string): Reply => ({ status: "ok", stop: "end_turn", model: "claude-test", usage, reply: [{ type: "text", text }] });
export const finish = (message = "Done.", explanation: string | null = null, about: string[] = []) => call("finish", { message, explanation, about });

export type Step = CommandReply | ((request: CommandRequest) => CommandReply | Promise<CommandReply>);

/** Plays Claude's part from a script, and keeps what it was sent. */
export function scripted(...steps: Step[]) {
  const requests: CommandRequest[] = [];
  const queue = [...steps];
  const transport: Transport = async (request, signal) => {
    requests.push(structuredClone(request));
    const step = queue.shift();
    if (!step) throw new Error("The script has no more replies");
    const reply = typeof step === "function" ? await step(request) : step;
    signal.throwIfAborted();
    return reply;
  };
  return { transport, requests, add: (...more: Step[]) => queue.push(...more) };
}

/** Results of the latest exchange, parsed where they are JSON. */
export const lastResults = (request: CommandRequest) =>
  request.turns.at(-1)!.results.map(({ content, is_error }) => {
    try {
      return { is_error, value: JSON.parse(content) };
    } catch {
      return { is_error, value: content };
    }
  });

let databases = 0;
export async function notebook(...steps: Step[]) {
  const ws = new Workspace({ repository: new IndexedDbRepository(`commands-${process.pid}-${(databases += 1)}`), debounceMs: 5, retryMs: 20 });
  await ws.load();
  const { notebookId, pageId } = ws.createNotebook("Calculus");
  const script = scripted(...steps);
  const api = createWorkspaceApi(ws);
  const played: string[] = [];
  const player = { play: (id: string) => played.push(`play ${id}`) > 0, pause: (id: string) => played.push(`pause ${id}`) > 0 };
  const center = new CommandCenter({ api, math, transport: script.transport, player });
  const blocks = (): Block[] => ws.state.pages[pageId]!.blockIds.map((id) => ws.state.blocks[id]!);
  const equation = (latex: string) => ws.insertBlock(pageId, { type: "equation", content: { latex } })!;
  return {
    ws, api, played, notebookId, pageId, center, script, blocks, equation,
    run: (instruction: string, selectedId: string | null = null) => center.submit(instruction, { notebookId, pageId, selectedId }),
    last: () => center.store.getState().entries.at(-1)!,
    only: <T extends BlockType>(type: T) => blocks().filter((b) => b.type === type) as BlockOf<T>[],
  };
}
