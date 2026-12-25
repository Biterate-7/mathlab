import { createStore, type StoreApi } from "zustand/vanilla";
import type { WorkspaceApi } from "@/lib/notebook/workspace-api";
import { createId } from "@/lib/id";
import { runAgent, type Transport } from "./agent";
import { buildContext, type BuiltContext, type PastCommand } from "./context";
import { Executor, type Confirmation, type FigurePlayer, type MathRunner, type OperationRecord, type Question } from "./executor";
import type { CommandErrorCode, Usage } from "./protocol";
import { ResultStore } from "./results";

export type CommandStatus = "running" | "asking" | "confirming" | "done" | "failed" | "stopped";

/** One command, as the interface shows it. */
export interface CommandEntry {
  id: string;
  notebookId: string;
  pageId: string;
  instruction: string;
  selectedId: string | null;
  status: CommandStatus;
  /** What is happening now. */
  progress: string;
  /** What came of it, or why it failed. */
  message: string;
  code: CommandErrorCode | null;
  explanation: string | null;
  /** Ids of the blocks and results the explanation is about. */
  about: string[];
  /** Set once the explanation has been added to the page. */
  explanationBlockId: string | null;
  question: Question | null;
  confirmation: Confirmation | null;
  createdBlockIds: string[];
  record: OperationRecord[];
  canUndo: boolean;
  usage: Usage;
  model: string | null;
  sent: BuiltContext["sent"] | null;
}

export interface CommandState {
  /** Newest last. */
  entries: CommandEntry[];
  /** Hides the response area until the next command. */
  dismissed: boolean;
}

export interface CommandCenterOptions {
  api: WorkspaceApi;
  math: MathRunner;
  transport: Transport;
  player?: FigurePlayer;
  /** Called when a command has done its work with a selection. */
  onSelectionUsed?(blockId: string): void;
}

interface Memory {
  results: ResultStore;
  past: PastCommand[];
}

const MOST_ENTRIES = 30;
const NO_PLAYER: FigurePlayer = { play: () => false, pause: () => false };
const LIVE: CommandStatus[] = ["running", "asking", "confirming"];
export const isLive = (entry: CommandEntry | undefined): boolean => entry !== undefined && LIVE.includes(entry.status);

/**
 * Runs commands one at a time and keeps what the interface needs to show. It
 * also holds the short memory that lets one command follow from another:
 * results and outcomes, kept per notebook until the app is closed.
 */
export class CommandCenter {
  readonly store: StoreApi<CommandState> = createStore(() => ({ entries: [], dismissed: false }));
  private readonly memories = new Map<string, Memory>();
  private readonly executors = new Map<string, Executor>();
  private active: { id: string; abort: AbortController; answer: ((value: string) => void) | null; confirm: ((value: boolean) => void) | null } | null = null;

  constructor(private readonly options: CommandCenterOptions) {}

  get isBusy(): boolean {
    return this.active !== null;
  }

  private memoryOf(notebookId: string): Memory {
    let memory = this.memories.get(notebookId);
    if (!memory) this.memories.set(notebookId, (memory = { results: new ResultStore(), past: [] }));
    return memory;
  }

  private patch(id: string, change: Partial<CommandEntry>): void {
    this.store.setState((s) => ({ entries: s.entries.map((e) => (e.id === id ? { ...e, ...change } : e)) }));
  }
  private entry(id: string): CommandEntry | undefined {
    return this.store.getState().entries.find((e) => e.id === id);
  }

  /** Resolves when the command is over, with true if it succeeded. Does nothing while another is running. */
  async submit(instruction: string, where: { notebookId: string; pageId: string; selectedId: string | null }): Promise<boolean> {
    const text = instruction.trim();
    if (!text || this.active) return false;
    const id = createId("cmd");
    const abort = new AbortController();
    const active = { id, abort, answer: null, confirm: null } as NonNullable<CommandCenter["active"]>;
    this.active = active;
    this.store.setState((s) => ({
      dismissed: false,
      entries: [...s.entries, newEntry(id, text, where)].slice(-MOST_ENTRIES),
    }));

    const { api, math, transport } = this.options;
    const memory = this.memoryOf(where.notebookId);
    const answers: PastCommand["answers"] = [];
    const executor = new Executor({
      api, math, player: this.options.player ?? NO_PLAYER, signal: abort.signal, results: memory.results, notebookId: where.notebookId, pageId: where.pageId,
      prompts: {
        ask: async (question) => {
          const answer = await this.wait<string>(active, "answer", { status: "asking", question });
          this.patch(id, { status: "running", question: null });
          answers.push({ question: question.text, answer });
          return answer;
        },
        confirm: async (confirmation) => {
          const agreed = await this.wait<boolean>(active, "confirm", { status: "confirming", confirmation });
          this.patch(id, { status: "running", confirmation: null });
          return agreed;
        },
      },
    });
    this.executors.set(id, executor);

    let end: Partial<CommandEntry> & { status: "done" | "failed" | "stopped" };
    try {
      const page = await api.getPage(where.pageId);
      const notebook = api.getNotebook(where.notebookId);
      if (!page || !notebook) throw new Error("The page is not open");
      const context = buildContext({
        notebook: notebook.notebook, pages: notebook.pages, page: page.page, blocks: page.blocks,
        selectedId: where.selectedId, past: memory.past, results: memory.results,
      });
      this.patch(id, { sent: context.sent });
      const result = await runAgent({
        instruction: text, context: context.text, transport, signal: abort.signal,
        execute: async (name, input) => {
          const outcome = await executor.run(name, input);
          this.patch(id, { createdBlockIds: executor.actions.createdBlockIds, record: [...executor.record] });
          return outcome;
        },
        onProgress: (progress) => this.patch(id, { progress }),
        onUsage: (usage, model) => this.patch(id, { usage: sum(this.entry(id)!.usage, usage), model }),
      });
      end = result.status === "done"
        ? { status: "done", message: result.message, explanation: result.explanation, about: result.about }
        : { status: "failed", message: result.message, code: result.code };
    } catch (error) {
      if (abort.signal.aborted) {
        end = { status: "stopped", message: "Stopped." };
      } else {
        console.error("The command failed", error);
        end = { status: "failed", message: "Something went wrong while carrying this out.", code: "failed" };
      }
    }

    const { actions } = executor;
    if (actions.hasChanges) {
      if (end.status !== "done") end.message += " What had already been done is still on the page.";
      // Success is only claimed once the changes are stored.
      if (!(await api.save())) end.message += " The page has changed, but the browser couldn’t save it yet. MathLab will keep trying.";
    }
    this.patch(id, {
      ...end, progress: "", question: null, confirmation: null,
      createdBlockIds: actions.createdBlockIds, record: [...executor.record], canUndo: actions.hasChanges,
    });
    memory.past.push({
      instruction: text, message: end.message ?? "", status: end.status, answers,
      resultIds: [...executor.resultIds], createdBlockIds: actions.createdBlockIds, explained: Boolean(end.explanation),
    });
    memory.past.splice(0, memory.past.length - 12);
    this.active = null;
    if (end.status === "done" && where.selectedId) this.options.onSelectionUsed?.(where.selectedId);
    return end.status === "done";
  }

  private wait<T>(active: NonNullable<CommandCenter["active"]>, kind: "answer" | "confirm", show: Partial<CommandEntry>): Promise<T> {
    this.patch(active.id, show);
    return new Promise<T>((resolve, reject) => {
      const { signal } = active.abort;
      const stopped = () => reject(signal.reason);
      if (signal.aborted) return stopped();
      signal.addEventListener("abort", stopped, { once: true });
      active[kind] = ((value: T) => {
        active[kind] = null;
        signal.removeEventListener("abort", stopped);
        resolve(value);
      }) as never;
    });
  }

  /** Answers the question a command is waiting on. */
  answer(text: string): void {
    if (text.trim()) this.active?.answer?.(text.trim());
  }
  confirm(agreed: boolean): void {
    this.active?.confirm?.(agreed);
  }
  stop(): void {
    this.active?.abort.abort();
  }
  dismiss(): void {
    this.store.setState({ dismissed: true });
  }

  /** Takes back everything a command changed. Returns how many changes had to stay because of later edits. */
  undo(id: string): number {
    const executor = this.executors.get(id);
    const entry = this.entry(id);
    if (!executor || !entry || isLive(entry)) return 0;
    const { kept } = executor.actions.undo();
    this.patch(id, {
      canUndo: false, createdBlockIds: executor.actions.createdBlockIds, explanationBlockId: null,
      message: kept === 0 ? "Undone." : `Undone, except for ${kept === 1 ? "a block" : `${kept} blocks`} edited since.`,
    });
    const memory = this.memoryOf(entry.notebookId);
    for (const resultId of executor.resultIds) {
      const result = memory.results.get(resultId);
      if (result?.blockId && !this.options.api.getBlock(result.blockId)) result.blockId = null;
    }
    const past = memory.past.find((p) => p.instruction === entry.instruction && p.resultIds.join() === executor.resultIds.join());
    if (past) {
      past.createdBlockIds = [];
      past.message = "The person undid this.";
    }
    return kept;
  }

  /** Puts a command's explanation on the page, below what it explains. */
  async addExplanation(id: string): Promise<string | null> {
    const entry = this.entry(id);
    const executor = this.executors.get(id);
    if (!entry?.explanation || !executor || entry.explanationBlockId) return null;
    const blockId = await executor.addText("explanation", entry.explanation, entry.about, null);
    this.patch(id, { explanationBlockId: blockId, canUndo: true, createdBlockIds: executor.actions.createdBlockIds });
    const past = this.memoryOf(entry.notebookId).past.at(-1);
    if (past?.instruction === entry.instruction) past.createdBlockIds = executor.actions.createdBlockIds;
    return blockId;
  }
}

const newEntry = (id: string, instruction: string, where: { notebookId: string; pageId: string; selectedId: string | null }): CommandEntry => ({
  id, instruction, ...where, status: "running", progress: "Reading your request", message: "", code: null, explanation: null, about: [], explanationBlockId: null,
  question: null, confirmation: null, createdBlockIds: [], record: [], canUndo: false, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, model: null, sent: null,
});

const sum = (a: Usage, b: Usage): Usage => ({
  input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite,
});
