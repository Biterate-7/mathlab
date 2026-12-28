"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { Activity } from "@/lib/hands/engine";
import { handleAt, type Grip, type Handle } from "@/lib/hands/handles";
import type { Spot } from "@/lib/hands/types";
import type { Pad } from "@/lib/sketch/pad";

interface Source {
  activity: Activity;
  handles(): readonly Handle[];
  pad: Pad | null;
}
/** A mouse is aimed much more finely than a hand, and a finger on a screen a little more. */
const AIM: Record<string, number> = { mouse: 0.42, pen: 0.55, touch: 0.8 };
/** What a pointer can take hold of something for. */
const HOLDING = new Set<Activity>(["manipulate", "grab", "rotate"]);
/** How much nearer one step of the wheel brings what is held, as the logarithm of its size. */
const WHEEL = 0.05;
/** What has a use of its own for the mouse. */
const OTHER = "button, select, input, a, [role=slider], .hud";

/**
 * Lets the mouse, a pen or a finger do to a graph what hands do: take hold of
 * the same handles, and draw on the same pad. Whatever isn’t on a handle goes
 * on to the graph, which moves as it always has. Returns what is under the
 * pointer or held by it.
 */
export function useGrips(frame: RefObject<HTMLElement | null>, source: Source): { id: string; isHeld: boolean } | null {
  const [at, setAt] = useState<{ id: string; isHeld: boolean } | null>(null);
  const latest = useRef(source);
  useEffect(() => {
    latest.current = source;
  });

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    let held: { grip: Grip; id: string; pointer: number; at: Spot; wrist: { nearer: number; twist: number } } | null = null;
    let drawing: number | null = null;

    const spot = (event: PointerEvent): Spot => {
      const box = element.getBoundingClientRect();
      return { left: event.clientX - box.left, top: event.clientY - box.top };
    };
    const isOurs = (event: PointerEvent) => event.target instanceof Element && !event.target.closest(OTHER);
    const isPlain = (event: PointerEvent) => event.isPrimary && event.button === 0 && !event.shiftKey;
    const show = (next: typeof at) => {
      element.style.cursor = next ? (next.isHeld ? "grabbing" : "grab") : "";
      setAt((now) => (now?.id === next?.id && now?.isHeld === next?.isHeld ? now : next));
    };
    const take = (event: PointerEvent) => {
      event.stopPropagation();
      element.focus({ preventScroll: true });
      element.setPointerCapture(event.pointerId);
    };

    const onDown = (event: PointerEvent) => {
      if (!isOurs(event) || !isPlain(event) || held || drawing !== null) return;
      const { activity, handles, pad } = latest.current;
      if (HOLDING.has(activity)) {
        const from = spot(event);
        const handle = handleAt(handles(), from, null, AIM[event.pointerType]);
        const grip = handle?.grab(from);
        if (!handle || !grip) return;
        held = { grip, id: handle.id, pointer: event.pointerId, at: from, wrist: { nearer: 0, twist: 0 } };
        take(event);
        show({ id: handle.id, isHeld: true });
      } else if ((activity === "draw" || activity === "create") && pad && pad.state !== "waiting") {
        drawing = event.pointerId;
        take(event);
        pad.ink(spot(event), event.timeStamp);
      }
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerId === held?.pointer) {
        event.stopPropagation();
        held.at = spot(event);
        held.grip.move(held.at, held.wrist);
      } else if (event.pointerId === drawing) {
        event.stopPropagation();
        latest.current.pad?.ink(spot(event), event.timeStamp);
      } else if (event.buttons === 0 && event.pointerType !== "touch") {
        const under = HOLDING.has(latest.current.activity) && isOurs(event) ? handleAt(latest.current.handles(), spot(event), null, AIM[event.pointerType]) : null;
        show(under && { id: under.id, isHeld: false });
      }
    };
    const onEnd = (event: PointerEvent) => {
      if (event.pointerId === held?.pointer) {
        event.stopPropagation();
        if (event.type === "pointerup") held.grip.move(spot(event), held.wrist);
        held.grip.drop();
        held = null;
        show(null);
      } else if (event.pointerId === drawing) {
        event.stopPropagation();
        drawing = null;
        latest.current.pad?.lift();
      }
    };
    /** A mouse can’t come nearer, but its wheel can. */
    const onWheel = (event: WheelEvent) => {
      if (!held || latest.current.activity !== "grab") return;
      event.preventDefault();
      event.stopPropagation();
      held.wrist = { ...held.wrist, nearer: held.wrist.nearer - (event.deltaMode === 1 ? event.deltaY / 3 : event.deltaY / 100) * WHEEL };
      held.grip.move(held.at, held.wrist);
    };
    const onLeave = () => void (!held && show(null));

    // Before the graph hears of them, so that dragging a handle doesn’t drag the graph as well.
    const early = { capture: true };
    element.addEventListener("pointerdown", onDown, early);
    element.addEventListener("pointermove", onMove, early);
    element.addEventListener("pointerup", onEnd, early);
    element.addEventListener("pointercancel", onEnd, early);
    element.addEventListener("pointerleave", onLeave);
    element.addEventListener("wheel", onWheel, { capture: true, passive: false });
    return () => {
      element.removeEventListener("pointerdown", onDown, early);
      element.removeEventListener("pointermove", onMove, early);
      element.removeEventListener("pointerup", onEnd, early);
      element.removeEventListener("pointercancel", onEnd, early);
      element.removeEventListener("pointerleave", onLeave);
      element.removeEventListener("wheel", onWheel, early);
      element.style.cursor = "";
      held?.grip.drop();
    };
  }, [frame]);
  return at;
}
