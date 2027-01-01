"use client";

import type { MathfieldElement } from "mathlive";
import { useId, useRef, useState, type ClipboardEvent, type FocusEvent } from "react";
import { suggest, type Suggestion } from "@/lib/grapher/project/suggest";
import { FUNCTIONS, LOOSE } from "@/lib/grapher/language/names";
import { MathField } from "@/components/math/math-field";
import { MathStatic } from "@/components/math/math-static";
import { Popover } from "@/components/ui/popover";
import { lineFocus, useBlockId, useSession } from "./context";
import { undoKeyHere } from "./undo";

/** Names that turn upright as they are typed. The others are words that letters could make by chance, and wait for a bracket. */
const SHORTCUTS = Object.fromEntries(FUNCTIONS.filter(({ name }) => !LOOSE.has(name) && name.length > 3).map(({ name }) => [name, `\\operatorname{${name}}`]));

/** Colours for the parts of what is typed. They go inside the field, where the page's own styles don't reach. */
const SYNTAX = `
  .ML__mathit { color: var(--syntax-letter); }
  .ML__op-group .ML__cmr, .ML__op-symbol { color: var(--syntax-word); }
  .ML__smart-fence__close { color: var(--syntax-pending); opacity: 1; }
`;
function setUp(field: MathfieldElement): void {
  field.inlineShortcuts = { ...field.inlineShortcuts, ...SHORTCUTS, integral: "\\int_{#?}^{#?}#?\\,dx", infinity: "\\infty", "->": "\\to" };
  // Applied once the field has made its insides.
  requestAnimationFrame(() => {
    const root = field.shadowRoot;
    if (!root || root.querySelector("[data-syntax]")) return;
    const style = document.createElement("style");
    style.dataset.syntax = "";
    style.textContent = SYNTAX;
    root.append(style);
  });
}

export interface GraphFieldProps {
  /** What the caret moves to when a line is focused. Empty for fields that are not lines of their own. */
  focusId?: string;
  value: string;
  label: string;
  placeholder?: string;
  isActive: boolean;
  /** Takes the caret as soon as it appears. */
  takesCaret?: boolean;
  className?: string;
  onChange(latex: string): void;
  onEnter?(): void;
  onRemove?(): void;
  onLeave?(direction: "previous" | "next"): boolean;
  /** Several lines, or a table, pasted at once. Returns whether they were taken. */
  onPasteMany?(text: string): boolean;
  /** A quotation mark in an empty line, which begins a note. */
  onQuote?(): void;
}

/**
 * A line of mathematics. Until it is used it is only typeset, since a graph may
 * have hundreds of lines and an editor for each would be slow.
 */
export function GraphField({ focusId, value, label, placeholder, isActive, takesCaret = false, className = "", onChange, onEnter, onRemove, onLeave, onPasteMany, onQuote }: GraphFieldProps) {
  const session = useSession();
  const blockId = useBlockId();
  const [isNear, setIsNear] = useState(false);
  const [hints, setHints] = useState<{ anchor: DOMRect; typed: number; found: Suggestion[]; at: number } | null>(null);
  const field = useRef<MathfieldElement | null>(null);
  const listId = useId();
  /** Pressed while it was only typeset, or before the editor had loaded. The field is given the caret as soon as there is one. */
  const isWanted = useRef(takesCaret);
  const giveCaret = useRef<((edge: "start" | "end") => void) | null>(null);

  if (!isActive && !isNear) {
    return (
      <div
        role="textbox"
        aria-label={label}
        tabIndex={0}
        className={`flex min-h-8.5 items-center overflow-x-auto overflow-y-hidden px-[5px] py-0.5 [scrollbar-width:thin] ${className}`}
        onPointerEnter={() => setIsNear(true)}
        // On the way down, as the same press may select the block, and this is replaced before it comes back up.
        onPointerDownCapture={() => {
          isWanted.current = true;
          setIsNear(true);
        }}
        onFocus={() => {
          isWanted.current = true;
          setIsNear(true);
        }}
      >
        {value.trim() ? <MathStatic latex={value} className="syntax" /> : <span className="text-faint">{placeholder}</span>}
      </div>
    );
  }

  const look = (mf: MathfieldElement) => {
    field.current = mf;
    const before = mf.mode === "math" ? mf.getValue(0, mf.position, "latex") : "";
    const { typed, found } = suggest(before, session.engine.names);
    const box = mf.getBoundingClientRect();
    const caret = mf.getElementInfo(mf.position)?.bounds;
    // Exactly what is typed needs no suggestion once it is the only one.
    if (found.length === 0) return setHints(null);
    setHints({ anchor: new DOMRect(caret?.right ?? box.left, box.top, 1, box.height), typed, found, at: 0 });
  };
  const take = (mf: MathfieldElement, { insert }: Suggestion, typed: number) => {
    setHints(null);
    for (let i = 0; i < typed; i += 1) mf.executeCommand("deleteBackward");
    mf.insert(insert, { focus: true, feedback: false, selectionMode: "placeholder" });
  };
  const onKey = (event: KeyboardEvent, mf: MathfieldElement): boolean => {
    if (undoKeyHere(event, session, blockId)) return true;
    const isCommand = event.ctrlKey || event.metaKey;
    if (isCommand || event.altKey) return false;
    if (event.key === '"' && onQuote && mf.getValue("latex").trim() === "") {
      onQuote();
      return true;
    }
    if (hints) {
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (step) {
        setHints({ ...hints, at: (hints.at + step + hints.found.length) % hints.found.length });
        return true;
      }
      const chosen = hints.found[hints.at];
      // Enter also ends a line, so it only takes a suggestion that was picked with the arrow keys.
      if (chosen && (event.key === "Tab" || (event.key === "Enter" && hints.at > 0))) {
        take(mf, chosen, hints.typed);
        return true;
      }
      if (event.key === "Escape") {
        setHints(null);
        return true;
      }
    }
    return false;
  };
  const onPaste = (event: ClipboardEvent) => {
    const text = event.clipboardData.getData("text/plain");
    const isMany = /[\n\t]/.test(text.trim());
    const [tidy] = isMany ? [] : session.engine.tidied([text.trim()]);
    if (isMany ? !onPasteMany?.(text) : !field.current || tidy === undefined || tidy === text.trim()) return;
    if (tidy !== undefined) field.current?.insert(tidy, { focus: true, format: "latex" });
    event.preventDefault();
    event.stopPropagation();
  };
  const onBlur = (event: FocusEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setHints(null);
  };

  return (
    <div className={`syntax min-w-0 ${className}`} onPointerDownCapture={() => { if (!giveCaret.current) isWanted.current = true; }} onPointerLeave={() => !isActive && !isWanted.current && setIsNear(false)} onPasteCapture={onPaste} onBlur={onBlur}>
      <MathField
        value={value}
        label={label}
        placeholder={placeholder}
        onChange={onChange}
        onEnter={() => {
          setHints(null);
          onEnter?.();
        }}
        onRemove={onRemove}
        onLeave={onLeave}
        onKey={onKey}
        onTyped={look}
        setUp={(mf) => {
          field.current = mf;
          setUp(mf);
        }}
        onReady={(handle) => {
          giveCaret.current = handle.focus;
          // After the press that asked for it is over, which would otherwise take the caret away again.
          if (isWanted.current) setTimeout(() => {
            if (isWanted.current) giveCaret.current?.("end");
            isWanted.current = false;
          });
          const release = focusId ? lineFocus.register(focusId, handle.focus) : null;
          return () => {
            giveCaret.current = null;
            release?.();
          };
        }}
      />
      {hints && (
        <Popover anchor={hints.anchor} mode="manual" onClose={() => setHints(null)} className="w-72 p-1">
          <ul id={listId} role="listbox" aria-label="Suggestions">
            {hints.found.map((hint, i) => (
              <li
                key={hint.name}
                role="option"
                aria-selected={i === hints.at}
                className={`cursor-pointer rounded px-2 py-1 ${i === hints.at ? "bg-panel-strong" : ""}`}
                onPointerEnter={() => setHints({ ...hints, at: i })}
                onPointerDown={(event) => {
                  event.preventDefault();
                  if (field.current) take(field.current, hint, hints.typed);
                }}
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-medium">{hint.name}{hint.takes && <span className="font-normal text-muted"> ({hint.takes})</span>}</span>
                  {i === 0 && <kbd className="font-sans text-[11px] text-faint">Tab</kbd>}
                </span>
                <span className="block text-xs text-muted">{hint.does}</span>
              </li>
            ))}
          </ul>
        </Popover>
      )}
    </div>
  );
}
