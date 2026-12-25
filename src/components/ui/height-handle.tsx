"use client";

import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { clamp } from "@/lib/store/workspace";

/** The bar under a figure that makes it taller or shorter. */
export function HeightHandle({
  label,
  range,
  height,
  onChange,
}: {
  label: string;
  range: { min: number; max: number };
  height: number;
  onChange(height: number): void;
}) {
  const start = useRef<{ y: number; height: number } | null>(null);
  const set = (next: number) => onChange(Math.round(clamp(next, range.min, range.max)));
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={label}
      aria-valuenow={height}
      aria-valuemin={range.min}
      aria-valuemax={range.max}
      tabIndex={0}
      className="group/handle flex h-2.5 cursor-ns-resize touch-none items-center justify-center border-t border-line bg-panel hover:bg-panel-strong"
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { y: e.clientY, height };
      }}
      onPointerMove={(e) => start.current && set(start.current.height + e.clientY - start.current.y)}
      onPointerUp={() => (start.current = null)}
      onPointerCancel={() => (start.current = null)}
      onKeyDown={(e: KeyboardEvent) => {
        const step = { ArrowUp: -20, ArrowDown: 20 }[e.key];
        if (!step || e.altKey) return;
        e.preventDefault();
        set(height + step);
      }}
    >
      <span className="h-0.5 w-8 rounded bg-line-strong group-hover/handle:bg-faint" />
    </div>
  );
}
