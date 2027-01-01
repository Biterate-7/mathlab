"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { describeDiagram, seenIn } from "@/lib/diagram/describe";
import { drawGrid, drawObject, inked, labelItem, labelsOf, clearWays, marksOf, windowOf, type DrawnLabel, type Setting } from "@/lib/diagram/draw";
import type { Editor, Press } from "@/lib/diagram/editor";
import type { Box, Pt } from "@/lib/diagram/geometry";
import { needs, type Diagram, type DiagramObject, type DiagramSettings, type View } from "@/lib/diagram/model";
import type { Shown as ShownObject } from "@/lib/diagram/resolve";
import { onScreen } from "@/lib/theme/ink";
import { PALETTE } from "@/lib/visualisation/scene";
import { Item } from "@/components/visualisation/scene-svg";
import { Overlay } from "./overlay";
import { useEditorState, type Shown } from "./use-editor";
import { WritingBox } from "./writing-box";

const ZOOM_STEP = 1.3;
/** Lines that go on for ever are drawn this many pixels at a time, so that moving the view seldom draws them again. */
const TILE = 640;

/** Where the pointer is, from the top left of the drawing. */
interface Spot {
  left: number;
  top: number;
}

/** The surface of a diagram: draws what is on it, and hands on what the pointer and the keys do there. */
export function DiagramCanvas({ editor, diagram, shown, frame }: { editor: Editor; diagram: Diagram; shown: Shown; frame: RefObject<HTMLDivElement | null> }) {
  const [size, setSize] = useState(editor.size);
  const { view, parts, resolved } = shown;
  const mode = useEditorState(editor, (s) => s.mode);
  const [isFocused, setFocused] = useState(false);
  const origin = { left: size.width / 2 - view.x * view.scale, top: size.height / 2 + view.y * view.scale };
  const latest = useRef(origin);
  useLayoutEffect(() => {
    latest.current = origin;
  });

  useLayoutEffect(() => {
    const node = frame.current;
    if (!node) return;
    const measure = () => {
      editor.resize(node.clientWidth, node.clientHeight);
      setSize(editor.size);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => {
      observer.disconnect();
      // Leaving within the pause must not lose the last pan or zoom.
      editor.keepView();
      editor.cancel();
    };
  }, [editor, frame]);

  const spotOf = (event: { clientX: number; clientY: number }): Spot => {
    const bounds = frame.current!.getBoundingClientRect();
    return { left: event.clientX - bounds.left, top: event.clientY - bounds.top };
  };
  const pressOf = (event: globalThis.PointerEvent): Press => {
    const { left, top } = spotOf(event);
    const kind = event.pointerType;
    return {
      at: [left - latest.current.left, top - latest.current.top],
      pointer: kind === "touch" ? "touch" : "mouse", isShift: event.shiftKey, isCtrl: event.ctrlKey || event.metaKey,
      // A mouse always says a half. Only a pen knows how hard it is pressed.
      pressure: kind === "pen" ? event.pressure : 0.5,
    };
  };
  const pointers = usePointers(editor, frame, spotOf, pressOf);

  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    // As on a graph, the wheel only zooms once the diagram has been clicked, or with Ctrl held.
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || node.contains(document.activeElement))) return;
      event.preventDefault();
      const bounds = node.getBoundingClientRect();
      const amount = Math.max(-1, Math.min(1, event.deltaY / 100));
      editor.zoomBy(1.18 ** -amount, [event.clientX - bounds.left - bounds.width / 2, event.clientY - bounds.top - bounds.height / 2]);
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [editor, frame]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.altKey) return;
    const isCtrl = event.ctrlKey || event.metaKey;
    const { key } = event;
    const looks: Record<string, () => void> = {
      "+": () => editor.zoomBy(ZOOM_STEP), "=": () => editor.zoomBy(ZOOM_STEP), "-": () => editor.zoomBy(1 / ZOOM_STEP), "0": () => editor.fit(),
      ArrowLeft: () => editor.panBy(60, 0), ArrowRight: () => editor.panBy(-60, 0), ArrowUp: () => editor.panBy(0, 60), ArrowDown: () => editor.panBy(0, -60),
    };
    if (key === " " && !isCtrl) pointers.holdToPan(true);
    else if (!editor.key({ key, isCtrl, isShift: event.shiftKey })) {
      if (isCtrl) return;
      if (looks[key]) looks[key]();
      else if (key === "Escape") event.currentTarget.blur();
      else return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div className="relative h-full overflow-hidden">
      <div
        ref={frame}
        tabIndex={0}
        role="application"
        aria-label={`${describeDiagram(diagram)}. Enter goes through what is drawn, arrow keys move it, plus and minus zoom, 0 shows everything.`}
        data-testid="diagram-canvas"
        data-mode={mode}
        className={`h-full select-none focus-visible:outline-none ${CURSORS[mode] ?? "cursor-crosshair"} ${mode === "select" && !isFocused ? "touch-pan-y" : "touch-none"}`}
        onKeyDown={onKeyDown}
        onKeyUp={(event) => event.key === " " && pointers.holdToPan(false)}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          pointers.holdToPan(false);
        }}
        {...pointers.handlers}
      >
        <svg width={size.width} height={size.height} className="block" aria-hidden>
          <g transform={`translate(${origin.left} ${origin.top})`}>
            <Drawing editor={editor} shown={shown} settings={diagram.settings} size={size} />
            <Overlay editor={editor} parts={parts} resolved={resolved} scale={view.scale} settings={diagram.settings} />
            <Ink editor={editor} />
          </g>
        </svg>
      </div>
      {isFocused && <span className="pointer-events-none absolute inset-0 border-2 border-accent/40 group-data-[stage]/stage:opacity-0" aria-hidden />}
      <WritingBox editor={editor} diagram={diagram} origin={origin} scale={view.scale} onDone={() => frame.current?.focus({ preventScroll: true })} />
    </div>
  );
}

const CURSORS: Record<string, string> = { select: "cursor-default", pan: "cursor-grab active:cursor-grabbing", text: "cursor-text", eraser: "cursor-none" };

// ------------------------------------------------------------- the pointer

const DOUBLE_MS = 420;

/** Turns what mice, pens and fingers do into drawing, panning and zooming. */
function usePointers(editor: Editor, frame: RefObject<HTMLDivElement | null>, spotOf: (event: PointerEvent) => Spot, pressOf: (event: globalThis.PointerEvent) => Press) {
  const touches = useRef(new Map<number, Spot>());
  const panned = useRef<{ id: number; from: Spot } | null>(null);
  const isPinching = useRef(false);
  const isHeldToPan = useRef(false);
  /** Once there is a pen, a finger in the way of it is a hand resting on the screen. */
  const hasPen = useRef(false);
  const lastPress = useRef<(Spot & { time: number }) | null>(null);

  const middleOf = ([a, b]: Spot[]) => ({ left: (a!.left + b!.left) / 2, top: (a!.top + b!.top) / 2, apart: Math.hypot(a!.left - b!.left, a!.top - b!.top) });

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const node = event.currentTarget;
    const at = spotOf(event);
    const isTouch = event.pointerType === "touch";
    node.focus({ preventScroll: true });
    if (event.pointerType === "pen") hasPen.current = true;
    if (event.button > 1) return;
    node.setPointerCapture(event.pointerId);
    if (isTouch) {
      touches.current.set(event.pointerId, at);
      if (touches.current.size === 2) {
        editor.cancel();
        panned.current = null;
        isPinching.current = true;
      }
      if (touches.current.size > 1) return;
    }
    // Stops the middle button from scrolling the page, and a drag from choosing text.
    event.preventDefault();
    const { mode } = editor.state;
    if (event.button === 1 || isHeldToPan.current || mode === "pan" || (isTouch && hasPen.current && mode === "pen")) {
      panned.current = { id: event.pointerId, from: at };
      return;
    }
    editor.down(pressOf(event.nativeEvent));
    // A finger on an empty part moves the view, since there is no other way to.
    if (isTouch && editor.isBoxing) {
      editor.cancel();
      panned.current = { id: event.pointerId, from: at };
    }
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const at = spotOf(event);
    if (touches.current.has(event.pointerId)) {
      const before = [...touches.current.values()];
      touches.current.set(event.pointerId, at);
      if (isPinching.current) {
        if (touches.current.size !== 2) return;
        const [was, is] = [middleOf(before), middleOf([...touches.current.values()])];
        const { width, height } = editor.size;
        editor.panBy(is.left - was.left, is.top - was.top);
        if (was.apart > 0) editor.zoomBy(is.apart / was.apart, [is.left - width / 2, is.top - height / 2]);
        return;
      }
    }
    if (panned.current) {
      if (panned.current.id !== event.pointerId) return;
      editor.panBy(at.left - panned.current.from.left, at.top - panned.current.from.top);
      panned.current.from = at;
      return;
    }
    // A pen says where it was between frames as well, which is what makes a quick line smooth.
    const all = editor.isInking ? (event.nativeEvent.getCoalescedEvents?.() ?? []) : [];
    for (const each of all.length > 0 ? all : [event.nativeEvent]) editor.move(pressOf(each));
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const wasPinching = isPinching.current;
    touches.current.delete(event.pointerId);
    if (touches.current.size === 0) isPinching.current = false;
    if (panned.current?.id === event.pointerId) panned.current = null;
    else if (!wasPinching) {
      editor.up(pressOf(event.nativeEvent));
      // The browser’s own double click gets lost when what was pressed is drawn again in between.
      const { left, top } = spotOf(event);
      const before = lastPress.current;
      const isSecond = before !== null && event.button === 0 && event.timeStamp - before.time < DOUBLE_MS && Math.hypot(left - before.left, top - before.top) < 6;
      lastPress.current = isSecond ? null : { time: event.timeStamp, left, top };
      if (isSecond) editor.doubleClick(pressOf(event.nativeEvent));
    }
  };

  return {
    holdToPan: (isHeld: boolean) => {
      isHeldToPan.current = isHeld;
      frame.current?.classList.toggle("!cursor-grab", isHeld);
    },
    handlers: {
      onPointerDown, onPointerMove, onPointerUp,
      onPointerCancel: (event: PointerEvent<HTMLDivElement>) => {
        touches.current.delete(event.pointerId);
        if (touches.current.size === 0) isPinching.current = false;
        panned.current = null;
        editor.cancel();
      },
      onPointerLeave: () => editor.leave(),
    },
  };
}

// --------------------------------------------------------------- what is on it

/** Everything that is kept, and what would be. Each object is drawn again only when something about it changes. */
function Drawing({ editor, shown: { parts, resolved, view }, settings, size }: { editor: Editor; shown: Shown; settings: DiagramSettings; size: { width: number; height: number } }) {
  const { scale } = view;
  const ghosts = useEditorState(editor, (s) => s.ghosts);
  const { constraints } = parts;
  const marks = useMemo(() => marksOf({ constraints }), [constraints]);
  const reach = useReach(view, size);
  const setting: Setting = { scale, settings, parts, resolved, marks, reach };
  const ways = useMemo(() => clearWays(parts, resolved), [parts, resolved]);
  const points: DiagramObject[] = [];
  const others: DiagramObject[] = [];
  const seen = seenIn(parts.objects);
  for (const object of seen) (object.kind === "point" ? points : others).push(object);
  return (
    <>
      <Grid reach={reach} scale={scale} hasGrid={settings.hasGrid} />
      {settings.hasAxes && drawGrid(windowOf(view, size.width, size.height), scale, { hasGrid: false, hasAxes: true }).map((item, i) => <Item key={i} item={item} />)}
      {[...others, ...points].map((object) => (
        <DrawnObject key={object.id} object={object} shown={resolved.get(object.id)} setting={setting} isGhost={ghosts.has(object.id)} />
      ))}
      {seen.flatMap((object) => labelsOf(object, setting, ways).map((label) => <Label key={`${label.id}/${label.part}`} {...label} />))}
    </>
  );
}

const Grid = memo(function Grid({ reach, scale, hasGrid }: { reach: Box; scale: number; hasGrid: boolean }) {
  return drawGrid(reach, scale, { hasGrid, hasAxes: false }).map((item, i) => <Item key={i} item={item} />);
});

/** More of the plane than is in view, which stays the same until the view has moved some way. */
function useReach({ x, y, scale }: View, { width, height }: { width: number; height: number }): Box {
  const [across, down] = [Math.round((x * scale) / TILE) * TILE, Math.round((y * scale) / TILE) * TILE];
  return useMemo(() => {
    const [w, h] = [width / 2 + TILE, height / 2 + TILE];
    return { left: (across - w) / scale, right: (across + w) / scale, bottom: (down - h) / scale, top: (down + h) / scale };
  }, [across, down, scale, width, height]);
}

interface DrawnObjectProps {
  object: DiagramObject;
  shown: ShownObject | null;
  setting: Setting;
  isGhost: boolean;
}
const DrawnObject = memo(
  function DrawnObject({ object, setting, isGhost }: DrawnObjectProps) {
    const items = drawObject(object, setting);
    if (items.length === 0) return null;
    return (
      <g data-object={object.id} data-kind={object.kind} opacity={isGhost ? 0.6 : undefined}>
        {items.map((item, i) => (
          <Item key={i} item={item} />
        ))}
      </g>
    );
  },
  (a, b) =>
    a.object === b.object && a.shown === b.shown && a.isGhost === b.isGhost && a.setting.scale === b.setting.scale && a.setting.marks === b.setting.marks && a.setting.reach === b.setting.reach &&
    // The lines that show how an image was made, for one, are drawn from what it stands on.
    needs(a.object).every((id) => a.setting.resolved.get(id) === b.setting.resolved.get(id)),
);

const Label = memo(function Label(label: DrawnLabel) {
  return (
    <g data-label={`${label.id}/${label.part}`}>
      <Item item={labelItem(label)} />
    </g>
  );
});

/** The line as it is being drawn. It is put on the page directly, since that has to keep up with a hand. */
function Ink({ editor }: { editor: Editor }) {
  const path = useRef<SVGPathElement>(null);
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      frame = 0;
      const node = path.current;
      if (!node) return;
      const { ink } = editor;
      if (ink.length === 0) {
        node.setAttribute("d", "");
        return;
      }
      const { width = 2.4, color = "ink" } = editor.option("pen") as { width?: number; color?: keyof typeof PALETTE };
      const [item] = inked(ink.length === 1 ? [...ink, ink[0]!] : ink, PALETTE[color], Number(width), editor.diagram.view.scale);
      if (item?.kind !== "path") return;
      node.setAttribute("d", item.lines.map((line) => `M${line.map(([x, y]: Pt) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}${item.closed ? "Z" : ""}`).join(""));
      node.setAttribute("fill", onScreen(item.fill ?? "none"));
      node.setAttribute("stroke", onScreen(item.stroke ?? "none"));
      node.setAttribute("stroke-width", String(item.strokeWidth ?? 0));
    };
    const stop = editor.onInk(() => {
      // Once lifted it goes at once, or it would be there twice for a moment.
      if (editor.ink.length === 0) draw();
      else frame ||= requestAnimationFrame(draw);
    });
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, [editor]);
  return <path ref={path} strokeLinecap="round" strokeLinejoin="round" />;
}
