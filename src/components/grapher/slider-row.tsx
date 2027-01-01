"use client";

import { Minus, Pause, Play, Plus, RotateCcw, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { plainNumber } from "@/lib/grapher/engine/write";
import type { Expression, Motion } from "@/lib/grapher/project/model";
import { smoothStep } from "@/lib/grapher/runtime/clock";
import { IconButton } from "@/components/ui/button";
import { useDisclosure } from "@/components/ui/menu";
import { Popover } from "@/components/ui/popover";
import { useClock, useGraph, useSession, useStatement } from "./context";
import { Range, Segments, SmallField, Switch } from "./controls";

/** The slider under a line such as a = 1, with everything about how it moves. */
export function SliderRow({ item }: { item: Expression }) {
  const session = useSession();
  const statement = useStatement(item.id);
  const isRunning = useClock(item.id);
  const precision = useGraph((s) => s.graph.settings.precision);
  const more = useDisclosure();
  /** Where it stood before it was first moved, for going back to. */
  const [start, setStart] = useState<number | null>(null);
  const slider = session.slider(item.id);
  if (!slider || !statement) return null;
  const { value, min, max, step, nudge, n } = slider;
  const name = n.replace("_", "");

  const begin = () => setStart((before) => before ?? value);
  const by = (way: 1 | -1) => {
    begin();
    session.slide(item.id, value + way * nudge);
    session.refresh();
    session.settle([item.id]);
  };
  const toggle = () => {
    if (isRunning) session.clock.stop([item.id]);
    else {
      begin();
      session.clock.play(item.id);
    }
  };
  const setField = (key: string, text: string) => session.store.setField(item.id, key, text);
  const problems = statement.fieldProblems;

  return (
    <div className="flex items-center gap-1 pb-1.5">
      <IconButton label={isRunning ? `Pause ${name}` : `Play ${name}`} onClick={toggle} className="-ml-1.5">
        {isRunning ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
      </IconButton>
      <SmallField label={`Smallest ${name}`} value={item.fields.min ?? ""} placeholder={plainNumber(min, 6)} problem={problems.min} className="w-11 border-transparent text-xs text-muted" onChange={(text) => setField("min", text)} />
      <Range
        label={name}
        text={plainNumber(value, precision)}
        value={value}
        min={min}
        max={max}
        step={step || smoothStep(min, max)}
        className="min-w-0 flex-1"
        onChange={(next) => {
          begin();
          session.slide(item.id, next);
        }}
        onDone={() => session.settle([item.id])}
      />
      <SmallField label={`Largest ${name}`} value={item.fields.max ?? ""} placeholder={plainNumber(max, 6)} problem={problems.max} className="w-11 border-transparent text-xs text-muted" onChange={(text) => setField("max", text)} />
      <IconButton label={`How ${name} moves`} aria-haspopup="dialog" {...more.trigger}>
        <SlidersHorizontal size={14} />
      </IconButton>
      {more.anchor && (
        <Popover anchor={more.anchor} onClose={more.close} align="end" className="w-72 p-3">
          <div className="space-y-3">
            <div className="flex items-center gap-1.5">
              <IconButton label={`Decrease ${name}`} onClick={() => by(-1)} disabled={value <= min}>
                <Minus size={14} />
              </IconButton>
              <SmallField label={`Value of ${name}`} value={plainNumber(value, 12).replace("−", "-")} className="min-w-0 flex-1" onChange={(text) => {
                const next = Number(text);
                if (text.trim() !== "" && Number.isFinite(next)) {
                  begin();
                  session.setSlider(item.id, next);
                }
              }} />
              <IconButton label={`Increase ${name}`} onClick={() => by(1)} disabled={value >= max}>
                <Plus size={14} />
              </IconButton>
              <IconButton label={`Put ${name} back`} disabled={start === null || start === value} onClick={() => {
                session.clock.stop([item.id]);
                if (start !== null) session.setSlider(item.id, start);
              }}>
                <RotateCcw size={14} />
              </IconButton>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">From</span>
              <SmallField label="Smallest value" value={item.fields.min ?? ""} placeholder={plainNumber(min, 6)} problem={problems.min} className="w-0 min-w-0 flex-1" onChange={(text) => setField("min", text)} />
              <span className="text-muted">to</span>
              <SmallField label="Largest value" value={item.fields.max ?? ""} placeholder={plainNumber(max, 6)} problem={problems.max} className="w-0 min-w-0 flex-1" onChange={(text) => setField("max", text)} />
              <span className="text-muted">step</span>
              <SmallField label="Step" value={item.fields.step ?? ""} placeholder="any" problem={problems.step} className="w-0 min-w-0 flex-1" onChange={(text) => setField("step", text)} />
            </div>
            <MotionControls motion={item.motion} onChange={(motion) => session.store.update<Expression>(item.id, { motion: { ...item.motion, ...motion } }, { tag: `${item.id}/motion` })} />
          </div>
        </Popover>
      )}
    </div>
  );
}

const SPEEDS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 10];
function MotionControls({ motion, onChange }: { motion: Motion; onChange(motion: Partial<Motion>): void }) {
  const at = SPEEDS.reduce((best, speed, i) => (Math.abs(speed - motion.speed) < Math.abs(SPEEDS[best]! - motion.speed) ? i : best), 0);
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <Segments
        label="When it reaches the end"
        value={motion.mode}
        options={[
          { value: "bounce", label: "To and fro" },
          { value: "loop", label: "Loop" },
          { value: "once", label: "Once" },
          { value: "forever", label: "No end" },
        ]}
        onChange={(mode) => onChange({ mode })}
      />
      <Switch label="Start backwards" isOn={motion.isReversed} onChange={(isReversed) => onChange({ isReversed })} />
      <div className="flex items-center gap-3">
        <span className="text-muted">Speed</span>
        <Range label="Speed" text={`${motion.speed} times`} value={at} min={0} max={SPEEDS.length - 1} step={1} className="min-w-0 flex-1" onChange={(i) => onChange({ speed: SPEEDS[i] ?? 1 })} />
        <span className="w-9 text-right tabular-nums">{motion.speed}×</span>
      </div>
    </div>
  );
}
