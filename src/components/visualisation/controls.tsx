"use client";

import { Pause, Play, RotateCcw, SlidersHorizontal, StepBack, StepForward } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";
import type { MathIssue } from "@/lib/math/types";
import type { Parameter } from "@/lib/notebook/figures";
import type { Measured } from "@/lib/math/area";
import { clamp } from "@/lib/store/workspace";
import { IconButton } from "@/components/ui/button";
import { MathStatic } from "@/components/math/math-static";
import { useDisclosure } from "@/components/ui/menu";
import { Popover } from "@/components/ui/popover";

/** The controls visualisations share, so that the same gesture means the same thing in each. */

const tidy = (n: number) => String(Number(n.toPrecision(8)));

/** A number typed in a box. It is taken on Enter or on leaving, and put back if it isn't usable. */
export function NumberBox({
  label,
  value,
  min,
  max,
  whole = false,
  className = "w-16",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  whole?: boolean;
  className?: string;
  onChange(value: number): void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const take = () => {
    if (draft === null) return;
    const next = draft.trim() === "" ? NaN : Number(draft.replace("−", "-"));
    setDraft(null);
    if (Number.isFinite(next)) onChange(clamp(whole ? Math.round(next) : next, min, max));
  };
  return (
    <input
      aria-label={label}
      inputMode={whole ? "numeric" : "decimal"}
      value={draft ?? tidy(value)}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={take}
      onKeyDown={(e) => {
        const step = { ArrowUp: 1, ArrowDown: -1 }[e.key];
        if (e.key === "Enter") take();
        else if (e.key === "Escape") setDraft(null);
        else if (step && !e.altKey) {
          setDraft(null);
          onChange(clamp(value + step, min, max));
        } else return;
        e.preventDefault();
      }}
      className={`h-7 rounded border border-line-strong bg-canvas px-2 tabular-nums ${className}`}
    />
  );
}

/**
 * A number set by sliding. `scale: "log"` suits a count from 1 to 1000. A
 * person may slide past many values, so the block is written to as it moves,
 * and saving waits for a pause.
 */
export function Slider({
  label,
  text,
  value,
  min,
  max,
  step,
  scale = "linear",
  describe,
  onChange,
}: {
  label: string;
  /** Shown beside it, if different from the label. Null to show nothing. */
  text?: ReactNode;
  value: number;
  min: number;
  max: number;
  step: number;
  scale?: "linear" | "log";
  /** The value in words, for screen readers. */
  describe?(value: number): string;
  onChange(value: number): void;
}) {
  const id = useId();
  const log = scale === "log";
  const shown = log ? Math.log(value / min) / Math.log(max / min) : value;
  const read = (raw: number) => (log ? clamp(Math.round((min * (max / min) ** raw) / step) * step, min, max) : raw);
  return (
    <span className="flex min-w-0 items-center gap-2">
      {text !== null && (
        <label htmlFor={id} className="shrink-0 text-muted">
          {text ?? label}
        </label>
      )}
      <input
        id={id}
        type="range"
        aria-label={label}
        aria-valuetext={(describe ?? tidy)(value)}
        min={log ? 0 : min}
        max={log ? 1 : max}
        step={log ? 0.001 : step}
        value={shown}
        onChange={(e) => onChange(read(Number(e.target.value)))}
        onKeyDown={(e) => {
          // One press is one more, however the slider is scaled.
          const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
          if (!log || !by) return;
          e.preventDefault();
          onChange(clamp(value + by * step, min, max));
        }}
        className="w-28 min-w-16 cursor-pointer accent-accent"
      />
    </span>
  );
}

/** One of a few choices, side by side. */
export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange(value: T): void }) {
  return (
    <span role="group" aria-label={label} className="inline-flex shrink-0 rounded border border-line-strong">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className="h-6.5 border-r border-line-strong px-2.5 text-[13px] text-muted first:rounded-l-[3px] last:rounded-r-[3px] last:border-r-0 hover:bg-hover hover:text-ink aria-pressed:bg-panel-strong aria-pressed:text-ink"
        >
          {option.label}
        </button>
      ))}
    </span>
  );
}

export function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange(value: T): void }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      className="h-7 max-w-full cursor-pointer rounded border border-line-strong bg-canvas px-1.5 hover:bg-hover"
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange(checked: boolean): void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2">
      <input type="checkbox" className="size-4 accent-accent" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export function Transport({
  playing,
  onPlay,
  onPause,
  onReset,
  back,
  forward,
  playLabel = "Play",
}: {
  playing: boolean;
  onPlay(): void;
  onPause(): void;
  onReset?(): void;
  /** Leave out for something without steps. Null when there is no step that way. */
  back?: (() => void) | null;
  forward?: (() => void) | null;
  playLabel?: string;
}) {
  return (
    <span role="group" aria-label="Animation" className="flex items-center">
      {playing ? (
        <IconButton label="Pause" onClick={onPause}>
          <Pause size={15} />
        </IconButton>
      ) : (
        <IconButton label={playLabel} onClick={onPlay}>
          <Play size={15} />
        </IconButton>
      )}
      {back !== undefined && (
        <IconButton label="Step back" disabled={!back} onClick={() => back?.()}>
          <StepBack size={15} />
        </IconButton>
      )}
      {forward !== undefined && (
        <IconButton label="Step forward" disabled={!forward} onClick={() => forward?.()}>
          <StepForward size={15} />
        </IconButton>
      )}
      {onReset && (
        <IconButton label="Start again" onClick={onReset}>
          <RotateCcw size={14} />
        </IconButton>
      )}
    </span>
  );
}

/** Settings that aren't needed all the time, behind one button. */
export function Options({ label, children }: { label: string; children: ReactNode }) {
  const panel = useDisclosure();
  return (
    <>
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        className="flex size-7 shrink-0 items-center justify-center rounded text-muted hover:bg-panel-strong hover:text-ink"
        {...panel.trigger}
      >
        <SlidersHorizontal size={14} />
      </button>
      {panel.anchor && (
        <Popover anchor={panel.anchor} align="end" onClose={panel.close}>
          <div className="max-h-[70vh] w-72 space-y-2.5 overflow-y-auto p-3">{children}</div>
        </Popover>
      )}
    </>
  );
}

/** Sliders for the letters of an expression that stand for a number. */
export function Parameters({ names, values, onChange }: { names: string[]; values: Parameter[]; onChange(values: Parameter[]): void }) {
  if (names.length === 0) return null;
  const current = names.map((symbol) => values.find((p) => p.symbol === symbol) ?? { symbol, value: 1, min: -5, max: 5 });
  // Letters no longer in use keep their values, in case they are typed again.
  const set = (next: Parameter) => onChange([next, ...values.filter((p) => p.symbol !== next.symbol)].slice(0, 6));
  return (
    <div role="group" aria-label="Values" className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line px-4 py-2">
      {current.map((p) => {
        const span = p.max - p.min;
        return (
          <span key={p.symbol} className="flex items-center gap-2">
            <Slider
              label={`Value of ${p.symbol}`}
              text={<span className="font-serif text-[16px] text-ink italic">{p.symbol}</span>}
              value={p.value}
              min={p.min}
              max={p.max}
              step={10 ** Math.floor(Math.log10(span / 50))}
              onChange={(value) => set({ ...p, value: Number(value.toPrecision(8)) })}
            />
            <NumberBox
              label={`${p.symbol} equals`}
              value={p.value}
              min={-1e6}
              max={1e6}
              onChange={(value) => set({ ...p, value, min: Math.min(p.min, value), max: Math.max(p.max, value) })}
            />
          </span>
        );
      })}
    </div>
  );
}

/** A row of the panel under a figure: what it is, and its value. */
export function Fact({ name, children, hint }: { name: ReactNode; children: ReactNode; hint?: string }) {
  return (
    <div className="flex min-w-0 items-baseline gap-x-2.5" title={hint}>
      <dt className="shrink-0 text-muted">{name}</dt>
      <dd className="flex min-w-0 flex-wrap items-baseline gap-x-2 overflow-x-auto text-[17px] tabular-nums">{children}</dd>
    </div>
  );
}
/** An exact value with its decimal, or a rounded one marked as such. */
export function Value({ value }: { value: Pick<Measured, "latex" | "exact" | "decimal"> }) {
  return (
    <>
      <span className="flex items-baseline gap-1.5">
        {!value.exact && <span className="font-serif text-muted">≈</span>}
        <MathStatic latex={value.latex} display />
      </span>
      {value.decimal && (
        <span className="flex items-baseline gap-1.5 text-muted">
          <span className="font-serif">≈</span>
          <MathStatic latex={value.decimal} />
        </span>
      )}
    </>
  );
}

export function Problem({ issue }: { issue: MathIssue }) {
  return (
    <p role="status" className={`px-4 py-2 ${issue.code === "incomplete" ? "text-muted" : "text-danger"}`}>
      <WithMath text={issue.message} />
    </p>
  );
}

/** Plain text with maths between $ signs. */
export function WithMath({ text }: { text: string }) {
  return text.split("$").map((part, i) => (i % 2 === 1 ? <MathStatic key={i} latex={part} /> : part));
}

/** The width of an element, once it is on the page. */
export function useWidth(): [(node: HTMLElement | null) => void, number] {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!node) return;
    const observer = new ResizeObserver(() => setWidth(node.clientWidth));
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [setNode, width];
}
