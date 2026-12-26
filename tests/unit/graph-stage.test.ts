import { beforeEach, describe, expect, it, vi } from "vitest";
import { enterFullScreen, fillWindow, leaveFullScreen, leaveWindow, modeOf, useStage, watchForLeaving } from "@/lib/graph/stage";

/** Just enough of a browser's full screen. */
class Screen extends EventTarget {
  fullscreenElement: object | null = null;
  refuses = false;
  exits = 0;
  documentElement = {
    requestFullscreen: async () => {
      if (this.refuses) throw new TypeError("Not allowed");
      this.change(this.documentElement);
    },
  };
  exitFullscreen = async () => {
    this.exits += 1;
    this.change(null);
  };
  change(element: object | null) {
    this.fullscreenElement = element;
    this.dispatchEvent(new Event("fullscreenchange"));
  }
}

let screen: Screen;
let keys: EventTarget;
const mode = (id = "a") => modeOf(useStage.getState(), id);
const settle = () => new Promise((done) => setTimeout(done));
beforeEach(() => {
  screen = new Screen();
  keys = new EventTarget();
  vi.stubGlobal("document", screen);
  vi.stubGlobal("window", keys);
  useStage.setState({ id: null, isWide: false, isFull: false });
});

describe("where a graph is shown", () => {
  it("fills the window without taking the screen", async () => {
    fillWindow("a");
    await settle();
    expect([mode("a"), mode("b")]).toEqual(["window", "page"]);
    expect(screen.fullscreenElement).toBeNull();
    leaveWindow();
    expect(mode()).toBe("page");
  });

  it("goes back from the full screen to where it was", async () => {
    enterFullScreen("a");
    await settle();
    expect(mode()).toBe("screen");
    expect(screen.fullscreenElement).not.toBeNull();
    leaveFullScreen();
    expect(mode()).toBe("page");
    expect(screen.fullscreenElement).toBeNull();

    fillWindow("a");
    enterFullScreen("a");
    await settle();
    leaveFullScreen();
    expect(mode()).toBe("window");
  });

  it("remembers what tracking did while it was on the full screen", async () => {
    enterFullScreen("a");
    await settle();
    fillWindow("a");
    expect(mode()).toBe("screen");
    leaveFullScreen();
    expect(mode()).toBe("window");

    enterFullScreen("a");
    leaveWindow();
    expect(mode()).toBe("screen");
    leaveFullScreen();
    expect(mode()).toBe("page");
  });

  it("still fills the window where the browser refuses the full screen", async () => {
    screen.refuses = true;
    enterFullScreen("a");
    await settle();
    expect(mode()).toBe("screen");
    leaveFullScreen();
    expect(mode()).toBe("page");
    expect(screen.exits).toBe(0);
  });

  it("gives the screen back when left before the browser got there", async () => {
    enterFullScreen("a");
    leaveFullScreen();
    await settle();
    expect(screen.fullscreenElement).toBeNull();
    expect(mode()).toBe("page");
  });

  it("is left by Escape, which does nothing else, and by the browser itself", async () => {
    const stop = watchForLeaving();
    fillWindow("a");
    enterFullScreen("a");
    await settle();
    const other = Object.assign(new Event("keydown", { cancelable: true }), { key: "a" });
    keys.dispatchEvent(other);
    expect([mode(), other.defaultPrevented]).toEqual(["screen", false]);
    const escape = Object.assign(new Event("keydown", { cancelable: true }), { key: "Escape" });
    keys.dispatchEvent(escape);
    expect([mode(), escape.defaultPrevented]).toEqual(["window", true]);

    enterFullScreen("a");
    await settle();
    screen.change(null);
    expect(mode()).toBe("window");
    stop();
  });
});
