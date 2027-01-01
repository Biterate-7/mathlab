"use client";

import type { MathfieldElement } from "mathlive";
import { useEffect, useId, useImperativeHandle, useRef, type Ref } from "react";
import { releaseTool, setTool, type FocusEdge } from "@/lib/store/ui";
import { useMathLive } from "./mathlive";
import { withNestedBrackets } from "./nested-brackets";
import { pastedTimes, TypedTimes } from "./typed-times";

export interface MathFieldHandle {
  focus(edge: FocusEdge): void;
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
  /** Told once the field has taken in what was typed. */
  onTyped?(field: MathfieldElement): void;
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
  const latest = useRef({ value, ...handlers });
  useEffect(() => {
    latest.current = { value, ...handlers };
  });

  useImperativeHandle(ref, () => ({ focus: (edge) => focusField(field.current, edge) }), []);

  useEffect(() => {
    if (!mathlive || !host.current) return;
    const mf = new mathlive.MathfieldElement();
    mf.smartFence = true;
    mf.smartSuperscript = true;
    mf.mathVirtualKeyboardPolicy = matchMedia("(pointer: coarse)").matches ? "auto" : "manual";
    mf.dataset.tool = "math";
    mf.setValue(withNestedBrackets(latest.current.value), { silenceNotifications: true });
    seen.current = mf.getValue("latex");
    host.current.replaceChildren(mf);
    // Most of a field's options can only be read once it is on the page.
    latest.current.setUp?.(mf);
    field.current = mf;

    const empty = () => mf.getValue("latex").trim() === "";
    const leave = (direction: "previous" | "next") => latest.current.onLeave?.(direction) ?? false;

    // MathLive reports input a moment after the key press, so anything that
    // acts on the value commits it first.
    const commit = () => {
      const next = mf.getValue("latex");
      if (next === seen.current) return;
      seen.current = next;
      echoes.current.push(next);
      latest.current.onChange(next);
    };
    const onInput = () => {
      commit();
      latest.current.onTyped?.(mf);
    };
    const times = new TypedTimes();
    const onPaste = (event: ClipboardEvent) => {
      const signed = mf.mode === "math" ? pastedTimes(event.clipboardData, latest.current.isNumeric ?? false) : null;
      if (signed === null) return;
      mf.insert(signed, { focus: true, feedback: false });
      event.preventDefault();
      event.stopPropagation();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.isComposing && latest.current.onKey?.(event, mf)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      // In LaTeX mode, Enter and Escape belong to the command being typed.
      if (mf.mode === "latex" || event.isComposing) return times.forget();
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
      const { onEnter, onRemove, onEscape } = latest.current;
      let handled = false;
      if (event.key === "_" && /^\\placeholder\{\}$/.test(mf.getValue(mf.selection, "latex"))) {
        // "sum" already opens a lower limit, so the "_" of "sum_" is redundant.
        handled = true;
      } else if (event.key === "Enter" && plain && onEnter) {
        commit();
        onEnter(mf.getValue("latex"));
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
      if (handled) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const onPress = () => times.forget();
    const onMoveOut = (event: Event) => {
      commit();
      const { direction } = (event as CustomEvent<{ direction: string }>).detail;
      if (leave(direction === "backward" || direction === "upward" ? "previous" : "next")) event.preventDefault();
    };
    const onFocus = () =>
      setTool({
        kind: "math",
        owner,
        insert: (latex) => mf.insert(latex, { focus: true, feedback: false, selectionMode: "placeholder" }),
      });

    mf.addEventListener("input", onInput);
    mf.addEventListener("focusout", commit);
    mf.addEventListener("keydown", onKeyDown, { capture: true });
    mf.addEventListener("pointerdown", onPress);
    mf.addEventListener("paste", onPaste, { capture: true });
    mf.addEventListener("move-out", onMoveOut);
    mf.addEventListener("focusin", onFocus);
    const release = latest.current.onReady?.({ focus: (edge) => focusField(mf, edge) });

    return () => {
      commit();
      release?.();
      releaseTool(owner);
      mf.removeEventListener("input", onInput);
      mf.removeEventListener("focusout", commit);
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
    seen.current = mf.getValue("latex");
  }, [value]);

  useEffect(() => {
    const mf = field.current;
    if (!mf) return;
    mf.setAttribute("aria-label", label);
    mf.placeholder = placeholder ? `\\text{${placeholder}}` : "";
  }, [mathlive, label, placeholder]);

  return <div ref={host} className={`writing-surface min-h-[1.9em] min-w-0 ${className}`} />;
}

function focusField(mf: MathfieldElement | null, edge: FocusEdge) {
  if (!mf) return;
  mf.focus();
  // MathLive moves the real focus in a later task. Until then, keys would go to
  // the block being left, so its input element is focused straight away.
  mf.shadowRoot?.querySelector<HTMLElement>(".ML__keyboard-sink")?.focus({ preventScroll: true });
  mf.executeCommand(edge === "start" ? "moveToMathfieldStart" : "moveToMathfieldEnd");
}
