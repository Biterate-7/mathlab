import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chooseActivity, chooseManner, closeEditing, offerEditing, openEditing, passEditing, useEditing, type Activity } from "@/lib/editing";
import type { Pad } from "@/lib/sketch/pad";

const state = () => useEditing.getState();
const offer = (id: string, activities: Activity[] = ["navigate", "manipulate", "draw"], pad: Pad | null = null) => offerEditing(id, { activities, pad: () => pad });

beforeEach(() => {
  vi.useFakeTimers();
  closeEditing();
  useEditing.setState({ graphs: {} });
});
afterEach(() => vi.useRealTimers());

describe("the editing tools", () => {
  it("belong to one graph at a time, and start by only looking at it", () => {
    offer("a");
    offer("b");
    openEditing("a");
    chooseActivity("draw");
    openEditing("b");
    expect(state().activeId).toBe("b");
    closeEditing();
    expect(state()).toMatchObject({ activeId: null, activity: "navigate" });
  });
  it("do only what the graph offers", () => {
    offer("a", ["navigate", "grab"]);
    openEditing("a");
    chooseActivity("draw");
    expect(state().activity).toBe("navigate");
    chooseActivity("grab");
    expect(state().activity).toBe("grab");
  });
  it("go on to another graph only while they are open", () => {
    offer("a");
    passEditing("b", "manipulate");
    expect(state().activeId).toBeNull();
    openEditing("a");
    passEditing("b", "manipulate");
    expect(state()).toMatchObject({ activeId: "b", activity: "manipulate" });
  });
  it("stay open while their graph is briefly away, and close once it is gone", () => {
    const leave = offer("a");
    openEditing("a");
    leave();
    vi.advanceTimersByTime(1000);
    const leaveAgain = offer("a");
    vi.advanceTimersByTime(5000);
    expect(state().activeId).toBe("a");
    leaveAgain();
    vi.advanceTimersByTime(2000);
    expect(state().activeId).toBeNull();
  });
  it("wait longer for a graph that still has to be worked out", () => {
    openEditing("new");
    vi.advanceTimersByTime(5000);
    expect(state().activeId).toBe("new");
    vi.advanceTimersByTime(6000);
    expect(state().activeId).toBeNull();
  });
  it("read a drawing again when it is to become something else", () => {
    const readAgain = vi.fn();
    offer("a", ["navigate", "draw"], { readAgain } as unknown as Pad);
    chooseManner("smooth");
    expect(readAgain).not.toHaveBeenCalled();
    openEditing("a");
    chooseManner("precise");
    expect(state().manner).toBe("precise");
    expect(readAgain).toHaveBeenCalledOnce();
  });
});
