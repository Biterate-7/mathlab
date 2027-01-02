"use client";

import { Check, ChevronRight, X } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { useWords, words } from "@/lib/words";
import type { Completion } from "@/lib/words/complete";
import type { Preview } from "@/lib/words/preview";
import type { ProgressStep } from "@/lib/words/session";
import { MathStatic } from "@/components/math/math-static";
import { InlineText } from "@/components/text/rich-text-view";

/** What MathLab makes of the words: while they are being written, and as it does what they ask. */

interface Thoughts {
  preview: Preview | null;
  completions: Completion[];
}
const NOTHING: Thoughts = { preview: null, completions: [] };
/** Long enough not to run for every letter, and too short to notice. */
const PAUSE = 90;

/** Looks at what has been typed so far, once the typing pauses. */
export function useThoughts(text: string, isWanted: boolean, selectedId: string | null): Thoughts {
  const [thoughts, setThoughts] = useState(NOTHING);
  // What has just been done may change what could be done next.
  const isWorking = useWords((s) => s.working > 0);
  useEffect(() => {
    if (!isWanted || isWorking) return;
    let isStale = false;
    const timer = setTimeout(() => {
      void words.consider(text).then((next) => {
        if (!isStale) setThoughts(next);
      });
    }, PAUSE);
    return () => {
      isStale = true;
      clearTimeout(timer);
    };
  }, [text, isWanted, isWorking, selectedId]);
  return isWanted ? thoughts : NOTHING;
}

const Arrow = () => <ChevronRight size={12} aria-hidden className="shrink-0 text-faint" />;

/** How the words would be taken if they were sent now. */
export function Reading({ preview: { steps, choices, missed } }: { preview: Preview }) {
  return (
    <span data-testid="words-reading" className="flex shrink-0 items-center gap-1 text-muted">
      {choices.length > 0 ? (
        <>
          Could be
          {choices.map((latex, i) => (
            <Fragment key={latex}>
              {i > 0 && <span className="text-faint">or</span>}
              <MathStatic latex={latex} className="text-ink" />
            </Fragment>
          ))}
        </>
      ) : (
        steps.map(({ label, latex }, i) => (
          <Fragment key={i}>
            {i > 0 && <Arrow />}
            {label}
            {latex && <MathStatic latex={latex} className="text-ink" />}
          </Fragment>
        ))
      )}
      {missed.length > 0 && <span className="text-danger">“{missed[0]}” isn’t clear</span>}
    </span>
  );
}

/** Ways to finish what is being typed, chosen for what is being worked on. */
export function Completions({ id, completions, marked, onTake }: { id: string; completions: Completion[]; marked: number | null; onTake(completion: Completion): void }) {
  if (completions.length === 0) return null;
  return (
    <div role="listbox" id={id} aria-label="Suggestions" className="flex items-center gap-2">
      {completions.map((completion, i) => (
        <button
          key={completion.say}
          id={`${id}-${i}`}
          type="button"
          role="option"
          aria-selected={i === marked}
          tabIndex={-1}
          // The words being written keep the focus.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onTake(completion)}
          className={`rounded border px-2.5 py-1 ${i === marked ? "border-accent bg-accent-soft text-ink" : "border-line text-muted hover:border-line-strong hover:text-ink"}`}
        >
          {completion.label ?? completion.say.trim()}
          {completion.isOpen && !completion.label && "…"}
        </button>
      ))}
    </div>
  );
}

const SAID: Record<ProgressStep["status"], string> = { todo: "to do", doing: "working on it", done: "done", asking: "needs an answer", failed: "couldn’t be done", skipped: "left out" };

/** What was understood from the last request, and how far it has got. */
export function Progress() {
  const steps = useWords((s) => s.progress);
  if (steps.length === 0) return null;
  return (
    <span role="status" data-testid="words-progress" className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-muted">
      {steps.map(({ label, status }, i) => (
        <span key={i} className={`flex items-center gap-1 ${status === "todo" || status === "skipped" ? "text-faint" : ""}`}>
          {i > 0 && <Arrow />}
          {status === "done" && <Check size={12} aria-hidden className="shrink-0 text-accent" />}
          {status === "failed" && <X size={12} aria-hidden className="shrink-0 text-danger" />}
          <span className={status === "skipped" ? "line-through" : ""}><InlineText text={label} /></span>
          {status === "doing" && "…"}
          {status === "asking" && "?"}
          <span className="sr-only">, {SAID[status]}</span>
        </span>
      ))}
    </span>
  );
}
