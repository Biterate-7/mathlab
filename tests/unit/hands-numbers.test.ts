import { describe, expect, it, vi } from "vitest";
import { Glide } from "@/lib/hands/glide";
import { localOnly } from "@/lib/hands/local-only";
import { displacement, gain, spotAt, trackingArea, zoomAsked, zoomStep } from "@/lib/hands/mapping";
import { Pace } from "@/lib/hands/pace";
import { DEFAULT_SETTINGS, RANGES, caution, loadSettings, saveSettings } from "@/lib/hands/settings";
import { problemFrom } from "@/lib/hands/camera";

const graph = { width: 640, height: 400 };
const at = (x: number, y: number) => ({ x, y, z: 0 });

describe("from the picture to the graph", () => {
  it("uses a box with the graph's shape, in the middle of the picture", () => {
    for (const shape of [graph, { width: 900, height: 200 }, { width: 300, height: 700 }]) {
      const area = trackingArea(4 / 3, shape, 0.65);
      expect(area.width / area.height).toBeCloseTo(shape.width / shape.height, 9);
      expect(area.left).toBeGreaterThanOrEqual(0);
      expect(area.top).toBeGreaterThanOrEqual(0);
      expect(area.left + area.width / 2).toBeCloseTo(2 / 3, 9);
      expect(area.top + area.height / 2).toBeCloseTo(0.5, 9);
    }
  });
  it("maps the box onto the whole graph, and keeps the cursor on it", () => {
    const area = trackingArea(4 / 3, graph, 0.65);
    expect(spotAt(at(area.left, area.top), area, graph, 1)).toEqual({ left: 0, top: 0 });
    expect(spotAt(at(2 / 3, 0.5), area, graph, 1)).toEqual({ left: 320, top: 200 });
    expect(spotAt(at(9, -9), area, graph, 1)).toEqual({ left: 640, top: 0 });
    // Greater sensitivity needs a smaller movement, about the same middle.
    expect(spotAt(at(area.left + area.width * 0.75, 0.5), area, graph, 2).left).toBeCloseTo(640, 6);
  });
  it("pans equally for equal movement in any direction, in any graph", () => {
    const area = trackingArea(4 / 3, graph, 0.65);
    const scale = gain(area, graph);
    const right = displacement(at(0.5, 0.5), at(0.6, 0.5), scale, graph);
    const down = displacement(at(0.5, 0.5), at(0.5, 0.6), scale, graph);
    expect(right.dx).toBeCloseTo(down.dy, 9);
    expect(right.dx).toBeCloseTo((0.1 / area.width) * 640, 9);
    expect(right.dy).toBe(0);
  });
  it("limits a single step, keeping its direction", () => {
    const { dx, dy } = displacement(at(0, 0), at(3, 4), 1000, graph);
    expect(Math.hypot(dx, dy)).toBeCloseTo(160, 9);
    expect(dy / dx).toBeCloseTo(4 / 3, 9);
  });
});

describe("zooming with the distance between two hands", () => {
  it("magnifies as they part, by the same factor it shrinks as they meet", () => {
    expect(zoomAsked(0.4, 0.8, 1)).toBeGreaterThan(0.7);
    expect(zoomAsked(0.4, 0.8, 1)).toBeCloseTo(-zoomAsked(0.8, 0.4, 1), 9);
    expect(zoomAsked(0.4, 0.8, 2)).toBeCloseTo(2 * zoomAsked(0.4, 0.8, 1), 9);
  });
  it("ignores tremor, and has no step at the edge of what it ignores", () => {
    expect(zoomAsked(0.4, 0.41, 1)).toBe(0);
    let before = 0;
    for (let apart = 0.4; apart < 0.5; apart += 0.0005) {
      const now = zoomAsked(0.4, apart, 1);
      expect(now - before).toBeLessThan(0.003);
      before = now;
    }
  });
  it.each([[0, 0.5], [0.5, 0], [NaN, 0.5], [0.5, NaN], [-1, 0.5]])("asks for nothing when the distances are %d and %d", (start, now) => {
    expect(zoomAsked(start, now, 1)).toBe(0);
  });
  it("gets there smoothly, without passing it, and never faster than the limit", () => {
    let shown = 0;
    for (let i = 0; i < 60; i += 1) {
      const step = zoomStep(shown, 5, 1 / 30);
      expect(step).toBeGreaterThan(0);
      expect(step).toBeLessThanOrEqual(2.2 / 30 + 1e-9);
      shown += step;
    }
    for (let i = 0; i < 60; i += 1) shown += zoomStep(shown, 5, 1 / 30);
    expect(shown).toBeCloseTo(5, 3);
  });
});

describe("spreading movement over the screen's frames", () => {
  it("hands on exactly what was asked for, then stops", () => {
    const glide = new Glide();
    glide.add({ do: "pan", dx: 30, dy: -12 });
    glide.add({ do: "pan", dx: 10, dy: 0 });
    glide.add({ do: "rotate", dx: 5, dy: 5 });
    glide.add({ do: "zoom", factor: 1.5, at: null });
    const sum = { dx: 0, dy: 0, turn: 0, zoom: 1 };
    let frames = 0;
    while (glide.isMoving) {
      for (const m of glide.step(1 / 60)) {
        if (m.do === "zoom") sum.zoom *= m.factor;
        else if (m.do === "rotate") sum.turn += m.dx;
        else if (m.do === "pan") [sum.dx, sum.dy] = [sum.dx + m.dx, sum.dy + m.dy];
      }
      frames += 1;
      expect(frames).toBeLessThan(30);
    }
    expect(sum.dx).toBeCloseTo(40, 9);
    expect(sum.dy).toBeCloseTo(-12, 9);
    expect(sum.turn).toBeCloseTo(5, 9);
    expect(sum.zoom).toBeCloseTo(1.5, 9);
    expect(frames).toBeGreaterThan(4);
    expect(glide.step(1)).toEqual([]);
  });
  it("can be stopped where it is", () => {
    const glide = new Glide();
    glide.add({ do: "pan", dx: 100, dy: 0 });
    glide.step(1 / 60);
    glide.drop();
    expect(glide.isMoving).toBe(false);
  });
});

describe("keeping pace with the computer", () => {
  const fill = (pace: Pace, took: number, on: "GPU" | "CPU") => Array.from({ length: 24 }, () => pace.record(took, on)).find((c) => c) ?? null;
  it("looks as often as the camera when that is easy, and less often when it isn't", () => {
    const [fast, slow] = [new Pace(), new Pace()];
    fill(fast, 8, "GPU");
    fill(slow, 50, "CPU");
    expect(fast.interval).toBeLessThan(33.4);
    expect(slow.interval).toBeCloseTo(57.5, 5);
    expect([fast.verdict, slow.verdict]).toEqual(["good", "good"]);
  });
  it("tries the processor when the graphics card is slow, and goes back only if that was better", () => {
    const pace = new Pace();
    expect(fill(pace, 90, "GPU")).toBe("CPU");
    expect(fill(pace, 80, "CPU")).toBeNull();
    const other = new Pace();
    expect(fill(other, 90, "GPU")).toBe("CPU");
    expect(fill(other, 200, "CPU")).toBe("GPU");
    // And then stays there.
    expect(fill(other, 90, "GPU")).toBeNull();
    expect(fill(other, 90, "GPU")).toBeNull();
  });
  it("says when it is late, and when it is no use", () => {
    const [late, hopeless] = [new Pace(), new Pace()];
    fill(late, 90, "CPU");
    fill(hopeless, 260, "CPU");
    expect([late.verdict, hopeless.verdict]).toEqual(["late", "hopeless"]);
  });
  it("doesn't judge a computer by the slow moments in which everything starts", () => {
    const pace = new Pace();
    for (const took of [440, 390, 280, 260, 250, 240, 240, 230]) expect(pace.record(took, "GPU")).toBeNull();
    expect(pace.verdict).toBe("good");
    fill(pace, 40, "GPU");
    expect(pace.verdict).toBe("good");
    // One that stays that slow is found out in about five seconds.
    const slow = new Pace();
    let spent = 0;
    while (slow.verdict === "good") {
      slow.record(400, "CPU");
      spent += 400;
    }
    expect(slow.verdict).toBe("hopeless");
    expect(spent).toBeLessThanOrEqual(5200);
  });
  it("isn't thrown by one slow picture or a nonsensical time", () => {
    const pace = new Pace();
    fill(pace, 10, "GPU");
    for (const took of [900, NaN, -5, 0]) pace.record(took, "GPU");
    expect(pace.interval).toBeLessThan(33.4);
  });
});

describe("settings", () => {
  const storage = (start?: string) => {
    let stored = start ?? null;
    return { getItem: () => stored, setItem: (_: string, value: string) => void (stored = value), get stored() { return stored; } };
  };
  it("are kept, and only they are", () => {
    const place = storage();
    saveSettings(place, { ...DEFAULT_SETTINGS, zoom: 1.7, hand: "left", preview: "large" });
    expect(loadSettings(place)).toMatchObject({ zoom: 1.7, hand: "left", preview: "large" });
    expect(Object.keys(JSON.parse(place.stored!) as object).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
  });
  it.each(["not json", "null", "[]", "7", '{"zoom":"fast","pan":900,"hand":"third","introduced":1}'])("fall back one by one when what is stored is %s", (stored) => {
    expect(loadSettings(storage(stored))).toEqual(DEFAULT_SETTINGS);
  });
  it("keep the good ones when others are damaged", () => {
    expect(loadSettings(storage('{"zoom":2,"pan":900}'))).toEqual({ ...DEFAULT_SETTINGS, zoom: 2 });
  });
  it("survive storage that is missing, full or forbidden", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings({ setItem: () => { throw new Error("full"); } }, DEFAULT_SETTINGS)).not.toThrow();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
  it("have defaults inside their ranges", () => {
    for (const [key, { min, max }] of Object.entries(RANGES)) {
      const value = DEFAULT_SETTINGS[key as keyof typeof RANGES];
      expect(value).toBeGreaterThanOrEqual(min);
      expect(value).toBeLessThanOrEqual(max);
    }
  });
  it("make more caution ask for more trust, more time and a tighter pinch", () => {
    const [low, high] = [caution({ care: 0, pinch: 0.3 }), caution({ care: 1, pinch: 0.3 })];
    expect(high.confidence).toBeGreaterThan(low.confidence);
    expect(high.patience).toBeGreaterThan(low.patience);
    expect(high.pinch).toBeLessThan(low.pinch);
  });
});

describe("what the tracking worker may fetch", () => {
  it("is only MathLab's own files", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response("ok"));
    const guarded = localOnly(fetch, "https://mathlab.test");
    await guarded("/hand-tracking/hand_landmarker.task");
    await guarded("https://mathlab.test/hand-tracking/x.wasm");
    await guarded(new URL("https://mathlab.test/a"));
    expect(fetch).toHaveBeenCalledTimes(3);
    for (const address of ["https://odml.pa.googleapis.com/v1/log", "//example.com/x", "http://mathlab.test/a", "https://mathlab.test.example.com/", new Request("https://example.com/")]) {
      await expect(guarded(address, { method: "POST" })).rejects.toThrow(TypeError);
    }
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});

describe("what the browser says about the camera", () => {
  const error = (name: string, message = "") => new DOMException(message, name);
  it.each([
    [error("NotAllowedError", "Permission denied"), "blocked"], [error("NotAllowedError", "Permission dismissed"), "dismissed"], [error("SecurityError"), "blocked"],
    [error("NotFoundError"), "no-camera"], [error("OverconstrainedError"), "no-camera"], [error("NotReadableError"), "busy"], [error("AbortError"), "busy"],
    [new Error("?"), "failed"], ["?", "failed"],
  ])("%s means %s", (thrown, code) => expect(problemFrom(thrown).code).toBe(code));
});
