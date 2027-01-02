"use client";

import type { MathfieldElement } from "mathlive";
import { useRef, useState, type ClipboardEvent } from "react";
import { graphNotation, isGraphed } from "@/lib/grapher/project/suggest";
import { MathField } from "@/components/math/math-field";
import { MathStatic } from "@/components/math/math-static";
import { lineFocus, useBlockId, useSession } from "./context";
import { undoKeyHere } from "./undo";

/** Colours for the parts of what is typed. They go inside the field, where the page's own styles don't reach. */
const SYNTAX = `
  .ML__mathit { color: var(--syntax-letter); }
  .ML__op-group .ML__cmr, .ML__op-symbol { color: var(--syntax-word); }
  .ML__smart-fence__close { color: var(--syntax-pending); opacity: 1; }
`;
function setUp(field: MathfieldElement): void {
  field.inlineShortcuts = { ...field.inlineShortcuts, "->": "\\to" };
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
  const field = useRef<MathfieldElement | null>(null);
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

  const onKey = (event: KeyboardEvent, mf: MathfieldElement): boolean => {
    if (undoKeyHere(event, session, blockId)) return true;
    const isCommand = event.ctrlKey || event.metaKey;
    if (isCommand || event.altKey) return false;
    if (event.key === '"' && onQuote && mf.getValue("latex").trim() === "") {
      onQuote();
      return true;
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
  return (
    <div className={`syntax min-w-0 ${className}`} onPointerDownCapture={() => { if (!giveCaret.current) isWanted.current = true; }} onPointerLeave={() => !isActive && !isWanted.current && setIsNear(false)} onPasteCapture={onPaste}>
      <MathField
        value={value}
        label={label}
        placeholder={placeholder}
        onChange={onChange}
        onEnter={() => onEnter?.()}
        onRemove={onRemove}
        onLeave={onLeave}
        onKey={onKey}
        names={() => graphNotation(session.engine.names)}
        isOffered={isGraphed}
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
    </div>
  );
}
