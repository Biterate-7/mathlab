"use client";

import { Minus, Plus, X } from "lucide-react";
import type { ReactNode } from "react";
import type { Editor } from "@/lib/diagram/editor";
import type { AreaModel, Bars, Model, NumberLine, ObjectOf } from "@/lib/diagram/model";
import { depthOf, niceStepFor, withBarParts, withDepth, withEdgeCount, withEdges, withEvenParts, withTableSize, withWays } from "@/lib/diagram/models";
import { sumText, termIn } from "@/lib/diagram/terms";
import { IconButton } from "@/components/ui/button";
import { Choice, Select, Toggle } from "@/components/visualisation/controls";
import { SizeBox } from "./size-box";

type Change<M extends Model> = (make: (model: M) => Model) => void;

/** What a model is made up of: how many parts, rows or stages it has. What is written in them is typed on the drawing. */
export function ModelSettings({ editor, model }: { editor: Editor; model: Model }) {
  const change = (make: (model: never) => Model) => editor.changeModel(model.id, (now) => make(now as never));
  return (
    <div className="space-y-2">
      {settingsOf(model, change)}
      <p className="text-muted">Double-click a part to write in it.</p>
    </div>
  );
}

function settingsOf(model: Model, change: (make: (model: never) => Model) => void): ReactNode {
  switch (model.kind) {
    case "bars": return <BarSettings model={model} change={change} />;
    case "area-model": return <AreaSettings model={model} change={change} />;
    case "number-line": return <LineSettings model={model} change={change} />;
    case "venn": return <VennSettings model={model} change={change} />;
    case "two-way-table": return (
      <>
        <Count label="Rows" value={model.rows.length} min={1} max={10} onChange={(rows) => change((m: ObjectOf<"two-way-table">) => withTableSize(m, rows, m.columns.length))} />
        <Count label="Columns" value={model.columns.length} min={1} max={10} onChange={(columns) => change((m: ObjectOf<"two-way-table">) => withTableSize(m, m.rows.length, columns))} />
        <Toggle label="Show the totals" checked={model.hasTotals} onChange={(hasTotals) => change((m: ObjectOf<"two-way-table">) => ({ ...m, hasTotals }))} />
      </>
    );
    case "tree": return (
      <>
        <Count label="Stages" value={depthOf(model.branches)} min={1} max={4} onChange={(depth) => change((m: ObjectOf<"tree">) => ({ ...m, branches: withDepth(m.branches, depth) }))} />
        <Count label="Outcomes at each" value={model.branches.length} min={2} max={5} onChange={(ways) => change((m: ObjectOf<"tree">) => ({ ...m, branches: withWays(m.branches, ways) }))} />
      </>
    );
  }
}

function Count({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange(value: number): void }) {
  return (
    <div role="group" aria-label={label} className="flex h-7 items-center justify-between gap-2">
      <span className="truncate text-muted">{label}</span>
      <span className="flex items-center">
        <IconButton label={`Fewer: ${label.toLowerCase()}`} className="size-6" disabled={value <= min} onClick={() => onChange(value - 1)}><Minus size={13} /></IconButton>
        <span className="w-6 text-center tabular-nums">{value}</span>
        <IconButton label={`More: ${label.toLowerCase()}`} className="size-6" disabled={value >= max} onClick={() => onChange(value + 1)}><Plus size={13} /></IconButton>
      </span>
    </div>
  );
}

const Adder = ({ children, onClick }: { children: ReactNode; onClick(): void }) => (
  <button type="button" className="flex items-center gap-1 rounded text-accent hover:underline" onClick={onClick}>
    <Plus size={13} /> {children}
  </button>
);

function BarSettings({ model, change }: { model: Bars; change: Change<ObjectOf<"bars">> }) {
  return (
    <>
      {model.rows.map((row, i) => {
        const name = row.label || (model.rows.length > 1 ? `Bar ${i + 1}` : "The bar");
        const isEven = row.parts.every((part) => Math.abs(part.size - row.parts[0]!.size) < 1e-6 * row.parts[0]!.size);
        return (
          <div key={i}>
            <div className="flex items-center gap-1">
              <div className="flex-1"><Count label={`Parts of ${name.replace(/^The/, "the")}`} value={row.parts.length} min={1} max={100} onChange={(count) => change((m) => withBarParts(m, i, count) as Model)} /></div>
              {model.rows.length > 1 && <IconButton label={`Remove ${name}`} className="size-6" onClick={() => change((m) => ({ ...m, rows: m.rows.filter((_, n) => n !== i) }))}><X size={13} /></IconButton>}
            </div>
            {!isEven && <button type="button" className="rounded text-accent hover:underline" onClick={() => change((m) => withEvenParts(m, i) as Model)}>Make its parts equal</button>}
          </div>
        );
      })}
      {model.rows.length < 12 && <Adder onClick={() => change((m) => ({ ...m, rows: [...m.rows, { label: "", parts: [{ size: m.rows.at(-1)!.parts.reduce((sum, p) => sum + p.size, 0), text: "", isShaded: false }] }] }))}>Add a bar</Adder>}
      <label className="flex items-center justify-between gap-2 text-muted">
        Show
        <Select label="Show with the bars" value={model.shows} options={[{ value: "nothing", label: "Only the bars" }, { value: "totals", label: "Totals" }, { value: "percent", label: "Percentages" }]} onChange={(shows) => change((m) => ({ ...m, shows }))} />
      </label>
    </>
  );
}

function AreaSettings({ model, change }: { model: AreaModel; change: Change<ObjectOf<"area-model">> }) {
  return (
    <>
      {(["columns", "rows"] as const).map((side) => {
        const label = side === "columns" ? "Across" : "Down";
        const terms = model[side].map(({ text }) => termIn(text));
        // Without anything written on it a side is only divided into equal parts.
        if (model[side].every(({ text }) => text === "")) return <Count key={side} label={label} value={model[side].length} min={1} max={24} onChange={(count) => change((m) => withEdgeCount(m, side, count) as Model)} />;
        const text = terms.every((term) => term !== null) ? sumText(terms) : model[side].map((edge) => edge.text).join(" + ");
        return (
          <label key={side} className="flex items-center justify-between gap-2 text-muted">
            {label}
            <input
              key={text}
              defaultValue={text}
              aria-label={`${label}, as a sum`}
              className="h-7 w-30 rounded border border-line-strong bg-canvas px-2 text-ink"
              onBlur={(event) => {
                const typed = event.target.value;
                if (typed !== text) change((m) => (withEdges(m, side, typed) as Model | null) ?? m);
                event.target.value = text;
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                event.currentTarget.blur();
              }}
            />
          </label>
        );
      })}
      {[...model.columns, ...model.rows].some(({ text }) => text !== "") && <Toggle label="Write the area of each part" checked={model.hasProducts} onChange={(hasProducts) => change((m) => ({ ...m, hasProducts }))} />}
    </>
  );
}

function LineSettings({ model, change }: { model: NumberLine; change: Change<ObjectOf<"number-line">> }) {
  const { from, to, step } = model;
  const middle = Number((from + Math.round((to - from) / step / 2) * step).toPrecision(10));
  const small = "w-13 px-1.5";
  const end = (label: string, value: number | null, set: (value: number) => void) => (value === null ? <span className="w-13 text-center text-muted">{label === "From" ? "←" : "→"}</span> : <SizeBox label={label} value={value} className={small} onChange={set} />);
  /** A new number, with the divisions kept to as many as can be read. */
  const range = (next: { from?: number; to?: number }) => change((m) => {
    const [a, b] = [next.from ?? m.from, next.to ?? m.to];
    if (!(b > a)) return m;
    return { ...m, from: a, to: b, step: (b - a) / m.step > 60 || (b - a) / m.step < 1 ? niceStepFor(b - a) : m.step };
  });
  return (
    <>
      <div className="flex items-center gap-1.5 text-muted">
        From <SizeBox label="From" value={from} className={small} onChange={(a) => range({ from: a })} />
        to <SizeBox label="To" value={to} className={small} onChange={(b) => range({ to: b })} />
      </div>
      <div className="flex items-center gap-1.5 text-muted">
        In steps of <SizeBox label="Step" value={step} min={(to - from) / 200} max={to - from} className={small} onChange={(next) => change((m) => ({ ...m, step: next }))} />
      </div>
      <List label="Points" onAdd={() => change((m) => ({ ...m, marks: [...m.marks, { value: middle, text: "", isOpen: false }] }))} add="Mark a number">
        {model.marks.map((mark, i) => (
          <Entry key={i} label={`Point ${i + 1}`} onRemove={() => change((m) => ({ ...m, marks: m.marks.filter((_, n) => n !== i) }))}>
            <SizeBox label={`Point ${i + 1}`} value={mark.value} className={small} onChange={(value) => change((m) => ({ ...m, marks: m.marks.map((one, n) => (n === i ? { ...one, value } : one)) }))} />
            <Toggle label="Open" checked={mark.isOpen} onChange={(isOpen) => change((m) => ({ ...m, marks: m.marks.map((one, n) => (n === i ? { ...one, isOpen } : one)) }))} />
          </Entry>
        ))}
      </List>
      <List label="Jumps" onAdd={() => change((m) => ({ ...m, jumps: [...m.jumps, nextJump(m)] }))} add="Add a jump">
        {model.jumps.map((jump, i) => (
          <Entry key={i} label={`Jump ${i + 1}`} onRemove={() => change((m) => ({ ...m, jumps: m.jumps.filter((_, n) => n !== i) }))}>
            <SizeBox label="Jump from" value={jump.from} className={small} onChange={(value) => change((m) => ({ ...m, jumps: m.jumps.map((one, n) => (n === i ? { ...one, from: value } : one)) }))} />
            to
            <SizeBox label="Jump to" value={jump.to} className={small} onChange={(value) => change((m) => ({ ...m, jumps: m.jumps.map((one, n) => (n === i ? { ...one, to: value } : one)) }))} />
          </Entry>
        ))}
      </List>
      <List label="Ranges" onAdd={() => change((m) => ({ ...m, ranges: [...m.ranges, { from: middle, to: null, isFromOpen: false, isToOpen: false }] }))} add="Shade a range">
        {model.ranges.map((one, i) => {
          const set = (next: Partial<typeof one>) => change((m) => ({ ...m, ranges: m.ranges.map((r, n) => (n === i ? { ...r, ...next } : r)) }));
          return (
            <Entry key={i} label={`Range ${i + 1}`} onRemove={() => change((m) => ({ ...m, ranges: m.ranges.filter((_, n) => n !== i) }))}>
              <Select label="Kind of range" value={rangeKind(one)} options={RANGES} onChange={(kind) => set(rangeOf(kind, one, middle, step))} />
              {one.from !== null && end("From", one.from, (value) => set({ from: value }))}
              {one.to !== null && end("To", one.to, (value) => set({ to: value }))}
            </Entry>
          );
        })}
      </List>
    </>
  );
}

const nextJump = ({ jumps, from, step }: NumberLine) => {
  const start = jumps.at(-1)?.to ?? from;
  const by = jumps.at(-1) ? jumps.at(-1)!.to - jumps.at(-1)!.from : step;
  return { from: start, to: Number((start + by).toPrecision(10)), text: "" };
};

type Range = NumberLine["ranges"][number];
const RANGES = [
  { value: "least", label: "x ≥" }, { value: "over", label: "x >" }, { value: "most", label: "x ≤" }, { value: "under", label: "x <" },
  { value: "closed", label: "≤ x ≤" }, { value: "open", label: "< x <" }, { value: "left", label: "≤ x <" }, { value: "right", label: "< x ≤" },
];
function rangeKind({ from, to, isFromOpen, isToOpen }: Range): string {
  if (to === null) return isFromOpen ? "over" : "least";
  if (from === null) return isToOpen ? "under" : "most";
  return isFromOpen ? (isToOpen ? "open" : "right") : isToOpen ? "left" : "closed";
}
function rangeOf(kind: string, { from, to }: Range, middle: number, step: number): Range {
  const [a, b] = [from ?? to ?? middle, to ?? from ?? middle];
  if (kind === "least" || kind === "over") return { from: a, to: null, isFromOpen: kind === "over", isToOpen: false };
  if (kind === "most" || kind === "under") return { from: null, to: b, isFromOpen: false, isToOpen: kind === "under" };
  return { from: a, to: b > a ? b : a + 2 * step, isFromOpen: kind === "open" || kind === "right", isToOpen: kind === "open" || kind === "left" };
}

const List = ({ label, add, onAdd, children }: { label: string; add: string; onAdd(): void; children: ReactNode }) => (
  <div role="group" aria-label={label} className="space-y-1">
    {children}
    <Adder onClick={onAdd}>{add}</Adder>
  </div>
);
const Entry = ({ label, onRemove, children }: { label: string; onRemove(): void; children: ReactNode }) => (
  <div className="flex items-center gap-1.5 text-muted">
    {children}
    <IconButton label={`Remove ${label.toLowerCase()}`} className="ml-auto size-6" onClick={onRemove}><X size={13} /></IconButton>
  </div>
);

function VennSettings({ model, change }: { model: ObjectOf<"venn">; change: Change<ObjectOf<"venn">> }) {
  const all = model.sets.length === 2 ? ["0", "1", "01"] : ["0", "1", "2", "01", "02", "12", "012"];
  const shade = (shaded: string[]) => change((m) => ({ ...m, shaded }));
  const link = "rounded text-accent hover:underline";
  return (
    <>
      <div className="flex items-center justify-between text-muted">
        Sets
        <Choice label="Number of sets" value={String(model.sets.length)} options={[{ value: "2", label: "2" }, { value: "3", label: "3" }]} onChange={(count) => change((m) => ({ ...m, sets: count === "2" ? m.sets.slice(0, 2) : [...m.sets, "C"].slice(0, 3), shaded: m.shaded.filter((key) => count === "3" || !key.includes("2")) }))} />
      </div>
      <div role="group" aria-label="Shade" className="flex gap-x-3 text-muted">
        Shade
        <button type="button" className={link} onClick={() => shade([all.at(-1)!])}>Overlap</button>
        <button type="button" className={link} onClick={() => shade(all)}>All</button>
        <button type="button" className={link} onClick={() => shade([])}>None</button>
      </div>
    </>
  );
}
