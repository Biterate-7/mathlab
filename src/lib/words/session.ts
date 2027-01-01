import { createStore, type StoreApi } from "zustand/vanilla";
import { createId } from "@/lib/id";
import { blockLabel, getBlockPlainText, isBlockEmpty } from "@/lib/notebook/block-definitions";
import { createVisualisation } from "@/lib/notebook/figure-definitions";
import { markdownToRichText } from "@/lib/notebook/markdown";
import type { AngleUnit, Block, BlockLink } from "@/lib/notebook/model";
import type { Editors } from "@/lib/diagram/editors";
import type { WorkspaceApi } from "@/lib/notebook/workspace-api";
import type { Measure } from "@/lib/diagram/measure";
import type { Step as DiagramStep } from "@/lib/store/undo";
import type { Calculate } from "@/lib/visualisation/worked";
import { NotebookActions, type PutBack, previewOf } from "./actions";
import { aboutIn, completionsFor, type Completion } from "./complete";
import { diagramHeadline } from "./describe-diagrams";
import { isDrawing, isNew, plainness, readDiagram, type DiagramAsk } from "./diagram-words";
import { expressionsOf, sceneOf, type PendingEntry, type Scene } from "./context";
import { drawnOn, graphOf, redrawn, regraphed, sliding, suited } from "./drawings";
import { alike, edited as changed, settled, showing } from "./figure-edits";
import type { AmbiguityKind, Preferences } from "./grammar";
import { CONFIDENCE, interpret, type Interpretation } from "./interpret";
import { planAction, planCorrection, planExpression } from "./plan";
import { count } from "./phrases";
import { sketchOf } from "./plan-figures";
import { draftOf, fail, isClear, MADE, NothingToDo, PlanIssue, Unsure, type Drawn, type Option, type Plan, type PlanContext, type Step } from "./planning";
import { previewFor, type Preview } from "./preview";
import { examplesFor, respelled, suggestionsFor, type Surroundings } from "./suggest";
import type { Operation } from "./understanding/operation";
import { understand } from "./understanding/understand";

/**
 * Takes what was written in words and turns it into entries in the notebook. What
 * isn't certain waits on the page as a proposal until the person accepts,
 * changes or rejects it. Nothing reaches the notebook itself by guesswork.
 */
export interface Proposal {
  id: string;
  pageId: string;
  /** The words it came from. */
  text: string;
  summary: string;
  options: Option[];
  /** Which option will be added. Null until the person has picked the one they meant. */
  chosen: number | null;
  /** Why it is waiting: several meanings, an unsure reading, something to be removed, or only to be accepted. */
  reason: "choose" | "check" | "remove" | "ready";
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
  text: string | null;
  /** Things to write instead, likeliest first. */
  suggestions: string[];
}

/** One of the things asked for, in a few words, and how it is going. */
export interface ProgressStep {
  label: string;
  status: "todo" | "doing" | "done" | "asking" | "failed" | "skipped";
}

export interface WordsState {
  proposals: Proposal[];
  /** What was understood from the last request, and how far it has got. Empty when it asked for nothing. */
  progress: ProgressStep[];
  notice: Notice | null;
  working: number;
  /** What was last put on the page, while it can still be taken back. */
  undoable: string | null;
  redoable: boolean;
}

export interface WordsOptions {
  api: WorkspaceApi;
  math: Calculate;
  settings(): { angleUnit: AngleUnit };
  /** The block the person is working on. */
  selection: { get(): string | null; set(blockId: string | null): void; /** The line that is chosen on a graph. */ line?(blockId: string): string | null };
  /** Starts and stops the figures on the page. */
  player?: { play(blockId: string): boolean; pause(blockId: string): boolean };
  /** The diagrams on the page, which are fetched only when there is something to draw. */
  desk?: () => Promise<Editors>;
}

/** Instructions about a diagram, and which. A null id is for one that isn't there yet. */
interface Drawing {
  asks: DiagramAsk[];
  id: string | null;
}

interface Change {
  label: string;
  /** What was being worked on before it. */
  selected: string | null;
  /** The block it made or changed. */
  id: string | null;
  actions: NotebookActions;
}

/** Several things asked for at once, part way through. */
interface Run {
  /** The whole of what was written. */
  text: string;
  operations: Operation[];
  /** The next to be done. */
  at: number;
  /** Those that came to nothing, by id. What waits for them can't be done either. */
  failed: Set<string>;
  issues: { words: string; message: string; instead: string[] }[];
  notes: string[];
  steps: ProgressStep[];
}

const NEVER: never[] = [];
/** For a picture, which is drawn from the page rather than worked out as an answer. */
/** How large a diagram is on the page, for one that hasn't been put there yet. */
const NEW_SIZE = { width: 720, height: 460 };
const DRAWN = { author: "engine", operation: null, check: null, operand: null } as const;

export class WordsSession {
  readonly store: StoreApi<WordsState> = createStore(() => ({ proposals: [], progress: [], notice: null, working: 0, undoable: null, redoable: false }));
  private readonly preferences = new Map<AmbiguityKind, { pick: number; times: number }>();
  private queue: Promise<unknown> = Promise.resolve();
  private done: Change[] = [];
  private undone: Change[] = [];
  private readonly putBack: PutBack = new Map();
  /** What is left of a request, by the proposal it is waiting for. */
  private readonly held = new Map<string, Run>();
  /** What lines said before they were first changed, by the block. */
  private readonly originals = new Map<string, string>();
  private lastMade: string | null = null;
  private variable: string | null = null;
  private lastVariable: string | null = null;
  /** What was selected when the latest proposal was made. */
  private selectedThen: string | null = null;
  private place: { notebookId: string; pageId: string } | null = null;
  private notices = 0;
  /** The changes to diagrams that were made from here, rather than by hand. */
  private readonly drawnSteps = new WeakSet<DiagramStep>();
  /** What is worth knowing about what has just been drawn. */
  private said: string[] = [];

  constructor(private readonly options: WordsOptions) {}

  private get state(): WordsState {
    return this.store.getState();
  }

  /** Says which page is open. Proposals belong to their page and wait there. */
  open(notebookId: string, pageId: string): void {
    if (this.place?.pageId === pageId) return;
    this.place = { notebookId, pageId };
    this.lastMade = this.variable = this.lastVariable = null;
    [this.done, this.undone] = [[], []];
    this.originals.clear();
    this.store.setState({ notice: null, progress: [], undoable: null, redoable: false });
  }

  /** Things are taken one at a time, in the order they were written. */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    this.store.setState((s) => ({ working: s.working + 1 }));
    const result = this.queue.then(work);
    this.queue = result.catch(() => {}).finally(() => this.store.setState((s) => ({ working: s.working - 1 })));
    return result;
  }

  submit(entry: string): Promise<void> {
    return this.inTurn(async () => {
      const text = entry.trim();
      if (!text || !this.place) return;
      try {
        await this.take(text);
      } catch (error) {
        if (!(error instanceof PlanIssue)) console.error("An entry could not be used", error);
        // The notice says what went wrong. Something that was already so hasn't failed.
        if (error instanceof NothingToDo) this.report([]);
        else this.store.setState((s) => ({ progress: s.progress.map((step) => (step.status === "doing" ? { ...step, status: "failed" } : step)) }));
        this.tell("problem", error instanceof PlanIssue ? error.message : "Something went wrong. Your page is unchanged.", text, error instanceof PlanIssue ? error.instead : []);
      }
    });
  }

  tell(kind: Notice["kind"], message: string, text: string | null = null, suggestions: string[] = []): void {
    this.notices += 1;
    this.store.setState({ notice: { id: this.notices, kind, message, text, suggestions } });
  }
  dismissNotice(): void {
    this.store.setState({ notice: null });
  }
  private report(steps: ProgressStep[]): void {
    this.store.setState({ progress: steps.map((step) => ({ ...step })) });
  }

  /** How words would be taken if they were sent now, and ways to finish them. Nothing is changed by asking. */
  async consider(text: string): Promise<{ preview: Preview | null; completions: Completion[] }> {
    if (!this.place) return { preview: null, completions: [] };
    try {
      const { scene, blocks } = await this.context();
      const selected = blocks.find((block) => block.id === this.options.selection.get());
      const chosen = selected?.type === "diagram" ? ((await this.options.desk?.())?.chosenOn(selected.id) ?? null) : null;
      const completions = completionsFor(text, aboutIn(scene, blocks, selected?.id ?? null), chosen);
      const options = { preferences: this.preferences as Preferences };
      const drawing = text.trim() === "" ? null : await this.drawingIn(text, isSure(understand(text, options)), false).catch(() => null);
      return { preview: drawing ? { steps: drawing.asks.map((ask) => ({ label: diagramHeadline(ask), latex: null })), choices: [], missed: [] } : previewFor(text, scene, options), completions };
    } catch (error) {
      if (!(error instanceof PlanIssue)) console.error("What was typed could not be read", error);
      return { preview: null, completions: [] };
    }
  }

  // --------------------------------------------------------- understanding

  private async surroundings(): Promise<Surroundings> {
    const { scene, blocks } = await this.context();
    return { expressions: scene.entries.length, hasFigure: blocks.some((b) => b.type === "visualisation"), hasDiagram: blocks.some((b) => b.type === "diagram") };
  }

  /** Says so, and offers what may have been meant. */
  private async notUnderstood(text: string, message = "MathLab didn’t understand that."): Promise<void> {
    const suggestions = suggestionsFor(text, await this.surroundings(), { preferences: this.preferences as Preferences });
    this.tell("problem", suggestions.length > 0 ? `${message} Did you mean ${suggestions.length > 1 ? "one of these" : "this"}?` : `${message} Write mathematics, or an instruction such as “factorise this”.`, text, suggestions);
  }

  private async take(text: string): Promise<void> {
    this.report([]);
    // A number on its own picks one of the ways being offered.
    const pick = /^(\d|one|two|three|four)[.)]?$/i.exec(text);
    const asked = pick && this.state.proposals.findLast((p) => p.pageId === this.place?.pageId && p.chosen === null);
    const n = pick ? (count(pick[1]!.toLowerCase()) ?? Number(pick[1])) : 0;
    if (asked?.options[n - 1]) return this.pickOut(asked, n - 1);
    // LaTeX means what it says.
    if (/\\[a-zA-Z]/.test(text)) return this.takeOne(latexMeaning(text), text);
    const options = { preferences: this.preferences as Preferences };
    const understood = understand(text, options);
    const drawing = await this.drawingIn(text, isSure(understood));
    if (drawing) return this.takeDrawing(drawing, text);
    if (!isSure(understood)) {
      // A guess at the spelling is always checked.
      const spelled = respelled(text);
      const drawn = spelled === null ? null : await this.drawingIn(spelled, false);
      if (drawn) return this.takeDrawing(drawn, text, CONFIDENCE.ask);
    }
    const { operations, missed, problem } = understood;
    if (operations.length > 1 || missed.length > 0) {
      this.dismissNotice();
      if (problem) throw new PlanIssue(problem);
      const issues = missed.map((words) => ({ words, message: "wasn’t understood.", instead: [] }));
      return this.carryOut({ text, operations, at: 0, failed: new Set(), issues, notes: [], steps: operations.map(({ record }) => ({ label: record.words, status: "todo" })) });
    }
    let { meaning } = operations[0]!;
    if (["conversation", "explanation", "unclear"].includes(meaning.intent)) {
      const spelled = respelled(text);
      const again = spelled === null ? null : interpret(spelled, options);
      // A guess at the spelling is always checked.
      if (again?.intent === "instruction" && again.confidence >= CONFIDENCE.act) meaning = { ...again, confidence: CONFIDENCE.ask };
    }
    if (problem && (meaning.intent === "instruction" || meaning.intent === "reference")) throw new PlanIssue(problem);
    await this.takeOne(meaning, text);
  }

  private async takeOne(meaning: Interpretation, text: string): Promise<void> {
    if (meaning.intent !== "noise") this.dismissNotice();
    switch (meaning.intent) {
      case "noise": return;
      case "conversation": return this.notUnderstood(text);
      case "unfinished": return this.tell("info", "That stops part way. Edit it to finish it.", text);
      case "unclear": return this.notUnderstood(text, meaning.isInstruction ? undefined : meaning.word ? `“${meaning.word}” wasn’t understood.` : "That wasn’t understood.");
      case "control": return this.control(meaning);
      default: {
        const step: ProgressStep = { label: "", status: "doing" };
        const outcome = await this.perform(meaning, text, step, () => this.report([step]));
        if (outcome.note !== null) this.tell("info", outcome.note);
        // Writing something down speaks for itself.
        if (meaning.intent === "expression" || meaning.intent === "explanation" || !step.label) return this.report([]);
        step.status = outcome.waiting ? "asking" : "done";
        this.report([step]);
      }
    }
  }

  /** Works one thing out against the page as it is now, and does it or asks about it. */
  private async perform(meaning: Interpretation, text: string, step: ProgressStep, onLabel: () => void): Promise<{ waiting: Proposal | null; note: string | null }> {
    if (meaning.intent === "instruction" && meaning.action.do === "same-variable") {
      this.variable = this.lastVariable ?? "x";
      return { waiting: null, note: `Working in $${this.variable}$.` };
    }
    const context = await this.context();
    const plan = await this.plan(meaning, context);
    step.label = plan.summary;
    onLabel();
    this.remember(meaning);
    return this.settle(plan, text, meaning.confidence, context.scene);
  }

  /**
   * Does several things in order. Each is worked out only when its turn comes,
   * so that it can use what the ones before it made. One that can't be done
   * doesn't undo the rest, and only what was waiting for it is left out.
   */
  private async carryOut(run: Run): Promise<void> {
    const { operations, steps, failed } = run;
    const show = () => this.report(steps);
    for (; run.at < operations.length; run.at += 1) {
      const { record, meaning } = operations[run.at]!;
      const step = steps[run.at]!;
      if (record.dependsOn.some((id) => failed.has(id))) {
        failed.add(record.id);
        step.status = "skipped";
        continue;
      }
      step.status = "doing";
      show();
      try {
        const { waiting, note } = await this.perform(meaning, record.words, step, show);
        if (note !== null) run.notes.push(note);
        if (waiting) {
          step.status = "asking";
          this.held.set(waiting.id, run);
          return show();
        }
        step.status = "done";
      } catch (error) {
        if (error instanceof NothingToDo) {
          run.notes.push(error.message);
          step.status = "done";
          continue;
        }
        if (!(error instanceof PlanIssue)) console.error("Part of an entry could not be used", error);
        failed.add(record.id);
        step.status = "failed";
        run.issues.push({ words: record.words, message: error instanceof PlanIssue ? error.message : "Something went wrong with this part.", instead: error instanceof PlanIssue ? error.instead : [] });
      }
    }
    show();
    this.finish(run);
  }

  /** Says what couldn't be done, if anything, and what is worth knowing about the rest. */
  private finish({ text, operations, failed, issues, notes, steps }: Run): void {
    if (issues.length === 0) return notes.length > 0 ? this.tell("info", [...new Set(notes)].join(" ")) : undefined;
    const done = operations.length - failed.size;
    const instead = [...new Set(issues.flatMap((i) => i.instead))].slice(0, 3);
    if (done === 0) return this.tell("problem", issues[0]!.message.startsWith("wasn’t") ? `“${issues[0]!.words}” ${issues[0]!.message}` : issues[0]!.message, text, instead);
    const said = issues.map(({ words, message }) => (message.startsWith("wasn’t") ? `“${words}” ${message}` : `“${words}” couldn’t be done. ${message}`));
    const skipped = steps.filter((s) => s.status === "skipped").length;
    if (skipped > 0) said.push(`${skipped === 1 ? "One step was" : `${skipped} steps were`} left out because of that.`);
    // Only what wasn't done is worth trying again.
    this.tell("problem", said.join(" "), issues.map((i) => i.words).join(", then "), instead);
  }

  // ------------------------------------------------------------ diagrams

  /**
   * Which diagram some words are about, if they are about one. What is chosen on
   * the page decides it, or the shapes and letters that are named. Only what the
   * person has written is read: a diagram is never made from anything else.
   */
  private async drawingIn(text: string, isUnderstood: boolean, isTried = true): Promise<Drawing | null> {
    if (!this.options.desk) return null;
    const asks = readDiagram(text);
    const [first] = asks ?? [];
    if (!asks || !first) return null;
    const blocks = await this.blocks();
    const selected = blocks.find((block) => block.id === this.options.selection.get());
    if (selected?.type === "diagram") {
      // With nothing chosen on the diagram, "delete this" is about the whole of it.
      const isWhole = first.do === "delete" && first.target !== "everything" && first.target.ref === "the" && first.target.isIt && first.target.kind === null;
      const opened = isWhole ? (await this.options.desk()).open(selected.id) : null;
      return opened && opened.selection.length === 0 && opened.recent.length === 0 ? null : { asks, id: selected.id };
    }
    const diagrams = blocks.filter((block) => block.type === "diagram");
    // A calculation that uses the sizes on a diagram is about that diagram.
    const read = selected?.links.find((link) => link.relation === "measures")?.blockId;
    if (diagrams.some((block) => block.id === read) && asks.every((ask) => ask.do === "calculate" || plainness(ask) > 0)) return { asks, id: read! };
    if (isDrawing(first)) return { asks, id: null };
    const evidence = Math.max(...asks.map(plainness));
    if (diagrams.length === 0) {
      if (isUnderstood || evidence === 0) return null;
      return isNew(first) ? { asks, id: null } : fail("There is no diagram on this page to do that to. Draw something first.", ["Draw a right-angled triangle", "Draw a circle with radius 3"]);
    }
    if (isUnderstood && (evidence === 0 || (evidence === 1 && (await this.context()).scene.entries.length > 0))) return null;
    if (diagrams.length === 1 && !isUnderstood) return { asks, id: diagrams[0]!.id };
    if (!isTried) return isUnderstood ? null : { asks, id: diagrams.at(-1)!.id };
    const able: string[] = [];
    let issue: unknown = null;
    for (const { id } of diagrams) {
      try {
        await this.drawnFrom({ asks, id });
        able.push(id);
      } catch (error) {
        if (error instanceof Unsure || error instanceof NothingToDo) able.push(id);
        else if (error instanceof PlanIssue) issue ??= error;
        else throw error;
      }
    }
    if (able.length === 0 && !isUnderstood) throw issue;
    if (able.length > 1) fail("There is more than one diagram that could be. Click the one you mean, and then write it again.");
    return able.length === 1 ? { asks, id: able[0]! } : null;
  }

  /** What some instructions make of a diagram. Nothing is put on the page. */
  private async drawnFrom({ asks, id }: Drawing, chosen: { selection: string[]; recent: string[] } | null = null) {
    const [desk, { carriedOut }] = await Promise.all([this.options.desk!(), import("./plan-diagrams")]);
    const opened = id === null ? null : (desk.open(id) ?? fail("That diagram is no longer on the page."));
    const { diagram, ...standing } = opened ?? { diagram: null, selection: [], recent: [], size: NEW_SIZE };
    return { desk, standing, outcome: await carriedOut(asks, diagram, { ...standing, ...chosen }, this.options.math) };
  }

  private async takeDrawing({ asks, id }: Drawing, text: string, confidence = 1): Promise<void> {
    this.dismissNotice();
    const steps = asks.map((ask): ProgressStep => ({ label: diagramHeadline(ask), status: "doing" }));
    const now = (status: ProgressStep["status"]) => this.report(steps.map((step) => ({ ...step, status })));
    now("doing");
    const { scene } = await this.context();
    let plan: Plan;
    const summary = steps.map((step) => step.label).join(", ");
    try {
      const { standing: { selection, recent } } = await this.drawnFrom({ asks, id });
      plan = { summary, options: [{ latex: null, label: summary, note: null, weight: 1, choices: [], step: { kind: "diagram", id, asks, chosen: { selection, recent } } }] };
    } catch (error) {
      if (!(error instanceof Unsure)) throw error;
      const opened = id === null ? null : (await this.options.desk!()).open(id);
      plan = { summary: error.message, options: waysOf(error, id, opened && { selection: opened.selection, recent: opened.recent }) };
    }
    const { waiting, note } = await this.settle(plan, text, confidence, scene);
    if (note !== null) this.tell("info", note);
    now(waiting ? "asking" : "done");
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
      blocks, scene: sceneOf(blocks, pending, block?.id ?? null, this.lastMade, selected !== this.selectedThen, this.originals, (block && this.options.selection.line?.(block.id)) ?? null),
    };
  }

  // ------------------------------------------------------------- deciding

  /** Puts it on the page if it is certain. Otherwise it waits, and what is waiting is returned. */
  private async settle(plan: Plan, text: string, confidence: number, scene: Scene): Promise<{ waiting: Proposal | null; note: string | null }> {
    const settled = (note: string | null = null) => ({ waiting: null, note });
    const [best] = plan.options;
    const clear = isClear(plan.options);
    const removes = best!.step.kind === "remove";
    const isSure = clear && confidence >= CONFIDENCE.act && !removes;
    const { step } = best!;

    // Picking something out changes nothing, and a proposal isn't on the page yet.
    if (isSure && step.kind === "select") {
      if (!scene.entries.find((e) => e.id === step.id)?.isPending) this.options.selection.set(step.id);
      return settled(plan.isTold ? best!.note : null);
    }
    // Writing the answer after MathLab has worked it out doesn't add it twice.
    const current = scene.line === null ? undefined : scene.entries[scene.line];
    if (isSure && scene.isFresh && step.kind === "equation" && step.origin === null && current?.origin?.author === "engine" && current.latex === step.latex) {
      return settled("That’s already there.");
    }
    if (isSure && step.kind === "play") {
      this.play(step);
      return settled();
    }
    const target = "id" in step ? this.state.proposals.find((p) => p.id === step.id) : undefined;
    if (target) {
      this.amend(target, plan, clear);
      return settled();
    }

    const blockIds = (await this.blocks()).map((b) => b.id);
    const selected = step.kind === "diagram" && step.id !== null ? step.id : this.options.selection.get();
    const proposal: Proposal = {
      id: createId("cmd"), pageId: this.place!.pageId, text, summary: plan.summary, options: plan.options,
      chosen: clear ? 0 : null,
      reason: removes ? "remove" : clear ? "check" : "choose",
      after: selected !== null && blockIds.includes(selected) ? selected : (blockIds.at(-1) ?? null), name: null, confidence,
    };
    if (isSure) {
      await this.apply(proposal, best!);
      return settled(plan.isTold ? best!.note : this.said.join(" ") || null);
    }
    this.store.setState((s) => ({ proposals: [...s.proposals, proposal] }));
    this.selectedThen = selected;
    return { waiting: proposal, note: null };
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

  /** Records which option was meant. It is remembered, and tried first the next time. */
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
    this.patch(id, { chosen: index, reason: proposal.reason === "choose" ? "ready" : proposal.reason });
  }

  /** Puts a proposal on the page, as it is or as the person has corrected it. */
  accept(id: string, edited?: string): Promise<boolean> {
    return this.inTurn(async () => {
      const proposal = this.state.proposals.find((p) => p.id === id);
      const option = proposal?.options[proposal.chosen ?? -1];
      if (!proposal || !option) return false;
      try {
        // Rejecting it, or putting it on the page, lets go of what was waiting for it.
        const run = this.held.get(id);
        this.held.delete(id);
        try {
          await this.apply(proposal, edited === undefined || edited === draftOf(option) ? option : await this.asEdited(option, edited));
        } catch (error) {
          if (run) this.held.set(id, run);
          // One answer can lead to another question: which way to turn it, and then about where.
          if (error instanceof Unsure && option.step.kind === "diagram") {
            this.patch(id, { summary: error.message, options: waysOf(error, option.step.id, option.step.chosen), chosen: null, reason: "choose" });
            return false;
          }
          throw error;
        }
        if (this.said.length > 0) this.tell("info", this.said.join(" "));
        if (run) {
          run.steps[run.at]!.status = "done";
          run.at += 1;
          await this.carryOut(run);
        } else if (this.state.progress.some((step) => step.status === "asking")) this.report(this.state.progress.map((step) => (step.status === "asking" ? { ...step, status: "done" } : step)));
        return true;
      } catch (error) {
        if (!(error instanceof PlanIssue)) console.error("A proposal could not be added", error);
        this.tell("problem", error instanceof PlanIssue ? error.message : "This couldn’t be added. Try again.");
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
    // Once changed, it no longer follows the block it came from.
    const drawn: Drawn = { latex, from: null };
    if (step.kind === "graph" || step.kind === "redraw") return { ...option, latex, step: { ...step, drawn: [drawn] } };
    if (step.kind === "figure") {
      const figure = await settled(showing(step.figure, latex), this.options.math);
      return { ...option, ...sketchOf(figure), step: { kind: "figure", figure, drawn } };
    }
    return { ...option, latex, step: { kind: "equation", latex, origin: null, from: step.kind === "equation" ? step.from : [] } };
  }

  async acceptAll(): Promise<void> {
    for (const { id, chosen, reason, pageId } of this.state.proposals) if (chosen !== null && reason !== "remove" && pageId === this.place?.pageId) await this.accept(id);
  }

  reject(id: string): void {
    // The rest of the request was to follow on from this.
    if (this.held.delete(id) || this.state.progress.some((step) => step.status === "asking")) this.report([]);
    this.store.setState((s) => ({ proposals: s.proposals.filter((p) => p.id !== id) }));
  }

  // --------------------------------------------------------------- doing

  /** Nothing is changed by this, so there is nothing to undo. */
  private play({ id, isPlaying }: Extract<Step, { kind: "play" }>): void {
    const { player } = this.options;
    if (!(isPlaying ? player?.play(id) : player?.pause(id))) this.tell("info", isPlaying ? "This figure can’t be played." : "Nothing is playing.");
  }

  private async apply(proposal: Proposal, option: Option): Promise<string | null> {
    const { step } = option;
    if (step.kind === "select" || step.kind === "play") {
      if (step.kind === "select") this.options.selection.set(step.id);
      else this.play(step);
      this.reject(proposal.id);
      return step.id;
    }
    const { api } = this.options;
    const selected = this.options.selection.get();
    this.said = [];
    const actions = new NotebookActions(api, proposal.pageId, this.putBack);
    const id = await this.make(actions, step, proposal);
    // Whatever goes with it comes after it.
    for (const more of option.also ?? []) await this.make(actions, id === null ? more : renamed(more, MADE, id), { ...proposal, after: id ?? proposal.after, name: null });
    const change: Change = { label: labelOf(step), selected, id, actions };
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
        const options = p.options.map((o) => ({ ...o, step: renamed(o.step, proposalId, blockId), ...(o.also ? { also: o.also.map((step) => renamed(step, proposalId, blockId)) } : {}) }));
        return [{ ...p, options, after: index >= 0 && i > index && p.after === proposals[index]!.after ? blockId : p.after }];
      }),
    });
    if (blockId !== null) {
      this.lastMade = blockId;
      this.select(blockId);
    }
  }

  private async make(actions: NotebookActions, step: Step, proposal: Proposal): Promise<string | null> {
    const { api, math } = this.options;
    const onPage = (ids: string[]) => ids.filter((id) => api.getBlock(id) !== null);
    const need = (id: string) => api.getBlock(id) ?? fail("That is no longer on the page.");
    const page = await api.getPage(proposal.pageId);
    const ids = page?.page.blockIds ?? [];
    const after = proposal.after !== null && ids.includes(proposal.after) ? proposal.after : (ids.at(-1) ?? null);
    const afterBlock = after === null ? null : api.getBlock(after);
    /** Finishes what was added, from the top down. An empty line that was waiting for something gives way to it. */
    const filling = async (...added: string[]) => {
      const id = added.at(-1)!;
      if (afterBlock && (afterBlock.type === "equation" || afterBlock.type === "text") && isBlockEmpty(afterBlock)) actions.delete(afterBlock.id);
      if (proposal.after === null && ids.length > 0) for (const each of added.toReversed()) await actions.moveToTop(each);
      if (proposal.name) actions.name(need(id), proposal.name);
      return id;
    };
    const linked = (relation: BlockLink["relation"], from: (string | null)[]) => onPage(from.filter((id) => id !== null)).map((blockId): BlockLink => ({ relation, blockId }));
    /** What something is drawn from may have been edited since this was proposed. */
    const latest = ({ latex, from }: Drawn): string => (from !== null && api.getBlock(from) && expressionsOf(need(from))[0]) || latex;
    const text = (markdown: string, below: string | null) => actions.add({ type: "text", content: { doc: markdownToRichText(markdown) }, links: [], origin: null }, below);
    switch (step.kind) {
      case "equation": {
        // Several questions about the same numbers only need them written out once.
        const isSaid = step.before !== undefined && (page?.blocks.slice(0, ids.indexOf(after ?? "") + 1).slice(-6).some((b) => b.type === "text" && getBlockPlainText(b).trim() === step.before!.trim()) ?? false);
        const above = step.before && !isSaid ? [await text(step.before, after)] : [];
        return filling(...above, await actions.add({ type: "equation", content: { latex: step.latex }, origin: step.origin, links: linked("derived-from", step.from) }, above[0] ?? after));
      }
      case "text": return filling(await text(step.markdown, after));
      case "table":
        return filling(await actions.add({
          type: "table", content: step.content, origin: { author: "engine", operation: "make_table", check: step.check, operand: null, given: step.given }, links: linked("derived-from", step.from),
        }, after));
      case "graph": {
        const content = await graphOf(step.drawn.map(latest), step.range, step.marks, step.sliders);
        return filling(await actions.add({ type: "graph", content, links: linked("graphs", step.drawn.map((d) => d.from)), origin: DRAWN }, after));
      }
      case "redraw": {
        const block = need(step.id);
        if (block.type !== "graph") return fail("That is no longer a graph.");
        actions.update(block, await drawnOn(block.content, step.drawn.map(latest), step.range, step.marks));
        return block.id;
      }
      case "regraph": {
        const block = need(step.id);
        if (block.type !== "graph") return fail("That is no longer a graph.");
        const changed = regraphed(block.content, step.change);
        actions.update(block, step.change.swap ? { ...changed, ...(await suited({ ...block.content, ...changed })) } : changed);
        return block.id;
      }
      case "slide": {
        const block = need(step.id);
        if (block.type !== "graph") return fail("That is no longer a graph.");
        actions.update(block, await sliding(block.content, step.names, step.range));
        return block.id;
      }
      case "retable": {
        const block = need(step.id);
        if (block.type !== "table") return fail("That is no longer a table.");
        actions.update(block, step.content, { author: "engine", operation: "make_table", check: step.check, operand: null, given: step.given });
        return block.id;
      }
      case "restate": {
        const block = need(step.id);
        if (block.type !== "equation") return fail("Only an equation can be written another way.");
        actions.update(block, { latex: step.latex }, step.origin);
        return block.id;
      }
      case "figure": {
        const { drawn } = step;
        const now = drawn && latest(drawn);
        const figure = drawn && now !== drawn.latex ? await settled(showing(step.figure, now!), math) : step.figure;
        if (page?.blocks.some((b) => b.type === "visualisation" && alike(figure, b.content.figure))) fail(figure.kind === "area" ? "That area is already on the page." : "That is already on the page.");
        return filling(await actions.add({ type: "visualisation", content: createVisualisation(figure), links: linked("visualises", [drawn?.from ?? null]), origin: DRAWN }, after));
      }
      case "refigure": {
        const block = need(step.id);
        if (block.type !== "visualisation") return fail("That is no longer a figure.");
        actions.update(block, { figure: await settled(changed(block.content.figure, step.change), math) });
        return block.id;
      }
      case "change": {
        const block = need(step.id);
        if (block.type === "graph") actions.update(block, await redrawn(block.content, step.latex));
        else if (block.type === "visualisation") actions.update(block, { figure: await settled(showing(block.content.figure, step.latex), math) });
        else if (block.type !== "equation" && block.type !== "calculation") return fail("Only an equation can be changed like this.");
        else {
          if (!this.originals.has(block.id)) this.originals.set(block.id, block.content.latex);
          if (block.type === "equation") actions.update(block, { latex: step.latex });
          else actions.update(block, { latex: step.latex });
        }
        return block.id;
      }
      case "name": {
        // A name belongs to one equation at a time.
        for (const block of page?.blocks ?? []) if (block.id !== step.id && block.metadata.name === step.name) actions.name(block, null);
        actions.name(need(step.id), step.name);
        return step.id;
      }
      case "diagram": {
        const { outcome, desk } = await this.drawnFrom(step, step.chosen);
        this.said = outcome.notes;
        let id: string;
        if (step.id === null) {
          id = await filling(await actions.add({ type: "diagram", content: outcome.diagram, links: [], origin: null }, after));
          desk.begin(id, outcome);
        } else {
          id = step.id;
          const kept = desk.carry(id, step.asks.map(diagramHeadline).join(", "), outcome);
          if (kept) this.drawnSteps.add(kept);
          if (kept) actions.stepped(id, { undo: () => desk.takeBack(kept), redo: () => desk.doAgain(kept) });
        }
        await this.measured(actions, id, outcome.measured);
        return id;
      }
      case "remove": actions.delete(need(step.id).id); return null;
      case "select": case "play": return step.id;
    }
  }

  /** Works out what was asked for in calculations below the diagram, which go on following it as it changes. */
  private async measured(actions: NotebookActions, diagramId: string, wanted: readonly { id: string; measure: Measure }[]): Promise<void> {
    if (wanted.length === 0) return;
    const { calculationWith } = await import("@/lib/diagram/values");
    const blocks = await this.blocks();
    const isFollowing = (block: Block | undefined) => block?.type === "calculation" && block.links.some((link) => link.relation === "measures" && link.blockId === diagramId);
    let at = blocks.findIndex((block) => block.id === diagramId);
    while (isFollowing(blocks[at + 1])) at += 1;
    let below = blocks[at]?.id ?? diagramId;
    for (const { id, measure } of wanted) {
      const { content, links = [], metadata = {} } = calculationWith(diagramId, id, measure);
      const isThere = blocks.some((block) => isFollowing(block) && block.type === "calculation" && block.content.latex === content.latex && JSON.stringify(block.metadata.measures) === JSON.stringify(metadata.measures));
      if (!isThere) below = await actions.add({ type: "calculation", content, links, metadata, origin: null }, below);
    }
  }

  /** Takes back the last thing put on the page from here. */
  undo(): void {
    const change = this.done.pop();
    if (!change) return this.tell("info", "There’s nothing to undo.");
    const { kept } = change.actions.undo();
    if (kept === 0) this.undone.push(change);
    if (kept === 0) this.select(change.selected);
    this.store.setState({ undoable: this.done.at(-1)?.label ?? null, redoable: kept === 0 });
    this.tell("info", kept === 0 ? "Undone." : "That has been edited since, so it was left as it is.");
  }

  /** Takes back what was done on the chosen diagram by hand, if that came after everything done from here. */
  private async hasUndrawn(): Promise<boolean> {
    const selected = this.options.selection.get();
    if (selected === null || this.options.api.getBlock(selected)?.type !== "diagram") return false;
    const desk = await this.options.desk?.();
    const step = desk?.lastStep(selected);
    if (!desk || !step || this.drawnSteps.has(step)) return false;
    if (desk.undo(selected)) this.tell("info", "Undone.");
    return true;
  }

  redo(): Promise<void> {
    return this.inTurn(async () => {
      const change = this.undone.pop();
      if (!change) return this.tell("info", "There’s nothing to put back.");
      const { kept } = change.actions.redo();
      if (kept > 0) {
        this.undone = [];
        this.store.setState({ redoable: false });
        return this.tell("info", "That has been edited since, so it was left as it is.");
      }
      this.done.push(change);
      if (change.id !== null) {
        this.lastMade = change.id;
        this.select(change.id);
      }
      this.dismissNotice();
      this.store.setState({ undoable: change.label, redoable: this.undone.length > 0 });
    });
  }

  /** Saying which one was meant is enough. There is no need to accept it too. */
  private pickOut({ id, chosen }: Proposal, index: number): void {
    this.choose(id, index);
    if (chosen === null) void this.accept(id);
  }

  private async control(meaning: Extract<Interpretation, { intent: "control" }>): Promise<void> {
    const here = this.state.proposals.filter((p) => p.pageId === this.place?.pageId);
    const last = here.at(-1);
    switch (meaning.control) {
      case "redo": void this.redo(); return;
      // Something still waiting is taken back before anything on the page.
      case "undo": return last ? this.reject(last.id) : void ((await this.hasUndrawn()) || this.undo());
      case "reject": return last ? this.reject(last.id) : undefined;
      case "accept-all": void this.acceptAll(); return;
      case "accept":
        if (last?.chosen === null) this.tell("info", "Choose which one you meant first.");
        else if (last) void this.accept(last.id);
        return;
      case "help": return this.tell("info", "Write mathematics in words, such as “x squared plus three x”, or say what to do with it. For example:", null, examplesFor(await this.surroundings()));
      case "choose": {
        const waiting = here.findLast((p) => p.chosen === null) ?? last;
        if (waiting?.options[meaning.n - 1]) this.pickOut(waiting, meaning.n - 1);
      }
    }
  }
}

/** What to do with each answer to a question about a diagram. */
const waysOf = ({ ways }: Unsure, id: string | null, chosen: { selection: string[]; recent: string[] } | null): Option[] =>
  ways.map(({ label, asks }) => ({ latex: null, label, note: null, weight: 1 / ways.length, choices: [], step: { kind: "diagram", id, asks, chosen } }));

/** Whether some words were understood well enough, as something about expressions and graphs, to be done without asking. */
function isSure({ operations, missed, problem }: ReturnType<typeof understand>): boolean {
  if (problem || missed.length > 0 || operations.length === 0) return false;
  return operations.every(({ meaning }) => {
    if (meaning.confidence < CONFIDENCE.act || !["instruction", "reference", "expression", "correction", "control"].includes(meaning.intent)) return false;
    return !("action" in meaning) || !["unsupported", "incomplete"].includes(meaning.action.do);
  });
}


const labelOf = (step: Step): string =>
  step.kind === "figure" && step.figure.kind === "area"
    ? "Area added"
    : { regraph: "Graph changed", slide: "Slider added", retable: "Table changed", restate: "Rewritten", equation: "Added", text: "Added", table: "Table added", graph: "Graph added", redraw: "Graph changed", figure: "Figure added", refigure: "Figure changed", change: "Changed", remove: "Removed", name: "Named", select: "", play: "", diagram: "id" in step && step.id === null ? "Diagram added" : "Diagram changed" }[step.kind];

const renamed = (step: Step, from: string, to: string): Step => {
  const swap = (id: string) => (id === from ? to : id);
  const again = (d: Drawn): Drawn => ({ ...d, from: d.from && swap(d.from) });
  switch (step.kind) {
    case "equation": case "table": return { ...step, from: step.from.map(swap) };
    case "graph": return { ...step, drawn: step.drawn.map(again) };
    case "redraw": return { ...step, id: swap(step.id), drawn: step.drawn.map(again) };
    case "figure": return { ...step, drawn: step.drawn && again(step.drawn) };
    case "text": return step;
    case "diagram": return { ...step, id: step.id && swap(step.id) };
    default: return { ...step, id: swap(step.id) };
  }
};

/** LaTeX, with or without the signs that mark it as such. */
function latexMeaning(text: string): Interpretation {
  const latex = text.replace(/^\s*(\${1,2}|\\\[|\\\()([\s\S]*?)(\${1,2}|\\\]|\\\))\s*$/, "$2").trim();
  return { intent: "expression", confidence: 0.95, readings: [{ json: "", latex, weight: 1, choices: [] }] };
}
