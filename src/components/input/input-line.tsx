"use client";

import { ArrowUp, Square, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { commands, useCommands } from "@/lib/commands";
import { isLive } from "@/lib/commands/center";
import { LIMITS } from "@/lib/commands/protocol";
import { expressionsOf } from "@/lib/commands/refs";
import { blockDefinitions, getBlockPlainText } from "@/lib/notebook/block-definitions";
import { useWorkspace } from "@/lib/store";
import { useUi } from "@/lib/store/ui";
import { useWords, words } from "@/lib/words";
import { CommandResponse } from "@/components/commands/command-response";
import { MathStatic } from "@/components/math/math-static";
import { InlineText } from "@/components/text/rich-text-view";
import { AutoTextarea } from "@/components/ui/auto-textarea";

/** What has been typed in each notebook since the app was opened, for going back to with the arrow keys. */
const typed = new Map<string, string[]>();

/**
 * Where mathematics is written in words. MathLab reads it here and works it out
 * itself. Only what it can't do is passed to Claude.
 */
export function InputLine({ notebookId, pageId, ready }: { notebookId: string; pageId: string; ready: boolean }) {
  const [text, setText] = useState("");
  const [isFocused, setFocused] = useState(false);
  const [recalled, setRecalled] = useState<number | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const hintId = useId();
  const latest = useCommands((s) => s.entries.at(-1));
  const live = isLive(latest);
  const isAsking = latest?.status === "asking" && latest.notebookId === notebookId;
  const selectedId = useUi((s) => s.activeBlockId);
  const isOnPage = useWorkspace((s) => s.pages[pageId]?.blockIds.includes(selectedId ?? "") ?? false);
  const isWorking = useWords((s) => s.working > 0);
  const waiting = useWords((s) => s.proposals.filter((p) => p.pageId === pageId).length);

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

  const canSend = text.trim() !== "" && ready && (!live || isAsking);

  /** What was written comes back if it led nowhere, unless something new has been typed. */
  const ask = (instruction: string) =>
    void commands.submit(instruction, { notebookId, pageId, selectedId: isOnPage ? selectedId : null }).then((succeeded) => {
      if (!succeeded) setText((now) => now || instruction);
    });

  const send = () => {
    if (text.trim() === "" && waiting > 0) return void words.submit("accept");
    if (!canSend) return;
    setRecalled(null);
    setText("");
    if (isAsking) return commands.answer(text);
    const sent = text;
    typed.set(notebookId, [...(typed.get(notebookId) ?? []), sent].slice(-50));
    commands.dismiss();
    void words.submit(sent).then((outcome) => outcome === "not-understood" && ask(sent));
  };

  const edit = (entry: string) => {
    setText(entry);
    words.dismissNotice();
    field.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      send();
    } else if (event.key === "Escape") {
      field.current?.blur();
    } else if ((event.key === "ArrowUp" && (text === "" || recalled !== null)) || (event.key === "ArrowDown" && recalled !== null)) {
      const past = typed.get(notebookId) ?? [];
      const next = (recalled ?? past.length) + (event.key === "ArrowUp" ? -1 : 1);
      if (next < 0) return;
      event.preventDefault();
      setRecalled(next >= past.length ? null : next);
      setText(past[next] ?? "");
    }
  };

  return (
    <div
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <WordsNotice onEdit={edit} />
      <CommandResponse notebookId={notebookId} pageId={pageId} onRetry={() => field.current?.focus()} />
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          send();
        }}
        aria-label="Write in words"
        className="rounded-lg border border-line bg-panel focus-within:border-line-strong"
      >
        <div className="flex items-end gap-1 py-1.5 pr-1.5 pl-4">
          <AutoTextarea
            ref={field}
            aria-label="Mathematics in words"
            aria-describedby={hintId}
            placeholder={isAsking ? "Choose above, or type your answer" : "Write mathematics in words, or give an instruction"}
            value={text}
            maxLength={LIMITS.instruction}
            onChange={(e) => {
              setText(e.target.value);
              setRecalled(null);
            }}
            onKeyDown={onKeyDown}
            className="max-h-40 min-w-0 flex-1 overflow-y-auto py-1.5 leading-5"
          />
          {live && !isAsking ? (
            // The keys keep one button from turning into the other in the middle of a click.
            <button key="stop" type="button" onClick={() => commands.stop()} aria-label="Stop Claude" title="Stop" className="flex size-8 items-center justify-center rounded bg-panel-strong text-ink hover:bg-line">
              <Square size={12} fill="currentColor" />
            </button>
          ) : (
            <button
              key="send"
              type="submit"
              disabled={!canSend}
              aria-label={isAsking ? "Send answer" : "Add to the page"}
              className="flex size-8 items-center justify-center rounded bg-accent text-white disabled:cursor-not-allowed disabled:bg-panel-strong disabled:text-faint"
            >
              <ArrowUp size={16} />
            </button>
          )}
        </div>
      </form>
      <div className="flex min-h-5 flex-wrap items-center gap-x-4 gap-y-0.5 px-1 pt-1 text-[12px] leading-4 text-faint">
        {isWorking && <span role="status" className="text-muted">Working…</span>}
        {waiting > 0 && <WaitingCount count={waiting} />}
        {isOnPage && selectedId && <Selection blockId={selectedId} />}
        <UndoLast />
        {/* It always has its place, because a button that moved as focus arrived would miss its own click. */}
        <p id={hintId} className={isFocused ? "" : "opacity-0"}>
          MathLab reads this here. A request it can’t carry out itself is sent to Claude, by Anthropic, with this page.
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
  if (!label) return null;
  return (
    <span className="flex items-center gap-2 text-muted">
      {label}. <button type="button" onClick={() => words.undo()} className={LINK}>Undo</button>
    </span>
  );
}

/** Why an entry did nothing, with the words kept so they can be put right. */
function WordsNotice({ onEdit }: { onEdit(text: string): void }) {
  const notice = useWords((s) => s.notice);
  if (!notice) return null;
  const { message, text } = notice;
  const isProblem = notice.kind === "problem";
  return (
    <div role={isProblem ? "alert" : "status"} data-testid="words-notice" className="mb-2 flex items-start gap-3 rounded-lg border border-line bg-canvas py-2 pr-2 pl-4">
      <div className="min-w-0 flex-1">
        {text && <p className="truncate text-[13px] text-muted" title={text}>“{text}”</p>}
        <p className={isProblem ? "text-danger" : ""}><InlineText text={message} /></p>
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
  const [expression] = expressionsOf(block);
  const isMaths = block.type === "equation" || block.type === "calculation" || block.type === "graph";
  const text = getBlockPlainText(block).replace(/\s+/g, " ").slice(0, 60);
  return (
    <div className="flex h-4 min-w-0 items-center gap-1.5 text-muted" data-testid="command-selection">
      <span className="shrink-0">Working on {label.toLowerCase()}</span>
      <span className="max-w-64 min-w-0 overflow-hidden whitespace-nowrap text-ink">
        {isMaths && expression ? <MathStatic latex={expression.slice(0, 300)} /> : text}
      </span>
      <button type="button" aria-label="Don’t use this block" title="Don’t use this block" onClick={() => useUi.setState({ activeBlockId: null })} className="flex size-4 shrink-0 items-center justify-center rounded text-faint hover:bg-panel-strong hover:text-ink">
        <X size={12} />
      </button>
    </div>
  );
}
