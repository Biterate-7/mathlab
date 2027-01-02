"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Popover, type Anchor } from "@/components/ui/popover";
import { LARGEST_MATRIX, MATRIX_BRACKETS, augmentedLatex, matrixLatex, type MatrixBrackets } from "@/lib/notation/matrices";
import { FREQUENTLY_USED, notation, notationIn, supportText, typedAs } from "@/lib/notation/registry";
import { searchNotation } from "@/lib/notation/search";
import { CATEGORIES, type CategoryId, type Notation } from "@/lib/notation/types";
import { MathStatic } from "./math-static";

type Shelf = CategoryId | "frequent";
const SHELVES: readonly { id: Shelf; title: string }[] = [{ id: "frequent", title: "Frequently used" }, ...CATEGORIES];

/** More than anyone would look through, and each of them has to be typeset. */
const MOST_FOUND = 72;

// -------------------------------------------------- what was used before

const KEY = "mathlab.symbols";
const KEPT = 12;
/** What was picked lately on this device, the latest first. Storage may be full or forbidden, and then nothing is remembered. */
function usedBefore(): Notation[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(ids) ? ids.flatMap((id) => (typeof id === "string" ? (notation(id) ?? []) : [])) : [];
  } catch {
    return [];
  }
}
function remember({ id }: Notation): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([id, ...usedBefore().map((n) => n.id).filter((other) => other !== id)].slice(0, KEPT)));
  } catch {
    // It still goes in.
  }
}

// --------------------------------------------------------------- picker

/** Every symbol and structure there is, by category or by searching, without leaving the line being written. */
export function SymbolPicker({ anchor, isShown, isOffered, onClose, onPick }: {
  anchor: Anchor;
  /** Leaves out what can't go there at all, such as a fraction in a line of plain text. */
  isShown?(notation: Notation): boolean;
  /** Which of them are of use where they would go. The others are shown, and said to be for writing. */
  isOffered?(notation: Notation): boolean;
  onClose(): void;
  onPick(latex: string, chosen: Notation): void;
}) {
  const [text, setText] = useState("");
  const [shelf, setShelf] = useState<Shelf>("frequent");
  const [pointed, setPointed] = useState<Notation | null>(null);
  const isSearching = text.trim() !== "";
  const found = useMemo(() => {
    const before = usedBefore();
    const all = isSearching ? searchNotation(text) : shelf !== "frequent" ? notationIn(shelf) : [...before, ...FREQUENTLY_USED.filter((n) => !before.includes(n))];
    return isShown ? all.filter(isShown) : all;
  }, [isSearching, text, shelf, isShown]);
  const shelves = isShown ? SHELVES.filter(({ id }) => id === "frequent" || notationIn(id).some(isShown)) : SHELVES;
  const shown = found.slice(0, isSearching ? MOST_FOUND : undefined);
  const about = pointed && shown.includes(pointed) ? pointed : isSearching ? (shown[0] ?? null) : null;

  const pick = (chosen: Notation) => {
    remember(chosen);
    onClose();
    onPick(chosen.insert, chosen);
  };
  const choose = (next: Shelf) => {
    setShelf(next);
    setText("");
    setPointed(null);
  };

  return (
    <Popover anchor={anchor} onClose={onClose} className="w-136 max-w-[calc(100vw-1rem)]">
      <div role="dialog" aria-label="Symbols" data-tool="strip" className="flex h-[min(27rem,70dvh)] flex-col" onKeyDown={stepThroughGrid}>
        <div className="flex gap-2 border-b border-line p-2 max-sm:flex-col">
          <input
            // With a finger, the keyboard on the screen would cover the symbols.
            data-autofocus={matchMedia("(pointer: fine)").matches ? "" : undefined}
            type="search"
            aria-label="Search symbols"
            placeholder="Search by name, meaning or LaTeX command"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || !isSearching || !shown[0]) return;
              event.preventDefault();
              pick(shown[0]);
            }}
            className="h-8 min-w-0 flex-1 rounded border border-line bg-canvas px-2 focus:border-accent focus:outline-none max-sm:flex-none"
          />
          <select aria-label="Category" value={shelf} onChange={(event) => choose(event.target.value as Shelf)} className="h-8 rounded border border-line bg-canvas px-1.5 sm:hidden">
            {shelves.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
          </select>
        </div>
        <div className="flex min-h-0 flex-1">
          <nav aria-label="Categories" className="w-44 shrink-0 overflow-y-auto border-r border-line p-1 [scrollbar-width:thin] max-sm:hidden">
            {shelves.map(({ id, title }) => (
              <button key={id} type="button" aria-current={!isSearching && shelf === id} onClick={() => choose(id)} className="block w-full rounded px-2 py-1 text-left text-[13px] text-muted hover:bg-hover hover:text-ink aria-[current=true]:bg-panel-strong aria-[current=true]:text-ink">
                {title}
              </button>
            ))}
          </nav>
          <div className="min-w-0 flex-1 overflow-y-auto p-2 [scrollbar-width:thin]">
            {!isShown && (isSearching ? /^matri|^determ|^augment/i.test(text.trim()) : shelf === "matrices") && (
              <MatrixMaker onMake={(latex) => {
                onClose();
                onPick(latex, notation("matrix-general")!);
              }} />
            )}
            <div data-grid className="grid grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-1">
              {shown.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  aria-label={n.name}
                  onPointerEnter={() => setPointed(n)}
                  onFocus={() => setPointed(n)}
                  onClick={() => pick(n)}
                  className={`flex h-19 min-w-0 flex-col items-center rounded px-1 pt-1 hover:bg-hover focus-visible:bg-hover focus-visible:outline-accent ${about === n ? "bg-hover" : ""} ${isOffered && !isOffered(n) ? "opacity-50" : ""}`}
                >
                  <Fitted latex={n.shows} />
                  <span aria-hidden className="line-clamp-2 h-7 w-full text-center text-[11px] leading-3.5 text-muted">{n.name}</span>
                </button>
              ))}
            </div>
            {shown.length === 0 && <p className="p-1 text-muted">Nothing is called that.</p>}
            {found.length > shown.length && <p className="p-1 pt-2 text-xs text-muted">The first {shown.length} of {found.length}. Type more to narrow them down.</p>}
          </div>
        </div>
        <div className="h-13 border-t border-line px-3 py-1.5 text-xs leading-5">
          {about ? <About notation={about} isUseful={isOffered?.(about) ?? true} /> : <p className="text-muted">Type a symbol’s name to write it, such as iint or alpha.</p>}
        </div>
      </div>
    </Popover>
  );
}

function About({ notation: n, isUseful }: { notation: Notation; isUseful: boolean }) {
  const ways = typedAs(n);
  return (
    <>
      <p className="truncate"><span className="font-medium">{n.name}</span><span className="text-muted">. {n.means}</span></p>
      <p className="truncate text-muted">
        {ways.length > 0 && <>Type {ways.map((way, i) => <span key={way}>{i > 0 && " or "}<kbd className="rounded bg-panel-strong px-1 font-mono text-[11px] text-ink">{way}</kbd></span>)}<span aria-hidden> · </span></>}
        {isUseful ? supportText(n) : "A graph can’t use it"}
      </p>
    </>
  );
}

/** Wide and tall things are drawn smaller, so that the whole of them fits in a tile. */
function Fitted({ latex }: { latex: string }) {
  const inner = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const drawn = inner.current!;
    // It changes size once the typesetter or its fonts have loaded.
    const observer = new ResizeObserver(() => {
      const box = drawn.parentElement!;
      drawn.style.transform = `scale(${Math.min(1, box.clientWidth / drawn.offsetWidth, box.clientHeight / drawn.offsetHeight)})`;
    });
    observer.observe(drawn);
    return () => observer.disconnect();
  }, []);
  return (
    <span className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
      <span ref={inner} className="shrink-0 whitespace-nowrap"><MathStatic latex={latex} className="text-xl" /></span>
    </span>
  );
}

/** The arrow keys go from the search to the symbols, and from one of them to the next. */
function stepThroughGrid(event: KeyboardEvent<HTMLElement>): void {
  if (!/^Arrow/.test(event.key) || event.target instanceof HTMLSelectElement || (event.target instanceof HTMLInputElement && event.target.type === "number")) return;
  const tiles = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-grid] button")];
  const at = tiles.indexOf(document.activeElement as HTMLElement);
  const isInSearch = event.target instanceof HTMLInputElement;
  if (tiles.length === 0 || (at < 0 && !(isInSearch && event.key === "ArrowDown"))) return;
  const columns = tiles.findIndex((tile) => tile.offsetTop !== tiles[0]!.offsetTop);
  const row = columns < 0 ? tiles.length : columns;
  const next = at < 0 ? 0 : at + { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -row, ArrowDown: row }[event.key as "ArrowUp"];
  event.preventDefault();
  if (next < 0 && event.key === "ArrowUp") event.currentTarget.querySelector<HTMLElement>("input[type=search]")?.focus();
  else tiles[next]?.focus();
}

/** A matrix of any size. */
function MatrixMaker({ onMake }: { onMake(latex: string): void }) {
  const [rows, setRows] = useState(3);
  const [columns, setColumns] = useState(3);
  const [brackets, setBrackets] = useState<MatrixBrackets | "augmented">("round");
  const count = (label: string, value: number, set: (n: number) => void) => (
    <label className="flex items-center gap-1.5">
      {label}
      <input type="number" min={1} max={LARGEST_MATRIX} value={value} onChange={(event) => set(Math.min(LARGEST_MATRIX, Math.max(1, Math.round(Number(event.target.value)) || 1)))} className="h-7 w-13 rounded border border-line bg-canvas px-1.5 text-ink" />
    </label>
  );
  return (
    <form
      aria-label="Matrix of any size"
      className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line pb-2 text-[13px] text-muted"
      onSubmit={(event) => {
        event.preventDefault();
        onMake(brackets === "augmented" ? augmentedLatex(rows, columns) : matrixLatex(rows, columns, brackets));
      }}
    >
      {count("Rows", rows, setRows)}
      {count("Columns", columns, setColumns)}
      <select aria-label="Brackets" value={brackets} onChange={(event) => setBrackets(event.target.value as MatrixBrackets)} className="h-7 rounded border border-line bg-canvas px-1 text-ink">
        {MATRIX_BRACKETS.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        <option value="augmented">Augmented</option>
      </select>
      <button type="submit" className="h-7 rounded bg-panel-strong px-2.5 text-ink hover:bg-hover">Insert</button>
    </form>
  );
}
