"use client";

import { ArrowUp, Mic, Square, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { commands, useCommands } from "@/lib/commands";
import { isLive } from "@/lib/commands/center";
import { LIMITS } from "@/lib/commands/protocol";
import { expressionsOf } from "@/lib/commands/refs";
import { blockDefinitions, getBlockPlainText } from "@/lib/notebook/block-definitions";
import { useWorkspace } from "@/lib/store";
import { useUi } from "@/lib/store/ui";
import { useDictation } from "@/lib/voice/use-dictation";
import { MathStatic } from "@/components/math/math-static";
import { AutoTextarea } from "@/components/ui/auto-textarea";
import { CommandResponse } from "./command-response";

/** Where instructions are typed or spoken, with what came of the last one above it. */
export function CommandBar({ notebookId, pageId, ready }: { notebookId: string; pageId: string; ready: boolean }) {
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
  const voice = useDictation((spoken) => setText(spoken.slice(0, LIMITS.instruction)));
  const isListening = voice.state !== "idle";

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

  const canSend = text.trim() !== "" && ready && (!live || isAsking) && !isListening;

  const send = () => {
    if (!canSend) return;
    voice.clearProblem();
    setRecalled(null);
    if (isAsking) {
      commands.answer(text);
      setText("");
      return;
    }
    const sent = text;
    setText("");
    void commands.submit(sent, { notebookId, pageId, selectedId: isOnPage ? selectedId : null }).then((succeeded) => {
      // What was typed comes back if it led nowhere, unless something new has been typed.
      if (!succeeded) setText((now) => now || sent);
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      send();
    } else if (event.key === "Escape") {
      if (isListening) voice.cancel();
      else field.current?.blur();
    } else if ((event.key === "ArrowUp" && (text === "" || recalled !== null)) || (event.key === "ArrowDown" && recalled !== null)) {
      const past = commands.store.getState().entries.filter((e) => e.notebookId === notebookId).map((e) => e.instruction);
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
      <CommandResponse notebookId={notebookId} pageId={pageId} onRetry={() => field.current?.focus()} />
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          send();
        }}
        aria-label="Command bar"
        className="rounded-lg border border-line bg-panel focus-within:border-line-strong"
      >
        <div className="flex items-end gap-1 py-1.5 pr-1.5 pl-4">
          <AutoTextarea
            ref={field}
            aria-label="Command"
            aria-describedby={hintId}
            placeholder={isAsking ? "Choose above, or type your answer" : isListening ? "Listening…" : "Ask or explore mathematics..."}
            value={text}
            maxLength={LIMITS.instruction}
            onChange={(e) => {
              setText(e.target.value);
              setRecalled(null);
            }}
            onKeyDown={onKeyDown}
            className="max-h-40 min-w-0 flex-1 overflow-y-auto py-1.5 leading-5"
          />
          <button
            type="button"
            onClick={() => (isListening ? voice.stop() : voice.start(text))}
            aria-label={isListening ? "Stop listening" : "Speak a command"}
            title={isListening ? "Stop listening" : "Speak a command. You can edit it before sending."}
            aria-pressed={isListening}
            className={`flex h-8 items-center justify-center gap-1.5 rounded ${isListening ? "bg-danger-soft px-2.5 text-danger" : "w-8 text-muted hover:bg-panel-strong hover:text-ink"}`}
          >
            <Mic size={16} className={voice.state === "listening" ? "animate-pulse" : ""} />
            {isListening && <span className="text-[13px] font-medium">{voice.state === "starting" ? "Starting…" : voice.state === "listening" ? "Listening. Stop" : "Finishing…"}</span>}
          </button>
          {live && !isAsking ? (
            // The keys keep one button from turning into the other in the middle of a click.
            <button key="stop" type="button" onClick={() => commands.stop()} aria-label="Stop the command" title="Stop" className="flex size-8 items-center justify-center rounded bg-panel-strong text-ink hover:bg-line">
              <Square size={12} fill="currentColor" />
            </button>
          ) : (
            <button
              key="send"
              type="submit"
              disabled={!canSend}
              aria-label={isAsking ? "Send answer" : "Run command"}
              className="flex size-8 items-center justify-center rounded bg-accent text-white disabled:cursor-not-allowed disabled:bg-panel-strong disabled:text-faint"
            >
              <ArrowUp size={16} />
            </button>
          )}
        </div>
      </form>
      <div id={hintId} className="flex min-h-5 flex-wrap items-center gap-x-4 px-1 pt-1 text-[12px] leading-4 text-faint">
        {isOnPage && selectedId && !voice.problem && !isListening && <Selection blockId={selectedId} />}
        {voice.problem ? (
          <span role="alert" className="text-danger">{voice.problem}</span>
        ) : isListening ? (
          "Your browser turns the speech into text, and may use an online service to do it. MathLab keeps no recording."
        ) : isFocused ? (
          <span>Commands send your words and this page to Claude, by Anthropic.</span>
        ) : null}
      </div>
    </div>
  );
}

/** Shows which block a command will act on, and lets go of it. */
function Selection({ blockId }: { blockId: string }) {
  const block = useWorkspace((s) => s.blocks[blockId]);
  if (!block || block.type === "unreadable") return null;
  const label = blockDefinitions[block.type].label;
  const [expression] = expressionsOf(block);
  const isMaths = block.type === "equation" || block.type === "calculation" || block.type === "graph";
  const text = getBlockPlainText(block).replace(/\s+/g, " ").slice(0, 60);
  return (
    <div className="flex h-4 min-w-0 items-center gap-1.5 text-muted" data-testid="command-selection">
      <span className="shrink-0">Acting on {label.toLowerCase()}</span>
      <span className="max-w-64 min-w-0 overflow-hidden whitespace-nowrap text-ink">
        {isMaths && expression ? <MathStatic latex={expression.slice(0, 300)} /> : text}
      </span>
      <button type="button" aria-label="Don’t use this block" title="Don’t use this block" onClick={() => useUi.setState({ activeBlockId: null })} className="flex size-4 shrink-0 items-center justify-center rounded text-faint hover:bg-panel-strong hover:text-ink">
        <X size={12} />
      </button>
    </div>
  );
}
