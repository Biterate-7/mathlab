import type { Operation, OperationResult, OperationValue } from "@/lib/math/operation-types";
import { createPlot, type Plot } from "@/lib/math/plot";
import type { MathOperation, MathRequests } from "@/lib/math/types";
import { fitGraph } from "@/lib/graph/fit";
import { GRAPH_COLORS, blockDefinitions, createGraphExpression } from "@/lib/notebook/block-definitions";
import { createVisualisation } from "@/lib/notebook/figure-definitions";
import type { Figure } from "@/lib/notebook/figures";
import { markdownToRichText } from "@/lib/notebook/markdown";
import { DEFAULT_SETTINGS, type Block, type BlockLink, type GraphExpression } from "@/lib/notebook/model";
import type { WorkspaceApi } from "@/lib/notebook/workspace-api";
import { NotebookActions, previewOf } from "./actions";
import { describeBlock } from "./context";
import { LIMITS } from "./protocol";
import { CommandIssue, findBlock, findResult, resolve, type Reference, type ReferenceScope } from "./refs";
import { unique, type ResultStore, type Source, type StoredResult } from "./results";
import { isToolName, tools, type ToolInput, type ToolName } from "./tools";
import { changeFigure, createFigure, restarted, sameFigure, settled, stepped, visualisationBlock } from "./visualise";

export type MathRunner = <K extends MathOperation>(operation: K, input: MathRequests[K]["input"]) => Promise<MathRequests[K]["output"]>;

export interface Question {
  text: string;
  options: { label: string; blockId: string | null }[];
}
export interface Confirmation {
  action: "delete" | "update";
  blockId: string;
  before: string;
  /** Null for a deletion. */
  after: string | null;
}

/** How a running command reaches the person. Both wait, and reject if the command is stopped. */
export interface PersonPrompts {
  ask(question: Question): Promise<string>;
  confirm(confirmation: Confirmation): Promise<boolean>;
}

/** Starts and stops the animation of a figure on screen. Each returns false if there was nothing to do. */
export interface FigurePlayer {
  play(blockId: string): boolean;
  pause(blockId: string): boolean;
}

export interface Finish {
  message: string;
  explanation: string | null;
  about: string[];
}

export interface Outcome {
  content: string;
  isError: boolean;
  finish?: Finish;
}

/** One line of the record of what a command did, for the person to inspect. */
export interface OperationRecord {
  tool: ToolName;
  resultId: string | null;
  latex: string | null;
  check: OperationValue["check"] | null;
  issue: string | null;
}

export interface ExecutorOptions {
  api: WorkspaceApi;
  notebookId: string;
  pageId: string;
  results: ResultStore;
  math: MathRunner;
  prompts: PersonPrompts;
  player: FigurePlayer;
  /** Aborted when the person stops the command. */
  signal?: AbortSignal;
}

const MOST_DRAWN = 12;

/**
 * Carries out Claude's requests. It checks each against its schema, resolves
 * ids to expressions, runs the maths engine or changes the notebook, and
 * reports exactly what happened. Nothing here interprets language.
 */
export class Executor {
  readonly actions: NotebookActions;
  readonly record: OperationRecord[] = [];
  readonly resultIds: string[] = [];
  private readonly scope: ReferenceScope;

  constructor(private readonly options: ExecutorOptions) {
    const { api, notebookId, pageId, results } = options;
    this.actions = new NotebookActions(api, pageId, options.signal);
    this.scope = {
      getBlock: (id) => api.getBlock(id),
      isInNotebook: (block) => api.getNotebook(notebookId)?.pages.some((p) => p.id === block.pageId) ?? false,
      results,
    };
  }

  async run(name: string, input: unknown): Promise<Outcome> {
    if (!isToolName(name)) return { content: `There is no tool called ${name}.`, isError: true };
    const parsed = tools[name].input.safeParse(input);
    if (!parsed.success) {
      const problems = parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".") || "input"}: ${i.message}`);
      return { content: `The input doesn’t match the tool: ${problems.join("; ")}`, isError: true };
    }
    const entry: OperationRecord = { tool: name, resultId: null, latex: null, check: null, issue: null };
    try {
      const outcome = await this.dispatch(name, parsed.data as never, entry);
      const content = typeof outcome === "string" ? outcome : JSON.stringify(outcome.reply);
      if (tools[name].kind === "maths" || tools[name].kind === "write") this.record.push(entry);
      return { content: content.slice(0, LIMITS.result), isError: false, finish: typeof outcome === "string" ? undefined : outcome.finish };
    } catch (error) {
      if (!(error instanceof CommandIssue)) throw error;
      entry.issue = error.message;
      this.record.push(entry);
      return { content: error.message, isError: true };
    }
  }

  private dispatch<N extends ToolName>(name: N, input: ToolInput<N>, entry: OperationRecord): Promise<string | Reply> {
    const handler = this.handlers[name] as (input: ToolInput<N>, entry: OperationRecord) => Promise<string | Reply>;
    return handler(input, entry);
  }

  private readonly handlers: { [N in ToolName]: (input: ToolInput<N>, entry: OperationRecord) => Promise<string | Reply> } = {
    transform_expression: (i, e) => this.operate("transform_expression", e, [i.expression], ([x]) => ({ op: "transform", expression: x!, into: i.into })),
    substitute: (i, e) => {
      const values = i.values.map((v) => v.value);
      return this.operate("substitute", e, [i.expression, ...values], ([x, ...given]) => ({
        op: "substitute", expression: x!, values: i.values.map((v, k) => ({ symbol: v.symbol, value: given[k]! })),
      }));
    },
    evaluate: (i, e) => this.evaluate(i, e),
    solve: (i, e) => this.operate("solve", e, i.equations, (equations) => ({ op: "solve", equations, variables: i.variables })),
    differentiate: (i, e) => this.operate("differentiate", e, i.at === null ? [i.expression] : [i.expression, i.at], ([x, at]) => ({
      op: "differentiate", expression: x!, variable: i.variable, order: i.order, at: at ?? null,
    })),
    derivative_steps: (i, e) => this.operate("derivative_steps", e, [i.expression], ([x]) => ({ op: "derivative_steps", expression: x!, variable: i.variable })),
    integrate: (i, e) => {
      const ends = i.from !== null && i.to !== null ? [i.from, i.to] : [];
      if (ends.length === 0 && (i.from ?? i.to) !== null) throw new CommandIssue("A definite integral needs both limits.");
      return this.operate("integrate", e, [i.expression, ...ends], ([x, from, to]) => ({ op: "integrate", expression: x!, variable: i.variable, from: from ?? null, to: to ?? null }));
    },
    find_limit: (i, e) => this.operate("find_limit", e, [i.expression, i.approaches], ([x, approaches]) => ({ op: "limit", expression: x!, variable: i.variable, approaches: approaches!, side: i.side })),
    analyse_function: (i, e) => this.operate("analyse_function", e, [i.expression], ([x]) => ({ op: "analyse", expression: x!, variable: i.variable, aspect: i.aspect })),
    compare_functions: (i, e) => this.operate("compare_functions", e, [i.first, i.second], ([a, b]) => ({ op: "compare", first: a!, second: b!, variable: i.variable })),
    make_table: (i, e) => this.operate("make_table", e, i.expressions, (expressions) => ({ op: "table", expressions, variable: i.variable, from: i.from, to: i.to, rows: i.rows })),
    matrix: (i, e) => this.operate("matrix", e, i.matrices, (matrices) => ({ op: "matrix", operation: i.operation, matrices })),

    read_page: async ({ page_id }) => {
      const pages = this.options.api.getNotebook(this.options.notebookId)?.pages ?? [];
      const page = pages.some((p) => p.id === page_id) ? await this.options.api.getPage(page_id) : null;
      if (!page) throw new CommandIssue(`There is no page ${page_id} in this notebook.`);
      const lines = page.blocks.map((b, i) => `${i + 1}. ${describeBlock(b, 400).line}`);
      return [`Page ${page_id} ${JSON.stringify(page.page.title)}, ${page.blocks.length} blocks:`, ...lines].join("\n");
    },
    read_block: async ({ block_id }) => describeBlock(findBlock(block_id, this.scope), 12_000).line,

    add_equation: async ({ source, after_block_id }, entry) => {
      const result = /^res_\d+$/.test(source.trim()) ? findResult(source.trim(), this.scope) : null;
      if (result?.value.table) throw new CommandIssue(`${result.id} is a table. Use add_table.`);
      if (result) {
        const { value, sources, operation } = result;
        const id = await this.actions.add(
          { type: "equation", content: { latex: value.latex }, links: derivedFrom(sources), origin: { author: "engine", operation, check: value.check, operand: value.operand } },
          after_block_id, sources.map((s) => s.blockId),
        );
        this.options.results.placed(result.id, id);
        return done(entry, value.latex, { added: id });
      }
      const ref = resolve(source, this.scope);
      await this.requireReadable(ref.latex);
      const id = await this.actions.add(
        { type: "equation", content: { latex: ref.latex }, links: derivedFrom(ref.sources), origin: originOfRef(ref) },
        after_block_id, ref.sources.map((s) => s.blockId),
      );
      return done(entry, ref.latex, { added: id, ...(ref.isWritten ? { note: "This LaTeX came from you, so it is marked as not checked." } : {}) });
    },
    add_calculation: async ({ expression, after_block_id }, entry) => {
      const ref = resolve(expression, this.scope);
      await this.requireReadable(ref.latex);
      const content = { ...blockDefinitions.calculation.createContent(DEFAULT_SETTINGS), latex: ref.latex };
      const id = await this.actions.add({ type: "calculation", content, links: derivedFrom(ref.sources), origin: originOfRef(ref) }, after_block_id, ref.sources.map((s) => s.blockId));
      return done(entry, ref.latex, { added: id });
    },
    add_graph: (i, e) => this.addGraph(i, e),
    add_to_graph: async ({ graph_block_id, expressions }, entry) => {
      const block = findBlock(graph_block_id, this.scope);
      if (block.type !== "graph") throw new CommandIssue(`${graph_block_id} is not a graph.`);
      const drawn = await this.drawable(expressions);
      const existing = block.content.expressions.filter((x) => x.latex.trim() !== "");
      const fresh = drawn.filter((d) => !existing.some((x) => x.latex === d.ref.latex));
      if (fresh.length === 0) throw new CommandIssue("The graph already shows this.");
      if (existing.length + fresh.length > MOST_DRAWN) throw new CommandIssue(`A graph can hold ${MOST_DRAWN} things. This one has ${existing.length}.`);
      const shown = (await this.drawable(existing.map((x) => x.latex)).catch(() => [])).map((d) => d.plot);
      const added = coloured(fresh, existing, shown);
      const { viewport: v } = block.content;
      const hidden = fresh.some(({ plot: p }) => p.kind === "point" && (p.x < v.xMin || p.x > v.xMax || p.y < v.yMin || p.y > v.yMax));
      const fitted = hidden ? fitGraph([...shown, ...fresh.map((d) => d.plot)], null) : null;
      this.actions.update(block, {
        expressions: [...existing, ...added],
        ...(fitted ? { viewport: fitted.viewport, settings: { ...block.content.settings, equalScale: fitted.equalScale } } : {}),
      });
      return done(entry, fresh.map((d) => d.ref.latex).join(",\\ "), { updated: block.id, drew: fresh.map((d) => d.ref.latex) });
    },
    add_table: async ({ result_id, after_block_id }, entry) => {
      const result = findResult(result_id.trim(), this.scope);
      const { table, check } = result.value;
      if (!table) throw new CommandIssue(`${result_id} is not a table.`);
      const id = await this.actions.add(
        { type: "table", content: table, links: derivedFrom(result.sources), origin: { author: "engine", operation: result.operation, check, operand: null } },
        after_block_id, result.sources.map((s) => s.blockId),
      );
      this.options.results.placed(result.id, id);
      return done(entry, null, { added: id });
    },
    add_text: async ({ kind, markdown, about, after_block_id }, entry) => {
      if (!markdown.trim()) throw new CommandIssue("There is no text to add.");
      const id = await this.addText(kind, markdown, about, after_block_id);
      return done(entry, null, { added: id });
    },

    create_summation: (i, e) => this.addFigure(i, e, createFigure.create_summation(i, this.scope)),
    create_integral: (i, e) => this.addFigure(i, e, createFigure.create_integral(i, this.scope)),
    create_solid: (i, e) => this.addFigure(i, e, createFigure.create_solid(i)),
    create_revolution: (i, e) => this.addFigure(i, e, createFigure.create_revolution(i, this.scope)),
    create_surface: (i, e) => this.addFigure(i, e, createFigure.create_surface(i, this.scope)),
    update_visualisation: async (input, entry) => {
      const block = visualisationBlock(input.block_id, this.scope);
      const { figure, title } = block.content;
      const next = await settled(changeFigure(figure, input, this.scope), this.options.math, input.view_from);
      const newTitle = input.title ?? title;
      if (JSON.stringify(next.figure) === JSON.stringify(figure) && newTitle === title) throw new CommandIssue("It is already like that, so nothing was changed.");
      this.actions.update(this.unchanged(block), { figure: next.figure, title: newTitle });
      return done(entry, null, { updated: block.id, ...next.report });
    },
    control_visualisation: async ({ block_id, action }, entry) => {
      const block = visualisationBlock(block_id, this.scope);
      const { figure } = block.content;
      const { player } = this.options;
      if (action === "play") {
        if (!player.play(block.id)) throw new CommandIssue(figure.kind === "area" ? "Only an approximation can be played. Set a method and a number of strips first." : figure.kind === "solid" ? "Give the solid a cross_section first, and the cut can then sweep through it." : "This one has no animation.");
        return done(entry, null, { playing: block.id });
      }
      if (action === "pause") {
        if (!player.pause(block.id)) throw new CommandIssue("It isn’t playing.");
        return done(entry, null, { paused: block.id });
      }
      const next = action === "reset" ? restarted(figure) : stepped(figure, action === "step_forward" ? 1 : -1);
      this.actions.update(block, { figure: next });
      return done(entry, null, { updated: block.id, ...(await settled(next, this.options.math)).report });
    },
    read_visualisation: async ({ block_id }) => {
      const block = visualisationBlock(block_id, this.scope);
      return { reply: { block: block.id, settings: block.content.figure, ...(await settled(block.content.figure, this.options.math)).report } };
    },
    link_visualisation: async ({ block_id, source_block_id }, entry) => {
      const block = visualisationBlock(block_id, this.scope);
      const source = findBlock(source_block_id, this.scope);
      if (source.id === block.id) throw new CommandIssue("A visualisation can’t be linked to itself.");
      this.actions.link(block, [...block.links.filter((l) => l.relation !== "visualises"), { relation: "visualises", blockId: source.id }]);
      return done(entry, null, { linked: block.id, to: source.id });
    },
    move_block: async ({ block_id, after_block_id }, entry) => {
      findBlock(block_id, this.scope);
      await this.actions.move(block_id, after_block_id);
      return done(entry, null, { moved: block_id });
    },
    update_block: (i, e) => this.updateBlock(i, e),
    delete_block: async ({ block_id }, entry) => {
      const block = findBlock(block_id, this.scope);
      await this.confirmed({ action: "delete", blockId: block.id, before: previewOf(block), after: null }, block);
      this.actions.delete(block.id);
      return done(entry, null, { deleted: block.id });
    },

    ask_person: async ({ question, options }) => {
      const answer = await this.options.prompts.ask({ text: question, options: options.slice(0, 6).map((o) => ({ label: o.label, blockId: o.block_id })) });
      return JSON.stringify({ answer });
    },
    finish: async ({ message, explanation, about }) => {
      if (!message.trim()) throw new CommandIssue("finish needs a message.");
      return { reply: { finished: true }, finish: { message: message.trim(), explanation: explanation?.trim() || null, about } };
    },
  };

  // ----------------------------------------------------------------- maths

  private async operate(tool: ToolName, entry: OperationRecord, refs: string[], build: (latex: string[]) => Operation): Promise<Reply> {
    const references = refs.map((ref) => resolve(ref, this.scope));
    const result: OperationResult = await this.options.math("operate", build(references.map((r) => r.latex)));
    if (result.status === "issue") throw new CommandIssue(result.issue.message);
    return this.keep(tool, entry, result.value, references.flatMap((r) => r.sources));
  }

  private keep(tool: ToolName, entry: OperationRecord, value: OperationValue, sources: Source[]): Reply {
    const stored = this.options.results.add(tool, value, sources);
    this.resultIds.push(stored.id);
    Object.assign(entry, { resultId: stored.id, latex: value.latex, check: value.check });
    return { reply: describeResult(stored) };
  }

  private async evaluate({ expression, angle_unit }: ToolInput<"evaluate">, entry: OperationRecord): Promise<Reply> {
    const ref = resolve(expression, this.scope);
    const result = await this.options.math("evaluate", { latex: ref.latex, angleUnit: angle_unit });
    if (result.status === "empty") throw new CommandIssue("There is nothing to evaluate.");
    if (result.status === "issue") throw new CommandIssue(result.issue.message);
    const { exact, decimal, note } = result.value;
    const shown = exact ?? decimal?.latex ?? "";
    const relation = exact === null && decimal?.relation === "≈" ? "\\approx" : "=";
    return this.keep("evaluate", entry, {
      latex: `${ref.latex.replace(/=\s*$/, "")}${relation}${shown}`,
      operand: shown,
      parts: [],
      exact: exact !== null || decimal?.relation === "=",
      decimal: exact === null ? null : (decimal?.latex ?? null),
      check: { status: "computed", how: "Worked out by the maths engine." },
      notes: [...(note ? [note] : []), ...(angle_unit === "degrees" ? ["Angles are in degrees."] : [])],
      table: null,
      steps: null,
    }, ref.sources);
  }

  private async requireReadable(latex: string): Promise<void> {
    const parsed = await this.options.math("parse", { latex });
    // A formula the engine can't work with may still be worth writing down, but not one that is malformed.
    if (parsed.status === "issue" && parsed.issue.code !== "unsupported") throw new CommandIssue(parsed.issue.message);
    if (parsed.status === "empty") throw new CommandIssue("The expression is empty.");
  }

  // ---------------------------------------------------------------- graphs

  private async drawable(refs: string[]): Promise<{ ref: Reference; plot: Plot }[]> {
    const drawn: { ref: Reference; plot: Plot }[] = [];
    for (const reference of refs.flatMap((ref) => this.expanded(ref))) {
      if (drawn.some((d) => d.ref.latex === reference.latex)) continue;
      const parsed = await this.options.math("parse", { latex: reference.latex });
      if (parsed.status === "empty") throw new CommandIssue("One of the expressions is empty.");
      const plot = parsed.status === "issue" ? parsed : createPlot(parsed.json);
      if (plot.status === "issue") throw new CommandIssue(`${reference.latex} can’t be graphed: ${plot.issue.message}`);
      drawn.push({ ref: reference, plot: plot.plot });
    }
    if (drawn.length === 0) throw new CommandIssue("There is nothing to draw.");
    if (drawn.length > MOST_DRAWN) throw new CommandIssue(`A graph can hold ${MOST_DRAWN} things. Choose the most useful.`);
    return drawn;
  }

  /** A result made of points stands for all of them. */
  private expanded(ref: string): Reference[] {
    const result = /^res_\d+$/.test(ref.trim()) ? findResult(ref.trim(), this.scope) : null;
    if (result && result.value.operand === null && result.value.parts.length > 0) {
      return result.value.parts.map((_, i) => resolve(`${result.id}.${i + 1}`, this.scope));
    }
    return [resolve(ref, this.scope)];
  }

  private async addGraph({ expressions, x_range, after_block_id }: ToolInput<"add_graph">, entry: OperationRecord): Promise<Reply> {
    if (x_range && !(x_range.length === 2 && x_range[0]! < x_range[1]!)) throw new CommandIssue("x_range must be a smaller number followed by a larger one.");
    const drawn = await this.drawable(expressions);
    const fitted = fitGraph(drawn.map((d) => d.plot), x_range as [number, number] | null);
    const base = blockDefinitions.graph.createContent(DEFAULT_SETTINGS);
    const sources = unique(drawn.flatMap((d) => d.ref.sources));
    // A graph is of the block that shows what it draws, which may itself be a result.
    const shownIn = drawn.flatMap(({ ref }) => {
      const placed = ref.result?.blockId;
      return placed && this.options.api.getBlock(placed) ? [placed] : ref.sources.map((s) => s.blockId);
    });
    const id = await this.actions.add(
      {
        type: "graph",
        content: { expressions: coloured(drawn, [], []), viewport: fitted.viewport, settings: { ...base.settings, equalScale: fitted.equalScale } },
        links: shownIn.map((blockId) => ({ relation: "graphs", blockId })),
        origin: { author: "engine", operation: null, check: null, operand: null },
      },
      after_block_id,
      [...shownIn, ...sources.map((s) => s.blockId)],
    );
    return done(entry, drawn.map((d) => d.ref.latex).join(",\\ "), { added: id, drew: drawn.map((d) => d.ref.latex) });
  }

  // -------------------------------------------------------- visualisations

  private async addFigure(input: { title?: string; after_block_id?: string; view_from?: ToolInput<"create_solid">["view_from"] }, entry: OperationRecord, { figure, ref }: { figure: Figure; ref: Reference | null }): Promise<Reply> {
    const next = await settled(figure, this.options.math, input.view_from);
    const page = await this.options.api.getPage(this.actions.pageId);
    const twin = sameFigure(next.figure, page?.blocks ?? []);
    if (twin) throw new CommandIssue(`${twin.id} already shows exactly this. Use it, or update_visualisation to change it.`);
    // It is a picture of the block that shows the expression, which may itself be a result.
    const placed = ref?.result?.blockId;
    const shownIn = placed && this.options.api.getBlock(placed) ? [placed] : (ref?.sources ?? []).map((s) => s.blockId);
    const id = await this.actions.add(
      {
        type: "visualisation",
        content: createVisualisation(next.figure, input.title ?? ""),
        links: shownIn.map((blockId) => ({ relation: "visualises", blockId })),
        origin: { author: "engine", operation: null, check: null, operand: null },
      },
      input.after_block_id ?? null,
      [...shownIn, ...(ref?.sources ?? []).map((s) => s.blockId)],
    );
    return done(entry, ref?.latex ?? null, { added: id, ...next.report });
  }

  /** Working something out takes a moment, in which the person may have edited the block. */
  private unchanged<B extends Block>(block: B): B {
    if (this.options.api.getBlock(block.id)?.updatedAt !== block.updatedAt) throw new CommandIssue("The block was changed meanwhile, so it was left alone. Read it again.");
    return block;
  }

  // ------------------------------------------------------------------ text

  /** Also used when the person adds an explanation from the response area. */
  async addText(kind: ToolInput<"add_text">["kind"], markdown: string, about: string[], after: string | null): Promise<string> {
    const ids = about.flatMap((ref) => {
      const result = this.options.results.get(ref.replace(/\.\d+$/, ""));
      if (result) return [...(result.blockId ? [result.blockId] : []), ...result.sources.map((s) => s.blockId)];
      const id = ref.replace(/#\d+$/, "");
      const block = this.options.api.getBlock(id);
      return block && this.scope.isInNotebook(block) ? [id] : [];
    });
    const links: BlockLink[] = ids.map((blockId) => ({ relation: "explains", blockId }));
    const origin = { author: "claude", operation: null, check: null, operand: null } as const;
    if (kind === "heading") {
      return this.actions.add({ type: "heading", content: { text: markdown.replace(/^#+\s*/, "").trim().slice(0, 200), level: 2 }, links, origin }, after, ids);
    }
    const doc = markdownToRichText(markdown);
    if (kind === "text") return this.actions.add({ type: "text", content: { doc }, links, origin }, after, ids);
    return this.actions.add({ type: "note", content: { kind, doc }, links, origin }, after, ids);
  }

  // --------------------------------------------------------------- changes

  private async updateBlock({ block_id, source }: ToolInput<"update_block">, entry: OperationRecord): Promise<Reply> {
    const block = findBlock(block_id, this.scope);
    const apply = await this.changeFor(block, source);
    await this.confirmed({ action: "update", blockId: block.id, before: previewOf(block), after: apply.preview }, block);
    apply.run();
    const dependants = this.options.api.getRelatedBlocks(block.id).referencedBy.map((b) => b.id);
    return done(entry, null, { updated: block.id, ...(dependants.length > 0 ? { now_out_of_date: dependants } : {}) });
  }

  private async changeFor(block: Block, source: string): Promise<{ preview: string; run(): void }> {
    switch (block.type) {
      case "equation":
      case "calculation": {
        const result = /^res_\d+$/.test(source.trim()) ? findResult(source.trim(), this.scope) : null;
        const latex = result ? result.value.latex : resolve(source, this.scope).latex;
        await this.requireReadable(latex);
        return { preview: `$${latex}$`, run: () => (block.type === "equation" ? this.actions.update(block, { latex }) : this.actions.update(block, { latex })) };
      }
      case "heading":
        return { preview: source, run: () => this.actions.update(block, { text: source.replace(/^#+\s*/, "").trim() }) };
      case "text":
      case "note": {
        const doc = markdownToRichText(source);
        return { preview: source, run: () => (block.type === "text" ? this.actions.update(block, { doc }) : this.actions.update(block, { doc })) };
      }
      case "graph":
        throw new CommandIssue("A graph’s contents can’t be replaced. Use add_to_graph, or add a new graph.");
      case "visualisation":
        throw new CommandIssue("Use update_visualisation for this block.");
      default:
        throw new CommandIssue("This kind of block can’t be changed by a command.");
    }
  }

  private async confirmed(confirmation: Confirmation, block: Block): Promise<void> {
    if (!(await this.options.prompts.confirm(confirmation))) throw new CommandIssue("The person said no. Leave the block as it is.");
    const now = this.options.api.getBlock(block.id);
    if (!now || now.updatedAt !== block.updatedAt) throw new CommandIssue("The block changed while waiting for an answer, so nothing was done.");
  }
}

interface Reply {
  reply: unknown;
  finish?: Finish;
}

const done = (entry: OperationRecord, latex: string | null, reply: Record<string, unknown>): Reply => {
  entry.latex = latex;
  return { reply };
};

const derivedFrom = (sources: Source[]): BlockLink[] => sources.map((s) => ({ relation: "derived-from", blockId: s.blockId }));

const originOfRef = (ref: Reference) =>
  ref.isWritten
    ? ({ author: "claude", operation: null, check: null, operand: null } as const)
    : ({ author: "engine", operation: ref.result?.operation ?? null, check: ref.result?.value.check ?? null, operand: null } as const);

/** Points take the colour of a curve they lie on. */
function coloured(drawn: { ref: Reference; plot: Plot }[], existing: GraphExpression[], existingPlots: Plot[]): GraphExpression[] {
  const all = [...existing];
  const curves = existing.flatMap((e, i) => (existingPlots[i]?.kind === "y-of-x" ? [{ color: e.color, f: existingPlots[i].f }] : []));
  const made = new Map<Plot, GraphExpression>();
  const put = (item: { ref: Reference; plot: Plot }, color?: GraphExpression["color"]) => {
    const created = createGraphExpression(item.ref.latex, all);
    const expression = color ? { ...created, color } : created;
    all.push(expression);
    made.set(item.plot, expression);
    if (item.plot.kind === "y-of-x") curves.push({ color: expression.color, f: item.plot.f });
  };
  for (const item of drawn) if (item.plot.kind !== "point") put(item);
  const loose = GRAPH_COLORS.find((c) => !all.some((e) => e.color === c)) ?? "graphite";
  for (const item of drawn) {
    if (item.plot.kind !== "point") continue;
    const { x, y } = item.plot;
    put(item, curves.find(({ f }) => Math.abs(f(x) - y) < 1e-4 * (1 + Math.abs(y)))?.color ?? loose);
  }
  return drawn.map((item) => made.get(item.plot)!);
}

/** What Claude is told about an answer. */
export function describeResult({ id, value }: StoredResult): Record<string, unknown> {
  const { latex, parts, exact, decimal, check, notes, table, steps } = value;
  return {
    result_id: id,
    latex,
    ...(parts.length > 0 ? { parts: parts.map((p, i) => ({ id: `${id}.${i + 1}`, latex: p.latex, ...(p.label ? { is: p.label } : {}) })) } : {}),
    exact,
    ...(decimal ? { decimal } : {}),
    check: `${check.status}: ${check.how}`,
    ...(notes.length > 0 ? { notes } : {}),
    ...(table ? { columns: table.columns, rows: table.rows } : {}),
    ...(steps ? { steps } : {}),
  };
}
