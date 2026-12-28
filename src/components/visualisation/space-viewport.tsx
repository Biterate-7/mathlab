"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useStore } from "zustand";
import { useActiveTarget, useActivity, useHands } from "@/lib/hands";
import type { Camera } from "@/lib/notebook/figures";
import { VIEWS, approach, homeCamera, orbit, projector, slide, type Bounds, type ViewName } from "@/lib/space/camera";
import { flatten } from "@/lib/space/flatten";
import { IN_PLACE } from "@/lib/space/placement";
import { Placing } from "@/lib/space/placing";
import { settled, settledLabels, type SpaceScene } from "@/lib/space/space-scene";
import type { SpaceView } from "@/lib/space/three-view";
import { GraphStage } from "@/components/graph/graph-stage";
import { GraphTools } from "@/components/graph/graph-tools";
import { SpaceHands, type SpaceEditing } from "@/components/hands/space-hands";
import { padKey, undoKey } from "@/components/graph/undo-keys";
import { SceneSvg } from "./scene-svg";

const SAVE_PAUSE_MS = 400;
const ZOOM_STEP = 1.25;
/** Degrees turned for each pixel dragged. */
const TURN = 0.45;

interface SpaceViewportProps {
  /** The same for as long as the figure is on the page, even while it can't be drawn. */
  id: string;
  scene: SpaceScene;
  /** Null for the usual view. */
  camera: Camera | null;
  label: string;
  onCameraChange(camera: Camera | null): void;
  /** What can be taken hold of or drawn, if it can be more than looked at. */
  editing?: SpaceEditing;
}

export function SpaceViewport(props: SpaceViewportProps) {
  return (
    <GraphStage id={props.id} kind="space">
      <Space {...props} />
    </GraphStage>
  );
}

/**
 * A three-dimensional scene that can be turned, moved and zoomed. The camera
 * lives here while it moves and is handed back once it rests.
 */
function Space({ id, scene, camera: saved, label, onCameraChange, editing }: SpaceViewportProps) {
  const box = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<SpaceView | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [near, setNear] = useState(false);
  const [engine, setEngine] = useState<"loading" | "ready" | "flat">("loading");
  const [moving, setMoving] = useState<{ camera: Camera; base: Camera | null } | null>(null);

  const aspect = size.height > 0 ? size.width / size.height : 1.6;
  const { center, radius } = scene.bounds;
  const [cx, cy, cz] = center;
  const bounds = useMemo<Bounds>(() => ({ center: [cx, cy, cz], radius }), [cx, cy, cz, radius]);
  // A camera set from elsewhere, by undo or a command, replaces one still being moved.
  const camera = moving && moving.base === saved ? moving.camera : (saved ?? homeCamera(bounds, aspect));

  const latest = useRef({ camera, saved, bounds, size, onCameraChange });
  useEffect(() => {
    latest.current = { camera, saved, bounds, size, onCameraChange };
  });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const move = (change: (camera: Camera) => Camera) => {
    const next = change(latest.current.camera);
    latest.current.camera = next;
    setMoving({ camera: next, base: latest.current.saved });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      latest.current.onCameraChange(latest.current.camera);
    }, SAVE_PAUSE_MS);
  };
  const reset = (name: ViewName = "usual") => {
    clearTimeout(timer.current);
    timer.current = undefined;
    setMoving(null);
    onCameraChange(name === "usual" ? null : homeCamera(bounds, aspect, name));
  };
  useEffect(
    () => () => {
      // Leaving within the pause must not lose the last turn.
      if (timer.current === undefined) return;
      clearTimeout(timer.current);
      latest.current.onCameraChange(latest.current.camera);
    },
    [],
  );

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const resize = new ResizeObserver(() => setSize({ width: node.clientWidth, height: node.clientHeight }));
    // Browsers allow only a few WebGL pictures at once, so only those near the screen have one.
    const sight = new IntersectionObserver(([entry]) => setNear(entry?.isIntersecting ?? false), {
      rootMargin: "400px",
      // The page scrolls inside the window, which rootMargin alone doesn't reach.
      scrollMargin: "400px",
    } as IntersectionObserverInit);
    resize.observe(node);
    sight.observe(node);
    const onWheel = (event: WheelEvent) => {
      // As with graphs, the page keeps scrolling until the picture has been clicked.
      if (!event.ctrlKey && !node.contains(document.activeElement)) return;
      event.preventDefault();
      const amount = event.deltaMode === 1 ? event.deltaY / 3 : event.deltaY / 100;
      move((c) => approach(c, 1.15 ** amount, latest.current.bounds));
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      resize.disconnect();
      sight.disconnect();
      node.removeEventListener("wheel", onWheel);
    };
  }, []);

  const isActive = useActiveTarget() === id;
  const activity = useActivity(id);
  const hasSize = size.width > 0 && size.height > 0;
  useEffect(() => {
    const node = host.current;
    if (!near || !hasSize || !node) return;
    let stopped = false;
    let instance: SpaceView | null = null;
    import("@/lib/space/three-view")
      .then(({ createSpaceView }) => {
        if (stopped) return;
        instance = createSpaceView(node, { onLost: () => setEngine("flat") });
        view.current = instance;
        setEngine("ready");
      })
      .catch(() => {
        if (!stopped) setEngine("flat");
      });
    return () => {
      stopped = true;
      view.current = null;
      instance?.destroy();
      setEngine((e) => (e === "ready" ? "loading" : e));
    };
  }, [near, hasSize]);

  const ready = engine === "ready";
  useEffect(() => {
    if (ready) view.current?.setCamera(camera);
  }, [ready, camera]);
  const placing = editing?.whole?.placing ?? null;
  const placed = useRef(scene.placement);
  useEffect(() => {
    placed.current = scene.placement;
    if (!ready) return;
    view.current?.setScene(scene);
    // It is redrawn under a hand that still has it.
    const { now, isHeld } = placing?.store.getState() ?? {};
    if (now && isHeld) view.current?.place(now);
  }, [ready, scene, placing]);
  // Moved as a whole, only the picture of it moves. None of the page is drawn again for that.
  useEffect(() => placing?.store.subscribe(({ now }) => view.current?.place(now ?? placed.current ?? IN_PLACE)), [placing]);
  useEffect(() => {
    if (ready) view.current?.resize(size.width, size.height);
  }, [ready, size]);

  const isUnderHand = useHands((s) => s.over?.id === "object") && isActive;
  useEffect(() => {
    if (ready) view.current?.light(isUnderHand);
  }, [ready, isUnderHand]);

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const from = pointers.current.get(event.pointerId);
    if (!from) return;
    const to = { x: event.clientX, y: event.clientY };
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    if (pointers.current.size === 2) {
      // Two fingers: spreading them zooms and moving them together slides.
      const other = [...pointers.current].find(([id]) => id !== event.pointerId)![1];
      const gap = (p: { x: number; y: number }) => Math.hypot(p.x - other.x, p.y - other.y) || 1;
      move((c) => slide(approach(c, gap(from) / gap(to), bounds), dx / 2, dy / 2, size.height));
    } else if (event.shiftKey || event.buttons === 2 || event.buttons === 4) move((c) => slide(c, dx, dy, size.height));
    else move((c) => orbit(c, dx * TURN, dy * TURN));
    pointers.current.set(event.pointerId, to);
  };
  const release = (event: PointerEvent) => void pointers.current.delete(event.pointerId);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    const pad = (isActive && editing?.paper?.(activity)?.pad) || null;
    if (undoKey(event, pad) || padKey(event, pad) || event.altKey || event.ctrlKey || event.metaKey) return;
    const pan = event.shiftKey;
    const step = (right: number, up: number) => move((c) => (pan ? slide(c, right * 30, -up * 30, size.height) : orbit(c, right * 8, up * 8)));
    const actions: Record<string, () => void> = {
      ArrowLeft: () => step(-1, 0),
      ArrowRight: () => step(1, 0),
      ArrowUp: () => step(0, 1),
      ArrowDown: () => step(0, -1),
      "+": () => move((c) => approach(c, 1 / ZOOM_STEP, bounds)),
      "=": () => move((c) => approach(c, 1 / ZOOM_STEP, bounds)),
      "-": () => move((c) => approach(c, ZOOM_STEP, bounds)),
      "0": () => reset(),
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  };


  return (
    <div
      ref={box}
      role="application"
      tabIndex={0}
      aria-label={`${label}. Drag or use the arrow keys to turn, hold Shift to move, plus and minus zoom, 0 resets the view.`}
      data-engine={engine}
      className="relative h-full cursor-grab touch-none overflow-hidden select-none focus-visible:-outline-offset-2 active:cursor-grabbing"
      onKeyDown={onKeyDown}
      onPointerDown={(e) => {
        if (e.target instanceof Element && e.target.closest("button, select")) return;
        e.currentTarget.focus({ preventScroll: true });
        e.currentTarget.setPointerCapture(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }}
      onPointerMove={onPointerMove}
      onPointerUp={release}
      onPointerCancel={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div ref={host} className="absolute inset-0" />
      {hasSize && engine !== "loading" && <Drawn isFlat={engine === "flat"} scene={scene} placing={placing ?? NEVER} camera={camera} size={size} label={label} />}
      <GraphTools
        id={id}
        kind="space"
        onZoomIn={() => move((c) => approach(c, 1 / ZOOM_STEP, bounds))}
        onZoomOut={() => move((c) => approach(c, ZOOM_STEP, bounds))}
        onReset={() => reset()}
      />
      <SpaceHands
        id={id}
        label={label}
        frame={box}
        pan={(dx, dy) => move((c) => slide(c, dx, dy, size.height))}
        zoom={(factor) => move((c) => approach(c, 1 / factor, bounds))}
        rotate={(dx, dy) => move((c) => orbit(c, dx * TURN, dy * TURN))}
        reset={() => reset()}
        steady={() => move((c) => c)}
        camera={camera}
        editing={editing}
      />
      <select
        aria-label="Viewing angle"
        value=""
        onChange={(e) => reset(e.target.value as ViewName)}
        className="absolute top-2 left-2 h-7 cursor-pointer rounded border border-line bg-canvas/95 px-1.5 text-[13px] text-muted hover:text-ink"
      >
        <option value="" disabled hidden>
          View from
        </option>
        {Object.entries(VIEWS).map(([name, v]) => (
          <option key={name} value={name}>
            {v.label}
          </option>
        ))}
      </select>
      {engine === "flat" && (
        <p className="pointer-events-none absolute bottom-2 left-2 rounded bg-canvas/90 px-1.5 text-[12px] text-muted">Drawn without 3D graphics, which aren’t available here.</p>
      )}
    </div>
  );
}

/** For a figure that can’t be moved. */
const NEVER = new Placing();

/** The labels over the picture, or without 3D graphics the picture itself. They go where the object is taken, without the rest of the page. */
function Drawn({ isFlat, scene, placing, camera, size: { width, height }, label }: { isFlat: boolean; scene: SpaceScene; placing: Placing; camera: Camera; size: { width: number; height: number }; label: string }) {
  const now = useStore(placing.store, (s) => s.now);
  const placement = now ?? scene.placement;
  if (isFlat) return <SceneSvg scene={flatten(now ? settled(scene, now) : scene, camera, width, height, label)} />;
  const project = projector(camera, width, height);
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 size-full">
      {settledLabels(scene, placement).map((l, i) => {
        const { x, y } = project(l.at);
        return (
          <text key={i} x={x + 5} y={y - 5} fontSize={12} fill={l.color} className="graph-label tabular-nums">
            {l.text}
          </text>
        );
      })}
    </svg>
  );
}
