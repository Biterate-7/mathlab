import { createId } from "@/lib/id";
import { mathClient } from "@/lib/math/client";
import type { Theme as AppTheme } from "@/lib/theme/theme";
import type { NodeOf } from "../language/ast";
import { nameLatex, numberLatex, toLatex } from "../language/latex";
import { Engine, isPlainNumber, type LineInput, type Statement } from "../engine/engine";
import type { Change, Pt } from "../engine/values";
import { valueLatex } from "../engine/write";
import type { Window } from "../sampling/curve";
import type { Drawn, Findings } from "../sampling/draw";
import type { DrawnInSpace } from "../sampling/space";
import { themeOf, type Theme } from "../project/colors";
import { isTyped, linesOf, optionsOf } from "../project/lines";
import { isConcealed, newExpression, nextColor, type Expression, type Graph, type Item, type ShownSettings, type TableItem, type View } from "../project/model";
import { GraphStore } from "../project/store";
import { Clock, smoothStep, stepped } from "./clock";
import { effortOf, MOST_EFFORT, POINT_EFFORT } from "./effort";
import { Sampler, openSampler, type SamplerPort } from "./sampler";
import { onceAFrame } from "./soon";
import { covering, isSoundView, panned, spanOf, squared, toPixel, windowFor, zoomed, type Size } from "./view";

export interface Slider {
  id: string;
  n: string;
  value: number;
  min: number;
  max: number;
  /** 0 while it is left to the slider itself. */
  step: number;
  /** What one press of an arrow key does. */
  nudge: number;
}
/** A point that can be moved, wherever its coordinates are written. */
export type Handle = { kind: "point"; id: string } | { kind: "cell"; id: string; column: string; row: number };

const IDLE_MS = 140;
const VIEW_SAVED_MS = 300;
const DEFAULT_MIN = -10;
const DEFAULT_MAX = 10;

/**
 * A graph that is open: the document, what it all comes to, and what is moving.
 * Things that change many times a second go through here and reach the
 * document once, when they come to rest.
 */
export class Session {
  readonly engine = new Engine();
  readonly clock: Clock;
  view: View;
  size: Size = { width: 0, height: 0 };
  /** Points of interest on the selected curve, or null until they have been found. */
  findings: { id: string; found: Findings } | null = null;

  private readonly sampler: Sampler;
  /** Lines that are only suggested, such as what a drawing was read as. They are drawn like the others and kept nowhere. */
  private proposed: readonly Expression[] = [];
  private readonly live = new Map<string, string>();
  private readonly liveLines = new Map<string, { item: Item; latex: string; lines: LineInput[] }>();
  private readonly drawings = new Map<string, Drawn>();
  private readonly spaces = new Map<string, DrawnInSpace>();
  private readonly failures = new Map<string, string>();
  /** What has too many points or shapes to draw, and what to say about it. */
  private readonly leftOut = new Map<string, string>();
  private readonly learned = new Map<string, string | null>();
  private readonly asked = new Set<string>();
  /** Integrals that the algebra system is still working on. */
  private awaiting = 0;
  private readonly repeats = new Map<string, ReturnType<typeof setInterval>>();
  private lines: LineInput[] = [];
  private window: Window | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly painters = new Set<() => void>();
  private readonly savers = new Set<() => void>();
  private appTheme: AppTheme = "light";
  private version = 0;
  private drawnVersion = 0;
  private idle: ReturnType<typeof setTimeout> | undefined;
  private viewTimer: ReturnType<typeof setTimeout> | undefined;
  private lastGraph: Graph;
  private lastSelected: string | null = null;
  private lastSubject: string | null = null;
  private readonly unsubscribe: () => void;
  private readonly refreshSoon = onceAFrame(() => this.refresh());

  constructor(readonly store: GraphStore, open: () => SamplerPort = openSampler) {
    this.lastGraph = store.graph;
    this.view = store.graph.view;
    this.sampler = new Sampler(open, {
      onDrawn: (id, drawn) => {
        const wasBlank = this.isBlank(id);
        this.drawings.set(id, drawn);
        this.drawnVersion += 1;
        if (this.failures.delete(id) || wasBlank !== this.isBlank(id)) this.notify();
        this.paint();
      },
      onSpace: (id, drawn) => {
        const wasBlank = this.isBlank(id);
        this.spaces.set(id, drawn);
        this.drawnVersion += 1;
        if (this.failures.delete(id) || wasBlank !== this.isBlank(id)) this.notify();
        this.paint();
      },
      onFailed: (id, message) => {
        this.drawings.delete(id);
        this.spaces.delete(id);
        this.failures.set(id, message);
        this.drawnVersion += 1;
        this.notify();
        this.paint();
      },
      onFound: (id, found) => {
        if (id !== this.subject) return;
        this.findings = { id, found };
        this.notify();
        this.paint();
      },
    });
    this.clock = new Clock(
      (id) => {
        const slider = this.slider(id);
        const item = this.store.item(id);
        return slider && item?.type === "expression" ? { value: slider.value, min: slider.min, max: slider.max, step: slider.step || smoothStep(slider.min, slider.max), motion: item.motion } : null;
      },
      (values) => {
        for (const [id, value] of values) this.setLive(id, value);
        this.refresh();
      },
      (ids) => this.settle(ids, true),
    );
    this.unsubscribe = store.api.subscribe(() => this.onStore());
    this.refresh();
  }

  dispose(): void {
    this.unsubscribe();
    this.clock.stop();
    for (const timer of this.repeats.values()) clearInterval(timer);
    clearTimeout(this.idle);
    this.flush();
    this.refreshSoon.cancel();
    this.sampler.close();
    this.listeners.clear();
    this.painters.clear();
  }

  /** Waits until everything there is to draw has been drawn, for a picture that is made once. */
  async whenStill(): Promise<void> {
    while (this.awaiting > 0 || !this.sampler.isIdle) await new Promise((resolve) => setTimeout(resolve, 10));
  }

  /** Has something of its own written before the graph goes, such as where a 3D view is looked at from. */
  onFlush(save: () => void): () => void {
    this.savers.add(save);
    return () => void this.savers.delete(save);
  }
  /** Writes what has only just been moved into the document, when there may be no later. */
  flush(): void {
    for (const save of this.savers) save();
    this.settle();
    if (this.viewTimer !== undefined) this.saveView();
  }

  // --------------------------------------------------------- listening

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getVersion = (): number => this.version;
  /** Changes with anything that could change the picture, apart from where it is looked at from. */
  get pictureKey(): string {
    return `${this.version}/${this.drawnVersion}`;
  }
  /** Told whenever the graph should be drawn again. */
  onPaint(painter: () => void): () => void {
    this.painters.add(painter);
    return () => void this.painters.delete(painter);
  }
  paint = (): void => {
    for (const painter of this.painters) painter();
  };
  /** Takes on the app's colours, unless the graph has its own. */
  wear(theme: AppTheme): void {
    if (theme === this.appTheme) return;
    this.appTheme = theme;
    this.notify();
    this.paint();
  }
  get theme(): Theme {
    return themeOf(this.store.graph.settings.theme, this.appTheme);
  }
  get shownSettings(): ShownSettings {
    return { ...this.store.graph.settings, theme: this.theme };
  }
  private notify(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }

  /** The line whose points of interest are wanted: the one that is selected, or the one a selected study is about. */
  get subject(): string | null {
    const { selected } = this;
    const item = selected ? this.store.item(selected) : undefined;
    return item?.type === "study" ? item.of || null : selected;
  }
  get selected(): string | null {
    return this.store.api.getState().selected;
  }
  statement(id: string): Statement | null {
    return this.engine.statement(id);
  }
  drawing(id: string): Drawn | null {
    return this.drawings.get(id) ?? null;
  }
  space(id: string): DrawnInSpace | null {
    return this.spaces.get(id) ?? null;
  }
  /** Whether a line was drawn and nothing came of it where the graph is looking. */
  isBlank(id: string): boolean {
    const [flat, solid] = [this.drawings.get(id), this.spaces.get(id)];
    if (solid) return solid.meshes.length + solid.curves.length === 0;
    return flat !== undefined && flat.strokes.length + flat.fills.length + flat.dots.length === 0;
  }
  failure(id: string): string | null {
    return this.failures.get(id) ?? this.leftOut.get(id) ?? null;
  }
  isLeftOut(id: string): boolean {
    return this.leftOut.has(id);
  }
  /** What a line says now, including a slider that is being moved. */
  latexOf(id: string): string {
    const item = this.store.item(id);
    return this.live.get(id) ?? (item?.type === "expression" ? item.latex : "");
  }
  isLive(id: string): boolean {
    return this.live.has(id);
  }
  /** Shows a line as it would be with other LaTeX, until it is written into the document or, with null, let go. */
  preview(id: string, latex: string | null): void {
    if (latex === null ? !this.live.delete(id) : this.live.get(id) === latex) return;
    if (latex !== null) this.live.set(id, latex);
    this.refreshSoon();
  }
  propose(lines: readonly Expression[]): void {
    if (lines.length === 0 && this.proposed.length === 0) return;
    this.proposed = lines;
    this.refreshSoon();
  }
  /** Everything there is to draw. */
  get drawnItems(): readonly Item[] {
    return this.proposed.length > 0 ? [...this.store.items, ...this.proposed] : this.store.items;
  }

  // ---------------------------------------------------------- updating

  private onStore(): void {
    const { graph, selected } = this.store.api.getState();
    const before = this.lastGraph;
    this.lastGraph = graph;
    if (graph.view !== before.view && graph.view !== this.view) {
      this.view = graph.settings.isLocked && this.size.width > 0 ? covering(graph.view, this.size) : graph.view;
      this.window = null;
      clearTimeout(this.viewTimer);
      this.viewTimer = undefined;
    }
    const isChanged = graph.items !== before.items || graph.settings !== before.settings || graph.seed !== before.seed;
    if (isChanged) {
      if (graph.settings.isLocked && !before.settings.isLocked && this.size.width > 0) this.setView(squared(this.view, this.size));
      // Anything written by hand takes the place of what was moving.
      for (const id of [...this.live.keys()]) {
        const [now, old] = [graph.items.find((i) => i.id === id), before.items.find((i) => i.id === id)];
        if (!now || (now.type === "expression" && old?.type === "expression" && now.latex !== old.latex)) this.live.delete(id);
      }
      this.refreshSoon.cancel();
      this.refresh();
    } else if (graph.space !== before.space || graph.view !== before.view) {
      // Turning a 3D graph round changes nothing about what is in it.
      const isSameBox = ["x", "y", "z"].every((k) => graph.space[k as "x"] === before.space[k as "x"]);
      if (graph.view !== before.view || !isSameBox) this.request();
      this.paint();
    }
    if (selected !== this.lastSelected || this.subject !== this.lastSubject) {
      this.lastSelected = selected;
      if (this.subject !== this.lastSubject) {
        this.lastSubject = this.subject;
        this.findings = null;
        this.request();
      }
      this.notify();
      this.paint();
    }
  }
  private linesFor(item: Item): LineInput[] {
    const latex = this.live.get(item.id);
    if (latex === undefined || item.type !== "expression") return linesOf(item);
    const before = this.liveLines.get(item.id);
    if (before && before.item === item && before.latex === latex) return before.lines;
    const lines = linesOf(item).map((line) => (line.id === item.id ? { ...line, latex } as LineInput : line));
    this.liveLines.set(item.id, { item, latex, lines });
    return lines;
  }

  /** Works out everything that depends on what has changed, and asks for it to be drawn. */
  refresh(): void {
    const { graph } = this.store;
    this.lines = this.drawnItems.flatMap((item) => this.linesFor(item));
    this.engine.update(this.lines, optionsOf(graph));
    const kept = new Set(this.lines.map((line) => line.id));
    for (const map of [this.drawings, this.spaces, this.failures, this.liveLines] as Map<string, unknown>[]) for (const id of map.keys()) if (!kept.has(id)) map.delete(id);
    for (const line of this.lines) {
      const statement = this.engine.statement(line.id);
      if (!statement || statement.problem || !statement.plots.some((plot) => plot.p !== "points" && plot.p !== "shapes")) {
        this.drawings.delete(line.id);
        this.spaces.delete(line.id);
        this.failures.delete(line.id);
      }
    }
    this.allow();
    this.askAlgebra();
    this.request();
    this.notify();
    this.paint();
  }
  /** Goes through what can be seen from the top, and leaves out each line that there is no longer room for. */
  private allow(): void {
    const { items, settings } = this.store.graph;
    this.leftOut.clear();
    let room = MOST_EFFORT;
    const take = (id: string, effort: number): void => {
      if (effort <= room) room -= effort;
      else this.leftOut.set(id, effort > MOST_EFFORT ? "This has too many points or shapes to draw, so it was left out." : "There are too many points and shapes on this graph to draw these too.");
    };
    for (const item of items) {
      if (isConcealed(items, item)) continue;
      const ids = item.type === "table" ? item.columns.slice(1).filter((column) => !column.isHidden).map((column) => column.id) : item.type === "expression" || item.type === "study" ? [item.id] : [];
      for (const id of ids) {
        const statement = this.engine.statement(id);
        if (!statement || statement.problem) continue;
        take(id, item.type === "table" ? (statement.type?.list ? (statement.value as readonly unknown[]).length * POINT_EFFORT : 0) : effortOf(statement.plots, settings.dimension === 3));
      }
    }
  }

  private request(): void {
    const { graph } = this.store;
    if (this.size.width === 0 && graph.settings.dimension === 2) return;
    this.want(false);
    clearTimeout(this.idle);
    // Finding points of interest takes longer than drawing, so it waits until things are still.
    if (this.subject && graph.settings.dimension === 2) this.idle = setTimeout(() => this.want(true), IDLE_MS);
  }
  private want(isFinding: boolean): void {
    const { graph } = this.store;
    const visible = this.drawnItems.filter((item) => !isConcealed(graph.items, item) && (item.type === "expression" || item.type === "study")).map((item) => item.id);
    const { selected, subject } = this;
    const ids = selected && visible.includes(selected) ? [selected, ...visible.filter((id) => id !== selected)] : visible;
    const { dimension } = graph.settings;
    this.window = windowFor(this.view, this.size.width > 0 ? this.size : { width: 800, height: 600 }, this.window);
    const { x, y, z } = graph.space;
    this.sampler.want({
      lines: this.lines, options: optionsOf(graph), ids, window: this.window, box: dimension === 3 ? { x, y, z } : null, learned: this.learned,
      find: isFinding && subject && visible.includes(subject) && this.live.size === 0 ? { id: subject, others: visible.filter((id) => id !== subject).slice(0, 24), window: this.window } : null,
    });
  }

  /** Integrals without limits need algebra, which the notebook's own maths engine does. */
  private askAlgebra(): void {
    for (const line of this.lines) {
      const asks = this.engine.statement(line.id)?.asks as NodeOf<"int"> | null | undefined;
      if (!asks) continue;
      const key = JSON.stringify(asks);
      if (this.asked.has(key)) continue;
      this.asked.add(key);
      this.awaiting += 1;
      void mathClient.request(`graph/${line.id}`, "operate", { op: "integrate", expression: toLatex(asks.body), variable: nameLatex(asks.n), from: null, to: null }).then((answer) => {
        const found = answer.status === "done" ? (answer.value.operand?.replaceAll("\\operatorname{Erf}", "\\operatorname{erf}") ?? null) : null;
        this.engine.learn(key, found);
        this.learned.set(key, found);
        this.refresh();
      }).catch((error: unknown) => console.error("An integral could not be worked out", error)).finally(() => {
        this.awaiting -= 1;
      });
    }
  }

  // -------------------------------------------------------------- view

  setSize(size: Size): void {
    if (size.width === this.size.width && size.height === this.size.height) return;
    const isFirst = this.size.width === 0;
    const before = this.size;
    this.size = size;
    if (this.store.graph.settings.isLocked) this.view = isFirst ? covering(this.view, size) : squared({ x: around(this.view.x, (spanOf(this.view.x) * size.width) / before.width), y: this.view.y }, size);
    this.window = null;
    this.request();
    this.paint();
  }
  /** One that is final is kept at once, rather than when it has been still for a moment. */
  setView(view: View, isFinal = false): void {
    if (!isSoundView(view)) return;
    this.view = view;
    this.request();
    this.paint();
    if (isFinal) return this.saveView();
    clearTimeout(this.viewTimer);
    this.viewTimer = setTimeout(() => this.saveView(), VIEW_SAVED_MS);
  }
  private saveView(): void {
    clearTimeout(this.viewTimer);
    this.viewTimer = undefined;
    if (this.store.graph.view !== this.view) this.store.setView(this.view);
    this.notify();
  }
  pan(dx: number, dy: number): void {
    this.setView(panned(this.view, dx, dy));
  }
  zoom(factor: number, at = { x: (this.view.x[0] + this.view.x[1]) / 2, y: (this.view.y[0] + this.view.y[1]) / 2 }, only: "x" | "y" | null = null): void {
    this.setView(zoomed(this.view, only === "y" ? 1 : factor, only === "x" ? 1 : factor, at));
  }
  /** Shows a part of the graph, all of it, with equal scales if those are kept. */
  show(view: View): void {
    this.setView(this.store.graph.settings.isLocked && this.size.width > 0 ? covering(view, this.size) : view);
  }
  goHome(): void {
    this.show(this.store.graph.home);
  }

  // ----------------------------------------------------------- sliders

  slider(id: string): Slider | null {
    const statement = this.statement(id);
    if (!statement || statement.slider === null || statement.defines?.as !== "variable") return null;
    const { fields, slider: value } = statement;
    const reach = Math.abs(value) <= DEFAULT_MAX ? DEFAULT_MAX : roundUp(Math.abs(value));
    let [min, max] = [fields.min ?? Math.min(-reach, DEFAULT_MIN), fields.max ?? Math.max(reach, DEFAULT_MAX)];
    if (!(max > min)) [min, max] = fields.max === undefined ? [min, min + 2 * DEFAULT_MAX] : [max - 2 * DEFAULT_MAX, max];
    const step = fields.step !== undefined && fields.step > 0 ? fields.step : 0;
    return { id, n: statement.defines.name, value, min, max, step, nudge: step || Math.max(smoothStep(min, max) * 5, 1e-12) };
  }
  private setLive(id: string, value: number): void {
    const head = this.latexOf(id).split("=")[0]!;
    this.live.set(id, `${head}=${numberLatex(value)}`);
  }
  /** Moves a slider by hand. Nothing is saved until `settle`. */
  slide(id: string, value: number): void {
    const slider = this.slider(id);
    if (!slider || !Number.isFinite(value)) return;
    const held = Math.min(slider.max, Math.max(slider.min, value));
    const next = stepped(held, slider.min, slider.step || smoothStep(slider.min, slider.max));
    this.setLive(id, slider.step ? Math.min(slider.max, next) : next);
    this.clock.nudge(id, next);
    this.refreshSoon();
  }
  /** Writes what was moving into the document, as one step that can be undone. */
  settle(ids: readonly string[] = [...this.live.keys()], isQuiet = false): void {
    const patches = new Map<string, (item: Item) => Item>();
    for (const id of ids) {
      const latex = this.live.get(id);
      if (latex === undefined || this.clock.isRunning(id)) continue;
      patches.set(id, (item) => (item.type === "expression" ? { ...item, latex } : item));
    }
    // Cleared only once it is written, so that nothing jumps back in between.
    this.store.updateAll(patches, { isQuiet });
    for (const id of patches.keys()) this.live.delete(id);
    if (patches.size > 0) this.refreshSoon();
  }
  /** Gives a letter an exact value, as when it is typed. */
  setSlider(id: string, value: number): void {
    const item = this.store.item(id);
    if (item?.type !== "expression" || !Number.isFinite(value)) return;
    this.live.delete(id);
    this.clock.nudge(id, value);
    this.store.update<Expression>(id, { latex: `${item.latex.split("=")[0]}=${numberLatex(value)}` }, { tag: `${id}/value` });
  }
  /** Lines for letters that have no value yet, all at once. */
  makeSliders(names: readonly string[], after: string): void {
    const { items } = this.store;
    let color = nextColor(items);
    const made = names.map((n) => {
      const item = newExpression({ latex: `${nameLatex(n).trim()}=1`, color });
      color = nextColor([...items, item]);
      return item;
    });
    this.store.add(made, after);
  }

  // ------------------------------------------------------------ points

  /** Which coordinates of a point can be moved. */
  movable(handle: Handle): readonly [boolean, boolean] {
    if (handle.kind === "point") {
      const movers = this.statement(handle.id)?.movers;
      return movers ? [movers[0] !== null, movers[1] !== null] : [false, false];
    }
    const table = this.store.item(handle.id);
    if (table?.type !== "table") return [false, false];
    const canType = (index: number) => {
      const column = table.columns[index];
      return column !== undefined && isTyped(column) && isPlainNumber(column.cells[handle.row] ?? "");
    };
    return [canType(0), canType(table.columns.findIndex((c) => c.id === handle.column))];
  }
  /** Moves a point as far as what it depends on lets it go. */
  movePoint(handle: Handle, x: number, y: number): void {
    const perPixel = [spanOf(this.view.x) / Math.max(1, this.size.width), spanOf(this.view.y) / Math.max(1, this.size.height)] as const;
    const to = [toPixel(x, perPixel[0]), toPixel(y, perPixel[1])] as const;
    const can = this.movable(handle);
    if (handle.kind === "cell") {
      this.store.update<TableItem>(handle.id, ({ columns }) => ({
        columns: columns.map((column, i) => {
          const at = i === 0 && can[0] ? to[0] : column.id === handle.column && can[1] ? to[1] : null;
          return at === null ? column : { ...column, cells: column.cells.map((cell, row) => (row === handle.row ? String(at) : cell)) };
        }),
      }), { tag: `${handle.id}/${handle.column}/${handle.row}` });
      return;
    }
    const statement = this.statement(handle.id);
    const now = statement?.value as Pt | undefined;
    if (!statement?.movers || !now) return;
    const written = [null, null] as [string | null, string | null];
    statement.movers.forEach((mover, i) => {
      if (!mover) return;
      if (mover.by === "own") written[i] = numberLatex(to[i]!);
      else {
        const owner = this.engine.ownerOf(mover.n);
        const slider = owner ? this.slider(owner) : null;
        if (slider) this.slide(slider.id, slider.value + (to[i]! - now[i]!) / mover.perStep);
      }
    });
    if (written.some((text) => text !== null)) {
      const latex = this.latexOf(handle.id);
      const body = statement.node?.t === "rel" ? statement.node.args[1] : statement.node;
      if (body?.t !== "tuple") return;
      const parts = body.items.map((item, i) => written[i] ?? toLatex(item));
      const head = statement.defines && latex.includes("=") ? `${latex.split("=")[0]}=` : "";
      this.live.set(handle.id, `${head}\\left(${parts.join(",")}\\right)`);
    }
    this.refreshSoon();
  }

  // ----------------------------------------------------------- actions

  /** What clicking something does, if it does anything. */
  changesOf(id: string): Change[] | null {
    const statement = this.statement(id);
    return statement?.type?.kind === "action" && !statement.problem ? ((statement.type.list ? (statement.value as Change[][]).flat() : statement.value) as Change[]) : null;
  }
  /** Carries out an action: every new value is worked out from the values before it. */
  perform(id: string): void {
    const changes = this.changesOf(id);
    if (!changes) return;
    const patches = new Map<string, (item: Item) => Item>();
    for (const { n, value, type } of changes) {
      const owner = this.engine.ownerOf(n);
      if (!owner) continue;
      const table = this.store.items.find((item) => item.type === "table" && item.columns.some((c) => c.id === owner));
      if (table) {
        const cells = (type.list ? (value as readonly unknown[]) : [value]).map((v) => (typeof v === "number" && !Number.isNaN(v) ? String(v) : ""));
        const before = patches.get(table.id);
        patches.set(table.id, (item) => {
          const old = (before?.(item) ?? item) as TableItem;
          return { ...old, columns: old.columns.map((c) => (c.id === owner ? { ...c, cells } : c)) };
        });
        continue;
      }
      const latex = `${nameLatex(n).trim()}=${valueLatex(value, type)}`;
      this.live.delete(owner);
      if (typeof value === "number") this.clock.nudge(owner, value);
      patches.set(owner, (item) => (item.type === "expression" ? { ...item, latex } : item));
    }
    this.store.updateAll(patches, { tag: `action/${id}` });
    if (this.lines.some((line) => line.kind === "line" && line.latex.includes("random"))) this.store.shuffle();
  }
  isRepeating(id: string): boolean {
    return this.repeats.has(id);
  }
  /** Carries out an action again and again, until it is told to stop. */
  repeat(id: string, every: number | null): void {
    clearInterval(this.repeats.get(id));
    this.repeats.delete(id);
    if (every !== null) {
      const run = () => {
        if (this.changesOf(id)) this.perform(id);
        else this.repeat(id, null);
      };
      this.repeats.set(id, setInterval(run, Math.max(30, every)));
    }
    this.notify();
  }

  /** Adds a line under another one, in a colour of its own, and selects it. */
  addLine(latex: string, after: string | null = this.selected ?? this.store.items.at(-1)?.id ?? null, given: Partial<Expression> = {}): string {
    const item = newExpression({ latex, color: nextColor(this.store.items, after), id: createId("gi"), ...given });
    this.store.add([item], after);
    return item.id;
  }
}

const around = ([a, b]: readonly [number, number], width: number): [number, number] => [(a + b - width) / 2, (a + b + width) / 2];
/** The next of 20, 50, 100, 200, … that is no smaller. */
export function roundUp(v: number): number {
  const power = 10 ** Math.floor(Math.log10(v));
  const lead = v / power;
  return Number(((lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 5 ? 5 : 10) * power).toPrecision(3));
}
