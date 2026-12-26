import { createStore, type StoreApi } from "zustand/vanilla";
import { previewOf } from "@/lib/commands/actions";
import { Executor, type FigurePlayer, type MathRunner } from "@/lib/commands/executor";
import { CommandIssue } from "@/lib/commands/refs";
import { ResultStore } from "@/lib/commands/results";
import { createId } from "@/lib/id";
import { blockDefinitions, blockLabel } from "@/lib/notebook/block-definitions";
import { markdownToRichText } from "@/lib/notebook/markdown";
import type { AngleUnit, Block } from "@/lib/notebook/model";
import type { WorkspaceApi } from "@/lib/notebook/workspace-api";
import { sceneOf, type PendingEntry, type Scene } from "./context";
import type { AmbiguityKind, Preferences } from "./grammar";
import { CONFIDENCE, continues, interpret, sentences, type Interpretation } from "./interpret";
import { isClear, planAction, planCorrection, planExpression, PlanIssue, type Option, type Plan, type PlanContext, type Step } from "./plan";

/**
 * Takes what was typed or said and turns it into entries in the notebook. What
 * isn't certain waits on the page as a proposal until the person accepts,
 * changes or rejects it. Nothing reaches the notebook itself by guesswork.
 */
export type Source = "typed" | "push" | "continuous";

export interface Proposal {
  id: string;
  pageId: string;
  /** The words it came from, as they were recognised. */
  transcript: string;
  summary: string;
  options: Option[];
  /** Which option will be added. Null until the person has said which they meant. */
  chosen: number | null;
  /** Why it is waiting: several meanings, an unsure reading, or simply the setting. */
  reason: "choose" | "check" | "remove" | "setting";
  /** The block it will go below. Null for the top of the page. */
  after: string | null;
  name: string | null;
  confidence: number;
}

export interface Notice {
  id: number;
  kind: "info" | "problem";
  message: string;
  /** Kept so that it can be edited and tried again. */
  transcript: string | null;
  /** Set when Claude could be asked instead. */
  canAsk: boolean;
}

export interface SpokenState {
  proposals: Proposal[];
  notice: Notice | null;
  working: number;
  /** What was last put on the page, while it can still be taken back. */
  undoable: string | null;
  redoable: boolean;
}

export interface Heard {
  transcript: string;
  source: Source;
  /** How sure the recogniser was, from 0 to 1, if it says. */
  confidence?: number | null;
}

/** What became of something typed: done or waiting here, or not something MathLab can do by itself. */
export type Outcome = "handled" | "not-understood";

export interface SpokenOptions {
  api: WorkspaceApi;
  math: MathRunner;
  player?: FigurePlayer;
  settings(): { autoInsert: boolean; angleUnit: AngleUnit };
  /** The block the person is working on. */
  selection: { get(): string | null; set(blockId: string | null): void };
  /** "Stop listening" was said. */
  onStop?(): void;
  now?(): number;
}

interface Change {
  label: string;
  /** What was being worked on before it. */
  selected: string | null;
  run(): Promise<string | null>;
  undo(): number;
}
interface Said {
  transcript: string;
  at: number;
  /** The proposal or block it became. */
  id: string | null;
  latex: string | null;
}

/** How long a sentence can be carried on for, and how soon the same words are taken for an echo. */
const CONTINUES_MS = 20_000;
const ECHO_MS = 2_500;
const NEVER: never[] = [];

export class SpokenSession {
  readonly store: StoreApi<SpokenState> = createStore(() => ({ proposals: [], notice: null, working: 0, undoable: null, redoable: false }));
  private readonly preferences = new Map<AmbiguityKind, { pick: number; times: number }>();
  private queue: Promise<unknown> = Promise.resolve();
  private done: Change[] = [];
  private undone: Change[] = [];
  private lastMade: string | null = null;
  private lastSaid: Said | null = null;
  /** Mathematics that broke off, waiting for its other half. */
  private held: Said | null = null;
  private lastHeard: { text: string; at: number } | null = null;
  private variable: string | null = null;
  private lastVariable: string | null = null;
  /** What was selected when the latest proposal was made. */
  private selectedThen: string | null = null;
  private place: { notebookId: string; pageId: string } | null = null;
  private notices = 0;

  constructor(private readonly options: SpokenOptions) {}

  private get now(): number {
    return this.options.now?.() ?? Date.now();
  }
  private get state(): SpokenState {
    return this.store.getState();
  }

  /** Says which page is open. Proposals belong to their page and wait there. */
  open(notebookId: string, pageId: string): void {
    if (this.place?.pageId === pageId) return;
    this.place = { notebookId, pageId };
    this.lastMade = this.lastSaid = this.held = this.variable = this.lastVariable = null;
    [this.done, this.undone] = [[], []];
    this.store.setState({ notice: null, undoable: null, redoable: false });
  }

  /** Things are taken one at a time, in the order they were said. */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    this.store.setState((s) => ({ working: s.working + 1 }));
    const result = this.queue.then(work);
    this.queue = result.catch(() => {}).finally(() => this.store.setState((s) => ({ working: s.working - 1 })));
    return result;
  }

  hear(heard: Heard): Promise<Outcome> {
    return this.inTurn(async () => {
      const text = heard.transcript.trim();
      if (!text || !this.place) return "handled";
      if (heard.source === "continuous") {
        const isEcho = this.lastHeard?.text === text && this.now - this.lastHeard.at < ECHO_MS;
        this.lastHeard = { text, at: this.now };
        if (isEcho) return "handled";
      }
      let outcome: Outcome = "handled";
      const parts = heard.source === "typed" ? [text] : sentences(text);
      for (const part of parts) {
        try {
          if ((await this.take(part, heard)) === "not-understood") outcome = "not-understood";
        } catch (error) {
          if (!(error instanceof PlanIssue || error instanceof CommandIssue)) console.error("Something said could not be used", error);
          this.tell("problem", error instanceof PlanIssue || error instanceof CommandIssue ? error.message : "Something went wrong. Your page is unchanged.", part);
        }
      }
      return outcome;
    });
  }

  tell(kind: Notice["kind"], message: string, transcript: string | null = null, canAsk = false): void {
    this.notices += 1;
    this.store.setState({ notice: { id: this.notices, kind, message, transcript, canAsk } });
  }
  dismissNotice(): void {
    this.store.setState({ notice: null });
  }

  // --------------------------------------------------------- understanding

  private async take(transcript: string, heard: Heard): Promise<Outcome> {
    const isTyped = heard.source === "typed";
    const said = this.joined(transcript, isTyped);
    const { meaning } = said;
    // The recogniser's doubts count, though it is often unsure of what it got right.
    const confidence = meaning.confidence * (heard.confidence == null ? 1 : 0.75 + 0.25 * Math.min(1, Math.max(0, heard.confidence)));
    if (meaning.intent !== "unfinished") this.held = null;
    if (meaning.intent !== "noise" && meaning.intent !== "conversation") this.dismissNotice();

    switch (meaning.intent) {
      case "noise": return "handled";
      case "conversation":
        if (isTyped) return "not-understood";
        // While listening continuously, talk that isn't about the mathematics passes without comment.
        if (heard.source === "push") this.tell("info", "That didn’t sound like mathematics, so nothing was added.", transcript, true);
        return "handled";
      case "unfinished":
        this.held = { transcript: said.text, at: this.now, id: null, latex: null };
        this.tell("info", "That stops part way. Carry on, or edit it.", said.text);
        return "handled";
      case "unclear":
        if (meaning.isInstruction) {
          const steps = inSteps(said.text);
          if (steps.length > 1 && steps.every((step) => isSimpleInstruction(interpret(step, { isTyped })))) {
            for (const step of steps) await this.take(step, heard);
            return "handled";
          }
        }
        if (isTyped && meaning.isInstruction) return "not-understood";
        this.tell("problem", meaning.word ? `“${meaning.word}” wasn’t understood.` : "That wasn’t understood.", transcript, meaning.isInstruction);
        return "handled";
      case "control": await this.control(meaning); return "handled";
      default: {
        if (meaning.intent === "instruction" && meaning.action.do === "same-variable") {
          this.variable = this.lastVariable ?? "x";
          this.tell("info", `Working in $${this.variable}$.`);
          return "handled";
        }
        const context = await this.context();
        const plan = await this.plan(meaning, context);
        this.remember(meaning);
        await this.settle(plan, said, confidence, heard.source, context.scene);
        return "handled";
      }
    }
  }

  /** What was said may carry on from the last thing: "x squared plus", then "three x". */
  private joined(transcript: string, isTyped: boolean): { text: string; meaning: Interpretation; replaces: Said | null } {
    const read = (text: string) => interpret(text, { preferences: this.preferences as Preferences, isTyped });
    const alone = { text: transcript, meaning: /\\[a-zA-Z]/.test(transcript) ? latexMeaning(transcript) : read(transcript), replaces: null };
    if (isTyped) return alone;
    const isRecent = (said: Said | null): said is Said => said !== null && this.now - said.at < CONTINUES_MS;
    const join = (said: Said) => {
      const text = `${said.transcript.replace(/[\s.,;]+$/, "")} ${transcript}`;
      return { text, meaning: read(text) };
    };
    if (isRecent(this.held)) {
      const whole = join(this.held);
      if (whole.meaning.intent === "expression" || (whole.meaning.intent === "unfinished" && alone.meaning.intent !== "expression")) return { ...whole, replaces: null };
      return alone;
    }
    if (isRecent(this.lastSaid) && this.isUntouched(this.lastSaid) && continues(transcript) && ["expression", "unfinished", "unclear"].includes(alone.meaning.intent)) {
      const whole = join(this.lastSaid);
      if (whole.meaning.intent === "expression") return { ...whole, replaces: this.lastSaid };
    }
    return alone;
  }

  private isUntouched({ id, latex }: Said): boolean {
    if (id === null) return false;
    if (this.state.proposals.some((p) => p.id === id)) return true;
    const block = this.options.api.getBlock(id);
    return block?.type === "equation" && block.content.latex === latex;
  }

  private async plan(meaning: Interpretation, context: PlanContext): Promise<Plan> {
    switch (meaning.intent) {
      case "expression": return planExpression(meaning.readings, context);
      case "correction": return planCorrection(meaning.edits, meaning.whole, context);
      case "instruction": case "reference": return planAction(meaning.action, context);
      case "explanation":
        return { summary: "Add this text", options: [{ latex: null, label: null, note: null, weight: 1, choices: [], step: { kind: "text", markdown: meaning.markdown } }] };
      default: throw new PlanIssue("That wasn’t understood.");
    }
  }

  private remember(meaning: Interpretation): void {
    if (meaning.intent === "instruction" && "variable" in meaning.action && meaning.action.variable) this.lastVariable = meaning.action.variable;
    if (meaning.intent === "expression") this.lastVariable = /(?<!\\[a-zA-Z]*)[xyztuvw]/.exec(meaning.readings[0]!.latex)?.[0] ?? this.lastVariable;
  }

  private async blocks(): Promise<Block[]> {
    const page = this.place && (await this.options.api.getPage(this.place.pageId));
    if (!page) throw new PlanIssue("The page isn’t open.");
    return page.blocks;
  }

  private async context(): Promise<PlanContext> {
    const blocks = await this.blocks();
    const pending = this.state.proposals.filter((p) => p.pageId === this.place!.pageId).flatMap((p): PendingEntry[] => {
      const option = p.options[p.chosen ?? 0];
      if (p.chosen === null || option?.step.kind !== "equation") return NEVER;
      const { latex, origin, from } = option.step;
      return [{ id: p.id, latex, operand: origin?.operand ?? latex, name: p.name, origin: origin ? { ...origin, fingerprint: "" } : null, from, after: p.after }];
    });
    const selected = this.options.selection.get();
    const block = blocks.find((b) => b.id === selected);
    return {
      selected: block ? { id: block.id, preview: previewOf(block).slice(0, 80) || blockLabel(block) } : null,
      math: this.options.math, angleUnit: this.options.settings().angleUnit, variable: this.variable,
      scene: sceneOf(blocks, pending, block?.id ?? null, this.lastMade, selected !== this.selectedThen),
    };
  }

  // ------------------------------------------------------------- deciding

  /** Puts it on the page if it is certain and that is what the person has chosen. Otherwise it waits. */
  private async settle(plan: Plan, said: { text: string; replaces: Said | null }, confidence: number, source: Source, scene: Scene): Promise<void> {
    const [best] = plan.options;
    const clear = isClear(plan.options);
    const removes = best!.step.kind === "remove";
    const isSure = clear && confidence >= CONFIDENCE.act && !removes;
    const { step } = best!;

    // Picking something out changes nothing, and a proposal isn't on the page yet.
    if (isSure && step.kind === "select") {
      if (!scene.entries.find((e) => e.id === step.id)?.isPending) this.options.selection.set(step.id);
      return;
    }
    // Saying the answer after MathLab has worked it out doesn't write it twice.
    const current = scene.current === null ? undefined : scene.entries[scene.current];
    if (isSure && scene.isFresh && step.kind === "equation" && step.origin === null && current?.origin?.author === "engine" && current.latex === step.latex) {
      this.tell("info", "That’s already there.");
      return;
    }
    const target = "id" in step ? this.state.proposals.find((p) => p.id === step.id) : undefined;
    if (target) {
      this.amend(target, plan, clear);
      return;
    }

    const replaced = said.replaces && this.state.proposals.find((p) => p.id === said.replaces!.id);
    const wasPlaced = said.replaces !== null && !replaced ? said.replaces : null;
    const options = wasPlaced
      ? plan.options.map((o): Option => ({ ...o, step: { kind: "change", id: wasPlaced.id!, latex: o.latex! } }))
      : plan.options;
    const proposal: Proposal = {
      id: replaced?.id ?? createId("cmd"), pageId: this.place!.pageId, transcript: said.text, summary: wasPlaced ? "Carry on from this" : plan.summary, options,
      chosen: clear ? 0 : null,
      reason: removes ? "remove" : !clear ? "choose" : confidence < CONFIDENCE.act ? "check" : "setting",
      after: null, name: null, confidence,
    };
    const blockIds = (await this.blocks()).map((b) => b.id);
    const selected = this.options.selection.get();
    proposal.after = replaced ? replaced.after : selected !== null && blockIds.includes(selected) ? selected : (blockIds.at(-1) ?? null);

    const isExpression = step.kind === "equation" && step.origin === null;
    const isAllowed = source === "typed" || this.options.settings().autoInsert;
    if (isSure && isAllowed && !replaced) {
      const id = await this.apply(proposal, options[0]!);
      this.lastSaid = isExpression ? { transcript: said.text, at: this.now, id, latex: best!.latex } : null;
      return;
    }
    this.store.setState((s) => ({ proposals: replaced ? s.proposals.map((p) => (p.id === replaced.id ? proposal : p)) : [...s.proposals, proposal] }));
    this.lastSaid = isExpression ? { transcript: said.text, at: this.now, id: proposal.id, latex: null } : null;
    this.selectedThen = selected;
  }

  /** Corrections and names for something still waiting change it where it is. */
  private amend(target: Proposal, plan: Plan, clear: boolean): void {
    const [best] = plan.options;
    if (best!.step.kind === "remove") return this.reject(target.id);
    if (best!.step.kind === "name") {
      const { name } = best!.step;
      return this.patch(target.id, { name });
    }
    const options = plan.options.flatMap((o): Option[] => (o.step.kind === "change" ? [{ ...o, step: { kind: "equation", latex: o.step.latex, origin: null, from: [] } }] : NEVER));
    this.patch(target.id, { options, chosen: clear ? 0 : null, reason: clear ? target.reason : "choose", summary: plan.summary });
  }
  private patch(id: string, change: Partial<Proposal>): void {
    this.store.setState((s) => ({ proposals: s.proposals.map((p) => (p.id === id ? { ...p, ...change } : p)) }));
  }

  /** Says which option was meant. It is remembered, and tried first the next time. */
  choose(id: string, index: number): void {
    const proposal = this.state.proposals.find((p) => p.id === id);
    const option = proposal?.options[index];
    if (!proposal || !option) return;
    for (const { kind, pick } of option.choices) {
      const others = proposal.options.flatMap((o) => o.choices.filter((c) => c.kind === kind).map((c) => c.pick));
      if (others.every((p) => p === pick)) continue;
      const before = this.preferences.get(kind);
      this.preferences.set(kind, { pick, times: before?.pick === pick ? before.times + 1 : 1 });
    }
    this.patch(id, { chosen: index, reason: proposal.reason === "choose" ? "setting" : proposal.reason });
  }

  /** Puts a proposal on the page, as it is or as the person has corrected it. */
  accept(id: string, edited?: string): Promise<boolean> {
    return this.inTurn(async () => {
      const proposal = this.state.proposals.find((p) => p.id === id);
      const option = proposal?.options[proposal.chosen ?? -1];
      if (!proposal || !option) return false;
      try {
        await this.apply(proposal, edited === undefined || edited === option.latex ? option : await this.asEdited(option, edited));
        return true;
      } catch (error) {
        if (!(error instanceof PlanIssue || error instanceof CommandIssue)) console.error("A proposal could not be added", error);
        this.tell("problem", error instanceof PlanIssue || error instanceof CommandIssue ? error.message : "This couldn’t be added. Try again.");
        return false;
      }
    });
  }

  /** `edited` is LaTeX, or for text the light Markdown it was offered in. */
  private async asEdited(option: Option, edited: string): Promise<Option> {
    const { step } = option;
    if (step.kind === "text") {
      if (!edited.trim()) throw new PlanIssue("There is nothing to add.");
      return { ...option, step: { ...step, markdown: edited } };
    }
    const latex = edited;
    const parsed = await this.options.math("read", { latex });
    if (parsed.status === "empty") throw new PlanIssue("There is nothing to add.");
    if (parsed.status === "issue" && parsed.issue.code !== "unsupported") throw new PlanIssue(parsed.issue.message);
    if (step.kind === "change") return { ...option, latex, step: { ...step, latex } };
    if (step.kind === "graph" || step.kind === "area") return { ...option, latex, step: { ...step, expression: latex } };
    return { ...option, latex, step: { kind: "equation", latex, origin: null, from: step.kind === "equation" ? step.from : [] } };
  }

  async acceptAll(): Promise<void> {
    for (const { id, chosen, reason, pageId } of this.state.proposals) if (chosen !== null && reason !== "remove" && pageId === this.place?.pageId) await this.accept(id);
  }

  reject(id: string): void {
    this.store.setState((s) => ({ proposals: s.proposals.filter((p) => p.id !== id) }));
    if (this.lastSaid?.id === id) this.lastSaid = null;
  }

  // --------------------------------------------------------------- doing

  private async apply(proposal: Proposal, option: Option): Promise<string | null> {
    const { step } = option;
    if (step.kind === "select") {
      this.options.selection.set(step.id);
      this.reject(proposal.id);
      return step.id;
    }
    const { notebookId } = this.place!;
    const { api, math, player } = this.options;
    let executor: Executor;
    const change: Change = {
      label: labelOf(step), selected: this.options.selection.get(),
      run: async () => {
        executor = new Executor({
          api, math, notebookId, pageId: proposal.pageId, results: new ResultStore(), player: player ?? { play: () => false, pause: () => false },
          prompts: { ask: async () => "", confirm: async () => true },
        });
        return this.make(executor, step, proposal);
      },
      undo: () => executor.actions.undo().kept,
    };
    const id = await change.run();
    this.done.push(change);
    this.undone = [];
    this.placed(proposal.id, id);
    this.store.setState({ undoable: change.label, redoable: false });
    if (!(await api.save())) this.tell("problem", "The page has changed, but the browser couldn’t save it yet. MathLab will keep trying.");
    return id;
  }

  private select(blockId: string | null): void {
    // What is made here doesn't count as the person moving somewhere else.
    if (this.selectedThen === this.options.selection.get()) this.selectedThen = blockId;
    this.options.selection.set(blockId);
  }

  /** Other proposals may follow from this one, or go below it. */
  private placed(proposalId: string, blockId: string | null): void {
    const { proposals } = this.state;
    const index = proposals.findIndex((p) => p.id === proposalId);
    this.store.setState({
      proposals: proposals.flatMap((p, i): Proposal[] => {
        if (p.id === proposalId) return NEVER;
        if (blockId === null) return [p];
        const options = p.options.map((o) => ({ ...o, step: renamed(o.step, proposalId, blockId) }));
        return [{ ...p, options, after: index >= 0 && i > index && p.after === proposals[index]!.after ? blockId : p.after }];
      }),
    });
    if (this.lastSaid?.id === proposalId) this.lastSaid = { ...this.lastSaid, id: blockId, latex: latexOf(blockId === null ? null : this.options.api.getBlock(blockId)) };
    if (blockId !== null) {
      this.lastMade = blockId;
      this.select(blockId);
    }
  }

  private async make(executor: Executor, step: Step, proposal: Proposal): Promise<string | null> {
    const { api } = this.options;
    const { actions } = executor;
    const onPage = (ids: string[]) => ids.filter((id) => api.getBlock(id) !== null);
    const need = (id: string) => api.getBlock(id) ?? fail("That is no longer on the page.");
    const page = await api.getPage(proposal.pageId);
    const ids = page?.page.blockIds ?? [];
    const after = proposal.after !== null && ids.includes(proposal.after) ? proposal.after : (ids.at(-1) ?? null);
    const afterBlock = after === null ? null : api.getBlock(after);
    /** An empty line that was waiting for something gives way to it. */
    const filling = async (id: string) => {
      if (afterBlock && (afterBlock.type === "equation" || afterBlock.type === "text") && isEmpty(afterBlock)) actions.delete(afterBlock.id);
      if (proposal.after === null && ids.length > 0) await actions.move(id, null);
      if (proposal.name) actions.name(need(id), proposal.name);
      return id;
    };
    switch (step.kind) {
      case "equation":
        return filling(await actions.add({
          type: "equation", content: { latex: step.latex }, origin: step.origin, links: onPage(step.from).map((blockId) => ({ relation: "derived-from", blockId })),
        }, after, NEVER));
      case "text":
        return filling(await actions.add({ type: "text", content: { doc: markdownToRichText(step.markdown) }, links: [], origin: null }, after, NEVER));
      case "graph": case "area": {
        const [source] = onPage(step.from);
        const expression = source ?? step.expression;
        const outcome = step.kind === "graph"
          ? await executor.run("add_graph", { expressions: [expression], x_range: null, after_block_id: after })
          : await executor.run("create_integral", { function: expression, from: step.lower, to: step.upper, ...(after ? { after_block_id: after } : {}) });
        if (outcome.isError) fail(outcome.content);
        return filling(actions.createdBlockIds[0]!);
      }
      case "change": {
        const block = need(step.id);
        if (block.type !== "equation" && block.type !== "calculation") return fail("Only an equation can be changed like this.");
        if (block.type === "equation") actions.update(block, { latex: step.latex });
        else actions.update(block, { latex: step.latex });
        return block.id;
      }
      case "name": {
        // A name belongs to one equation at a time.
        for (const block of page?.blocks ?? []) if (block.id !== step.id && block.metadata.name === step.name) actions.name(block, null);
        actions.name(need(step.id), step.name);
        return step.id;
      }
      case "remove": actions.delete(need(step.id).id); return null;
      case "select": return step.id;
    }
  }

  /** Takes back the last thing put on the page from here. */
  undo(): void {
    const change = this.done.pop();
    if (!change) return this.tell("info", "There’s nothing to undo.");
    const kept = change.undo();
    if (kept === 0) this.undone.push(change);
    this.lastSaid = null;
    if (kept === 0) this.select(change.selected);
    this.store.setState({ undoable: this.done.at(-1)?.label ?? null, redoable: kept === 0 });
    this.tell("info", kept === 0 ? "Undone." : "That has been edited since, so it was left as it is.");
  }

  redo(): Promise<void> {
    return this.inTurn(async () => {
      const change = this.undone.pop();
      if (!change) return this.tell("info", "There’s nothing to put back.");
      const id = await change.run();
      this.done.push(change);
      if (id !== null) {
        this.lastMade = id;
        this.select(id);
      }
      this.dismissNotice();
      this.store.setState({ undoable: change.label, redoable: this.undone.length > 0 });
    });
  }

  private async control(meaning: Extract<Interpretation, { intent: "control" }>): Promise<void> {
    const here = this.state.proposals.filter((p) => p.pageId === this.place?.pageId);
    const last = here.at(-1);
    switch (meaning.control) {
      case "stop": this.options.onStop?.(); return;
      case "redo": void this.redo(); return;
      // Something still waiting is taken back before anything on the page.
      case "undo": return last ? this.reject(last.id) : this.undo();
      case "reject": return last ? this.reject(last.id) : undefined;
      case "accept-all": void this.acceptAll(); return;
      case "accept":
        if (last?.chosen === null) this.tell("info", "Choose which one you meant first.");
        else if (last) void this.accept(last.id);
        return;
      case "choose": {
        const waiting = here.findLast((p) => p.chosen === null) ?? last;
        if (waiting?.options[meaning.n - 1]) this.choose(waiting.id, meaning.n - 1);
      }
    }
  }
}

/** "Factorise this and then solve it" is two instructions. */
const inSteps = (text: string): string[] => text.split(/,? (?:and then|and|then) (?=(?:factori[sz]e|expand|simplify|solve|differentiate|integrate|graph|plot|substitute|evaluate|square|call)\b)/i);
const isSimpleInstruction = (meaning: Interpretation): boolean =>
  meaning.intent === "instruction" && (meaning.action.do === "solve" || !("target" in meaning.action) || meaning.action.target.ref !== "all");

const fail = (message: string): never => {
  throw new PlanIssue(message);
};
const isEmpty = (block: Exclude<Block, { type: "unreadable" }>) => (blockDefinitions[block.type].isEmpty as (content: unknown) => boolean)(block.content);
const latexOf = (block: Block | null) => (block?.type === "equation" ? block.content.latex : null);

const labelOf = (step: Step): string =>
  ({ equation: "Added", text: "Added", graph: "Graph added", area: "Area added", change: "Changed", remove: "Removed", name: "Named", select: "" })[step.kind];

const renamed = (step: Step, from: string, to: string): Step => {
  const swap = (id: string) => (id === from ? to : id);
  if ("id" in step) return { ...step, id: swap(step.id) };
  return "from" in step ? { ...step, from: step.from.map(swap) } : step;
};

/** Pasted or typed LaTeX means what it says. */
function latexMeaning(text: string): Interpretation {
  const latex = text.replace(/^\s*(\${1,2}|\\\[|\\\()([\s\S]*?)(\${1,2}|\\\]|\\\))\s*$/, "$2").trim();
  return { intent: "expression", confidence: 0.95, readings: [{ json: "", latex, weight: 1, choices: [] }] };
}
