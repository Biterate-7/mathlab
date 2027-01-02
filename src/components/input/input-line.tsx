"use client";

import { ArrowUp, Omega, X } from "lucide-react";
import { lazy, Suspense, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { blockDefinitions, getBlockPlainText } from "@/lib/notebook/block-definitions";
import { isOneSign, symbolAtEnd, symbolsFrom } from "@/lib/notation/plain";
import { useWorkspace } from "@/lib/store";
import { useUi } from "@/lib/store/ui";
import { useWords, words } from "@/lib/words";
import type { Completion } from "@/lib/words/complete";
import { curvesOn, expressionsOf } from "@/lib/words/context";
import { MathStatic } from "@/components/math/math-static";
import { SymbolPicker } from "@/components/math/symbol-picker";
import { InlineText } from "@/components/text/rich-text-view";
import { AutoTextarea } from "@/components/ui/auto-textarea";
import { Completions, Progress, Reading, useThoughts } from "./thoughts";

const Chosen = lazy(() => import("@/components/diagram/chosen"));

/** What has been typed in each notebook since the app was opened, for going back to with the arrow keys. */
const typed = new Map<string, string[]>();
const LONGEST = 2000;

/** Where mathematics is written in words. MathLab reads it and works it out in the browser. */
export function InputLine({ notebookId, pageId, ready }: { notebookId: string; pageId: string; ready: boolean }) {
  const [text, setText] = useState("");
  const [isFocused, setFocused] = useState(false);
  const [recalled, setRecalled] = useState<number | null>(null);
  const [marked, setMarked] = useState<number | null>(null);
  const [isClosed, setClosed] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const wasOpen = useRef(false);
  const [hintId, listId] = [useId(), useId()];
  const selectedId = useUi((s) => s.activeBlockId);
  const isOnPage = useWorkspace((s) => s.pages[pageId]?.blockIds.includes(selectedId ?? "") ?? false);
  const isWorking = useWords((s) => s.working > 0);
  const waiting = useWords((s) => s.proposals.filter((p) => p.pageId === pageId).length);
  const hasProgress = useWords((s) => s.progress.length > 0);
  const { preview, completions: found } = useThoughts(text, isFocused && ready, selectedId);
  const [symbolAnchor, setSymbolAnchor] = useState<Element | null>(null);
  const named = symbolsFrom(text);
  // The symbol a name is turning into comes before whole instructions.
  const symbols: Completion[] = named?.found.map((n) => ({ say: `${text.slice(0, named.at)}${n.char} `, isOpen: true, label: `${n.char}  ${n.name}` })) ?? [];
  const completions = isClosed || recalled !== null ? [] : [...symbols, ...found];

  useEffect(() => {
    if (ready) words.open(notebookId, pageId);
  }, [notebookId, pageId, ready]);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      field.current?.focus();
    };
    // Captured, so that it works from inside an equation.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const canSend = text.trim() !== "" && ready;

  const write = (entry: string) => {
    setText(entry);
    setMarked(null);
    setClosed(false);
  };

  const send = (entry: string) => {
    if (entry.trim() === "" && waiting > 0) return void words.submit("accept");
    if (entry.trim() === "" || !ready) return;
    setRecalled(null);
    write("");
    typed.set(notebookId, [...(typed.get(notebookId) ?? []), entry].slice(-50));
    void words.submit(entry);
  };

  const edit = (entry: string) => {
    write(entry);
    words.dismissNotice();
    field.current?.focus();
  };

  /** Does what was suggested, or writes it out where there is still something to fill in. */
  const take = ({ say, isOpen }: Completion) => {
    if (!isOpen) return send(say);
    write(say);
    setRecalled(null);
    field.current?.focus();
  };

  /** Typed as if by hand, so that undo gives back what was there. */
  const type = (from: number, to: number, entry: string) => {
    const box = field.current;
    if (!box) return;
    box.focus();
    box.setSelectionRange(from, to);
    // It is the only way to change a field without losing what can be undone.
    if (!document.execCommand("insertText", false, entry)) write(`${text.slice(0, from)}${entry}${text.slice(to)}`);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    const box = event.currentTarget;
    if (event.key.length === 1 && !/[a-zA-Z]/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey && box.selectionStart === box.selectionEnd) {
      // iint is complete, and becomes ∬, before whatever shows that it is.
      const symbol = symbolAtEnd(box.value.slice(0, box.selectionStart));
      if (symbol) type(symbol.at, box.selectionStart, symbol.char);
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      const chosen = marked === null ? undefined : completions[marked];
      if (chosen) take(chosen);
      else send(text);
    } else if (event.key === "Escape") {
      if (completions.length > 0 && text !== "") {
        setClosed(true);
        setMarked(null);
      } else field.current?.blur();
    } else if (event.key === "Tab" && !event.shiftKey && text !== "" && completions[marked ?? 0]) {
      // Only what begins with the words already there is filled in. Otherwise Tab moves on, as it does elsewhere.
      const { say, label } = completions[marked ?? 0]!;
      if (marked === null && !label && !say.toLowerCase().startsWith(text.trimStart().toLowerCase())) return;
      event.preventDefault();
      write(say);
    } else if (event.key === "ArrowDown" && recalled === null && completions.length > 0) {
      event.preventDefault();
      setMarked(marked === null ? 0 : Math.min(marked + 1, completions.length - 1));
    } else if (event.key === "ArrowUp" && marked !== null) {
      event.preventDefault();
      setMarked(marked === 0 ? null : marked - 1);
    } else if ((event.key === "ArrowUp" && (text === "" || recalled !== null)) || (event.key === "ArrowDown" && recalled !== null)) {
      const past = typed.get(notebookId) ?? [];
      const next = (recalled ?? past.length) + (event.key === "ArrowUp" ? -1 : 1);
      if (next < 0) return;
      event.preventDefault();
      setRecalled(next >= past.length ? null : next);
      write(past[next] ?? "");
    }
  };

  return (
    <div
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <WordsNotice onEdit={edit} onTry={send} />
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          send(text);
        }}
        aria-label="Write in words"
        className="rounded-lg border border-line bg-panel focus-within:border-line-strong"
      >
        <div className="flex items-end gap-1 py-1.5 pr-1.5 pl-4">
          <AutoTextarea
            ref={field}
            aria-label="Mathematics in words"
            aria-describedby={hintId}
            aria-autocomplete="list"
            aria-controls={completions.length > 0 ? listId : undefined}
            aria-activedescendant={marked !== null && completions[marked] ? `${listId}-${marked}` : undefined}
            placeholder="Write mathematics in words, or give an instruction"
            value={text}
            maxLength={LONGEST}
            onChange={(e) => {
              write(e.target.value);
              setRecalled(null);
            }}
            onKeyDown={onKeyDown}
            className="max-h-40 min-w-0 flex-1 overflow-y-auto py-1.5 leading-5"
          />
          <button
            type="button"
            aria-label="Symbols"
            title="Symbols"
            aria-haspopup="dialog"
            aria-expanded={symbolAnchor !== null}
            // The browser closes the popover on the way down, and this would open it again.
            onPointerDown={() => (wasOpen.current = symbolAnchor !== null)}
            onClick={(event) => !wasOpen.current && setSymbolAnchor(event.currentTarget)}
            className="flex size-8 items-center justify-center rounded text-muted hover:bg-hover hover:text-ink"
          >
            <Omega size={16} />
          </button>
          {symbolAnchor && (
            <SymbolPicker
              anchor={symbolAnchor}
              isShown={isOneSign}
              onClose={() => setSymbolAnchor(null)}
              onPick={(_, { char }) => type(field.current?.selectionStart ?? text.length, field.current?.selectionEnd ?? text.length, char)}
            />
          )}
          <button
            type="submit"
            disabled={!canSend}
            aria-label="Add to the page"
            className="flex size-8 items-center justify-center rounded bg-accent-fill text-white disabled:cursor-not-allowed disabled:bg-panel-strong disabled:text-faint"
          >
            <ArrowUp size={16} />
          </button>
        </div>
      </form>
      <div className="mt-2 flex min-h-8 flex-wrap items-center gap-x-5 gap-y-1 px-1 text-[12px] leading-4 text-faint">
        {isWorking && !hasProgress && <span role="status" className="text-muted">Working…</span>}
        <Progress />
        {waiting > 0 && <WaitingCount count={waiting} />}
        {isOnPage && selectedId && <Selection blockId={selectedId} />}
        <UndoLast />
      </div>
      {/* It always has its place, because a button that moved as focus arrived would miss its own click. */}
      <div className="mt-1.5 flex h-8 items-center gap-3 overflow-x-auto px-1 text-[12px] leading-4 whitespace-nowrap text-faint [scrollbar-width:none]">
        {isFocused && text.trim() !== "" && preview && <Reading preview={preview} />}
        {isFocused && <Completions id={listId} completions={completions} marked={marked} onTake={take} />}
        <p id={hintId} className={!isFocused || completions.length > 0 || preview ? "sr-only" : ""}>
          MathLab reads this and works it out in this browser.
        </p>
      </div>
    </div>
  );
}

const LINK = "rounded text-ink underline underline-offset-2 hover:text-accent";

function WaitingCount({ count }: { count: number }) {
  return (
    <span className="flex items-center gap-2 text-muted">
      {count === 1 ? "1 entry is waiting" : `${count} entries are waiting`}
      {count > 1 && <button type="button" onClick={() => void words.acceptAll()} className={LINK}>Accept all</button>}
    </span>
  );
}

function UndoLast() {
  const label = useWords((s) => s.undoable);
  const isTold = useWords((s) => s.progress.length > 0);
  if (!label) return null;
  return (
    <span className="flex items-center gap-2 text-muted">
      {!isTold && `${label}.`} <button type="button" onClick={() => words.undo()} className={LINK}>Undo</button>
    </span>
  );
}

/** Why an entry did nothing, with the words kept so they can be put right, and others to try in their place. */
function WordsNotice({ onEdit, onTry }: { onEdit(text: string): void; onTry(text: string): void }) {
  const notice = useWords((s) => s.notice);
  if (!notice) return null;
  const { message, text, suggestions } = notice;
  const isProblem = notice.kind === "problem";
  return (
    <div role={isProblem ? "alert" : "status"} data-testid="words-notice" className="mb-2 flex items-start gap-3 rounded-lg border border-line bg-canvas py-2 pr-2 pl-4">
      <div className="min-w-0 flex-1">
        {text && <p className="truncate text-[13px] text-muted" title={text}>“{text}”</p>}
        <p className={isProblem ? "text-danger" : ""}><InlineText text={message} /></p>
        {suggestions.length > 0 && (
          <div role="group" aria-label="Things to try" className="mt-1.5 mb-1 flex flex-wrap gap-1.5">
            {suggestions.map((words) => (
              <button key={words} type="button" onClick={() => onTry(words)} className="rounded border border-line-strong px-2.5 py-1 text-left text-[13px] hover:border-accent hover:bg-accent-soft">
                {words}
              </button>
            ))}
          </div>
        )}
        {text && (
          <p className="mt-0.5 text-[13px]">
            <button type="button" onClick={() => onEdit(text)} className={LINK}>Edit and try again</button>
          </p>
        )}
      </div>
      <button
        type="button"
        aria-label="Close"
        title="Close"
        onClick={() => words.dismissNotice()}
        className="flex size-7 shrink-0 items-center justify-center rounded text-muted hover:bg-panel-strong hover:text-ink"
      >
        <X size={14} />
      </button>
    </div>
  );
}

/** Shows which block "this" means, and lets go of it. */
function Selection({ blockId }: { blockId: string }) {
  const block = useWorkspace((s) => s.blocks[blockId]);
  if (!block || block.type === "unreadable") return null;
  const label = blockDefinitions[block.type].label;
  // Points that were marked on a graph aren’t what is being worked on.
  const expressions = (block.type === "graph" ? curvesOn(block).map((e) => e.latex) : expressionsOf(block)).slice(0, 3);
  const isMaths = block.type === "equation" || block.type === "calculation" || block.type === "graph";
  const text = getBlockPlainText(block).replace(/\s+/g, " ").slice(0, 60);
  return (
    <div className="flex min-h-8 min-w-0 items-center gap-2 text-muted" data-testid="words-selection">
      <span className="shrink-0">Working on {label.toLowerCase()}</span>
      <span className="max-w-64 min-w-0 overflow-hidden whitespace-nowrap text-ink">
        {block.type === "diagram" ? <Suspense><Chosen blockId={blockId} diagram={block.content} /></Suspense> : isMaths && expressions.length > 0 ? <MathStatic latex={expressions.join(",\\ ").slice(0, 300)} /> : text}
      </span>
      <button type="button" aria-label="Don’t use this block" title="Don’t use this block" onClick={() => useUi.setState({ activeBlockId: null })} className="flex size-4 shrink-0 items-center justify-center rounded text-faint hover:bg-panel-strong hover:text-ink">
        <X size={12} />
      </button>
    </div>
  );
}
