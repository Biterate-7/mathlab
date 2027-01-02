"use client";

import type { MathfieldElement } from "mathlive";
import { useEffect, useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import { MATHLIVE_MACROS } from "@/lib/notation/macros";
import type { Notation } from "@/lib/notation/types";
import { releaseTool, setTool, type FocusEdge } from "@/lib/store/ui";
import { useMathLive } from "./mathlive";
import { withNestedBrackets } from "./nested-brackets";
import { Suggestions, type Hints } from "./suggestions";
import { pastedTimes, TypedTimes } from "./typed-times";
import { TypedWords } from "./typed-words";

export interface MathFieldHandle {
  focus(edge: FocusEdge): void;
  /** Puts the caret in the first slot that is still empty. */
  fill(): void;
}

export interface MathFieldProps {
  value: string;
  onChange(latex: string): void;
  label: string;
  placeholder?: string;
  /** For calculations, where letters have no values. */
  isNumeric?: boolean;
  ref?: Ref<MathFieldHandle>;
  /** Receives the current value, which may be newer than the last render. */
  onEnter?(latex: string): void;
  /** Backspace in an empty field. */
  onRemove?(): void;
  /** The caret tried to leave. Return false if there is nowhere to go. */
  onLeave?(direction: "previous" | "next"): boolean;
  onEscape?(): void;
  onReady?(handle: MathFieldHandle): (() => void) | void;
  /** Sees every key before the field does. Return true to keep it. */
  onKey?(event: KeyboardEvent, field: MathfieldElement): boolean;
  /** Names that mean something here besides the symbols that are known everywhere, such as the functions of a graph. */
  names?(): readonly Notation[];
  /** Which symbols are worth suggesting here. All of them can still be typed. */
  isOffered?(notation: Notation): boolean;
  /** Called with a new field, once it is on the page. */
  setUp?(field: MathfieldElement): void;
  className?: string;
}

/**
 * An editable expression. MathLive's element manages its own DOM, so React
 * creates it once and then only passes values across.
 */
export function MathField({ value, label, placeholder, className = "", ref, ...handlers }: MathFieldProps) {
  const mathlive = useMathLive();
  const host = useRef<HTMLDivElement>(null);
  const field = useRef<MathfieldElement | null>(null);
  /** The field's own reading of the last value passed in or out. */
  const seen = useRef("");
  /** Values sent out that have not come back as a prop yet. */
  const echoes = useRef<string[]>([]);
  const owner = useId();
  const [hints, setHints] = useState<Hints | null>(null);
  /** The same, for the keys, which can come before the next render. */
  const shown = useRef<Hints | null>(null);
  const take = useRef<(notation: Notation) => void>(() => {});
  const show = (next: Hints | null) => {
    shown.current = next;
    setHints(next);
  };
  const latest = useRef({ value, ...handlers });
  useEffect(() => {
    latest.current = { value, ...handlers };
  });

  useImperativeHandle(ref, () => handleOf(() => field.current), []);

  useEffect(() => {
    if (!mathlive || !host.current) return;
    const mf = new mathlive.MathfieldElement();
    mf.smartFence = true;
    mf.smartSuperscript = true;
    mf.mathVirtualKeyboardPolicy = matchMedia("(pointer: coarse)").matches ? "auto" : "manual";
    mf.dataset.tool = "math";
    mf.setValue(withNestedBrackets(latest.current.value), { silenceNotifications: true });
    seen.current = valueOf(mf);
    host.current.replaceChildren(mf);
    // Most of a field's options can only be read once it is on the page.
    mf.macros = { ...mf.macros, ...MATHLIVE_MACROS };
    // The names of symbols are left to TypedWords, which waits for them to be complete.
    mf.inlineShortcuts = Object.fromEntries(Object.entries(mf.inlineShortcuts).filter(([typed]) => !/^[a-zA-Z]+$/.test(typed)));
    mf.popoverPolicy = "off";
    latest.current.setUp?.(mf);
    field.current = mf;

    const empty = () => mf.getValue("latex").trim() === "";
    const leave = (direction: "previous" | "next") => latest.current.onLeave?.(direction) ?? false;

    // MathLive reports input a moment after the key press, so anything that
    // acts on the value commits it first.
    const commit = () => {
      const next = valueOf(mf);
      if (next === seen.current) return;
      seen.current = next;
      echoes.current.push(next);
      latest.current.onChange(next);
    };
    const times = new TypedTimes();
    const words = new TypedWords(mf, () => latest.current.names?.() ?? []);
    /** What the suggestions were last worked out for. */
    let seenAt = "";
    const here = () => `${mf.position} ${mf.getValue("latex")}`;
    const suggest = () => {
      seenAt = here();
      const found = mf.hasFocus() ? words.suggestions(latest.current.isOffered) : null;
      if (!found) return shown.current && show(null);
      const box = mf.getBoundingClientRect();
      const caret = mf.getElementInfo(mf.position)?.bounds;
      // Enter also ends a line, so it only takes what is a name already, or can hardly be anything else.
      const isLikely = found.isExact || found.typed > 3;
      show({ ...found, anchor: new DOMRect(caret?.right ?? box.left, box.top, 1, box.height), at: isLikely && mf.mode === "math" ? 0 : -1, isPicked: false, isCommand: mf.mode === "latex" });
    };
    take.current = (notation) => {
      const typed = shown.current?.typed ?? 0;
      show(null);
      words.take(notation, typed);
      mf.focus();
    };
    /** Keys that the list of suggestions has a use for. */
    const onHintKey = (event: KeyboardEvent): boolean => {
      // The key may come before the input of the one before it has been reported.
      if (/^(?:Enter|Tab|Escape|ArrowUp|ArrowDown)$/.test(event.key) && seenAt !== here()) suggest();
      const at = shown.current;
      if (!at || event.ctrlKey || event.metaKey || event.altKey) return false;
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (step) {
        show({ ...at, at: at.at < 0 ? (step > 0 ? 0 : at.found.length - 1) : (at.at + step + at.found.length) % at.found.length, isPicked: true });
        return true;
      }
      if (event.key === "Escape") {
        show(null);
        words.keep();
        return true;
      }
      const chosen = at.found[Math.max(0, at.at)]!;
      // A whole command is finished like any other, and a value that is complete doesn't hold up the line.
      const isDone = !at.isPicked && at.isExact && (at.isCommand || chosen.isValue);
      if (event.shiftKey || isDone || !(event.key === "Tab" || (event.key === "Enter" && at.at >= 0))) return false;
      take.current(chosen);
      return true;
    };
    /** Whether what comes as input next was pasted or picked, and so is complete. */
    let isPutIn = false;
    const onInput = () => {
      commit();
      if (!isPutIn) return suggest();
      seenAt = here();
      if (shown.current) show(null);
    };
    /** A character typed with a key, which comes round again as input. */
    let byKey = "";
    // The keys of an on-screen keyboard are only seen here.
    const onBeforeInput = (event: Event) => {
      const { data, inputType } = event as InputEvent;
      // MathLive sends one of its own for what it puts in.
      if (inputType === "insertText" && event.isTrusted) isPutIn = false;
      if (inputType !== "insertText" || !data || data.length !== 1 || data === byKey || /[a-zA-Z]/.test(data) || mf.mode !== "math") return;
      event.preventDefault();
      // The field is part way through taking it in.
      queueMicrotask(() => {
        byKey = data;
        if (!words.type(data)) mf.executeCommand(["typedText", data, { focus: true, feedback: true }]);
        byKey = "";
        onInput();
      });
    };
    const onPaste = (event: ClipboardEvent) => {
      isPutIn = true;
      words.forget();
      const signed = mf.mode === "math" ? pastedTimes(event.clipboardData, latest.current.isNumeric ?? false) : null;
      if (signed === null) return;
      mf.insert(signed, { focus: true, feedback: false });
      event.preventDefault();
      event.stopPropagation();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      isPutIn = false;
      if (!event.isComposing && latest.current.onKey?.(event, mf)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (!event.isComposing && onHintKey(event)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      // In LaTeX mode, Enter and Escape belong to the command being typed.
      if (mf.mode === "latex" || event.isComposing) {
        times.forget();
        words.forget();
        if (!event.isComposing && /^(?: |Tab|Enter)$/.test(event.key) && words.endCommand()) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
      const { onEnter, onRemove, onEscape } = latest.current;
      let handled = false;
      const isTyped = event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
      if (isTyped) {
        byKey = event.key;
        setTimeout(() => (byKey = ""));
      } else if (/^z$/i.test(event.key) && (event.ctrlKey || event.metaKey)) words.keep();
      else if (plain && /^(?:Tab|ArrowRight)$/.test(event.key)) words.moveOn();
      else if (!/^(?:Shift|CapsLock|Control|Alt|AltGraph|Meta|Backspace)$/.test(event.key)) words.forget();
      if (isTyped && words.type(event.key)) {
        handled = true;
        // A space that ended a name still counts as one.
        if (event.key === " ") times.key(event, mf, latest.current.isNumeric ?? false);
      } else if (isTyped && event.key === "|") {
        // MathLive takes the key for the backslash it shares, and starts a command.
        mf.executeCommand(["typedText", "|", { focus: true, feedback: true }]);
        handled = true;
      } else if (event.key === "Backspace" && plain && words.takeBack()) {
        handled = true;
      } else if (event.key === "Enter" && plain && onEnter) {
        words.finish(true);
        commit();
        onEnter(valueOf(mf));
        handled = true;
      } else if (event.key === "Backspace" && plain && onRemove && empty()) {
        onRemove();
        handled = true;
      } else if (event.key === "Escape" && onEscape) {
        commit();
        onEscape();
        handled = true;
      } else {
        times.key(event, mf, latest.current.isNumeric ?? false);
      }
      words.settle(event.key);
      if (handled) {
        event.preventDefault();
        event.stopPropagation();
        // What was changed here is not reported as input.
        queueMicrotask(onInput);
      }
    };
    const onPress = () => {
      times.forget();
      words.forget();
      show(null);
    };
    const onLeaveField = () => {
      show(null);
      words.finish(false);
      commit();
    };
    const onMoveOut = (event: Event) => {
      commit();
      const { direction } = (event as CustomEvent<{ direction: string }>).detail;
      if (leave(direction === "backward" || direction === "upward" ? "previous" : "next")) event.preventDefault();
    };
    const onFocus = () =>
      setTool({
        kind: "math",
        owner,
        insert: (latex) => {
          times.forget();
          words.forget();
          isPutIn = true;
          // What opened the picker, or its search, may have the caret.
          takeCaret(mf);
          mf.insert(latex, { focus: true, feedback: false, selectionMode: "placeholder" });
        },
        isOffered: latest.current.isOffered,
      });

    mf.addEventListener("input", onInput);
    mf.addEventListener("beforeinput", onBeforeInput);
    mf.addEventListener("focusout", onLeaveField);
    mf.addEventListener("keydown", onKeyDown, { capture: true });
    mf.addEventListener("pointerdown", onPress);
    mf.addEventListener("paste", onPaste, { capture: true });
    mf.addEventListener("move-out", onMoveOut);
    mf.addEventListener("focusin", onFocus);
    const release = latest.current.onReady?.(handleOf(() => mf));

    return () => {
      commit();
      release?.();
      releaseTool(owner);
      mf.removeEventListener("input", onInput);
      mf.removeEventListener("beforeinput", onBeforeInput);
      mf.removeEventListener("focusout", onLeaveField);
      mf.removeEventListener("keydown", onKeyDown, { capture: true });
      mf.removeEventListener("pointerdown", onPress);
      mf.removeEventListener("paste", onPaste, { capture: true });
      mf.removeEventListener("move-out", onMoveOut);
      mf.removeEventListener("focusin", onFocus);
      mf.remove();
      field.current = null;
    };
  }, [mathlive, owner]);

  // Edits made elsewhere, such as undoing a delete or another tab saving.
  useEffect(() => {
    const mf = field.current;
    // Our own edit coming back, perhaps after more has been typed.
    const echo = echoes.current.indexOf(value);
    if (echo >= 0) echoes.current.splice(0, echo + 1);
    if (!mf || echo >= 0 || value === seen.current) return;
    mf.setValue(withNestedBrackets(value), { silenceNotifications: true });
    seen.current = valueOf(mf);
  }, [value]);

  useEffect(() => {
    const mf = field.current;
    if (!mf) return;
    mf.setAttribute("aria-label", label);
    mf.placeholder = placeholder ? `\\text{${placeholder}}` : "";
  }, [mathlive, label, placeholder]);

  return (
    <>
      <div ref={host} className={`writing-surface min-h-[1.9em] min-w-0 ${className}`} />
      {hints && <Suggestions hints={hints} onPoint={(at) => show({ ...hints, at, isPicked: true })} onTake={(notation) => take.current(notation)} onClose={() => show(null)} />}
    </>
  );
}

/** What is in the field. MathLive gives a name that was put in beside something else a style it doesn't need, which nothing that reads it expects. */
const valueOf = (mf: MathfieldElement): string => mf.getValue("latex").replace(/\\operatorname\{\\mathrm\{([^{}]*)\}\}/g, "\\operatorname{$1}");

const handleOf = (field: () => MathfieldElement | null): MathFieldHandle => ({
  focus: (edge) => focusField(field(), edge),
  fill: () => {
    focusField(field(), "start");
    field()?.executeCommand("moveToNextPlaceholder");
  },
});

function focusField(mf: MathfieldElement | null, edge: FocusEdge) {
  if (!mf) return;
  takeCaret(mf);
  mf.executeCommand(edge === "start" ? "moveToMathfieldStart" : "moveToMathfieldEnd");
}

function takeCaret(mf: MathfieldElement): void {
  mf.focus();
  // MathLive moves the real focus in a later task. Until then, keys would go to
  // the block being left, so its input element is focused straight away.
  mf.shadowRoot?.querySelector<HTMLElement>(".ML__keyboard-sink")?.focus({ preventScroll: true });
}
