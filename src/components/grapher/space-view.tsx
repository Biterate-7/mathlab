"use client";

import { Box, Home, Minus, Orbit, Plus, Square, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { GROUNDS } from "@/lib/grapher/project/colors";
import { DEFAULT_SPACE, type SpaceView as View } from "@/lib/grapher/project/model";
import { shortName } from "@/lib/grapher/project/studies";
import { fontOf, writeOver } from "@/lib/grapher/render/plane";
import { project, sightOf, turned, zoomedTo, type P3 } from "@/lib/grapher/render/space-camera";
import { in3, isInBox, boxOf, place3 } from "@/lib/grapher/render/space-scene";
import type { SpacePainter } from "@/lib/grapher/render/space-painter";
import type { Pen } from "@/lib/grapher/render/pen";
import { layersOf } from "@/lib/grapher/runtime/layers";
import type { Session } from "@/lib/grapher/runtime/session";
import { onceAFrame } from "@/lib/grapher/runtime/soon";
import { Button, IconButton } from "@/components/ui/button";
import { useBoardApi } from "./board";
import { pointText3 } from "./commands";
import { useSession } from "./context";

const SAVED_MS = 400;
const PRESETS = [
  { name: "From above", turn: -Math.PI / 2, tilt: Math.PI / 2 },
  { name: "From the front", turn: -Math.PI / 2, tilt: 0 },
  { name: "From the side", turn: 0, tilt: 0 },
] as const;

/** Where the 3D graph is looked at from. It moves far more often than it needs saving. */
class Eye {
  view: View;
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private readonly session: Session) {
    this.view = session.store.graph.space;
  }
  /** Takes in changes made elsewhere, such as the ends of an axis. */
  sync(): void {
    const { space } = this.session.store.graph;
    this.view = this.timer === undefined ? space : { ...space, turn: this.view.turn, tilt: this.view.tilt, zoom: this.view.zoom, pan: this.view.pan };
  }
  move(change: Partial<View>): void {
    this.view = { ...this.view, ...change };
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), SAVED_MS);
    this.session.paint();
  }
  save(): void {
    if (this.timer === undefined) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    const { turn, tilt, zoom, pan, isFlat } = this.view;
    this.session.store.setSpace({ turn, tilt, zoom, pan, isFlat });
  }
}

/** The numbers along the axes and the names of things, drawn flat over the 3D picture. */
export function paintLabels(pen: Pen, painter: Pick<SpacePainter, "labels" | "size">, session: Session, view: View): void {
  const settings = session.shownSettings;
  const ground = GROUNDS[settings.theme];
  const sight = sightOf(view);
  const box = boxOf(view);
  const toCube = (p: P3): P3 => [box.x, box.y, box.z].map(([a, b], i) => (2 * p[i]! - a - b) / (b - a)) as unknown as P3;
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  for (const { at, text, isName } of painter.labels) {
    const p = project(toCube(at), sight, view.isFlat, painter.size);
    if (!p) continue;
    if (isName) writeOver(pen, text, p.x, p.y, ground, 15 * settings.textSize, "600");
    else {
      pen.font = fontOf(11 * settings.textSize);
      pen.strokeStyle = ground.halo;
      pen.lineWidth = 3;
      pen.fillStyle = ground.text;
      pen.strokeText(text, p.x + 9, p.y + 9);
      pen.fillText(text, p.x + 9, p.y + 9);
    }
  }
  pen.textAlign = "left";
  for (const layer of layersOf(session)) {
    if (!layer.label) continue;
    const shape = layer.shapes[0];
    const at = layer.marks[0]?.at ?? (shape && ("c" in shape ? shape.c : "pts" in shape ? shape.pts[0] : shape.b));
    if (!at || !isInBox(in3(at), box)) continue;
    const p = project(toCube(in3(at)), sight, view.isFlat, painter.size);
    if (p) writeOver(pen, layer.label, p.x + 11, p.y - 12, ground, 13 * settings.textSize);
  }
}

export function SpaceView({ describedBy, painterRef }: { describedBy: string; painterRef: React.RefObject<{ painter: SpacePainter; view(): View } | null> }) {
  const session = useSession();
  const board = useBoardApi();
  const box = useRef<HTMLDivElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const eye = useMemo(() => new Eye(session), [session]);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ apart: number; x: number; y: number } | null>(null);
  const start = useRef<{ x: number; y: number; isStill: boolean } | null>(null);
  const [state, setState] = useState<"opening" | "ready" | "failed">("opening");
  const [attempt, setAttempt] = useState(0);
  const [isSpinning, setIsSpinning] = useState(false);
  const [found, setFound] = useState<{ id: string; at: P3 } | null>(null);
  const [isFlat, setIsFlat] = useState(eye.view.isFlat);

  useEffect(() => {
    let painter: SpacePainter | null = null;
    let isGone = false;
    const element = box.current!;
    const paint = onceAFrame(() => {
      if (!painter) return;
      eye.sync();
      painter.setScene(layersOf(session), eye.view, session.shownSettings);
      painter.render(eye.view);
      const canvas = over.current;
      const pen = canvas?.getContext("2d");
      if (!canvas || !pen) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const [width, height] = [Math.round(painter.size.width * ratio), Math.round(painter.size.height * ratio)];
      if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height];
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      pen.clearRect(0, 0, painter.size.width, painter.size.height);
      paintLabels(pen as Pen, painter, session, eye.view);
    });
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element;
      if (width < 1 || height < 1) return;
      session.setSize({ width, height });
      painter?.resize({ width, height });
      paint();
    };
    const observer = new ResizeObserver(measure);
    const stop = session.onPaint(paint);
    // The 3D engine is large, so it is fetched only when a graph needs it.
    import("@/lib/grapher/render/space-painter").then(({ SpacePainter: Painter }) => {
      if (isGone) return;
      painter = new Painter(() => setState("failed"));
      Object.assign(painter.canvas.style, { position: "absolute", inset: "0" });
      element.prepend(painter.canvas);
      painterRef.current = { painter, view: () => eye.view };
      setState("ready");
      observer.observe(element);
      measure();
    }).catch((error: unknown) => {
      console.error("The 3D view couldn’t start", error);
      if (!isGone) setState("failed");
    });
    return () => {
      isGone = true;
      observer.disconnect();
      stop();
      paint.cancel();
      eye.save();
      painter?.dispose();
      painterRef.current = null;
    };
  }, [session, eye, painterRef, attempt]);

  useEffect(() => {
    if (!isSpinning) return;
    let last = 0;
    let frame = requestAnimationFrame(function turn(now) {
      eye.move(turned(eye.view, last ? -Math.min(100, now - last) * 0.0004 : 0, 0));
      last = now;
      frame = requestAnimationFrame(turn);
    });
    return () => cancelAnimationFrame(frame);
  }, [isSpinning, eye]);
  useEffect(() => {
    const element = box.current!;
    const onWheel = (event: WheelEvent) => {
      if ((event.target as Element).closest("[data-panel]")) return;
      event.preventDefault();
      eye.move({ zoom: zoomedTo(eye.view.zoom, Math.exp(-Math.max(-240, Math.min(240, event.deltaY * (event.deltaMode === 1 ? 16 : 1))) * (event.ctrlKey ? 0.01 : 0.0014))) });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [eye]);

  const placeOf = (event: { clientX: number; clientY: number }) => {
    const { left, top } = box.current!.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  };
  const slide = (dx: number, dy: number) => {
    const { zoom, pan } = eye.view;
    const k = (2 * sightOf({ ...eye.view, zoom }).half) / Math.max(1, session.size.height);
    eye.move({ pan: [pan[0] + dx * k, pan[1] - dy * k] });
  };
  const onPointerDown = (event: PointerEvent) => {
    if ((event.target as Element).closest("[data-panel]")) return;
    const at = placeOf(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, at);
    start.current = { ...at, isStill: true };
    setIsSpinning(false);
  };
  const onPointerMove = (event: PointerEvent) => {
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    const at = placeOf(event);
    pointers.current.set(event.pointerId, at);
    if (start.current && Math.hypot(at.x - start.current.x, at.y - start.current.y) > 4) start.current.isStill = false;
    if (start.current?.isStill && pointers.current.size === 1) return;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [typeof at, typeof at];
      const now = { apart: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const old = gesture.current;
      gesture.current = now;
      if (!old) return;
      slide(now.x - old.x, now.y - old.y);
      if (old.apart > 10 && now.apart > 10) eye.move({ zoom: zoomedTo(eye.view.zoom, now.apart / old.apart) });
      return;
    }
    const [dx, dy] = [at.x - before.x, at.y - before.y];
    if (event.shiftKey || event.buttons & 6) slide(dx, dy);
    else eye.move(turned(eye.view, dx * 0.008, dy * 0.008));
  };
  const onPointerUp = (event: PointerEvent) => {
    if (!pointers.current.delete(event.pointerId)) return;
    gesture.current = null;
    if (!start.current?.isStill || event.type !== "pointerup") return;
    const at = placeOf(event);
    const hit = painterRef.current?.painter.hit(at.x, at.y, eye.view) ?? null;
    setFound(hit);
    session.store.select(hit?.id ?? null);
    if (!hit) return;
    board.setState({ said: `${shortName(session, hit.id)}, ${place3(hit.at, 3)}` });
    if (session.changesOf(`${hit.id}:click`)) session.perform(`${hit.id}:click`);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (way) {
      if (event.shiftKey) slide(way[0]! * 24, way[1]! * 24);
      else eye.move(turned(eye.view, way[0]! * 0.12, way[1]! * 0.12));
    } else if (event.key === "+" || event.key === "=") eye.move({ zoom: zoomedTo(eye.view.zoom, 1.2) });
    else if (event.key === "-") eye.move({ zoom: zoomedTo(eye.view.zoom, 1 / 1.2) });
    else if (event.key === "0" || event.key === "Home") goHome();
    else if (event.key === "Escape") setFound(null);
    else return;
    event.preventDefault();
  };
  const goHome = () => {
    const { turn, tilt, zoom, pan } = DEFAULT_SPACE;
    eye.move({ turn, tilt, zoom, pan });
  };

  return (
    <div ref={box} data-graph role="application" aria-roledescription="3D graph" aria-label="Graph" aria-describedby={describedBy} tabIndex={0} onKeyDown={onKeyDown} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onContextMenu={(event) => event.preventDefault()} className="absolute inset-0 cursor-grab touch-none overflow-hidden select-none focus-visible:-outline-offset-2 active:cursor-grabbing">
      <canvas ref={over} aria-hidden className="pointer-events-none absolute inset-0 z-1 size-full" />
      {state === "opening" && <p role="status" className="absolute inset-0 grid place-items-center text-muted">Opening the 3D view</p>}
      {state === "failed" && (
        <div data-panel className="absolute inset-0 grid place-content-center justify-items-center gap-3 text-center">
          <p className="max-w-xs text-muted">The 3D view couldn’t be shown. This browser may not allow 3D graphics, or may have too many 3D views open.</p>
          <Button onClick={() => {
            setState("opening");
            setAttempt((n) => n + 1);
          }}>Try again</Button>
        </div>
      )}
      <div data-panel className="absolute top-3 right-3 z-2 flex cursor-default flex-col elevated rounded-md border border-line bg-canvas p-0.5 shadow-pop">
        <IconButton label="Zoom in" onClick={() => eye.move({ zoom: zoomedTo(eye.view.zoom, 1.3) })}><Plus size={16} /></IconButton>
        <IconButton label="Zoom out" onClick={() => eye.move({ zoom: zoomedTo(eye.view.zoom, 1 / 1.3) })}><Minus size={16} /></IconButton>
        <IconButton label="Go to the starting view" onClick={goHome}><Home size={15} /></IconButton>
        <IconButton label={isSpinning ? "Stop turning" : "Turn slowly"} aria-pressed={isSpinning} onClick={() => setIsSpinning(!isSpinning)} className={isSpinning ? "bg-panel-strong text-ink" : ""}><Orbit size={15} /></IconButton>
        <IconButton label={isFlat ? "Use perspective" : "Remove perspective"} aria-pressed={isFlat} onClick={() => {
          eye.move({ isFlat: !isFlat });
          setIsFlat(!isFlat);
        }}>{isFlat ? <Square size={14} /> : <Box size={15} />}</IconButton>
      </div>
      <div data-panel role="group" aria-label="Look from" className="absolute right-3 bottom-3 z-2 flex cursor-default gap-1">
        {PRESETS.map(({ name, turn, tilt }) => <button key={name} type="button" className="chip bg-canvas" onClick={() => eye.move({ turn, tilt, pan: [0, 0] })}>{name}</button>)}
      </div>
      {found && (
        <div data-panel className="absolute bottom-3 left-3 z-2 flex cursor-default items-center gap-3 elevated rounded-md border border-line bg-canvas py-1 pr-1 pl-3 shadow-pop">
          <span className="text-muted">{shortName(session, found.id)}</span>
          <span className="font-medium tabular-nums">{place3(found.at, 4)}</span>
          <button type="button" className="chip" onClick={() => {
            session.store.select(session.addLine(pointText3(found.at), null, { color: "graphite", hasLabel: true }));
            setFound(null);
          }}><Plus size={13} aria-hidden />Add point</button>
          <IconButton label="Close" onClick={() => setFound(null)}><X size={14} /></IconButton>
        </div>
      )}
    </div>
  );
}
