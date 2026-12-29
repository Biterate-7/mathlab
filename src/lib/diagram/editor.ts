import { createStore, type StoreApi } from "zustand/vanilla";
import { awayFromSegment, boxAround, boxCentre, distance, heading, minus, plus, positive, type Box, type Pt } from "./geometry";
import { findIn, seenIn } from "./describe";
import { clearWays, gridStep, labelsOf, marksOf, spot, windowOf, type DrawnLabel, type Setting } from "./draw";
import {
  Draft, boundsOfAll, canMove, canStretch, copied, edited, grouped, grownBy, hidden, holdersOf, isPullable, labelled, layered, locked, movedBy, named, pointMoved, removed, sideMoved, standingOn, turnedBy, ungrouped,
  styled, related, unrelated, withGroups, withRadius, type Layer, type NewConstraint,
} from "./edit";
import { measureSet } from "./measure";
import { DEFAULT_VIEW, idIn, isModel, newDiagram, sideIn, type Style, type Diagram, type DiagramObject, type Label, type Model, type Parts, type View } from "./model";
import { MODELS, gripPulled, slotWritten, textSize, type Grip, type ModelName, type Slot, drawModel } from "./models";
import { caught, gripAt, hitsAt, idsInside, labelAt, levelled, slotAt, snapAt, type Hit, type Looking, type Pointer, type Snap } from "./pick";
import { drawnAs, readStroke, type ReadingOption } from "./recognise";
import { canMap, hasInside, lineAt, resolve, type Resolved } from "./resolve";
import { shadedAs } from "./shade";
import { TOOLS, initialOptions, sketchOf, stepsOf, type OptionValue, type Picked, type ToolId, type Want } from "./tools";

/**
 * Everything that happens on one diagram between a pointer going down and a
 * change being kept. It knows nothing of the page it is on: places come in as
 * pixels from the origin of the plane, and changes go out through its host, so
 * the whole of it can be tried without a screen.
 */
export interface Host {
  read(): Diagram | null;
  /** Keeps a change as one step that can be taken back. */
  write(label: string, change: Partial<Pick<Diagram, "objects" | "constraints" | "settings">>): unknown;
  /** Keeps what part of the plane is in view, which isn’t a step. */
  look(view: View): void;
  undo(): void;
  redo(): void;
}

/** What came of some written instructions. */
export interface Carried {
  diagram: Diagram;
  selection: readonly string[];
  recent: readonly string[];
  made: readonly string[];
  isFitted: boolean;
}

export type Mode = "select" | "pan" | "pen" | "eraser" | "text" | ToolId;
export type HandleName = "nw" | "ne" | "se" | "sw" | "turn";
/** What is being typed in, on the drawing itself. */
export type Writing =
  | { kind: "text"; id: string }
  | { kind: "new-text"; at: Pt }
  | { kind: "name"; id: string }
  | { kind: "label"; id: string; part: string }
  | { kind: "slot"; id: string; key: string };

export interface EditorState {
  mode: Mode;
  /** What is set beside each tool, kept while the page is open. */
  options: Partial<Record<Mode, Record<string, OptionValue>>>;
  picks: Picked[];
  /** Where the next point would go. */
  hover: Snap | null;
  /** The object or side the pointer is over. */
  under: string | null;
  /** Objects, or sides of them. */
  selection: string[];
  /** The diagram as it would be if the pointer were let go now. */
  draft: Parts | null;
  /** The objects of the draft that aren't kept yet. */
  ghosts: ReadonlySet<string>;
  marquee: Box | null;
  /** What a drawing was read as, with what else it could be. `chosen` is null for the drawing itself. */
  chip: { options: ReadingOption[]; chosen: number | null; before: Parts; drawn: Parts; near: number } | null;
  problem: string | null;
  note: string | null;
  writing: Writing | null;
  /** While something is being moved, turned or pulled. */
  isDragging: boolean;
  /** Where the eraser is, in pixels from the origin. */
  pointer: Pt | null;
  /** Where the view has got to while it is moving, before it is kept. */
  view: View | null;
}

const QUIET: Omit<EditorState, "mode" | "options" | "selection" | "view"> = {
  picks: [], hover: null, under: null, draft: null, ghosts: new Set(), marquee: null, chip: null, problem: null, note: null, writing: null, isDragging: false, pointer: null,
};
const ERASER_OPTIONS = { what: "everything" } as const;
/** How far a pointer moves, in pixels, before it is dragging and not just clicking. */
const DRAGS = 4;
/** The size of the eraser, in pixels. */
export const ERASER = 9;
/** How far the frame round what is chosen stands off it, which leaves room for the names of points. */
export const FRAME_GAP = 24;
export const TURN_GAP = 22;

export interface Press {
  /** Pixels from the origin, with y going down. */
  at: Pt;
  pointer: Pointer;
  isShift?: boolean;
  isCtrl?: boolean;
  pressure?: number;
}

/** What a press on the drawing turned out to be the start of. */
type Gesture =
  | { kind: "point"; id: string; start: Parts }
  | { kind: "move"; ids: Set<string>; start: Parts; anchor: Pt | null }
  | { kind: "side"; id: string; side: number; start: Parts }
  | { kind: "edge"; id: string; start: Parts }
  | { kind: "handle"; handle: HandleName; ids: Set<string>; box: Box; start: Parts }
  | { kind: "grip"; id: string; key: string; start: Parts }
  | { kind: "label"; label: DrawnLabel; start: Parts }
  | { kind: "marquee"; kept: string[] }
  | { kind: "tool" }
  | { kind: "erase"; start: Parts }
  | { kind: "ink" };

/** Stands in for a diagram that has just been deleted. */
const NOTHING = newDiagram();
const same = (a: Parts, b: Parts) => a.objects === b.objects && a.constraints === b.constraints;

export class Editor {
  readonly store: StoreApi<EditorState> = createStore(() => ({ mode: "select" as Mode, options: {}, selection: [], view: null, ...QUIET }));
  /** The line being drawn, on the plane. It is drawn without going through the store, which would be too slow. */
  ink: [number, number, number][] = [];
  private readonly inkListeners = new Set<() => void>();
  private gesture: Gesture | null = null;
  private press: { from: Pt; hit: Hit | null; hasMoved: boolean; wasSelected: boolean } | null = null;
  private last: { parts: Parts; resolved: Resolved } | null = null;
  /** What was made last, which is what an instruction means when nothing is chosen. */
  recent: string[] = [];

  constructor(private readonly host: Host) {}

  /** How large the drawing is on the page, in pixels. */
  size = { width: 640, height: 480 };
  resize(width: number, height: number): void {
    this.size = { width, height };
  }
  private saving: ReturnType<typeof setTimeout> | undefined;

  // --------------------------------------------------------------- view

  look(view: View): void {
    const scale = Math.min(MOST_SCALE, Math.max(LEAST_SCALE, view.scale));
    this.set({ view: { ...view, scale } });
    clearTimeout(this.saving);
    this.saving = setTimeout(() => this.keepView(), SAVE_PAUSE_MS);
  }
  /** Keeps the view now, as when the page is being left. */
  keepView(): void {
    clearTimeout(this.saving);
    const { view } = this.state;
    if (!view) return;
    this.host.look(view);
    this.set({ view: null });
  }
  panBy(x: number, y: number): void {
    const { view } = this.diagram;
    this.look({ ...view, x: view.x - x / view.scale, y: view.y + y / view.scale });
  }
  /** Zooms about a place on the drawing, in pixels from its middle. */
  zoomBy(factor: number, [x, y]: Pt = [0, 0]): void {
    const { view } = this.diagram;
    const scale = Math.min(MOST_SCALE, Math.max(LEAST_SCALE, view.scale * factor));
    this.look({ scale, x: view.x + x / view.scale - x / scale, y: view.y - y / view.scale + y / scale });
  }
  /** Shows everything there is, or the usual view if there is nothing. */
  fit(): void {
    const { parts, size } = this;
    this.look(fitted(parts, this.resolved(parts), size.width, size.height, this.panel) ?? { ...DEFAULT_VIEW });
  }
  /** How much of a wide drawing the panel for what is chosen lies over, in pixels. */
  private get panel(): number {
    return this.state.selection.length > 0 && this.size.width >= WIDE ? PANEL : 0;
  }
  /** Brings what was just made into view, if none of it can be seen. */
  /** Moves the view if any of these can't be seen, or what an image is of. The panel can be on either side. */
  private reveal(ids: readonly string[]): void {
    const { view } = this.diagram;
    const sources = ids.flatMap((id) => {
      const object = findIn(this.parts, id);
      return object?.kind === "image" ? [object.of] : [];
    });
    const box = boundsOfAll(this.resolved(this.parts), [...ids, ...sources]);
    if (!box) return;
    const { left, right, bottom, top } = windowOf(view, this.size.width, this.size.height);
    const covered = this.panel / view.scale;
    const isAcross = box.left >= left && box.right <= right && (box.left >= left + covered || box.right <= right - covered);
    if (!isAcross || box.bottom < bottom || box.top > top) this.fit();
  }

  // -------------------------------------------------------------- reading

  get state(): EditorState {
    return this.store.getState();
  }
  get diagram(): Diagram {
    const kept = this.host.read() ?? NOTHING;
    const { view } = this.state;
    return view ? { ...kept, view } : kept;
  }
  /** What is kept, without what is being dragged. */
  get parts(): Parts {
    return this.diagram;
  }
  /** Works out some parts, going on from whatever was worked out last. */
  resolved(parts: Parts): Resolved {
    if (this.last && same(this.last.parts, parts)) return this.last.resolved;
    const resolved = resolve(parts.objects, this.last?.resolved);
    this.last = { parts, resolved };
    return resolved;
  }
  private looking(parts: Parts = this.parts): Looking {
    return { parts, resolved: this.resolved(parts), scale: this.diagram.view.scale };
  }
  private set(change: Partial<EditorState>): void {
    this.store.setState(change);
  }
  /** What is chosen and still there. */
  get selection(): string[] {
    const { objects } = this.parts;
    return this.state.selection.filter((ref) => objects.some((object) => object.id === idIn(ref)));
  }
  get selectedIds(): Set<string> {
    return new Set(this.selection.map(idIn));
  }
  option(mode: Mode = this.state.mode): Record<string, OptionValue> {
    const initial = mode in TOOLS ? initialOptions(TOOLS[mode as ToolId]) : mode === "eraser" ? ERASER_OPTIONS : {};
    return { ...initial, ...this.state.options[mode] };
  }
  /** What the tool in use is waiting for. */
  get ask(): { ask: string; want: Want } | null {
    const { mode, picks } = this.state;
    if (!(mode in TOOLS)) return null;
    return stepsOf(TOOLS[mode as ToolId], picks, this.option())[picks.length] ?? null;
  }

  // ------------------------------------------------------------- keeping

  /** Keeps new parts as one step. */
  keep(label: string, parts: Parts, selection?: readonly string[]): void {
    this.set({ draft: null, ghosts: new Set(), ...(selection ? { selection: [...selection] } : {}) });
    if (!same(parts, this.parts)) this.host.write(label, { objects: parts.objects, constraints: parts.constraints });
  }
  /** Takes a diagram that was worked out from written instructions, as one step. */
  carry(label: string, { diagram, selection, recent, made, isFitted }: Carried): void {
    const { view } = this.diagram;
    this.cancel();
    const { objects, constraints, settings } = diagram;
    // What was made is chosen, and a tool still in use would take the next click for something else.
    this.set({ mode: selection.length > 0 ? "select" : this.state.mode, selection: [...selection], note: null, problem: null, chip: null });
    this.host.write(label, { objects, constraints, settings });
    this.recent = [...recent];
    if (diagram.view !== view) this.look(diagram.view);
    if (isFitted) this.fit();
    else this.reveal(made);
  }
  setSettings(change: Partial<Diagram["settings"]>): void {
    this.host.write("View changed", { settings: { ...this.diagram.settings, ...change } });
  }
  undo(): void {
    this.cancel();
    this.set({ chip: null });
    this.host.undo();
  }
  redo(): void {
    this.cancel();
    this.set({ chip: null });
    this.host.redo();
  }
  say(note: string | null): void {
    this.set({ note, problem: null });
  }

  // --------------------------------------------------------------- tools

  /** Takes up a tool. What is chosen already answers the first things it asks for, if it can. */
  use(mode: Mode): void {
    const { selection } = this;
    this.gesture = null;
    this.set({ ...QUIET, mode, selection: mode === "select" || mode === "pan" ? selection : [] });
    if (!(mode in TOOLS)) return;
    const tool = TOOLS[mode as ToolId];
    const picks: Picked[] = [];
    const looking = this.looking();
    for (const ref of selection) {
      const step = stepsOf(tool, picks, this.option())[picks.length];
      const pick = step && step.want !== "place" ? this.answer(step.want, { ref, looking }) : null;
      if (!pick) break;
      picks.push(pick);
    }
    this.set({ picks });
    // With something still to be set, such as how far to move it, that comes before it is done.
    if (this.isReady && !tool.options) this.finish(picks);
    else this.preview();
  }

  /** Whether everything a tool asks for was chosen before it was taken up, so that only a word is needed. */
  get isReady(): boolean {
    const { mode, picks } = this.state;
    return mode in TOOLS && picks.length > 0 && this.isAnswered(picks);
  }
  confirm(): void {
    if (this.isReady) this.finish(this.state.picks);
  }

  setOption(key: string, value: OptionValue): void {
    const { mode, options } = this.state;
    this.set({ options: { ...options, [mode]: { ...options[mode], [key]: value } }, problem: null });
    this.preview();
  }

  /** Whether something that is there already is what a step asks for. */
  private answer(want: Want, { ref, looking }: { ref: string; looking: Looking }): Picked | null {
    const { get } = looking.resolved;
    const id = idIn(ref);
    const shown = get(id);
    const object = findIn(looking.parts, id);
    if (!shown || !object) return null;
    const line = lineAt(get, ref);
    const take = (chosen: string, at: Pt): Picked => ({ ref: chosen, snap: { kind: "free", at } });
    const isSide = sideIn(ref) !== null;
    switch (want) {
      case "line": case "mirror": return line && (isSide || shown.kind === "line") ? take(ref, line.a) : null;
      case "point-or-line": return line && (isSide || shown.kind === "line") ? take(ref, line.a) : shown.kind === "circle" ? take(id, shown.c) : null;
      case "circle": return shown.kind === "circle" || shown.kind === "arc" ? take(id, shown.c) : null;
      case "curve": return (line && (isSide || shown.kind === "line")) || ["circle", "ellipse", "arc", "curve"].includes(shown.kind) ? take(ref, line?.a ?? [0, 0]) : null;
      case "shape": return hasInside(shown) && !isModel(object) ? take(id, [0, 0]) : null;
      case "object": return canMap(shown) ? take(id, [0, 0]) : null;
      default: return null;
    }
  }

  /** What the pointer would choose if it were pressed here. */
  private pickAt(p: Pt, press: Press, want: Want): Picked | string {
    const looking = this.looking();
    const { picks } = this.state;
    const [nearest] = hitsAt(p, looking, press.pointer);
    const snap = this.snap(p, press);
    if (want === "place" || (want === "point-or-line" && snap.kind === "point")) return { snap, ref: null };
    if (want === "on-circle") {
      const on = snap.kind === "on" && ["circle", "arc"].includes(this.resolved(looking.parts).get(idIn(snap.of))?.kind ?? "");
      const isPointOnOne = snap.kind === "point" && looking.parts.objects.some((o) => o.kind === "point" && o.id === snap.id && o.at.by === "on");
      return on || isPointOnOne ? { snap, ref: null } : "Choose a place on the edge of a circle.";
    }
    const hits = hitsAt(p, looking, press.pointer, (object) => object.kind !== "point" || want === "object");
    // A line that has been chosen already isn't the second one.
    for (const hit of hits.toSorted((a, b) => Number(picks.some((pick) => pick.ref === a.ref)) - Number(picks.some((pick) => pick.ref === b.ref)))) {
      if (hit.isInside && ["line", "mirror", "curve", "point-or-line"].includes(want)) continue;
      const answer = this.answer(want, { ref: want === "circle" || want === "shape" || want === "object" ? hit.id : hit.ref, looking });
      if (answer) return { ...answer, snap: { kind: "free", at: p } };
    }
    if (want === "mirror" && this.diagram.settings.hasAxes) {
      const near = 8 / looking.scale;
      if (Math.abs(p[1]) < near) return { snap, ref: "x-axis" };
      if (Math.abs(p[0]) < near) return { snap, ref: "y-axis" };
    }
    if (want === "point-or-line") return { snap, ref: null };
    const problems: Partial<Record<Want, string>> = { line: "Choose a line, or a side of a shape.", mirror: "Choose a line, or a side of a shape.", circle: "Choose a circle or an arc.", curve: "Choose a line, a side, a circle or a graph.", shape: "Choose a closed shape.", object: nearest && isModel(findIn(looking.parts, nearest.id)!) ? "A model can’t be transformed." : "Choose something that is drawn." };
    return problems[want] ?? "Choose something else.";
  }

  private snap(p: Pt, { pointer, isShift, isCtrl }: Press, except?: ReadonlySet<string>): Snap {
    const { settings } = this.diagram;
    const before = this.state.picks.findLast((pick) => pick.ref === null);
    if (isShift && before) return { kind: "free", at: levelled(before.snap.at, p) };
    // Ctrl lets a point go anywhere, however near something else is.
    if (isCtrl) return { kind: "free", at: p };
    return snapAt(p, { ...this.looking(), isSnapping: settings.isSnapping, pointer, except });
  }

  private isAnswered(picks: readonly Picked[]): boolean {
    const tool = TOOLS[this.state.mode as ToolId];
    return !tool.isOpen && picks.length >= stepsOf(tool, picks, this.option()).length;
  }

  /** Whether choosing this place again closes the shape being drawn. */
  private isClosing(snap: Snap): boolean {
    const { mode, picks } = this.state;
    const [first] = picks;
    return mode in TOOLS && TOOLS[mode as ToolId].isOpen === true && picks.length >= 3 && first !== undefined && distance(first.snap.at, snap.at) * this.diagram.view.scale < 10;
  }

  private choose(p: Pt, press: Press): void {
    if (this.isReady) {
      // Pressing what is chosen already says to go ahead with it. Anything else is chosen instead.
      const [first] = stepsOf(TOOLS[this.state.mode as ToolId], [], this.option());
      const again = first && this.pickAt(p, press, first.want);
      if (again && typeof again !== "string" && again.ref === this.state.picks[0]!.ref) {
        this.confirm();
        return;
      }
      this.set({ picks: [], draft: null, ghosts: new Set() });
    }
    const step = this.ask;
    if (!step) return;
    const { picks } = this.state;
    const pick = this.pickAt(p, press, step.want);
    if (typeof pick === "string") {
      this.set({ problem: pick });
      return;
    }
    if (this.isClosing(pick.snap)) {
      this.finish(picks);
      return;
    }
    // The second press of a double click isn’t another corner in the same place.
    if (TOOLS[this.state.mode as ToolId].isOpen && picks.length > 0 && distance(picks.at(-1)!.snap.at, pick.snap.at) * this.diagram.view.scale < 3) return;
    const next = [...picks, pick];
    this.set({ picks: next, problem: null, note: null });
    if (this.isAnswered(next)) this.finish(next);
    else this.preview();
  }

  /** Chooses a place by its coordinates, instead of by pointing. */
  placeAt(at: Pt): void {
    const { mode } = this.state;
    if (mode === "select") this.use("point");
    const step = this.ask;
    if (!step || !["place", "point-or-line"].includes(step.want)) return;
    const { parts } = this;
    const resolved = this.resolved(parts);
    const there = parts.objects.find((object) => {
      const shown = object.kind === "point" ? resolved.get(object.id) : null;
      return shown?.kind === "point" && distance(shown.at, at) < 1e-9;
    });
    const next: Picked[] = [...this.state.picks, { ref: null, snap: there ? { kind: "point", at, id: there.id } : { kind: "free", at } }];
    this.set({ picks: next, problem: null });
    if (this.isAnswered(next)) this.finish(next);
    else this.preview();
  }

  /** Ends a shape that takes any number of corners. */
  close(): void {
    const { mode, picks } = this.state;
    if (mode in TOOLS && TOOLS[mode as ToolId].isOpen && picks.length >= 3) this.finish(picks);
  }

  private making(picks: readonly Picked[]) {
    const { parts } = this;
    return { parts, resolved: this.resolved(parts), picks, options: this.option(), scale: this.diagram.view.scale };
  }

  private finish(picks: readonly Picked[]): void {
    const tool = TOOLS[this.state.mode as ToolId];
    const made = tool.make(this.making(picks));
    if ("problem" in made) {
      // The last choice was the wrong one, so it is the one to make again.
      this.set({ picks: picks.slice(0, -1), draft: null, ghosts: new Set(), problem: made.problem });
      return;
    }
    this.recent = made.ids;
    this.set({ picks: [], problem: null, note: made.note ?? null, hover: null, ...(tool.isOnce ? { mode: "select" as Mode } : {}) });
    this.keep(tool.done, made.parts, tool.isOnce ? made.ids : []);
  }

  /** Shows what would be made if the pointer were pressed where it is. */
  private preview(): void {
    const { mode, picks, hover } = this.state;
    if (!(mode in TOOLS)) return;
    const tool = TOOLS[mode as ToolId];
    const step = this.ask;
    const waits = step && ["place", "point-or-line", "on-circle"].includes(step.want);
    const next = hover && waits && !this.isClosing(hover) ? [...picks, { snap: hover, ref: null }] : picks;
    const isWhole = next.length > 0 && next.length >= (tool.isOpen ? 3 : stepsOf(tool, next, this.option()).length);
    const { parts } = this;
    // Shading and labels change what is there already, which would flicker under the pointer.
    if (["shade", "length", "gradient", "area", "perimeter", "coordinates", "point", "compare", "symmetry"].includes(mode) && next.length < 2) {
      this.set({ draft: null, ghosts: new Set() });
      return;
    }
    const made = isWhole ? tool.make(this.making(next)) : null;
    const draft = made && !("problem" in made) ? made.parts : next.length > 1 ? sketchOf(parts, next) : null;
    const known = new Set(parts.objects.map((object) => object.id));
    this.set({ draft, ghosts: new Set(draft?.objects.flatMap((object) => (known.has(object.id) ? [] : [object.id]))) });
  }

  // ------------------------------------------------------------- pointer

  private plane([x, y]: Pt): Pt {
    const { scale } = this.diagram.view;
    return [x / scale, -y / scale];
  }

  down(press: Press): void {
    const p = this.plane(press.at);
    const { mode, writing } = this.state;
    if (writing) this.set({ writing: null });
    this.set({ chip: null, problem: null });
    this.press = { from: p, hit: null, hasMoved: false, wasSelected: false };
    if (mode === "pen") {
      this.gesture = { kind: "ink" };
      this.ink = [[...p, press.pressure ?? 0.5]];
      this.tellInk();
    } else if (mode === "eraser") {
      this.gesture = { kind: "erase", start: this.parts };
      this.erase(p);
    } else if (mode === "text") {
      const [hit] = hitsAt(p, this.looking(), press.pointer, (object) => object.kind === "text");
      this.set({ mode: "select", writing: hit ? { kind: "text", id: hit.id } : { kind: "new-text", at: this.snap(p, press).at } });
      this.gesture = null;
    } else if (mode === "select") this.gesture = this.grab(p, press);
    else if (mode in TOOLS) {
      this.gesture = { kind: "tool" };
      this.choose(p, press);
    }
  }

  /** Decides what a press on the drawing takes hold of. */
  private grab(p: Pt, press: Press): Gesture {
    const { parts, selectedIds, selection } = this;
    const looking = this.looking();
    const { scale } = looking;
    const handle = this.handleAt(press.at, press.pointer);
    if (handle) return { kind: "handle", handle, ids: selectedIds, box: this.frame()!.box, start: parts };
    const only = selection.length === 1 ? findIn(parts, idIn(selection[0]!)) : undefined;
    if (only && isModel(only) && !only.isLocked) {
      const grip = gripAt(drawModel(only, scale).grips, press.at, press.pointer);
      if (grip) return { kind: "grip", id: only.id, key: grip.key, start: parts };
    }
    const hits = hitsAt(p, looking, press.pointer);
    // A corner of what is chosen comes before a point of something else that lies as near.
    const own = new Set(parts.objects.flatMap((object) => (selectedIds.has(object.id) && object.kind === "polygon" ? object.points : [])));
    const hit = hits.find((h) => own.has(h.id)) ?? hits[0];
    const isOnPoint = hit !== undefined && findIn(parts, hit.id)?.kind === "point";
    const label = isOnPoint ? null : labelAt(press.at, this.labels());
    if (label) return { kind: "label", label, start: parts };
    if (!hit) {
      const kept = press.isShift ? selection : [];
      this.set({ selection: kept, note: null });
      return { kind: "marquee", kept };
    }
    const wasSelected = selectedIds.has(hit.id);
    this.press = { ...this.press!, hit, wasSelected };
    const object = findIn(parts, hit.id)!;
    if (press.isShift || press.isCtrl) {
      // A side of a shape that is chosen can be added to it by itself.
      const ref = wasSelected && sideIn(hit.ref) !== null ? hit.ref : hit.id;
      const without = selection.filter((one) => one !== ref);
      const whole = sideIn(ref) !== null ? without.filter((one) => one !== hit.id) : without;
      this.set({ selection: selection.includes(ref) ? without : [...whole, ref] });
      return { kind: "move", ids: this.selectedIds, start: parts, anchor: this.anchorOf(parts, this.selectedIds) };
    }
    if (object.kind === "point" && !(wasSelected && selection.length > 1)) {
      if (!own.has(object.id)) this.set({ selection: [object.id], note: null });
      return { kind: "point", id: object.id, start: parts };
    }
    const isAlone = selectedIds.size === 1 && wasSelected;
    if (isAlone && object.kind === "polygon" && sideIn(hit.ref) !== null) return { kind: "side", id: object.id, side: sideIn(hit.ref)!, start: parts };
    if (isAlone && !hit.isInside && object.kind === "circle" && object.radius.by !== "touching" && !parts.constraints.some((c) => c.kind === "radius" && c.of === object.id)) return { kind: "edge", id: object.id, start: parts };
    if (!wasSelected) this.set({ selection: [...withGroups(parts, [hit.id])], note: null });
    const ids = this.selectedIds;
    return { kind: "move", ids, start: parts, anchor: this.anchorOf(parts, ids) };
  }

  /** The place that catches on the grid while something is moved. */
  private anchorOf(parts: Parts, ids: ReadonlySet<string>): Pt | null {
    const resolved = this.resolved(parts);
    for (const id of holdersOf(parts, ids)) {
      const object = findIn(parts, id);
      const shown = resolved.get(id);
      if (shown?.kind === "point") return shown.at;
      if (object && isModel(object)) return [object.x, object.y];
      if (object?.kind === "text") return [object.x, object.y];
    }
    return null;
  }

  /** Whether a box is being dragged round things. */
  get isBoxing(): boolean {
    return this.gesture?.kind === "marquee";
  }
  get isInking(): boolean {
    return this.gesture?.kind === "ink";
  }

  move(press: Press): void {
    const p = this.plane(press.at);
    if (this.state.mode === "eraser") this.set({ pointer: press.at });
    const { gesture } = this;
    if (!gesture || !this.press) {
      this.hoverAt(p, press);
      return;
    }
    const { scale } = this.diagram.view;
    if (!this.press.hasMoved && distance(p, this.press.from) * scale < (press.pointer === "touch" ? DRAGS * 2 : DRAGS)) return;
    this.press.hasMoved = true;
    if (gesture.kind === "ink") {
      this.ink.push([...p, press.pressure ?? 0.5]);
      this.tellInk();
      return;
    }
    if (gesture.kind === "erase") this.erase(p);
    else if (gesture.kind === "tool") this.hoverAt(p, press);
    else if (gesture.kind === "marquee") {
      const { from } = this.press;
      const marquee = { left: Math.min(from[0], p[0]), right: Math.max(from[0], p[0]), bottom: Math.min(from[1], p[1]), top: Math.max(from[1], p[1]) };
      const found = idsInside(marquee, this.looking());
      this.set({ marquee, selection: [...new Set([...gesture.kept, ...this.withoutCorners(found)])] });
    } else {
      const next = this.pulled(gesture, p, press);
      this.set({ isDragging: true, ...(next ? { draft: next } : {}) });
    }
  }

  /** Leaves out the corners of shapes that were chosen whole, which would only be in the way. */
  private withoutCorners(ids: readonly string[]): string[] {
    const { parts } = this;
    const found = new Set(ids);
    const held = new Set(parts.objects.flatMap((object) => (found.has(object.id) && object.kind !== "point" ? [...holdersOf(parts, [object.id])].filter((id) => id !== object.id) : [])));
    return ids.filter((id) => !held.has(id));
  }

  private pulled(gesture: Gesture, p: Pt, press: Press): Parts | null {
    const { from } = this.press!;
    const { settings, view } = this.diagram;
    const { minor } = gridStep(view.scale);
    const isCatching = settings.isSnapping && !press.isCtrl;
    switch (gesture.kind) {
      case "point": {
        const { start, id } = gesture;
        const point = findIn(start, id);
        if (!isPullable(point)) return null;
        if (press.isShift && point.at.by === "free") return pointMoved(start, id, levelled([point.at.x, point.at.y], p));
        // It can't be put on something that would then follow it.
        const snap = this.snap(p, { ...press, isShift: false }, standingOn(start, [id]));
        return pointMoved(start, id, snap.at);
      }
      case "move": {
        let by = minus(p, from);
        if (press.isShift) by = Math.abs(by[0]) > Math.abs(by[1]) ? [by[0], 0] : [0, by[1]];
        const { anchor } = gesture;
        if (isCatching && anchor) {
          const to = plus(anchor, by);
          by = [by[0] === 0 ? 0 : caught(to[0], minor) - anchor[0], by[1] === 0 ? 0 : caught(to[1], minor) - anchor[1]];
        }
        return movedBy(gesture.start, gesture.ids, by);
      }
      case "side": {
        const shown = this.resolved(gesture.start).get(gesture.id);
        if (shown?.kind !== "polygon") return null;
        const corner = shown.points[gesture.side]!;
        const to = plus(corner, minus(p, from));
        return sideMoved(gesture.start, gesture.id, gesture.side, minus(isCatching ? [caught(to[0], minor), caught(to[1], minor)] : to, corner));
      }
      case "edge": {
        const shown = this.resolved(gesture.start).get(gesture.id);
        if (shown?.kind !== "circle") return null;
        const r = distance(shown.c, p);
        return withRadius(gesture.start, gesture.id, isCatching ? Math.max(minor, caught(r, minor)) : r);
      }
      case "handle": return this.stretched(gesture, p, press);
      case "grip": return edited(gesture.start, new Set([gesture.id]), (object) => (isModel(object) ? gripPulled(object, gesture.key, press.at, view.scale) : object));
      case "label": {
        const { label } = gesture;
        const [dx, dy] = [press.at[0] - from[0] * view.scale, press.at[1] + from[1] * view.scale];
        const old = findIn(gesture.start, label.id)?.labels[label.part];
        return labelled(gesture.start, label.id, label.part, { dx: (old?.dx ?? 0) + dx, dy: (old?.dy ?? 0) + dy });
      }
      default: return null;
    }
  }

  private stretched({ handle, ids, box, start }: Extract<Gesture, { kind: "handle" }>, p: Pt, press: Press): Parts | null {
    const { from } = this.press!;
    if (handle === "turn") {
      const c = boxCentre(box);
      let turn = heading(c, p) - heading(c, from);
      if (press.isShift) turn = Math.round(turn / (Math.PI / 12)) * (Math.PI / 12);
      else if (this.diagram.settings.isSnapping && !press.isCtrl) {
        // A quarter of a turn is easy to stop at.
        const quarters = Math.round(turn / (Math.PI / 2)) * (Math.PI / 2);
        if (Math.abs(positive(turn - quarters + Math.PI) - Math.PI) < 0.05) turn = quarters;
      }
      return turnedBy(start, ids, c, turn);
    }
    const [isLeft, isTop] = [handle.endsWith("w"), handle.startsWith("n")];
    const about: Pt = [isLeft ? box.right : box.left, isTop ? box.bottom : box.top];
    const corner: Pt = [isLeft ? box.left : box.right, isTop ? box.top : box.bottom];
    let to = plus(corner, minus(p, from));
    if (this.diagram.settings.isSnapping && !press.isCtrl) {
      const { minor } = gridStep(this.diagram.view.scale);
      to = [caught(to[0], minor), caught(to[1], minor)];
    }
    const by = (axis: 0 | 1) => (Math.abs(corner[axis] - about[axis]) < 1e-9 ? null : (to[axis] - about[axis]) / (corner[axis] - about[axis]));
    const [kx, ky] = [by(0), by(1)];
    if (kx === null || ky === null || press.isShift || !canStretch(start, ids)) {
      const k = Math.max(kx ?? 0, ky ?? 0);
      return k < 0.02 ? null : grownBy(start, ids, about, [k, k]);
    }
    return kx < 0.02 || ky < 0.02 ? null : grownBy(start, ids, about, [kx, ky]);
  }

  up(press: Press): void {
    const { gesture } = this;
    const pressed = this.press;
    this.gesture = null;
    this.press = null;
    if (!gesture || !pressed) return;
    const p = this.plane(press.at);
    this.set({ isDragging: false, marquee: null });
    if (gesture.kind === "ink") this.finishInk();
    else if (gesture.kind === "erase") {
      const { draft } = this.state;
      if (draft) this.keep("Rubbed out", draft);
    } else if (gesture.kind === "tool") {
      // Pressing, dragging and letting go chooses two places in one movement.
      const step = this.ask;
      if (pressed.hasMoved && this.state.picks.length > 0 && step && ["place", "on-circle"].includes(step.want) && !TOOLS[this.state.mode as ToolId]?.isOpen) this.choose(p, press);
    } else if (pressed.hasMoved) {
      const { draft } = this.state;
      if (draft) this.keep(CALLED[gesture.kind] ?? "Shape moved", draft);
    } else if (pressed.hit && pressed.wasSelected && !press.isShift && !press.isCtrl) this.narrow(pressed.hit);
  }

  /** A second click on something chosen goes to the one part of it, or out of its group. */
  private narrow(hit: Hit): void {
    const { parts, selection } = this;
    if (selection.length > 1) this.set({ selection: [...withGroups(parts, [hit.id])] });
    else if (sideIn(hit.ref) !== null) this.set({ selection: [hit.ref] });
    else if (selection[0] !== hit.id) this.set({ selection: [hit.id] });
  }

  /** Leaves everything as it was before the pointer went down. */
  cancel(): void {
    this.gesture = null;
    this.press = null;
    this.ink = [];
    this.tellInk();
    this.set({ draft: null, ghosts: new Set(), marquee: null, isDragging: false, picks: [], hover: null });
  }

  leave(): void {
    if (this.gesture) return;
    this.set({ hover: null, under: null, pointer: null });
    this.preview();
  }

  private hoverAt(p: Pt, press: Press): void {
    const { mode } = this.state;
    if (mode === "select") {
      const under = this.handleAt(press.at, press.pointer) ? null : (hitsAt(p, this.looking(), press.pointer)[0]?.ref ?? null);
      if (under !== this.state.under) this.set({ under });
      return;
    }
    const step = mode in TOOLS ? this.ask : null;
    if (!step) return;
    const pick = this.pickAt(p, press, step.want);
    if (typeof pick === "string") this.set({ hover: null, under: null });
    else if (pick.ref === null) this.set({ hover: pick.snap, under: pick.snap.kind === "point" ? pick.snap.id : pick.snap.kind === "on" ? pick.snap.of : null });
    else this.set({ hover: null, under: pick.ref });
    this.preview();
  }

  doubleClick({ at, pointer }: Press): void {
    const p = this.plane(at);
    const { mode } = this.state;
    if (mode in TOOLS) {
      this.close();
      return;
    }
    if (mode !== "select") return;
    const { parts } = this;
    const [hit] = hitsAt(p, this.looking(), pointer);
    const object = hit && findIn(parts, hit.id);
    const label = object?.kind === "point" ? null : labelAt(at, this.labels());
    if (label) this.write(label.part === "name" ? { kind: "name", id: label.id } : { kind: "label", id: label.id, part: label.part });
    else if (!hit || !object) this.set({ writing: { kind: "new-text", at: p } });
    else if (object.kind === "text") this.write({ kind: "text", id: object.id });
    else if (object.kind === "point") this.write({ kind: "name", id: object.id });
    else if (isModel(object)) {
      const slot = slotAt(object, at, this.diagram.view.scale);
      if (slot && slot.text !== null) this.write({ kind: "slot", id: object.id, key: slot.key });
    } else if (sideIn(hit.ref) !== null) this.write({ kind: "label", id: object.id, part: `side:${sideIn(hit.ref)}` });
    else if (object.kind === "line") this.write({ kind: "label", id: object.id, part: "length" });
    else if (object.kind === "circle" && !hit.isInside) this.write({ kind: "label", id: object.id, part: "radius" });
  }

  // ----------------------------------------------------------------- ink

  onInk(listener: () => void): () => void {
    this.inkListeners.add(listener);
    return () => this.inkListeners.delete(listener);
  }
  private tellInk(): void {
    for (const listener of this.inkListeners) listener();
  }

  private finishInk(): void {
    const { scale } = this.diagram.view;
    const dots = thinned(this.ink, 1.2 / scale);
    this.ink = [];
    this.tellInk();
    if (dots.length === 0) return;
    const { parts } = this;
    const pen = this.option("pen");
    const style = { ...(pen.color && pen.color !== "ink" ? { color: pen.color as never } : {}), ...(pen.width ? { width: Number(pen.width) } : {}) };
    const draft = new Draft(parts);
    draft.add({ kind: "stroke", dots: dots.map(([x, y, pressure]) => [tidy(x, scale), tidy(y, scale), Math.round(pressure * 100) / 100]), style });
    const drawn = draft.parts;
    this.keep("Line drawn", drawn, []);
    this.recent = [draft.objects.at(-1)!.id];
    const options = this.diagram.settings.isCorrecting ? readStroke(dots, 1 / scale) : [];
    if (options.length === 0) return;
    const near = 14 / scale;
    this.set({ chip: { options, chosen: null, before: parts, drawn, near } });
    this.correct(0);
  }

  /** Puts what a drawing was read as in its place, or with null puts the drawing itself back. */
  correct(chosen: number | null): void {
    const { chip } = this.state;
    if (!chip || chip.chosen === chosen) return;
    if (chosen === null) {
      this.keep("Drawing kept as it was", chip.drawn, []);
      this.set({ chip: { ...chip, chosen } });
      return;
    }
    const { settings, view } = this.diagram;
    const { minor } = gridStep(view.scale);
    const catches = ([x, y]: Pt): Pt => {
      const on = (v: number) => (settings.isSnapping && Math.abs(caught(v, minor) - v) * view.scale < 8 ? caught(v, minor) : v);
      return [on(x), on(y)];
    };
    const { reading } = chip.options[chosen]!;
    const stroke = chip.drawn.objects.at(-1)!;
    const { width, ...style } = stroke.style ?? {};
    const made = drawnAs(chip.before, reading, { near: chip.near, catches, style: { ...style, ...(width && width !== 2.4 ? { width } : {}) } });
    this.recent = made.ids;
    this.keep("Drawing corrected", made.parts, []);
    this.set({ chip: { ...chip, chosen } });
  }

  private erase(p: Pt): void {
    const parts = this.state.draft ?? this.parts;
    const { scale } = this.diagram.view;
    const reach = ERASER / scale;
    const isAll = this.option("eraser").what !== "drawing";
    const looking = this.looking(parts);
    let next = parts;
    const strokes = parts.objects.filter((object) => object.kind === "stroke" && !object.isLocked && object.dots.some(([x, y], i) => awayFromSegment(p, [x, y], pairAt(object.dots, i + 1) ?? [x, y]) < reach));
    if (strokes.length > 0) {
      const draft = new Draft(next);
      for (const stroke of strokes) {
        if (stroke.kind !== "stroke") continue;
        const pieces = rubbed(stroke.dots, p, reach);
        const at = draft.objects.findIndex((object) => object.id === stroke.id);
        const { id, ...rest } = stroke;
        draft.objects.splice(at, 1);
        for (const dots of pieces) draft.add({ ...rest, dots });
        if (pieces.length === 1) draft.objects.at(-1)!.id = id;
      }
      next = draft.parts;
    }
    if (isAll) {
      const hits = hitsAt(p, { ...looking, parts: next }, "mouse", (object) => object.kind !== "stroke" && !object.isLocked).filter((hit) => !hit.isInside || findIn(next, hit.id)?.kind === "text");
      if (hits[0]) next = removed(next, new Set([hits[0].id]));
    }
    if (next !== parts) this.set({ draft: next });
  }

  // ------------------------------------------------------- what is chosen

  select(refs: readonly string[]): void {
    this.set({ mode: "select", picks: [], selection: [...refs], chip: null, note: null, problem: null });
  }
  selectAll(): void {
    this.select(this.withoutCorners(seenIn(this.parts.objects).filter((object) => this.resolved(this.parts).get(object.id)).map((object) => object.id)));
  }

  /** The box round what is chosen, if it can be turned or stretched. */
  frame(parts: Parts = this.state.draft ?? this.parts): { box: Box; canTurn: boolean; canGrow: boolean } | null {
    const { selection } = this;
    if (this.state.mode !== "select" || selection.length === 0 || selection.some((ref) => sideIn(ref) !== null)) return null;
    const ids = this.selectedIds;
    const objects = parts.objects.filter((object) => ids.has(object.id));
    if (objects.every((object) => object.kind === "point" || object.kind === "text" || object.kind === "angle")) return null;
    const holders = holdersOf(parts, ids);
    if (!canMove(parts, holders)) return null;
    const box = boundsOfAll(this.resolved(parts), ids);
    if (!box) return null;
    // Lines have their ends to pull, and an image can only go where its original takes it.
    const isLine = objects.every((object) => object.kind === "line");
    const isImage = objects.some((object) => object.kind === "image" || object.kind === "partition" || object.kind === "region" || object.kind === "curve");
    return { box, canTurn: !isImage && objects.some((object) => !isModel(object) && object.kind !== "circle" && object.kind !== "text"), canGrow: !isLine && !isImage };
  }
  handles(parts?: Parts): { name: HandleName; at: Pt }[] {
    const frame = this.frame(parts);
    if (!frame) return [];
    const { scale } = this.diagram.view;
    const [[left, top], [right, bottom]] = [spot([frame.box.left, frame.box.top], scale), spot([frame.box.right, frame.box.bottom], scale)];
    const g = FRAME_GAP;
    return [
      ...(frame.canGrow ? [{ name: "nw", at: [left - g, top - g] }, { name: "ne", at: [right + g, top - g] }, { name: "se", at: [right + g, bottom + g] }, { name: "sw", at: [left - g, bottom + g] }] as { name: HandleName; at: Pt }[] : []),
      ...(frame.canTurn ? [{ name: "turn" as const, at: [(left + right) / 2, top - g - TURN_GAP] as Pt }] : []),
    ];
  }
  private handleAt(at: Pt, pointer: Pointer): HandleName | null {
    const reach = pointer === "touch" ? 18 : 9;
    return this.handles().find((handle) => distance(handle.at, at) < reach)?.name ?? null;
  }
  gripsShown(): Grip[] {
    const { selection } = this;
    const only = selection.length === 1 ? findIn(this.state.draft ?? this.parts, selection[0]!) : undefined;
    return only && isModel(only) && !only.isLocked && this.state.mode === "select" ? drawModel(only, this.diagram.view.scale).grips : [];
  }

  /** Changes what is chosen, as one step. */
  apply(label: string, make: (parts: Parts, ids: Set<string>) => Parts | null, problem = "That can’t be done without breaking something that has to stay true."): boolean {
    const next = make(this.parts, this.selectedIds);
    if (!next) {
      this.set({ problem });
      return false;
    }
    this.set({ problem: null });
    this.keep(label, next);
    return true;
  }
  remove(): void {
    const ids = this.selectedIds;
    if (ids.size === 0) return;
    const { parts } = this;
    const open = new Set([...ids].filter((id) => !findIn(parts, id)?.isLocked));
    if (open.size === 0) {
      this.set({ problem: "This is locked. Unlock it to delete it." });
      return;
    }
    const next = removed(parts, open);
    const others = parts.objects.filter((object) => !next.objects.some((o) => o.id === object.id) && !open.has(object.id) && (object.kind !== "point" || object.isDot)).length;
    this.set({ problem: null, note: others > 0 ? `${others === 1 ? "Something" : `${others} things`} drawn from it went too.` : null });
    this.keep("Deleted", next, []);
  }
  duplicate(): void {
    const ids = this.selectedIds;
    if (ids.size === 0) return;
    const { minor } = gridStep(this.diagram.view.scale);
    const by = Math.max(minor * 2, minor * Math.round(24 / (minor * this.diagram.view.scale)));
    const made = copied(this.parts, ids, [by, -by]);
    this.keep("Duplicated", made.parts, made.ids);
  }
  copy(): boolean {
    const ids = this.selectedIds;
    if (ids.size === 0) return false;
    copiedLast = { parts: { objects: this.parts.objects, constraints: this.parts.constraints }, ids };
    return true;
  }
  paste(): boolean {
    if (!copiedLast) return false;
    const by = gridStep(this.diagram.view.scale).major / 2;
    const made = copied(copiedLast.parts, copiedLast.ids, [by, -by], this.parts);
    this.keep("Pasted", made.parts, made.ids);
    this.set({ mode: "select" });
    return true;
  }
  group(): void {
    if (this.selectedIds.size > 1) this.apply("Grouped", grouped);
  }
  ungroup(): void {
    this.apply("Ungrouped", ungrouped);
  }
  lock(isLocked: boolean): void {
    this.apply(isLocked ? "Locked" : "Unlocked", (parts, ids) => locked(parts, ids, isLocked));
  }
  hide(): void {
    if (!this.apply("Hidden", (parts, ids) => hidden(parts, ids, true))) return;
    this.set({ selection: [], note: "Hidden. The diagram options can show it again." });
  }
  showHidden(): void {
    this.keep("Shown again", hidden(this.parts, new Set(this.parts.objects.map((object) => object.id)), false));
  }
  layer(to: Layer): void {
    this.apply("Order changed", (parts, ids) => layered(parts, ids, to));
  }

  /** Puts a model in the middle of what is in view. */
  addModel(name: ModelName): void {
    const { view } = this.diagram;
    const { minor } = gridStep(view.scale);
    const draft = new Draft(this.parts);
    const id = draft.add(MODELS[name]([caught(view.x, minor), caught(view.y, minor)]));
    // At a scale far from the usual one it still comes out as large as it does there.
    const size = 40 / view.scale;
    // It goes a little to the left where there is room, so that the panel for it doesn't cover it.
    const middle = view.x - (this.size.width > 640 ? 140 / view.scale : 0);
    draft.objects = draft.objects.map((object) => (object.id === id && isModel(object) ? { ...object, width: object.width * size, height: object.height * size, x: middle - (object.width * size) / 2, y: view.y - (object.height * size) / 2 } : object));
    this.recent = [id];
    this.set({ ...QUIET, mode: "select" });
    this.keep("Model added", draft.parts, [id]);
  }
  /** Changes one object, as one step. */
  change(label: string, id: string, make: (object: DiagramObject) => DiagramObject): void {
    this.keep(label, edited(this.parts, new Set([id]), make));
  }
  changeModel(id: string, make: (model: Model) => Model, label = "Model changed"): void {
    this.change(label, id, (object) => (isModel(object) ? make(object) : object));
  }
  addGraph(latex: string, json: unknown): void {
    const draft = new Draft(this.parts);
    const colors = ["blue", "red", "green", "violet", "ochre"] as const;
    const id = draft.add({ kind: "curve", latex, json, style: { color: colors[this.parts.objects.filter((object) => object.kind === "curve").length % colors.length] } });
    this.recent = [id];
    this.host.write("Graph drawn", { objects: draft.objects, settings: { ...this.diagram.settings, hasAxes: true } });
    this.set({ ...QUIET, mode: "select", selection: [id] });
  }

  // ------------------------------------------------------------- writing

  write(writing: Writing | null): void {
    this.set({ writing });
  }
  /** What is there before it is typed over. */
  written(writing: Writing): string {
    if (writing.kind === "new-text") return "";
    const object = findIn(this.parts, writing.id);
    if (!object) return "";
    if (writing.kind === "text") return object.kind === "text" ? object.text : "";
    if (writing.kind === "name") return object.name;
    if (writing.kind === "slot") return isModel(object) ? (this.slot(object, writing.key)?.text ?? "") : "";
    return object.labels[writing.part]?.text ?? "";
  }
  /** Where something is typed, in pixels from the origin: the middle of it, except for text, which starts there. */
  writingSpot(writing: Writing): { at: Pt; size: number } | null {
    const { parts } = this;
    const { scale } = this.diagram.view;
    if (writing.kind === "new-text") return { at: spot(writing.at, scale), size: textSize(scale, 16) };
    const object = findIn(parts, writing.id);
    if (!object) return null;
    if (writing.kind === "text") return object.kind === "text" ? { at: spot([object.x, object.y], scale), size: textSize(scale, object.size) } : null;
    if (writing.kind === "slot") {
      const slot = isModel(object) ? this.slot(object, writing.key) : undefined;
      const box = slot && boxAround(slot.outline);
      return box ? { at: boxCentre(box), size: textSize(scale) } : null;
    }
    // A label that isn't there yet goes where it would be.
    const part = writing.kind === "name" ? "name" : writing.part;
    const there = this.labels(writing.kind === "name" ? named(parts, writing.id, object.name || "A") : labelled(parts, writing.id, part, { text: object.labels[part]?.text || "x" }));
    const label = there.find((one) => one.id === writing.id && one.part === part);
    if (label) return { at: [label.x, label.y], size: label.size };
    const shown = this.resolved(parts).get(writing.id);
    return shown?.kind === "point" ? { at: spot(shown.at, scale), size: 15 } : null;
  }
  slot(model: Model, key: string): Slot | undefined {
    return drawModel(model, this.diagram.view.scale).slots.find((slot) => slot.key === key);
  }
  finishWriting(text: string): void {
    const { writing } = this.state;
    this.set({ writing: null });
    if (!writing || (writing.kind !== "new-text" && text === this.written(writing))) return;
    const { parts } = this;
    switch (writing.kind) {
      case "new-text": {
        if (!text.trim()) return;
        const draft = new Draft(parts);
        const id = draft.add({ kind: "text", x: writing.at[0], y: writing.at[1], text: text.trim(), size: 16 });
        this.recent = [id];
        this.keep("Text added", draft.parts, [id]);
        break;
      }
      case "text":
        if (text.trim()) this.keep("Text changed", edited(parts, new Set([writing.id]), (object) => (object.kind === "text" ? { ...object, text: text.trim() } : object)));
        else this.keep("Text deleted", removed(parts, new Set([writing.id])), []);
        break;
      case "name": this.rename(writing.id, text); break;
      case "label": this.setLabel(writing.id, writing.part, { text: text.trim() }); break;
      case "slot": this.changeModel(writing.id, (model) => slotWritten(model, writing.key, text)); break;
    }
  }
  rename(id: string, name: string): void {
    const wanted = name.trim();
    if (wanted && this.parts.objects.some((object) => object.id !== id && object.kind === "point" && object.name === wanted)) {
      this.set({ problem: `There is already a point called ${wanted}.` });
      return;
    }
    this.keep("Renamed", named(this.parts, id, wanted));
  }
  setLabel(id: string, part: string, change: Partial<Label> | null): void {
    const old = findIn(this.parts, id)?.labels[part];
    // A label with nothing left to say isn't one, except for the mark of an angle.
    const isEmpty = change !== null && !(change.hasValue ?? old?.hasValue) && !(change.text ?? old?.text) && !part.startsWith("angle:");
    this.keep("Label changed", labelled(this.parts, id, part, isEmpty ? null : change));
  }
  /** Gives a measurement another value, by changing what it is of. */
  setMeasure(id: string, part: string, value: number): boolean {
    return this.apply("Measurement set", (parts) => measureSet(parts, id, part, value), "It can’t have that value without breaking something that has to stay true.");
  }
  setStyle(style: Style): void {
    this.apply("Style changed", (parts, ids) => styled(parts, ids, style));
  }
  /** Adds something that has to stay true from now on. */
  relate(constraint: NewConstraint): boolean {
    return this.apply("Relation added", (parts) => related(parts, constraint));
  }
  unrelate(id: string): void {
    this.keep("Relation removed", unrelated(this.parts, id));
  }
  /** Shades what is in all, any or only the first of the chosen shapes. */
  shadeChosen(how: "intersection" | "union" | "difference"): void {
    const made = shadedAs(this.parts, this.resolved(this.parts), how, [...this.selectedIds], { fill: "blue" });
    if (!made) {
      this.set({ problem: how === "intersection" ? "These shapes don’t overlap." : "There is nothing there to shade." });
      return;
    }
    this.recent = made.ids;
    this.keep("Shading added", made.parts, made.ids);
  }

  /** The labels as they are drawn now, for finding the one that is under the pointer. */
  labels(parts: Parts = this.state.draft ?? this.parts): DrawnLabel[] {
    const resolved = this.resolved(parts);
    const { settings, view } = this.diagram;
    const setting: Setting = { scale: view.scale, settings, parts, resolved, marks: marksOf(parts), reach: { left: 0, right: 0, bottom: 0, top: 0 } };
    const ways = clearWays(parts, resolved);
    return seenIn(parts.objects).flatMap((object) => labelsOf(object, setting, ways));
  }

  /** Goes through the objects one at a time, for choosing them without a pointer. */
  private chooseNext(by: 1 | -1): void {
    const { parts } = this;
    const resolved = this.resolved(parts);
    const ids = seenIn(parts.objects).filter((object) => resolved.get(object.id) && (object.kind !== "point" || object.isDot)).map((object) => object.id);
    if (ids.length === 0) return;
    const now = ids.indexOf(idIn(this.selection.at(-1) ?? ""));
    this.set({ selection: [ids[now < 0 ? (by > 0 ? 0 : ids.length - 1) : (now + by + ids.length) % ids.length]!], note: null, problem: null });
  }

  // --------------------------------------------------------------- keys

  /** Does what a key stands for. False if it stands for nothing here. */
  key({ key, isCtrl, isShift }: { key: string; isCtrl: boolean; isShift: boolean }): boolean {
    const lower = key.toLowerCase();
    if (isCtrl) {
      const done: Record<string, () => unknown> = {
        z: () => (isShift ? this.redo() : this.undo()), y: () => this.redo(), a: () => this.selectAll(), g: () => (isShift ? this.ungroup() : this.group()),
        c: () => this.copy(), v: () => this.paste(), x: () => this.copy() && this.remove(),
      };
      if (lower === "d" && !isShift) {
        this.duplicate();
        return true;
      }
      if (!done[lower] || (isShift && !["z", "g"].includes(lower))) return false;
      // With nothing chosen, copying is the browser's own.
      if (["c", "x"].includes(lower) && this.selectedIds.size === 0) return false;
      return done[lower]() !== false;
    }
    const { mode, picks } = this.state;
    if (key === "Escape") {
      if (this.gesture) this.cancel();
      else if (picks.length > 0) this.set(QUIET);
      else if (mode !== "select") this.use("select");
      else if (this.selection.length > 0) this.set({ selection: [], note: null, problem: null });
      else return false;
      return true;
    }
    if (key === "Enter") {
      if (this.isReady) this.confirm();
      else if (mode in TOOLS && TOOLS[mode as ToolId].isOpen && picks.length >= 3) this.close();
      else if (mode === "select") this.chooseNext(isShift ? -1 : 1);
      else return false;
      return true;
    }
    if (key === "Delete" || key === "Backspace") {
      if (picks.length > 0) {
        this.set({ picks: picks.slice(0, -1) });
        this.preview();
      } else this.remove();
      return true;
    }
    if (key.startsWith("Arrow") && this.selection.length > 0) {
      const step = gridStep(this.diagram.view.scale).minor * (isShift ? 5 : 1);
      const by = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] } as Record<string, Pt>)[key];
      if (by) this.apply("Moved", (parts, ids) => movedBy(parts, ids, by), "This is held where it is by something else.");
      return true;
    }
    if (key === "]" || key === "[") {
      this.layer(key === "]" ? "forward" : "backward");
      return true;
    }
    const tool = KEYS[lower];
    if (!tool || isShift) return false;
    this.use(tool);
    return true;
  }
}

/** The letter for each tool that has one. */
const KEYS: Record<string, Mode> = { v: "select", h: "pan", p: "pen", e: "eraser", t: "text", o: "point", s: "segment", l: "line", c: "circle", r: "rectangle", y: "polygon", a: "angle", m: "length", b: "shade" };
export const keyFor = (mode: Mode): string | undefined => Object.keys(KEYS).find((key) => KEYS[key] === mode)?.toUpperCase();

const CALLED: Partial<Record<Gesture["kind"], string>> = { point: "Point moved", side: "Side moved", edge: "Circle resized", handle: "Shape resized", grip: "Model changed", label: "Label moved", move: "Shape moved" };

const SAVE_PAUSE_MS = 250;
/** What was copied last, on any diagram. */
let copiedLast: { parts: Parts; ids: Set<string> } | null = null;

const pairAt = (dots: readonly (readonly [number, number, number])[], i: number): Pt | null => (dots[i] ? [dots[i][0], dots[i][1]] : null);

/** Without the places that lie closer together than can be seen. */
function thinned(dots: readonly [number, number, number][], least: number): [number, number, number][] {
  const kept: [number, number, number][] = [];
  dots.forEach((dot, i) => {
    const last = kept.at(-1);
    if (!last || i === dots.length - 1 || Math.hypot(dot[0] - last[0], dot[1] - last[1]) >= least) kept.push(dot);
  });
  return kept;
}
/** To a twentieth of a pixel, which is all that was ever seen. */
const tidy = (v: number, scale: number): number => {
  const digits = Math.min(12, Math.max(0, Math.ceil(Math.log10(scale * 20))));
  return Number(v.toFixed(digits));
};

/** What is left of a line after a round eraser has been over one place on it. */
function rubbed(dots: readonly [number, number, number][], p: Pt, reach: number): [number, number, number][][] {
  const pieces: [number, number, number][][] = [];
  let piece: [number, number, number][] = [];
  const end = () => {
    if (piece.length > 1) pieces.push(piece);
    piece = [];
  };
  dots.forEach((dot, i) => {
    const before = dots[i - 1];
    // Quick strokes have long gaps between their dots, which are cut where the eraser crosses them.
    if (before) {
      const [a, b]: [Pt, Pt] = [[before[0], before[1]], [dot[0], dot[1]]];
      const long = distance(a, b);
      if (long > 0) {
        const t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (long * long);
        const foot = plus(a, [(b[0] - a[0]) * t, (b[1] - a[1]) * t]);
        const away = distance(foot, p);
        if (away < reach) {
          const half = Math.sqrt(reach * reach - away * away) / long;
          const at = (s: number): [number, number, number] => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, before[2] + (dot[2] - before[2]) * s];
          if (t - half > 0 && t - half < 1) {
            piece.push(at(t - half));
            end();
          }
          if (t + half > 0 && t + half < 1) piece = [at(t + half)];
        }
      }
    }
    if (Math.hypot(dot[0] - p[0], dot[1] - p[1]) >= reach) piece.push(dot);
    else end();
  });
  end();
  return pieces;
}

/** The view that shows everything, clear of a panel over the right-hand side. */
export function fitted(diagram: Pick<Diagram, "objects">, resolved: Resolved, width: number, height: number, panel = 0): View | null {
  const box = boundsOfAll(resolved, seenIn(diagram.objects).filter((object) => object.kind !== "curve").map((object) => object.id));
  if (!box) return null;
  const [w, h] = [Math.max(box.right - box.left, 1e-6), Math.max(box.top - box.bottom, 1e-6)];
  const scale = Math.min(80, (width - panel - 96) / w, (height - 96) / h);
  const [x, y] = boxCentre(box);
  const least = Math.max(LEAST_SCALE, scale);
  return { x: x + panel / 2 / least, y, scale: least };
}
/** How wide the panel for what is chosen is, with what is around it, and how wide a drawing has to be for it to be open. */
export const [PANEL, WIDE] = [280, 520];
export const [LEAST_SCALE, MOST_SCALE] = [0.02, 20000];
