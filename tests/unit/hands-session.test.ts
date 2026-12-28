import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { panViewport, zoomViewport } from "@/lib/graph/viewport";
import type { Camera as OpenedCamera } from "@/lib/hands/camera";
import type { Activity } from "@/lib/hands/engine";
import { problem } from "@/lib/hands/problems";
import type { Delegate, Recognizer, Sighting } from "@/lib/hands/recognizer";
import { HandSession } from "@/lib/hands/session";
import { DEFAULT_SETTINGS } from "@/lib/hands/settings";
import { Targets, type GraphTarget } from "@/lib/hands/targets";
import type { RawHand } from "@/lib/hands/types";
import type { Camera } from "@/lib/notebook/figures";
import { DEFAULT_VIEWPORT } from "@/lib/notebook/model";
import { approach, homeCamera, orbit, slide } from "@/lib/space/camera";
import { ASPECT, Performer, rawHand, type Acted } from "../hands/performer";

const SIZE = { clientWidth: 640, clientHeight: 400 };
const element = () => Object.assign(new EventTarget(), SIZE) as unknown as HTMLElement;

/** A flat graph's viewport and a figure's camera, moved by the very functions the real ones use. */
function planeTarget(id = "plane") {
  const graph = { viewport: { ...DEFAULT_VIEWPORT }, latex: "y=x^2", aim: null as { left: number; top: number } | null, marked: 0 };
  const target: GraphTarget = {
    id, kind: "plane", label: "Graph", element: element(),
    pan: (dx, dy) => void (graph.viewport = panViewport(graph.viewport, -dx / 640, dy / 400)),
    zoom: (factor, at) => void (graph.viewport = zoomViewport(graph.viewport, 1 / factor, at ? at.left / 640 : 0.5, at ? 1 - at.top / 400 : 0.5)),
    reset: () => void (graph.viewport = { ...DEFAULT_VIEWPORT }),
    point: (at) => void (graph.aim = at),
    leave: () => void (graph.aim = null),
    select: (at) => {
      if (at.left < 320) return false;
      graph.marked += 1;
      return true;
    },
  };
  return { graph, target };
}
const BOUNDS = { center: [0, 0, 0] as [number, number, number], radius: 3 };
function spaceTarget(id = "space") {
  const figure = { camera: homeCamera(BOUNDS, 1.6) as Camera };
  const target: GraphTarget = {
    id, kind: "space", label: "Surface", element: element(),
    pan: (dx, dy) => void (figure.camera = slide(figure.camera, dx, dy, 400)),
    zoom: (factor) => void (figure.camera = approach(figure.camera, 1 / factor, BOUNDS)),
    rotate: (dx, dy) => void (figure.camera = orbit(figure.camera, dx * 0.45, dy * 0.45)),
    reset: () => void (figure.camera = homeCamera(BOUNDS, 1.6)),
  };
  return { figure, target };
}

class StandIn implements OpenedCamera {
  stream = { id: "stream" } as unknown as MediaStream;
  isOpen = true;
  onPicture: ((time: number) => void) | null = null;
  grabbed: { close: ReturnType<typeof vi.fn> }[] = [];
  constructor(readonly lose: () => void) {}
  watch(onPicture: (time: number) => void) {
    this.onPicture = onPicture;
    return () => void (this.onPicture = null);
  }
  async grab() {
    if (!this.isOpen) return null;
    const picture = { close: vi.fn() };
    this.grabbed.push(picture);
    return picture as unknown as ImageBitmap;
  }
  aspect = () => ASPECT;
  close() {
    this.isOpen = false;
    this.onPicture = null;
  }
}
class Reader implements Recognizer {
  delegate: Delegate = "GPU";
  isClosed = false;
  took = 10;
  hands: RawHand[] = [];
  answer: () => Promise<Sighting> = async () => ({ hands: this.hands, took: this.took });
  find = () => this.answer();
  switchTo = vi.fn(async (delegate: Delegate) => void (this.delegate = delegate));
  close = () => void (this.isClosed = true);
}

function setUp() {
  const targets = new Targets();
  const cameras: StandIn[] = [];
  const readers: Reader[] = [];
  const frames = new Set<(time: number) => void>();
  const stored = new Map<string, string>();
  const said: string[] = [];
  const openCamera = vi.fn(async (lose: () => void): Promise<OpenedCamera> => cameras[cameras.push(new StandIn(lose)) - 1]!);
  const createRecognizer = vi.fn(async (): Promise<Recognizer> => readers[readers.push(new Reader()) - 1]!);
  const session = new HandSession({
    targets, openCamera, createRecognizer,
    storage: { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => void stored.set(k, v) },
    onNextFrame: (run) => {
      frames.add(run);
      return () => frames.delete(run);
    },
    notify: (message) => void said.push(message),
  });
  let now = 0;
  /** The screen draws until nothing is moving. */
  const settle = () => {
    for (let i = 0; i < 200 && frames.size > 0; i += 1) {
      now += 16;
      const due = [...frames];
      frames.clear();
      for (const run of due) run(performance.now() + now);
    }
    return frames.size;
  };
  const performer = new Performer((raw, time) => {
    session.read(raw, time, ASPECT);
    settle();
  });
  return { targets, cameras, readers, frames, stored, said, openCamera, createRecognizer, session, settle, performer };
}
type Kit = ReturnType<typeof setUp>;
const flush = async () => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
};

let kit: Kit;
beforeEach(() => {
  vi.useFakeTimers();
  kit = setUp();
});
afterEach(() => {
  kit.session.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const begin = async (target: GraphTarget) => {
  kit.targets.add(target);
  kit.session.change({ introduced: true });
  kit.session.open(target.id, target.kind);
  await kit.session.start();
};

describe("the camera's lifetime", () => {
  it("isn't opened by showing the panel, only by asking for it", async () => {
    const { target } = planeTarget();
    kit.targets.add(target);
    kit.session.open(target.id, target.kind);
    await flush();
    expect(kit.openCamera).not.toHaveBeenCalled();
    expect(kit.session.state).toMatchObject({ isOpen: true, status: "off" });
    const starting = kit.session.start();
    expect(kit.session.state.status).toBe("asking");
    await starting;
    expect(kit.session.state.status).toBe("on");
    expect(kit.openCamera).toHaveBeenCalledOnce();
  });
  it.each<[string, (k: Kit) => void, string, boolean]>([
    ["pausing", (k) => k.session.pause(), "paused", false],
    ["turning off", (k) => k.session.stop(), "off", true],
    ["closing the panel", (k) => k.session.close(), "off", true],
    ["hiding the page", (k) => k.session.setHidden(true), "paused", false],
    ["losing the camera", (k) => k.cameras[0]!.lose(), "failed", true],
  ])("ends with %s", async (_, act, status, frees) => {
    await begin(planeTarget().target);
    act(kit);
    expect(kit.cameras[0]!.isOpen).toBe(false);
    expect(kit.cameras[0]!.onPicture).toBeNull();
    expect(kit.session.state).toMatchObject({ status, stream: null, mode: "idle", hands: [] });
    expect(kit.readers[0]!.isClosed).toBe(frees);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("doesn't come back on by itself when the page is shown again", async () => {
    await begin(planeTarget().target);
    kit.session.setHidden(true);
    kit.session.setHidden(false);
    await flush();
    expect(kit.session.state).toMatchObject({ status: "paused", pausedBy: "hidden" });
    expect(kit.openCamera).toHaveBeenCalledOnce();
    await kit.session.start();
    expect(kit.session.state.status).toBe("on");
    // The model is still there, so it isn't loaded again.
    expect(kit.createRecognizer).toHaveBeenCalledOnce();
  });
  it("is closed again if it was turned off while the browser was asking", async () => {
    const { target } = planeTarget();
    kit.targets.add(target);
    kit.session.open(target.id, target.kind);
    let allow!: (camera: OpenedCamera) => void;
    const camera = new StandIn(() => {});
    kit.openCamera.mockImplementationOnce(() => new Promise((resolve) => (allow = resolve)));
    const starting = kit.session.start();
    kit.session.close();
    allow(camera);
    await starting;
    expect(camera.isOpen).toBe(false);
    expect(kit.session.state).toMatchObject({ status: "off", stream: null });
    expect(kit.createRecognizer).not.toHaveBeenCalled();
  });
  it("frees a model that finishes loading too late", async () => {
    const { target } = planeTarget();
    kit.targets.add(target);
    kit.session.open(target.id, target.kind);
    let loaded!: (r: Recognizer) => void;
    kit.createRecognizer.mockImplementationOnce(() => new Promise((resolve) => (loaded = resolve)));
    const starting = kit.session.start();
    await flush();
    expect(kit.session.state.status).toBe("loading");
    kit.session.stop();
    expect(kit.cameras[0]!.isOpen).toBe(false);
    const late = new Reader();
    loaded(late);
    await starting;
    expect(late.isClosed).toBe(true);
    expect(kit.session.state.status).toBe("off");
  });
  it("stays off if the page was hidden while the browser was asking", async () => {
    kit.session.setHidden(true);
    await begin(planeTarget().target);
    expect(kit.cameras[0]!.isOpen).toBe(false);
    expect(kit.session.state).toMatchObject({ status: "paused", pausedBy: "hidden" });
  });
  it("is opened once however often it is asked for", async () => {
    const { target } = planeTarget();
    kit.targets.add(target);
    await Promise.all([kit.session.start(), kit.session.start(), kit.session.start()]);
    await kit.session.start();
    expect(kit.openCamera).toHaveBeenCalledOnce();
  });
  it("ends when the graph goes away for good, but not while its expression is being edited", async () => {
    const { target } = planeTarget();
    await begin(target);
    kit.targets.add(target)();
    vi.advanceTimersByTime(800);
    expect(kit.session.state.status).toBe("on");
    const remove = kit.targets.add(target);
    vi.advanceTimersByTime(5000);
    expect(kit.session.state.status).toBe("on");
    remove();
    vi.advanceTimersByTime(2000);
    expect(kit.cameras[0]!.isOpen).toBe(false);
    expect(kit.session.state.isOpen).toBe(false);
    expect(kit.said).toHaveLength(1);
  });
  it("waits longer for a graph that was chosen while it was still loading", () => {
    const { target } = planeTarget();
    kit.session.open(target.id, "plane");
    vi.advanceTimersByTime(5000);
    expect(kit.session.state.isOpen).toBe(true);
    kit.targets.add(target);
    vi.advanceTimersByTime(20_000);
    expect(kit.session.state.isOpen).toBe(true);
  });
  it("is told when a graph can be used for more than before", () => {
    let activities: readonly Activity[] = ["navigate"];
    const { target } = planeTarget();
    kit.targets.add({ ...target, element: target.element, activities: () => activities });
    kit.session.open(target.id, "plane");
    const seen: (readonly Activity[])[] = [];
    kit.targets.store.subscribe(() => seen.push(kit.session.activities));
    activities = ["navigate", "manipulate"];
    kit.targets.changed();
    expect(seen).toEqual([["navigate", "manipulate"]]);
    kit.session.choose("manipulate");
    expect(kit.session.state.activity).toBe("manipulate");
  });
});

describe("when something is wrong", () => {
  it.each(["blocked", "dismissed", "no-camera", "busy", "insecure", "unsupported"] as const)("says so if the camera is %s, and can be tried again", async (code) => {
    kit.openCamera.mockRejectedValueOnce(problem(code));
    await begin(planeTarget().target);
    expect(kit.session.state).toMatchObject({ status: "failed", problem: { code } });
    expect(kit.session.state.problem!.message.length).toBeGreaterThan(20);
    await kit.session.start();
    expect(kit.session.state).toMatchObject({ status: "on", problem: null });
  });
  it("turns the camera off if the model can't be loaded", async () => {
    kit.createRecognizer.mockRejectedValueOnce(problem("model"));
    await begin(planeTarget().target);
    expect(kit.session.state).toMatchObject({ status: "failed", problem: { code: "model" } });
    expect(kit.cameras[0]!.isOpen).toBe(false);
  });
  const look = async (times: number) => {
    for (let i = 0; i < times; i += 1) {
      vi.advanceTimersByTime(300);
      kit.cameras.at(-1)!.onPicture?.(performance.now());
      await flush();
    }
  };
  it("gives up on a computer that is far too slow, after trying both ways", async () => {
    await begin(planeTarget().target);
    kit.readers[0]!.took = 400;
    await look(30);
    expect(kit.readers[0]!.switchTo).toHaveBeenCalledWith("CPU");
    await look(30);
    expect(kit.session.state).toMatchObject({ status: "failed", problem: { code: "slow" } });
    expect(kit.cameras[0]!.isOpen).toBe(false);
  });
  it("gets over a picture that can't be read, and stops if none can", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await begin(planeTarget().target);
    const reader = kit.readers[0]!;
    const good = reader.answer;
    reader.answer = () => Promise.reject(new Error("broken"));
    await look(3);
    expect(kit.session.state.status).toBe("on");
    reader.answer = good;
    await look(1);
    reader.answer = () => Promise.reject(new Error("broken"));
    await look(5);
    expect(kit.session.state).toMatchObject({ status: "failed", problem: { code: "failed" } });
    expect(error).toHaveBeenCalledTimes(8);
  });
  it("skips pictures while one is being read, rather than falling behind", async () => {
    await begin(planeTarget().target);
    let answer!: (s: Sighting) => void;
    kit.readers[0]!.answer = () => new Promise((resolve) => (answer = resolve));
    await look(6);
    expect(kit.cameras[0]!.grabbed).toHaveLength(1);
    answer({ hands: [], took: 10 });
    await flush();
    await look(1);
    expect(kit.cameras[0]!.grabbed).toHaveLength(2);
  });
  it("lets go if pictures stop coming", async () => {
    const { target, graph } = planeTarget();
    await begin(target);
    kit.performer.hold(400, { pose: "point" });
    expect(kit.session.state.mode).toBe("point");
    vi.advanceTimersByTime(800);
    expect(kit.session.state).toMatchObject({ mode: "idle", letGo: false });
    expect(graph.aim).toBeNull();
    // The same hand points on when they come again, without having to open first.
    kit.performer.time += 800;
    kit.performer.hold(100, { pose: "point" });
    expect(kit.session.state.mode).toBe("point");
    expect(graph.aim).not.toBeNull();
  });
});

describe("hands on a flat graph", () => {
  const relaxed: Acted = { pose: "relaxed" };
  const pinch: Acted = { pose: "pinch" };
  const width = (v: typeof DEFAULT_VIEWPORT) => v.xMax - v.xMin;
  const both = (pose: Acted["pose"], apart: number): [Acted, Acted] => [{ pose, side: "left", x: 0.5 - apart / 2, size: 0.18 }, { pose, side: "right", x: 0.5 + apart / 2, size: 0.18 }];

  it("drags it as the mouse would: right shows more of the left, and its scale stays", async () => {
    const { target, graph } = planeTarget();
    await begin(target);
    kit.performer.hold(300, relaxed);
    kit.performer.hold(300, pinch);
    kit.performer.move(500, { hand: pinch, to: { x: 0.6, y: 0.4 } });
    expect(graph.viewport.xMin).toBeLessThan(DEFAULT_VIEWPORT.xMin - 1);
    expect(graph.viewport.yMin).toBeLessThan(DEFAULT_VIEWPORT.yMin - 0.5);
    expect(width(graph.viewport)).toBeCloseTo(width(DEFAULT_VIEWPORT), 9);
    expect(graph.latex).toBe("y=x^2");
  });
  it("zooms about the middle and stays within the graph's own limits", async () => {
    const { target, graph } = planeTarget();
    await begin(target);
    const [a, b] = both("pinch", 0.3);
    for (let i = 0; i < 30; i += 1) {
      kit.performer.hold(300, ...both("relaxed", 0.3));
      kit.performer.hold(300, a, b);
      kit.performer.move(700, { hand: a, to: { x: 0.12 } }, { hand: b, to: { x: 0.88 } });
      kit.performer.hold(300, ...both("pinch", 0.76));
    }
    expect(width(graph.viewport)).toBeLessThan(1);
    expect(width(graph.viewport)).toBeGreaterThanOrEqual(1e-6);
    expect((graph.viewport.xMin + graph.viewport.xMax) / 2).toBeCloseTo((DEFAULT_VIEWPORT.xMin + DEFAULT_VIEWPORT.xMax) / 2, 6);
  });
  it("points, selects, says when nothing was there, and resets the view alone", async () => {
    const { target, graph } = planeTarget();
    await begin(target);
    const two: Acted = { pose: "two", y: 0.75 };
    kit.performer.hold(400, { ...two, x: 0.6 });
    expect(graph.aim).not.toBeNull();
    kit.performer.hold(1000, { ...two, x: 0.6 });
    expect(graph.marked).toBe(1);
    expect(kit.session.state.missed).toBe(false);
    kit.performer.move(300, { hand: { ...two, x: 0.6 }, to: { x: 0.4 } });
    kit.performer.hold(1200, { ...two, x: 0.4 });
    expect(graph.marked).toBe(1);
    expect(kit.session.state.missed).toBe(true);
    kit.performer.hold(500);
    expect(graph.aim).toBeNull();
    target.zoom(4, null);
    kit.performer.hold(2500, { pose: "palm" });
    expect(graph.viewport).toEqual(DEFAULT_VIEWPORT);
    expect(graph).toMatchObject({ latex: "y=x^2", marked: 1 });
  });
  it("comes to rest: nothing is drawn once nothing moves", async () => {
    const { target, graph } = planeTarget();
    await begin(target);
    kit.performer.hold(300, relaxed);
    kit.performer.hold(300, pinch);
    kit.performer.move(500, { hand: pinch, to: { x: 0.65 } });
    kit.performer.hold(300);
    const then = { ...graph.viewport };
    kit.performer.hold(5000);
    expect(kit.frames.size).toBe(0);
    expect(graph.viewport).toEqual(then);
  });
  it("gives way to the mouse, wheel and keyboard until the hand starts again", async () => {
    const { target, graph } = planeTarget();
    await begin(target);
    for (const event of ["pointerdown", "wheel", "keydown"]) {
      kit.performer.hold(300, relaxed);
      kit.performer.hold(300, pinch);
      expect(kit.session.state.mode).toBe("pan");
      target.element.dispatchEvent(new Event(event));
      expect(kit.session.state.mode).toBe("idle");
      const then = { ...graph.viewport };
      kit.performer.move(300, { hand: pinch, to: { x: 0.7 } });
      expect(graph.viewport).toEqual(then);
    }
  });
  it("stops listening to a graph it has let go of", async () => {
    const { target } = planeTarget();
    const added = vi.spyOn(target.element, "addEventListener");
    const removed = vi.spyOn(target.element, "removeEventListener");
    await begin(target);
    kit.session.close();
    expect(added).toHaveBeenCalledTimes(3);
    expect(removed).toHaveBeenCalledTimes(3);
  });
});

describe("hands on a figure in space", () => {
  const turn: Acted = { pose: "rotate" };
  it("turns it as the mouse does, and no further than the poles", async () => {
    const { target, figure } = spaceTarget();
    await begin(target);
    const home = figure.camera;
    kit.performer.hold(400, turn);
    kit.performer.move(500, { hand: turn, to: { x: 0.6 } });
    kit.performer.hold(200, { ...turn, x: 0.6 });
    // Dragging right turns the figure to the right, which takes the camera the other way about.
    const turned = ((home.azimuth - figure.camera.azimuth + 540) % 360) - 180;
    expect(turned).toBeGreaterThan(20);
    expect(figure.camera.elevation).toBeCloseTo(home.elevation, 0);
    expect(figure.camera).toMatchObject({ distance: home.distance, target: home.target });
    for (let i = 0; i < 6; i += 1) {
      kit.performer.hold(400);
      kit.performer.hold(400, { ...turn, y: 0.35 });
      kit.performer.move(500, { hand: { ...turn, y: 0.35 }, to: { y: 0.75 } });
    }
    expect(figure.camera.elevation).toBe(90);
  });
  it("slides, zooms within its limits, and goes home", async () => {
    const { target, figure } = spaceTarget();
    await begin(target);
    const home = figure.camera;
    kit.performer.hold(300, { pose: "relaxed" });
    kit.performer.hold(300, { pose: "pinch" });
    kit.performer.move(500, { hand: { pose: "pinch" }, to: { x: 0.6 } });
    expect(figure.camera.target).not.toEqual(home.target);
    expect(figure.camera).toMatchObject({ azimuth: home.azimuth, elevation: home.elevation });
    for (let i = 0; i < 8; i += 1) target.zoom(9, null);
    expect(figure.camera.distance).toBeCloseTo(BOUNDS.radius * 0.4, 9);
    kit.performer.hold(400);
    kit.performer.hold(2500, { pose: "palm" });
    expect(figure.camera).toEqual(home);
  });
});

describe("changing graph", () => {
  it("lets go of the first before taking up the second, with the camera still on", async () => {
    const [first, second] = [planeTarget(), spaceTarget()];
    kit.targets.add(second.target);
    await begin(first.target);
    kit.performer.hold(400, { pose: "point" });
    expect(first.graph.aim).not.toBeNull();
    kit.session.open("space", "space");
    expect(first.graph.aim).toBeNull();
    expect(kit.session.state.status).toBe("on");
    const home = second.figure.camera;
    kit.performer.hold(500);
    kit.performer.hold(400, { pose: "rotate" });
    kit.performer.move(400, { hand: { pose: "rotate" }, to: { x: 0.6 } });
    expect(second.figure.camera.azimuth).not.toBe(home.azimuth);
    expect(first.graph.viewport).toEqual(DEFAULT_VIEWPORT);
  });
});

describe("the introduction", () => {
  const step = () => kit.session.state.introduction?.step ?? null;
  const beginNew = async (target: GraphTarget) => {
    kit.targets.add(target);
    kit.session.open(target.id, target.kind);
    expect(step()).toBe("welcome");
    await kit.session.start();
  };
  it("is worked through by making each gesture, and isn't shown again", async () => {
    await beginNew(spaceTarget().target);
    expect(step()).toBe("place");
    kit.performer.hold(300, { pose: "palm", size: 0.05 });
    expect(kit.session.state.introduction).toMatchObject({ placement: "far", progress: 0 });
    kit.performer.hold(300);
    kit.performer.hold(1700, { pose: "palm", size: 0.2 });
    expect(step()).toBe("point");
    kit.performer.hold(2000, { pose: "point", size: 0.2 });
    expect(step()).toBe("pinch");
    kit.performer.hold(300, { pose: "relaxed", size: 0.2 });
    kit.performer.hold(300, { pose: "pinch", size: 0.2 });
    kit.performer.move(700, { hand: { pose: "pinch", size: 0.2 }, to: { x: 0.7 } });
    expect(step()).toBe("zoom");
    const both = (pose: Acted["pose"], apart: number): [Acted, Acted] => [{ pose, side: "left", x: 0.5 - apart / 2, size: 0.18 }, { pose, side: "right", x: 0.5 + apart / 2, size: 0.18 }];
    kit.performer.hold(500);
    kit.performer.hold(300, ...both("relaxed", 0.3));
    kit.performer.hold(300, ...both("pinch", 0.3));
    const [a, b] = both("pinch", 0.3);
    kit.performer.move(700, { hand: a, to: { x: 0.2 } }, { hand: b, to: { x: 0.8 } });
    kit.performer.hold(300, ...both("pinch", 0.6));
    expect(step()).toBe("rotate");
    kit.performer.hold(500);
    kit.performer.hold(400, { pose: "rotate" });
    kit.performer.move(700, { hand: { pose: "rotate" }, to: { x: 0.75 } });
    expect(step()).toBe("adjust");
    kit.session.nextStep();
    expect(step()).toBe("done");
    // It measured this person's hand, and kept only numbers from the settings.
    expect(kit.session.state.settings.pinch).not.toBe(DEFAULT_SETTINGS.pinch);
    kit.session.endIntroduction();
    kit.session.close();
    kit.session.open("space", "space");
    expect(step()).toBeNull();
  });
  it("leaves turning out for a flat graph, and can be skipped at any point with the usual settings", async () => {
    await beginNew(planeTarget().target);
    expect(kit.session.state.introduction!.steps).not.toContain("rotate");
    kit.session.nextStep();
    kit.session.endIntroduction();
    expect(step()).toBeNull();
    expect(kit.session.state.settings).toEqual({ ...DEFAULT_SETTINGS, introduced: true });
    expect(kit.session.state.status).toBe("on");
  });
  it("suits itself to someone whose pinch doesn't quite close", async () => {
    await beginNew(planeTarget().target);
    for (const _ of [1, 2]) kit.session.nextStep();
    expect(step()).toBe("pinch");
    // Finger and thumb steadily near each other, a little wider than the usual limit.
    for (let i = 0; i < 160; i += 1) kit.session.read([rawHand({ pose: "pinch", gap: 0.036 })], 5000 + i * 33, ASPECT);
    expect(kit.session.state.settings.pinch).toBeGreaterThan(DEFAULT_SETTINGS.pinch);
    expect(kit.session.state.settings.pinch).toBeLessThanOrEqual(0.47);
  });
});

describe("a second hand that reads wider", () => {
  it("is allowed for once it has been tried in the introduction", async () => {
    const { target } = planeTarget();
    kit.targets.add(target);
    kit.session.open(target.id, target.kind);
    await kit.session.start();
    for (let i = 0; i < 3; i += 1) kit.session.nextStep();
    expect(kit.session.state.introduction!.step).toBe("zoom");
    const hands: [Acted, Acted] = [{ pose: "pinch", side: "left", x: 0.3, size: 0.18, gap: 0.041 }, { pose: "pinch", side: "right", x: 0.7, size: 0.18 }];
    kit.performer.hold(400, { ...hands[0], pose: "relaxed", gap: undefined }, { ...hands[1], pose: "relaxed" });
    kit.performer.hold(3000, ...hands);
    expect(kit.session.state.mode).toBe("pan");
    kit.performer.hold(2000, ...hands);
    expect(kit.session.state.settings.pinch).toBeGreaterThan(DEFAULT_SETTINGS.pinch);
    expect(kit.session.state.mode).toBe("zoom");
  });
});

describe("what is kept", () => {
  it("is the settings and nothing the camera saw", async () => {
    await begin(planeTarget().target);
    kit.performer.hold(1000, { pose: "point" });
    kit.session.change({ zoom: 2 });
    kit.session.restoreDefaults();
    expect(kit.session.state.settings).toEqual({ ...DEFAULT_SETTINGS, introduced: true });
    expect([...kit.stored.keys()]).toEqual(["mathlab:hand-tracking"]);
    expect(JSON.parse([...kit.stored.values()][0]!)).toEqual({ ...DEFAULT_SETTINGS, introduced: true });
  });
  it("tells the interface only what changed", async () => {
    await begin(planeTarget().target);
    kit.performer.hold(600, { pose: "palm", score: 1 });
    kit.performer.hold(1500, { pose: "fist", score: 1 });
    const changed = vi.fn();
    const stop = kit.session.store.subscribe(changed);
    kit.performer.hold(2000, { pose: "fist", score: 1 });
    stop();
    expect(changed.mock.calls.length).toBeLessThan(5);
  });
  it("ignores pictures without a usable time", async () => {
    await begin(planeTarget().target);
    kit.session.read([rawHand({ pose: "point" })], NaN, ASPECT);
    expect(kit.session.state.hands).toEqual([]);
  });
});
