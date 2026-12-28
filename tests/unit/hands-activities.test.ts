import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GestureEngine, type Activity, type Command, type EngineState, type Mode, type Stage } from "@/lib/hands/engine";
import { KEEPS, REACH, handleAt, type Grip, type Handle, type SketchPad } from "@/lib/hands/handles";
import { HandSession } from "@/lib/hands/session";
import { DEFAULT_SETTINGS } from "@/lib/hands/settings";
import { smoothingFor } from "@/lib/hands/smoothing";
import { Targets, type GraphTarget } from "@/lib/hands/targets";
import { HandTracker } from "@/lib/hands/tracker";
import type { Spot } from "@/lib/hands/types";
import { ASPECT, Performer, type Acted } from "../hands/performer";

const STAGE: Stage = { kind: "plane", width: 640, height: 400, selects: true, focus: null, activity: "navigate" };

function scene(change: Partial<Stage>) {
  const [tracker, engine] = [new HandTracker(), new GestureEngine()];
  const stage: Stage = { ...STAGE, ...change };
  const commands: (Command & { time: number })[] = [];
  const modes: Mode[] = [];
  let state!: EngineState;
  const performer = new Performer((raw, time) => {
    const result = engine.update({ hands: tracker.update({ time, aspect: ASPECT, hands: raw }, () => smoothingFor(DEFAULT_SETTINGS.smoothing)), time, aspect: ASPECT, stage, settings: DEFAULT_SETTINGS });
    state = result.state;
    commands.push(...result.commands.map((c) => ({ ...c, time })));
    if (modes.at(-1) !== state.mode) modes.push(state.mode);
  });
  return {
    stage, performer, commands, modes,
    get state() { return state; },
    did: () => new Set(commands.map((c) => c.do)),
    of: <K extends Command["do"]>(kind: K) => commands.filter((c) => c.do === kind) as unknown as (Extract<Command, { do: K }> & { time: number })[],
  };
}
const open: Acted = { pose: "relaxed" };
const pinch: Acted = { pose: "pinch" };
const point: Acted = { pose: "point" };
const pair = (apart: number, pose: Acted["pose"] = "pinch"): [Acted, Acted] => [
  { pose, side: "left", x: 0.5 - apart / 2, size: 0.18 },
  { pose, side: "right", x: 0.5 + apart / 2, size: 0.18 },
];
const everywhere = () => true;

describe("moving things", () => {
  it("takes hold of what is under a pinch, moves it and lets go", () => {
    const s = scene({ activity: "manipulate", reaches: everywhere });
    s.performer.hold(400, point);
    s.performer.hold(300, pinch);
    expect(s.state.mode).toBe("grab");
    expect(s.of("grab")).toHaveLength(1);
    expect(s.of("grab")[0]!.isAimed).toBe(true);
    s.performer.move(500, { hand: pinch, to: { x: 0.65 } });
    s.performer.hold(300, { ...pinch, x: 0.65 });
    const moved = s.of("drag").reduce((sum, d) => sum + d.dx, 0);
    expect(moved).toBeGreaterThan(80);
    s.performer.hold(400, { ...open, x: 0.65 });
    expect(s.of("drop")).toHaveLength(1);
    expect(s.did().has("pan")).toBe(false);
  });
  it("takes nothing along as the fingers open", () => {
    const s = scene({ activity: "manipulate", reaches: everywhere });
    s.performer.hold(400, point);
    s.performer.hold(400, pinch);
    s.performer.move(400, { hand: pinch, to: { x: 0.6 } });
    s.performer.hold(300, { ...pinch, x: 0.6 });
    const before = s.of("drag").reduce((sum, d) => sum + Math.hypot(d.dx, d.dy), 0);
    s.performer.hold(400, { ...open, x: 0.6 });
    expect(s.of("drag").reduce((sum, d) => sum + Math.hypot(d.dx, d.dy), 0) - before).toBeLessThan(4);
  });
  it.each([["plane", "pan"], ["space", "rotate"]] as const)("moves the view of a %s graph where there is nothing to hold", (kind, mode) => {
    const s = scene({ kind, activity: "manipulate", reaches: () => false });
    s.performer.hold(400, point);
    s.performer.hold(400, pinch);
    expect(s.state.mode).toBe(mode);
    s.performer.move(400, { hand: pinch, to: { x: 0.6 } });
    expect(s.did().has(mode)).toBe(true);
    expect(s.did().has("grab")).toBe(false);
  });
  it("never turns a pinch on the view into a grab halfway", () => {
    let there = false;
    const s = scene({ activity: "manipulate", reaches: () => there });
    s.performer.hold(400, point);
    s.performer.hold(400, pinch);
    there = true;
    s.performer.move(500, { hand: pinch, to: { x: 0.7 } });
    expect(new Set(s.modes)).toEqual(new Set(["idle", "point", "pan"]));
  });
  it("makes a thing larger with both hands where it has a size, and the view otherwise", () => {
    for (const stretches of [true, false]) {
      const s = scene({ kind: "space", activity: "manipulate", stretches, reaches: () => false });
      s.performer.hold(300, ...pair(0.3, "relaxed"));
      s.performer.hold(300, ...pair(0.3));
      s.performer.move(600, { hand: pair(0.3)[0], to: { x: 0.25 } }, { hand: pair(0.3)[1], to: { x: 0.75 } });
      s.performer.hold(300, ...pair(0.5, "relaxed"));
      const kind = stretches ? "stretch" : "zoom";
      expect(s.of(kind).reduce((product, c) => product * c.factor, 1)).toBeGreaterThan(1.3);
      expect(s.did().has(stretches ? "zoom" : "stretch")).toBe(false);
      expect(s.of("drop")).toHaveLength(stretches ? 1 : 0);
    }
  });
  it("doesn’t put the view back when an open hand gets ready", () => {
    const s = scene({ activity: "manipulate", reaches: () => false });
    s.performer.hold(2500, { pose: "palm" });
    expect(s.did().has("reset")).toBe(false);
    expect(s.state.cursor).not.toBeNull();
  });
  it("lets go of what it holds when the hand is lost", () => {
    const s = scene({ activity: "manipulate", reaches: everywhere });
    s.performer.hold(400, point);
    s.performer.hold(400, pinch);
    s.performer.hold(500);
    expect(s.of("drop")).toHaveLength(1);
    expect(s.state.mode).toBe("idle");
  });
});

describe("drawing", () => {
  it("draws with one finger, and not with two", () => {
    const s = scene({ activity: "draw" });
    s.performer.hold(300, { pose: "two", x: 0.4, y: 0.75 });
    s.performer.move(300, { hand: { pose: "two", x: 0.4, y: 0.75 }, to: { x: 0.45, y: 0.75 } });
    expect(s.did().has("ink")).toBe(false);
    s.performer.hold(300, { ...point, x: 0.45, y: 0.75 });
    s.performer.move(700, { hand: { ...point, x: 0.45, y: 0.75 }, to: { x: 0.65, y: 0.75 } });
    const ink = s.of("ink");
    expect(ink.length).toBeGreaterThan(15);
    expect(ink.at(-1)!.at.left - ink[0]!.at.left).toBeGreaterThan(80);
    s.performer.hold(400, { pose: "two", x: 0.65, y: 0.75 });
    expect(s.of("lift")).toHaveLength(1);
    // The part the other finger spoilt is known, so it can be left off.
    expect(s.of("lift")[0]!.from).toBeLessThanOrEqual(s.of("lift")[0]!.time);
  });
  it("lifts the pen where the hand goes past the edge, and draws nothing along it", () => {
    const s = scene({ activity: "draw" });
    s.performer.hold(400, { ...point, y: 0.75 });
    s.performer.move(700, { hand: { ...point, y: 0.75 }, to: { y: 0.45 } });
    s.performer.move(500, { hand: { ...point, y: 0.45 }, to: { x: 0.7, y: 0.45 } });
    expect(s.state).toMatchObject({ mode: "draw", isOff: true });
    expect(s.of("lift")).toHaveLength(1);
    const before = s.of("ink");
    // It went straight up, and none of what the hand did out of sight is there.
    expect(before.length).toBeGreaterThan(8);
    expect(Math.max(...before.map((c) => c.at.left)) - Math.min(...before.map((c) => c.at.left))).toBeLessThan(25);
    expect(before.filter((c) => c.at.top < 1).length).toBeLessThan(3);
    s.performer.move(500, { hand: { ...point, x: 0.7, y: 0.45 }, to: { x: 0.7, y: 0.7 } });
    expect(s.of("ink").length).toBeGreaterThan(before.length + 5);
  });
  it("finishes with a held fist, once, and only when there is something drawn", () => {
    const s = scene({ activity: "draw" });
    s.performer.hold(300, open);
    s.performer.hold(1200, { pose: "fist" });
    expect(s.did().has("finish")).toBe(false);
    // With nothing drawn it only paused, and opening the hand for a moment ends that.
    s.performer.hold(700, { pose: "palm" });
    s.stage.sketch = "inked";
    s.performer.hold(1500, { pose: "fist" });
    expect(s.of("finish")).toHaveLength(1);
    // The same fist is not also a yes to what came of it.
    s.stage.sketch = "waiting";
    s.performer.hold(1000, { pose: "fist" });
    expect(s.of("finish")).toHaveLength(1);
    s.performer.hold(300, open);
    s.performer.hold(900, { pose: "fist" });
    expect(s.of("finish")).toHaveLength(2);
  });
  it("clears with a palm held up, and not with one waved", () => {
    const s = scene({ activity: "draw", sketch: "inked" });
    s.performer.hold(300, open);
    s.performer.move(500, { hand: { pose: "palm", x: 0.2 }, to: { x: 0.8 } });
    expect(s.did().has("clear")).toBe(false);
    s.performer.hold(300, { ...open, x: 0.8 });
    s.performer.hold(2500, { pose: "palm", x: 0.8 });
    expect(s.of("clear")).toHaveLength(1);
  });
  it("adds nothing while it asks what to do with a drawing", () => {
    const s = scene({ activity: "draw", sketch: "waiting" });
    s.performer.hold(600, point);
    expect(s.state.mode).toBe("point");
    expect(s.did().has("ink")).toBe(false);
  });
});

describe("activities keep apart", () => {
  const everything: Acted[] = [point, { pose: "two" }, pinch, { pose: "rotate" }, { pose: "palm" }, { pose: "fist" }, open];
  it.each<[Activity, Command["do"][]]>([
    ["navigate", ["ink", "grab", "drag", "stretch", "finish", "clear"]],
    ["manipulate", ["ink", "reset", "select", "finish", "clear"]],
    ["draw", ["grab", "drag", "stretch", "reset", "select"]],
    ["create", ["grab", "drag", "stretch", "reset", "select"]],
  ])("%s never does what belongs to another", (activity, never) => {
    for (const kind of ["plane", "space"] as const) {
      const s = scene({ kind, activity, sketch: "inked", reaches: activity === "manipulate" ? everywhere : () => false });
      let x = 0.3;
      for (const hand of [...everything, ...everything.toReversed()]) {
        s.performer.move(700, { hand: { ...hand, x }, to: { x: x + 0.03 } });
        x += 0.03;
      }
      for (const name of never) expect(s.did().has(name), `${kind}: ${name}`).toBe(false);
    }
  });
});

describe("which handle a spot means", () => {
  const handle = (id: string, left: number, look?: Handle["look"], distance?: Handle["distance"]): Handle => ({ id, label: id, spot: { left, top: 0 }, look, distance, grab: () => null });
  const at = (left: number): Spot => ({ left, top: 0 });
  it("prefers the nearest, but not over the one already under the hand unless clearly beaten", () => {
    const both = [handle("a", 0), handle("b", 40)];
    expect(handleAt(both, at(22), null)?.id).toBe("b");
    expect(handleAt(both, at(22), "a")?.id).toBe("a");
    expect(handleAt(both, at(34), "a")?.id).toBe("b");
  });
  it("holds on further out than it takes hold", () => {
    expect(handleAt([handle("a", 0)], at(REACH + 5), null)).toBeNull();
    expect(handleAt([handle("a", 0)], at(REACH + 5), "a")?.id).toBe("a");
    expect(handleAt([handle("a", 0)], at(KEEPS + 1), "a")).toBeNull();
  });
  it("prefers a mark to the curve it lies on, and a button to both", () => {
    const curve = handle("curve", 0, "body", () => 0);
    expect(handleAt([curve, handle("dot", 20)], at(0), "curve")?.id).toBe("dot");
    expect(handleAt([curve, handle("dot", 20), handle("button", 0, "press", () => 0)], at(0), null)?.id).toBe("button");
  });
  it("passes over what is out of sight", () => expect(handleAt([{ ...handle("a", 0), spot: null }], at(0), null)).toBeNull());
});

describe("a session with something to hold", () => {
  let session: HandSession;
  const frames = new Set<(time: number) => void>();
  let now = 0;
  const settle = () => {
    for (let i = 0; i < 200 && frames.size > 0; i += 1) {
      now += 16;
      const due = [...frames];
      frames.clear();
      for (const run of due) run(performance.now() + now);
    }
  };
  const setUp = (change: Partial<GraphTarget>, presses?: () => Handle[]) => {
    const targets = new Targets();
    session = new HandSession({
      targets, storage: { getItem: () => null, setItem: () => undefined }, notify: () => undefined,
      openCamera: async () => { throw new Error("No camera here"); }, createRecognizer: async () => { throw new Error("No model here"); },
      onNextFrame: (run) => { frames.add(run); return () => frames.delete(run); },
      ...(presses && { presses }),
    });
    const target: GraphTarget = {
      id: "g", kind: "plane", label: "Graph", element: Object.assign(new EventTarget(), { clientWidth: 640, clientHeight: 400 }) as unknown as HTMLElement,
      pan: vi.fn(), zoom: vi.fn(), reset: vi.fn(), activities: () => ["navigate", "manipulate", "draw"], ...change,
    };
    targets.add(target);
    session.change({ introduced: true });
    session.open("g", "plane");
    return { target, performer: new Performer((raw, time) => { session.read(raw, time, ASPECT); settle(); }) };
  };
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => { session.close(); frames.clear(); vi.useRealTimers(); });

  it("moves it by exactly what the hand moved, and ends where it let go", () => {
    const [moves, drop] = [[] as Spot[], vi.fn()];
    let start: Spot | null = null;
    const grip: Grip = { move: (to) => void moves.push(to), drop };
    const dot: Handle = { id: "dot", label: "Vertex", spot: { left: 0, top: 0 }, distance: () => 0, grab: (at) => { start = at; return grip; } };
    const { performer } = setUp({ handles: () => [dot] });
    session.choose("manipulate");
    performer.hold(400, point);
    expect(session.state.over).toMatchObject({ id: "dot", label: "Vertex", isHeld: false });
    performer.hold(300, pinch);
    expect(session.state.over).toMatchObject({ id: "dot", isHeld: true });
    performer.move(500, { hand: pinch, to: { x: 0.7 } });
    performer.hold(300, { ...pinch, x: 0.7 });
    const last = moves.at(-1)!;
    expect(last.left - start!.left).toBeGreaterThan(100);
    performer.hold(400, { ...open, x: 0.7 });
    expect(drop).toHaveBeenCalledTimes(1);
    expect(moves.at(-1)!.left).toBeCloseTo(last.left, 0);
    expect(session.state.over).toBeNull();
  });
  it("lets go if the activity changes, or hands are turned off, while something is held", () => {
    for (const stop of [() => session.choose("navigate"), () => session.close()]) {
      const drop = vi.fn();
      const { performer } = setUp({ handles: () => [{ id: "dot", label: "Dot", spot: null, distance: () => 0, grab: () => ({ move: () => undefined, drop }) }] });
      session.choose("manipulate");
      performer.hold(400, point);
      performer.hold(300, pinch);
      stop();
      expect(drop).toHaveBeenCalledTimes(1);
    }
  });
  it("offers only what the graph can do", () => {
    setUp({ activities: () => ["navigate", "draw"] });
    session.choose("manipulate");
    expect(session.state.activity).toBe("navigate");
    session.choose("draw");
    expect(session.state.activity).toBe("draw");
  });
  it("draws on the graph's pad", () => {
    const pad = { state: "none" as SketchPad["state"], ink: vi.fn(() => void (pad.state = "inked")), lift: vi.fn(), finish: vi.fn(), clear: vi.fn() };
    const { performer, target } = setUp({ sketch: () => pad });
    session.choose("draw");
    performer.hold(300, { ...point, x: 0.4, y: 0.75 });
    performer.move(500, { hand: { ...point, x: 0.4, y: 0.75 }, to: { x: 0.6, y: 0.75 } });
    expect(pad.ink.mock.calls.length).toBeGreaterThan(10);
    performer.hold(300, { ...open, x: 0.6 });
    expect(pad.lift).toHaveBeenCalledTimes(1);
    performer.hold(900, { pose: "fist", x: 0.6 });
    expect(pad.finish).toHaveBeenCalledTimes(1);
    expect(target.pan).not.toHaveBeenCalled();
  });
  it("presses a button only when it was pointed at", () => {
    const press = vi.fn(() => null);
    const button: Handle = { id: "press:keep", label: "Keep", spot: null, look: "press", distance: () => 0, grab: press };
    const { performer } = setUp({}, () => [button]);
    session.choose("draw");
    // A pinch out of nowhere is not aimed at anything.
    performer.hold(300, open);
    performer.hold(400, pinch);
    expect(press).not.toHaveBeenCalled();
    performer.hold(400, open);
    performer.hold(400, { pose: "two" });
    performer.hold(300, pinch);
    expect(press).toHaveBeenCalledTimes(1);
  });
});
