import { beforeEach, describe, expect, it } from "vitest";
import { GestureEngine, type Command, type EngineState, type Mode, type Stage } from "@/lib/hands/engine";
import { DEFAULT_SETTINGS, type HandSettings } from "@/lib/hands/settings";
import { smoothingFor } from "@/lib/hands/smoothing";
import { HandTracker } from "@/lib/hands/tracker";
import { ASPECT, Performer, type Acted } from "../hands/performer";

const PLANE: Stage = { kind: "plane", width: 640, height: 400, selects: true, focus: null, activity: "navigate" };
const SPACE: Stage = { ...PLANE, kind: "space", selects: false };

/** Acts gestures out for the real tracker and engine, and notes what came of it. */
function scene(stage: Stage = PLANE, change: Partial<HandSettings> = {}) {
  const [tracker, engine] = [new HandTracker(), new GestureEngine()];
  const settings = { ...DEFAULT_SETTINGS, ...change };
  const commands: (Command & { time: number })[] = [];
  const modes: Mode[] = [];
  let state!: EngineState;
  const performer = new Performer((raw, time) => {
    const result = engine.update({ hands: tracker.update({ time, aspect: ASPECT, hands: raw }, () => smoothingFor(settings.smoothing)), time, aspect: ASPECT, stage, settings });
    state = result.state;
    commands.push(...result.commands.map((c) => ({ ...c, time })));
    if (modes.at(-1) !== state.mode) modes.push(state.mode);
  });
  const of = <K extends Command["do"]>(kind: K) => commands.filter((c) => c.do === kind) as unknown as Extract<Command, { do: K }>[];
  return {
    engine, performer, commands, modes, of, settings,
    get state() { return state; },
    clear: () => void (commands.length = 0),
    total: (kind: "pan" | "rotate") => of(kind).reduce((sum, { dx, dy }) => ({ dx: sum.dx + dx, dy: sum.dy + dy }), { dx: 0, dy: 0 }),
    magnified: () => of("zoom").reduce((product, { factor }) => product * factor, 1),
  };
}
type Scene = ReturnType<typeof scene>;
const open: Acted = { pose: "relaxed" };
const pinch: Acted = { pose: "pinch" };
const point: Acted = { pose: "point" };
const pair = (apart: number, pose: Acted["pose"] = "pinch"): [Acted, Acted] => [
  { pose, side: "left", x: 0.5 - apart / 2, size: 0.18 },
  { pose, side: "right", x: 0.5 + apart / 2, size: 0.18 },
];
/** Takes hold as a person does, with an open hand first. */
const grab = (s: Scene, hand = pinch) => {
  s.performer.hold(300, { ...hand, pose: "relaxed" });
  s.performer.hold(300, hand);
};

describe("pointing", () => {
  it("moves a cursor across the whole graph", () => {
    const s = scene();
    // The fingertip is what points, and it is well above the middle of the hand.
    const low = { ...point, y: 0.75 };
    s.performer.hold(300, low);
    expect(s.state.mode).toBe("point");
    const from = s.state.cursor!;
    s.performer.move(600, { hand: low, to: { x: 0.65, y: 0.85 } });
    s.performer.hold(200, { ...point, x: 0.65, y: 0.85 });
    expect(s.state.cursor!.left).toBeGreaterThan(from.left + 60);
    expect(s.state.cursor!.top).toBeGreaterThan(from.top + 40);
    s.performer.move(600, { hand: { ...point, x: 0.65, y: 0.85 }, to: { x: 1, y: 1 } });
    for (const { at } of s.of("point")) {
      expect(at.left).toBeGreaterThanOrEqual(0);
      expect(at.left).toBeLessThanOrEqual(PLANE.width);
      expect(at.top).toBeLessThanOrEqual(PLANE.height);
    }
  });
  it("keeps the cursor steady in a still hand, and never jumps", () => {
    const s = scene();
    s.performer.hold(400, point);
    s.clear();
    s.performer.hold(1500, point);
    const lefts = s.of("point").map((c) => c.at.left);
    expect(Math.max(...lefts) - Math.min(...lefts)).toBeLessThan(5);
    s.clear();
    s.performer.move(500, { hand: point, to: { x: 0.7 } });
    const moved = s.of("point").map((c) => c.at.left);
    for (let i = 1; i < moved.length; i += 1) expect(Math.abs(moved[i]! - moved[i - 1]!)).toBeLessThan(40);
  });
  it("goes twice as far at twice the sensitivity", () => {
    const reach = (sensitivity: number) => {
      const s = scene(PLANE, { sensitivity });
      s.performer.hold(400, { ...point, y: 0.75 });
      const from = s.state.cursor!.left;
      s.performer.move(500, { hand: { ...point, y: 0.75 }, to: { x: 0.56, y: 0.75 } });
      s.performer.hold(400, { ...point, x: 0.56, y: 0.75 });
      return s.state.cursor!.left - from;
    };
    expect(reach(2) / reach(1)).toBeCloseTo(2, 0);
  });
  it("says when the cursor goes", () => {
    const s = scene();
    s.performer.hold(300, point);
    s.performer.hold(600);
    expect(s.of("leave")).toHaveLength(1);
    expect(s.state).toMatchObject({ mode: "idle", cursor: null });
  });
});

describe("pinching to move", () => {
  it("drags the graph by as much as the hand moved, both ways", () => {
    const s = scene();
    grab(s);
    expect(s.state.mode).toBe("pan");
    s.performer.move(600, { hand: pinch, to: { x: 0.6, y: 0.45 } });
    s.performer.hold(300, { ...pinch, x: 0.6, y: 0.45 });
    const { dx, dy } = s.total("pan");
    // The dashed box is 0.65 of the picture's width and stands for the graph's 640 pixels.
    const scale = PLANE.width / (0.65 * ASPECT);
    expect(dx).toBeGreaterThan(0.1 * ASPECT * scale * 0.8);
    expect(dx).toBeLessThan(0.1 * ASPECT * scale * 1.05);
    expect(dy).toBeLessThan(-0.05 * scale * 0.55);
    expect(dy).toBeGreaterThan(-0.05 * scale * 1.1);
  });
  it("moves nothing at the moment of taking hold or while the hand is still", () => {
    const s = scene();
    grab(s);
    s.performer.hold(1500, pinch);
    expect(s.of("pan")).toEqual([]);
  });
  it("stops at once on letting go, without flinging the graph", () => {
    const s = scene();
    grab(s);
    s.performer.move(500, { hand: pinch, to: { x: 0.6 } });
    const before = s.total("pan").dx;
    s.performer.move(400, { hand: { ...open, x: 0.6 }, to: { x: 0.75 } });
    expect(Math.abs(s.total("pan").dx - before)).toBeLessThan(before * 0.35);
    s.clear();
    s.performer.hold(500, { ...open, x: 0.75 });
    expect(s.of("pan")).toEqual([]);
    expect(s.state.mode).toBe("idle");
  });
  it("ignores a hand that comes into view already pinching, until it opens", () => {
    const s = scene();
    s.performer.hold(600, pinch);
    s.performer.move(400, { hand: pinch, to: { x: 0.7 } });
    expect(s.of("pan")).toEqual([]);
    expect(s.state.letGo).toBe(true);
    grab(s);
    expect(s.state.mode).toBe("pan");
  });
  it("takes hold when pictures come slowly or late, as on a busy computer", () => {
    for (const every of [100, 200, 300, 450]) {
      const s = scene();
      const slowly = (times: number, hand: Acted) => {
        for (let i = 0; i < times; i += 1) {
          s.performer.time += every - 1000 / 30;
          s.performer.picture(hand);
        }
      };
      slowly(5, open);
      slowly(5, pinch);
      expect(s.state, `a picture every ${every} ms`).toMatchObject({ mode: "pan", letGo: false });
      slowly(2, { ...pinch, x: 0.6 });
      expect(s.total("pan").dx).toBeGreaterThan(20);
      slowly(3, open);
      expect(s.state.mode).toBe("idle");
    }
  });
  it("carries on after a long gap between pictures, without making up for what it missed", () => {
    const s = scene();
    grab(s);
    s.performer.move(300, { hand: pinch, to: { x: 0.55 } });
    const before = s.total("pan").dx;
    expect(before).toBeGreaterThan(10);
    expect(s.engine.suspend()).toEqual([]);
    s.performer.time += 800;
    s.performer.picture({ ...pinch, x: 0.75 });
    s.performer.picture({ ...pinch, x: 0.75 });
    expect(s.state).toMatchObject({ mode: "pan", letGo: false });
    expect(s.total("pan").dx).toBeCloseTo(before, 0);
    s.performer.move(300, { hand: { ...pinch, x: 0.75 }, to: { x: 0.7 } });
    expect(s.total("pan").dx).toBeLessThan(before - 5);
    // A hand that opened meanwhile has let go.
    s.performer.time += 800;
    s.performer.picture({ ...open, x: 0.7 });
    expect(s.state.mode).toBe("idle");
  });
  it("ignores a pinch that lasts only a picture or two", () => {
    const s = scene();
    s.performer.hold(400, open);
    s.performer.picture(pinch);
    s.performer.picture(pinch);
    s.performer.hold(400, open);
    expect(s.commands).toEqual([]);
    expect(s.state.mode).toBe("idle");
  });
  it("follows the setting for moving", () => {
    const moved = (pan: number) => {
      const s = scene(PLANE, { pan });
      grab(s);
      s.performer.move(500, { hand: pinch, to: { x: 0.6 } });
      s.performer.hold(300, { ...pinch, x: 0.6 });
      return s.total("pan").dx;
    };
    expect(moved(2) / moved(1)).toBeCloseTo(2, 1);
  });
});

describe("a loose pinch", () => {
  const limp: Acted = { pose: "relaxed" };
  it("lets go even if the hand only goes limp, with finger and thumb still near each other", () => {
    const s = scene();
    grab(s);
    expect(s.state.mode).toBe("pan");
    s.performer.hold(350, limp);
    expect(s.state.mode).toBe("idle");
  });
  it("isn't dropped by fingers that waver", () => {
    const s = scene();
    grab(s);
    const modes = s.modes.length;
    for (let i = 0; i < 30; i += 1) s.performer.picture({ ...pinch, yaw: i % 2 === 0 ? 8 : -8, jitter: 0.004 });
    expect(s.modes).toHaveLength(modes);
    expect(s.state.mode).toBe("pan");
  });
});

describe("pinching with both hands to zoom", () => {
  const take = (s: Scene, apart: number) => {
    s.performer.hold(300, ...pair(apart, "relaxed"));
    s.performer.hold(300, ...pair(apart));
  };
  const spread = (s: Scene, from: number, to: number, ms = 800) => {
    const [a, b] = pair(from);
    s.performer.move(ms, { hand: a, to: { x: 0.5 - to / 2 } }, { hand: b, to: { x: 0.5 + to / 2 } });
    s.performer.hold(400, ...pair(to));
  };
  it("zooms in as they part and out as they meet", () => {
    const s = scene();
    take(s, 0.35);
    expect(s.state.mode).toBe("zoom");
    spread(s, 0.35, 0.6);
    const magnified = s.magnified();
    expect(magnified).toBeGreaterThan(1.7);
    expect(magnified).toBeLessThan(2.6);
    expect(s.of("zoom").every((c) => c.factor > 0.99)).toBe(true);
    s.clear();
    spread(s, 0.6, 0.35);
    expect(s.magnified()).toBeCloseTo(1 / magnified, 1);
  });
  it("changes nothing while the hands stay as far apart as they were", () => {
    const s = scene();
    take(s, 0.4);
    s.performer.hold(1500, ...pair(0.4));
    expect(Math.abs(Math.log(s.magnified()))).toBeLessThan(0.02);
  });
  it("never moves the graph, nor zooms by more than a little at a time", () => {
    const s = scene();
    take(s, 0.3);
    spread(s, 0.3, 0.75, 150);
    expect(s.of("pan")).toEqual([]);
    for (const { factor } of s.of("zoom")) expect(Math.abs(Math.log(factor))).toBeLessThan(0.1);
  });
  it("zooms about the selected point, or else the middle", () => {
    const middle = scene();
    take(middle, 0.35);
    spread(middle, 0.35, 0.5);
    expect(middle.of("zoom")[0]!.at).toBeNull();
    const focus = { left: 100, top: 60 };
    const chosen = scene({ ...PLANE, focus });
    take(chosen, 0.35);
    spread(chosen, 0.35, 0.5);
    expect(chosen.of("zoom")[0]!.at).toEqual(focus);
  });
  it("gives the second hand more room, but not a hand on its own or two at rest", () => {
    // Read as 0.38 palms, wider than a pinch by itself may be.
    const nearly = (side: "left" | "right", x: number): Acted => ({ pose: "pinch", side, x, size: 0.18, gap: 0.035 });
    const alone = scene();
    alone.performer.hold(300, { ...nearly("left", 0.35), pose: "relaxed", gap: undefined });
    alone.performer.hold(600, nearly("left", 0.35));
    expect(alone.modes).toEqual(["idle"]);
    const s = scene();
    s.performer.hold(300, ...pair(0.3, "relaxed"));
    s.performer.hold(500, nearly("left", 0.35), pair(0.3)[1]);
    expect(s.state.mode).toBe("zoom");
    const resting = scene();
    resting.performer.hold(300, ...pair(0.3, "palm").map((h) => ({ ...h, x: h.x! + 0.02 })));
    resting.performer.hold(1500, ...pair(0.3, "relaxed"));
    expect(resting.commands).toEqual([]);
  });
  it("ends when either hand lets go, and the other doesn't start to drag", () => {
    const s = scene();
    take(s, 0.4);
    s.clear();
    const [a, b] = pair(0.4);
    s.performer.hold(300, { ...a, pose: "relaxed" }, b);
    s.performer.move(500, { hand: { ...a, pose: "relaxed" }, to: a }, { hand: b, to: { x: 0.85 } });
    expect(s.state.mode).toBe("idle");
    expect(s.of("pan")).toEqual([]);
    expect(Math.abs(Math.log(s.magnified()))).toBeLessThan(0.05);
  });
  it("takes over from a move when the second hand takes hold", () => {
    const s = scene();
    const [a, b] = pair(0.4);
    s.performer.hold(300, { ...a, pose: "relaxed" }, { ...b, pose: "relaxed" });
    s.performer.hold(400, a, { ...b, pose: "relaxed" });
    expect(s.state.mode).toBe("pan");
    s.performer.hold(300, a, b);
    expect(s.state.mode).toBe("zoom");
    // Straight from one to the other, without a moment of nothing between.
    expect(s.modes).toEqual(["idle", "pan", "zoom"]);
  });
  it("picks up where it was when one hand is hidden for a moment", () => {
    const s = scene();
    take(s, 0.4);
    const [a] = pair(0.4);
    s.performer.hold(130, a);
    expect(s.state).toMatchObject({ mode: "zoom", held: true });
    s.performer.hold(300, ...pair(0.4));
    expect(s.state).toMatchObject({ mode: "zoom", held: false });
    expect(Math.abs(Math.log(s.magnified()))).toBeLessThan(0.05);
  });
});

describe("turning a figure", () => {
  const turn: Acted = { pose: "rotate" };
  it("turns with the hand: sideways to spin, up and down to tilt", () => {
    const s = scene(SPACE);
    s.performer.hold(400, turn);
    expect(s.state.mode).toBe("rotate");
    s.performer.move(600, { hand: turn, to: { x: 0.62 } });
    s.performer.hold(300, { ...turn, x: 0.62 });
    const across = s.total("rotate");
    expect(across.dx).toBeGreaterThan(80);
    expect(Math.abs(across.dy)).toBeLessThan(across.dx * 0.1);
    s.clear();
    s.performer.move(600, { hand: { ...turn, x: 0.62 }, to: { x: 0.62, y: 0.4 } });
    s.performer.hold(300, { ...turn, x: 0.62, y: 0.4 });
    expect(s.total("rotate").dy).toBeLessThan(-40);
  });
  it("is never offered on a flat graph, where the same shape points", () => {
    const s = scene(PLANE);
    s.performer.hold(400, turn);
    s.performer.move(400, { hand: turn, to: { x: 0.6 } });
    expect(s.of("rotate")).toEqual([]);
    expect(s.state.mode).toBe("point");
  });
  it("doesn't mix with pinching: one ends before the other begins", () => {
    const s = scene(SPACE);
    s.performer.hold(400, turn);
    s.clear();
    s.performer.hold(500, pinch);
    s.performer.move(400, { hand: pinch, to: { x: 0.6 } });
    expect(s.state.mode).toBe("pan");
    expect(s.of("rotate")).toEqual([]);
    expect(s.of("pan").length).toBeGreaterThan(3);
  });
  it("can't be flung round by a misread position", () => {
    const s = scene(SPACE);
    s.performer.hold(400, turn);
    s.performer.move(300, { hand: turn, to: { x: 0.55 } });
    s.clear();
    s.performer.picture({ ...turn, x: 0.75 });
    for (const { dx } of s.of("rotate")) expect(Math.abs(dx)).toBeLessThanOrEqual(Math.min(SPACE.width, SPACE.height) * 0.4);
  });
});

describe("resetting with an open palm", () => {
  it("doesn't count time in which nothing was seen", () => {
    const s = scene();
    s.performer.hold(700, { pose: "palm" });
    expect(s.state.mode).toBe("reset");
    s.performer.time += 1100;
    s.performer.picture({ pose: "palm" });
    expect(s.of("reset")).toEqual([]);
    s.performer.hold(1500, { pose: "palm" });
    expect(s.of("reset")).toHaveLength(1);
  });
  const palm: Acted = { pose: "palm" };
  it("shows how long is left, and resets once", () => {
    const s = scene();
    s.performer.hold(800, palm);
    expect(s.state.mode).toBe("reset");
    expect(s.state.progress).toBeGreaterThan(0.1);
    expect(s.state.progress).toBeLessThan(0.8);
    expect(s.of("reset")).toEqual([]);
    s.performer.hold(3000, palm);
    expect(s.of("reset")).toHaveLength(1);
    // Only after the hand has done something else can it be asked for again.
    s.performer.hold(400, point);
    s.performer.hold(2200, palm);
    expect(s.of("reset")).toHaveLength(2);
  });
  it("is called off by lowering the hand or waving it", () => {
    const s = scene();
    s.performer.hold(900, palm);
    s.performer.hold(400, open);
    s.performer.hold(900, palm);
    s.performer.hold(400);
    for (let i = 0; i < 5; i += 1) {
      s.performer.move(260, { hand: { ...palm, x: 0.3 }, to: { x: 0.7 } });
      s.performer.move(260, { hand: { ...palm, x: 0.7 }, to: { x: 0.3 } });
    }
    expect(s.of("reset")).toEqual([]);
  });
  it("isn't set off by a palm resting beside a hand at work", () => {
    const s = scene();
    s.performer.hold(300, { ...point, x: 0.65, size: 0.18 });
    s.performer.hold(3000, { ...point, x: 0.65, size: 0.18 }, { ...palm, side: "left", x: 0.3, size: 0.18 });
    expect(s.of("reset")).toEqual([]);
    expect(s.state.mode).toBe("point");
  });
});

describe("pausing with a fist", () => {
  const fist: Acted = { pose: "fist" };
  it("lets nothing through until the hand is opened on purpose", () => {
    const s = scene();
    s.performer.hold(400, fist);
    expect(s.state.mode).toBe("paused");
    s.clear();
    s.performer.hold(400, point);
    s.performer.move(400, { hand: pinch, to: { x: 0.7 } });
    expect(s.commands).toEqual([]);
    expect(s.state.mode).toBe("paused");
    s.performer.hold(100, open);
    expect(s.state.mode).toBe("paused");
    s.performer.hold(700, { pose: "palm" });
    expect(s.state.mode).toBe("idle");
    s.performer.hold(400, point);
    expect(s.state.mode).toBe("point");
  });
  it("stays paused when the hand is taken away and brought back closed", () => {
    const s = scene();
    s.performer.hold(400, fist);
    s.performer.hold(1000);
    s.performer.hold(400, point);
    expect(s.state.mode).toBe("paused");
  });
  it("doesn't take the opening hand for a reset", () => {
    const s = scene();
    s.performer.hold(400, fist);
    s.performer.hold(3000, { pose: "palm" });
    expect(s.of("reset")).toEqual([]);
  });
});

describe("selecting with two fingers", () => {
  const two: Acted = { pose: "two" };
  it("selects after a moment's rest, and once", () => {
    const s = scene();
    s.performer.hold(400, two);
    expect(s.state.mode).toBe("select");
    expect(s.of("select")).toEqual([]);
    expect(s.state.progress).toBeGreaterThan(0);
    s.performer.hold(2000, two);
    expect(s.of("select")).toHaveLength(1);
    s.performer.move(400, { hand: two, to: { x: 0.6 } });
    s.performer.hold(1200, { ...two, x: 0.6 });
    expect(s.of("select")).toHaveLength(2);
  });
  it("selects nothing while moving", () => {
    const s = scene();
    s.performer.hold(300, two);
    s.performer.move(1500, { hand: two, to: { x: 0.8 } });
    expect(s.of("select")).toEqual([]);
  });
  it("only points where there is nothing to select", () => {
    const s = scene(SPACE);
    s.performer.hold(2000, two);
    expect(s.state.mode).toBe("point");
    expect(s.of("select")).toEqual([]);
  });
});

describe("which gesture wins", () => {
  it("puts zooming first, then turning, then moving, then pointing", () => {
    const at = (pose: Acted["pose"], side: "left" | "right"): Acted => ({ pose, side, x: side === "left" ? 0.3 : 0.7, size: 0.18 });
    const settle = (a: Acted["pose"], b: Acted["pose"]) => {
      const s = scene(SPACE);
      s.performer.hold(300, at("relaxed", "left"), at("relaxed", "right"));
      s.performer.hold(700, at(a, "left"), at(b, "right"));
      return s.state.mode;
    };
    expect(settle("pinch", "pinch")).toBe("zoom");
    expect(settle("point", "rotate")).toBe("rotate");
    expect(settle("pinch", "rotate")).toBe("rotate");
    expect(settle("point", "pinch")).toBe("pan");
    expect(settle("pinch", "point")).toBe("pan");
    expect(settle("palm", "point")).toBe("point");
    expect(settle("fist", "point")).toBe("point");
    expect(settle("relaxed", "relaxed")).toBe("idle");
  });
  it("keeps to the hand that began, whatever the other does", () => {
    const s = scene(SPACE);
    const left: Acted = { pose: "point", side: "left", x: 0.3, size: 0.18 };
    s.performer.hold(400, left);
    s.performer.hold(800, left, { pose: "rotate", x: 0.7, size: 0.18 });
    expect(s.state.mode).toBe("point");
    expect(s.of("rotate")).toEqual([]);
  });
  it("uses only the preferred hand, except to zoom", () => {
    const s = scene(PLANE, { hand: "left" });
    s.performer.hold(600, point);
    expect(s.state.mode).toBe("idle");
    s.performer.hold(400);
    s.performer.hold(500, { ...point, side: "left" });
    expect(s.state.mode).toBe("point");
    s.performer.hold(400);
    s.performer.hold(300, ...pair(0.4, "relaxed"));
    s.performer.hold(300, ...pair(0.4));
    expect(s.state.mode).toBe("zoom");
  });
  it("is only ever in one mode, and sends only that mode's commands", () => {
    const s = scene(SPACE);
    const poses: Acted["pose"][] = ["point", "pinch", "rotate", "two", "palm", "fist", "relaxed", "pinch", "rotate", "point"];
    const allowed: Partial<Record<Mode, Command["do"][]>> = { idle: ["leave", "reset"], point: ["point"], select: ["point", "select"], pan: ["pan", "leave"], rotate: ["rotate", "leave"], zoom: ["zoom", "leave"], reset: ["leave"], paused: ["leave"] };
    let before = 0;
    let x = 0.4;
    for (const pose of poses) {
      for (let i = 0; i < 25; i += 1) {
        s.performer.picture({ pose, x: (x += 0.002) });
        for (const c of s.commands.slice(before)) expect(allowed[s.state.mode], `${s.state.mode}: ${c.do}`).toContain(c.do);
        before = s.commands.length;
      }
    }
    expect(new Set(s.modes)).toEqual(new Set(["idle", "point", "pan", "rotate", "reset", "paused"]));
  });
});

describe("when a hand can't be trusted", () => {
  it.each<[string, Acted, Stage]>([["moving", pinch, PLANE], ["turning", { pose: "rotate" }, SPACE], ["pointing", point, PLANE]])("%s stops while the hand is hidden and goes on without a jump", (_, hand, stage) => {
    const s = scene(stage);
    grab(s, hand);
    s.performer.move(300, { hand, to: { x: 0.55 } });
    s.clear();
    s.performer.hold(130);
    expect(s.commands).toEqual([]);
    expect(s.state.held).toBe(true);
    // Back a little way off: the graph must not make up for what wasn't seen.
    s.performer.picture({ ...hand, x: 0.6 });
    s.performer.picture({ ...hand, x: 0.6 });
    s.performer.hold(200, { ...hand, x: 0.6 });
    // The unseen stretch would have been 49 pixels.
    const { dx } = s.total(stage === SPACE ? "rotate" : "pan");
    expect(Math.abs(dx)).toBeLessThan(12);
  });
  it("lets go of everything once the hand has gone", () => {
    for (const [hand, stage] of [[pinch, PLANE], [{ pose: "rotate" }, SPACE], [point, PLANE]] as [Acted, Stage][]) {
      const s = scene(stage);
      grab(s, hand);
      expect(s.state.mode).not.toBe("idle");
      s.performer.hold(400);
      expect(s.state.mode).toBe("idle");
      s.clear();
      s.performer.hold(3000);
      expect(s.commands).toEqual([]);
    }
  });
  it("starts nothing below the confidence asked for, and more caution asks for more", () => {
    const modeAt = (score: number, care: number) => {
      const s = scene(PLANE, { care });
      s.performer.hold(1000, { ...point, score });
      return s.state.mode;
    };
    expect(modeAt(0.95, 0.5)).toBe("point");
    expect(modeAt(0.35, 0.5)).toBe("idle");
    expect(modeAt(0.5, 0)).toBe("point");
    expect(modeAt(0.5, 1)).toBe("idle");
  });
  it("suspends a gesture as confidence falls and takes it up when it returns", () => {
    const s = scene();
    grab(s);
    s.performer.move(300, { hand: pinch, to: { x: 0.55 } });
    s.clear();
    s.performer.move(130, { hand: { ...pinch, x: 0.55, score: 0.1 }, to: { x: 0.6 } });
    expect(s.total("pan").dx).toBeLessThan(25);
    expect(s.state.held).toBe(true);
  });
  it("survives broken reports in the middle of a gesture", () => {
    const [tracker, engine] = [new HandTracker(), new GestureEngine()];
    let time = 0;
    for (const image of [[], [{ x: NaN, y: 0, z: 0 }], Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }))]) {
      const hands = tracker.update({ time: (time += 33), aspect: ASPECT, hands: [{ image, world: image, side: "left", score: 1 }] }, () => smoothingFor(0.5));
      expect(engine.update({ hands, time, aspect: ASPECT, stage: PLANE, settings: DEFAULT_SETTINGS })).toMatchObject({ commands: [], state: { mode: "idle" } });
    }
  });
});

describe("letting go from outside", () => {
  let s: Scene;
  beforeEach(() => {
    s = scene();
    grab(s);
    s.performer.move(300, { hand: pinch, to: { x: 0.55 } });
  });
  it("needs the hand to open before it can take hold again", () => {
    s.engine.release();
    s.clear();
    s.performer.move(400, { hand: { ...pinch, x: 0.55 }, to: { x: 0.7 } });
    expect(s.of("pan")).toEqual([]);
    grab(s, { ...pinch, x: 0.7 });
    expect(s.state.mode).toBe("pan");
  });
  it("tells the graph when a cursor has gone", () => {
    s.performer.hold(600, { ...open, x: 0.55 });
    s.performer.hold(400, point);
    expect(s.engine.release()).toEqual([{ do: "leave" }]);
    expect(s.engine.release()).toEqual([]);
  });
});
