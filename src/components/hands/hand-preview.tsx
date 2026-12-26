"use client";

import { useEffect, useRef } from "react";
import { hands, targets } from "@/lib/hands";
import { BONES, FINGERS, type Finger } from "@/lib/hands/landmarks";
import { trackingArea } from "@/lib/hands/mapping";
import type { Pose } from "@/lib/hands/poses";
import type { LiveFrame } from "@/lib/hands/session";

/** The fingers that make each shape, which are drawn more strongly. */
const USED: Record<Pose, Finger[]> = {
  none: [], point: ["index"], two: ["index", "middle"], pinch: ["thumb", "index"], rotate: ["thumb", "index"], palm: ["thumb", "index", "middle", "ring", "little"], fist: [],
};

/** The camera's picture, mirrored, with what was found in it. Nothing drawn here is kept. */
export function HandPreview({ stream }: { stream: MediaStream }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const node = video.current;
    if (!node) return;
    node.srcObject = stream;
    // Rejected if the camera is turned off before it gets going, which is no fault.
    node.play().catch(() => {});
    return () => {
      node.srcObject = null;
    };
  }, [stream]);
  useEffect(() => hands.onPicture((frame) => canvas.current && draw(canvas.current, frame)), []);

  return (
    <div className="relative overflow-hidden rounded bg-black">
      <video ref={video} muted playsInline aria-label="What the camera sees" className="block aspect-4/3 w-full -scale-x-100 object-cover" />
      <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full" />
    </div>
  );
}

function draw(canvas: HTMLCanvasElement, frame: LiveFrame | null): void {
  const context = canvas.getContext("2d");
  if (!context) return;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const [width, height] = [canvas.clientWidth, canvas.clientHeight];
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  if (!frame) return;

  // The picture fills the box, so a wide one has its sides cut off.
  const scale = Math.max(height, width / frame.aspect);
  const left = (width - frame.aspect * scale) / 2;
  const top = (height - scale) / 2;
  const at = (p: { x: number; y: number }): [number, number] => [left + p.x * scale, top + p.y * scale];

  const target = targets.active?.element;
  if (target && target.clientWidth > 0 && target.clientHeight > 0) {
    const area = trackingArea(frame.aspect, { width: target.clientWidth, height: target.clientHeight }, hands.state.settings.area);
    context.strokeStyle = "rgb(255 255 255 / 0.45)";
    context.lineWidth = 1;
    context.setLineDash([3, 4]);
    context.strokeRect(...at({ x: area.left, y: area.top }), area.width * scale, area.height * scale);
    context.setLineDash([]);
  }

  context.lineCap = "round";
  for (const hand of frame.hands) {
    if (!hand.present) continue;
    const pose = frame.engine.hands.find((h) => h.id === hand.id)?.pose ?? "none";
    const used = USED[pose];
    const stroke = (color: string, thin: number, thick: number) => {
      context.strokeStyle = color;
      for (const { from, to, finger } of BONES) {
        context.lineWidth = finger && used.includes(finger) ? thick : thin;
        context.beginPath();
        context.moveTo(...at(hand.points[from]!));
        context.lineTo(...at(hand.points[to]!));
        context.stroke();
      }
    };
    context.globalAlpha = hand.steady ? 1 : 0.4;
    // A dark edge keeps the lines visible on any background.
    stroke("rgb(22 25 29 / 0.55)", 3, 5);
    stroke("#ffffff", 1.25, 2.75);
    context.fillStyle = "#ffffff";
    for (const finger of used) {
      context.beginPath();
      context.arc(...at(hand.points[FINGERS[finger][3]]!), 4, 0, 2 * Math.PI);
      context.fill();
    }
    context.globalAlpha = 1;
  }
}
