import type { Finish, Outcome } from "./executor";
import { LIMITS, type CommandErrorCode, type CommandReply, type CommandRequest, type ReplyBlock, type ToolResult, type Usage } from "./protocol";
import { isToolName, tools } from "./tools";

/** Sends one exchange to Claude and returns the reply. Rejects only if aborted. */
export type Transport = (request: CommandRequest, signal: AbortSignal) => Promise<CommandReply>;

export interface AgentOptions {
  instruction: string;
  context: string;
  transport: Transport;
  execute(name: string, input: unknown): Promise<Outcome>;
  onProgress(label: string): void;
  onUsage(usage: Usage, model: string): void;
  signal: AbortSignal;
}

export type AgentResult = ({ status: "done" } & Finish) | { status: "failed"; code: CommandErrorCode; message: string };

const failed = (code: CommandErrorCode, message: string): AgentResult => ({ status: "failed", code, message });
/** Exchanges in a row in which nothing worked, after which going on is only a waste. */
const PATIENCE = 3;

/**
 * Runs one command: Claude chooses what to do, MathLab does it, and Claude sees
 * what happened, until Claude says it is finished. Each command starts afresh,
 * with context built from the notebook in place of a transcript.
 */
export async function runAgent({ instruction, context, transport, execute, onProgress, onUsage, signal }: AgentOptions): Promise<AgentResult> {
  const turns: CommandRequest["turns"] = [];
  let failures = 0;
  while (turns.length < LIMITS.turns) {
    onProgress(turns.length === 0 ? "Reading your request" : "Working");
    const answer = await untilStopped(transport({ instruction, context, turns }, signal), signal);
    signal.throwIfAborted();
    if (answer.status === "error") return failed(answer.code, answer.message);
    onUsage(answer.usage, answer.model);

    const calls = answer.reply.filter(isCall);
    if (answer.stop === "end_turn" || calls.length === 0) {
      const text = answer.reply.map((b) => (b.type === "text" && typeof b.text === "string" ? b.text : "")).join("").trim();
      return text ? { status: "done", message: text, explanation: null, about: [] } : failed("bad-reply", "Claude’s reply was empty. Try again, or put it another way.");
    }

    const results: ToolResult[] = [];
    let finish: Finish | null = null;
    let problems = 0;
    // One at a time and in order: a later request may rest on an earlier one.
    for (const call of calls) {
      signal.throwIfAborted();
      if (isToolName(call.name) && call.name !== "finish") onProgress(tools[call.name].label);
      let outcome = await untilStopped(execute(call.name, call.input), signal);
      if (outcome.finish && problems > 0) {
        outcome = { content: "Not finished: a request sent with this one failed. Deal with that first, or finish by saying plainly what could not be done.", isError: true };
      }
      if (outcome.isError) problems += 1;
      if (outcome.finish) finish = outcome.finish;
      results.push({ tool_use_id: call.id, content: outcome.content, is_error: outcome.isError });
    }
    signal.throwIfAborted();
    if (finish) return { status: "done", ...finish };
    failures = problems === calls.length ? failures + 1 : 0;
    if (failures >= PATIENCE) return failed("failed", `This couldn’t be done. ${results.at(-1)!.content}`);
    turns.push({ reply: answer.reply, results });
  }
  return failed("failed", "This took too many steps, so it was stopped. Try asking for one part at a time.");
}

/** Lets go of work that is slow to notice it has been stopped. */
function untilStopped<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

const isCall = (block: ReplyBlock): block is ReplyBlock & { type: "tool_use"; id: string; name: string; input: unknown } =>
  block.type === "tool_use" && typeof block.id === "string" && typeof block.name === "string";
