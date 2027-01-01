"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

/** Makes a field’s own measures follow the size of text chosen for the graph. */
export const SIZED = "[--spacing:calc(0.25rem*var(--size,1))]";

/** A small field for a number or anything that comes to one, such as 2π or a + 1. Changes count as they are typed. */
export function SmallField({ label, value, placeholder, problem, className = "w-14", onChange, onDone }: {
  label: string;
  value: string;
  placeholder?: string;
  problem?: string | null;
  className?: string;
  onChange(value: string): void;
  onDone?(): void;
}) {
  const nudge = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") onDone?.();
    const way = { ArrowUp: 1, ArrowDown: -1 }[event.key];
    const now = Number(value.trim() === "" ? placeholder : value);
    if (!way || !Number.isFinite(now)) return;
    event.preventDefault();
    onChange(String(Number((now + way * (event.shiftKey ? 10 : 1)).toPrecision(12))));
  };
  return (
    <input
      type="text"
      aria-label={label}
      aria-invalid={problem ? true : undefined}
      title={problem ?? label}
      value={value}
      placeholder={placeholder}
      spellCheck={false}
      autoComplete="off"
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={nudge}
      onBlur={onDone}
      className={`${SIZED} h-7 rounded border bg-canvas px-1.5 text-center tabular-nums ${problem ? "border-danger text-danger" : "border-line"} hover:border-line-strong focus:border-accent focus:outline-none ${className}`}
    />
  );
}

/** Text kept as it is typed, and passed on when it is finished with. */
export function TextField({ label, value, placeholder, className = "", onChange }: { label: string; value: string; placeholder?: string; className?: string; onChange(value: string): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const finish = () => {
    if (draft !== null && draft !== value) onChange(draft);
    setDraft(null);
  };
  return (
    <input
      type="text"
      aria-label={label}
      value={draft ?? value}
      placeholder={placeholder}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={finish}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") setDraft(null);
      }}
      className={`${SIZED} h-8 rounded border border-line bg-canvas px-2 hover:border-line-strong focus:border-accent focus:outline-none ${className}`}
    />
  );
}

export function Choice<T extends string>({ label, value, options, onChange, className = "" }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange(value: T): void; className?: string }) {
  return (
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value as T)} className={`${SIZED} h-8 min-w-0 rounded border border-line bg-canvas px-1.5 hover:border-line-strong ${className}`}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

/** One of a few, all in view. */
export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: ReactNode; name?: string }[]; onChange(value: T): void }) {
  const group = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const at = (options.findIndex((o) => o.value === value) + step + options.length) % options.length;
    onChange(options[at]!.value);
    group.current?.querySelectorAll<HTMLButtonElement>("button")[at]?.focus();
  };
  return (
    <div ref={group} role="radiogroup" aria-label={label} className="flex rounded-md border border-line p-0.5" onKeyDown={onKeyDown}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          aria-label={option.name}
          title={option.name}
          tabIndex={option.value === value ? 0 : -1}
          onClick={() => onChange(option.value)}
          className={`flex h-6.5 flex-1 items-center justify-center rounded px-2 whitespace-nowrap ${option.value === value ? "bg-panel-strong text-ink" : "text-muted hover:text-ink"}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ label, isOn, onChange, hint }: { label: string; isOn: boolean; onChange(isOn: boolean): void; hint?: string }) {
  return (
    <label className="flex min-h-8 cursor-pointer items-center justify-between gap-4">
      <span>
        {label}
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" checked={isOn} onChange={(event) => onChange(event.target.checked)} className="switch" />
    </label>
  );
}

/** A slider without a number of its own beside it. */
export function Range({ label, value, min, max, step, text, onChange, onDone, className = "" }: { label: string; value: number; min: number; max: number; step: number; text?: string; onChange(value: number): void; onDone?(): void; className?: string }) {
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  const share = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
  return (
    <input
      type="range"
      aria-label={label}
      aria-valuetext={text}
      min={min}
      max={max}
      step={step > 0 ? step : "any"}
      value={value}
      onChange={(event) => onChange(event.target.valueAsNumber)}
      onPointerUp={() => done.current?.()}
      onKeyUp={() => done.current?.()}
      onBlur={() => done.current?.()}
      style={{ "--share": `${share * 100}%` } as React.CSSProperties}
      className={`range ${className}`}
    />
  );
}
