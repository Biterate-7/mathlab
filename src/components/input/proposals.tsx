"use client";

import { Check, Pencil, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { markdownToRichText } from "@/lib/notebook/markdown";
import { useWorkspace } from "@/lib/store";
import { useWords, words } from "@/lib/words";
import { isBelow } from "@/lib/words/context";
import { draftOf, type Option } from "@/lib/words/planning";
import type { Proposal } from "@/lib/words/session";
import { MathField } from "@/components/math/math-field";
import { MathStatic } from "@/components/math/math-static";
import { InlineText, RichTextView } from "@/components/text/rich-text-view";
import { AutoTextarea } from "@/components/ui/auto-textarea";

const NO_BLOCKS: string[] = [];

/** What is waiting to go below a block, or at the top of the page. */
export function ProposalsBelow({ pageId, blockId }: { pageId: string; blockId: string | null }) {
  const all = useWords((s) => s.proposals);
  const blockIds = useWorkspace((s) => s.pages[pageId]?.blockIds ?? NO_BLOCKS);
  const here = useMemo(() => all.filter((p) => p.pageId === pageId && isBelow(p, blockIds, blockId)), [all, pageId, blockIds, blockId]);
  return here.map((proposal) => <Waiting key={proposal.id} proposal={proposal} />);
}

/** Everything that is waiting on a page, for while the page itself is covered. */
export function ProposalsOn({ pageId }: { pageId: string }) {
  const all = useWords((s) => s.proposals);
  return all.filter((p) => p.pageId === pageId).map((proposal) => <Waiting key={proposal.id} proposal={proposal} />);
}

const ACTION = "inline-flex h-7 items-center gap-1.5 rounded px-2 text-[13px] hover:bg-panel-strong";
const QUIET = `${ACTION} text-muted hover:text-ink`;

/** An entry as it will look, not yet part of the notebook. */
function Waiting({ proposal }: { proposal: Proposal }) {
  const { id, options, chosen, reason, summary, text, name } = proposal;
  const [draft, setDraft] = useState<string | null>(null);
  const card = useRef<HTMLElement>(null);
  const option = chosen === null ? null : (options[chosen] ?? null);
  const isText = option?.step.kind === "text";
  const editable = option && draftOf(option);
  const others = chosen === null ? [] : options.map((o, i) => ({ o, i })).filter(({ i }) => i !== chosen);

  useEffect(() => {
    // Some browsers return a promise here.
    void card.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);

  const accept = () => void words.accept(id, draft ?? undefined);
  const heading = reason === "choose" ? (options[0]?.step.kind === "diagram" ? summary : "Which did you mean?") : reason === "remove" ? "Remove this?" : reason === "check" ? `${summary}? Check that this is right.` : summary;

  return (
    <section ref={card} aria-label="Waiting to be added" data-testid="proposal" className="my-1.5 rounded border border-dashed border-line-strong bg-panel/60 px-4 py-2.5">
      <p className="flex items-baseline gap-2 text-[13px]">
        <span className="shrink-0 font-medium"><InlineText text={heading} /></span>
        <span className="min-w-0 truncate text-faint" title={text}>“{text}”</span>
      </p>

      {chosen === null ? (
        <div role="group" aria-label={heading} className="mt-2 flex flex-wrap gap-2">
          {options.map((o, i) => (
            <button
              key={i}
              type="button"
              onClick={() => {
                words.choose(id, i);
                void words.accept(id);
              }}
              className="flex min-h-11 items-center gap-3 rounded-md border border-line-strong bg-canvas px-4 py-2 text-left hover:border-accent hover:bg-accent-soft"
            >
              {/* Its number can be typed instead. */}
              <span aria-hidden className="text-[12px] text-faint">{i + 1}</span>
              <span><Shown option={o} className="text-[19px]" /></span>
            </button>
          ))}
        </div>
      ) : draft !== null ? (
        <div className="writing-surface mt-1.5 rounded border border-line-strong bg-canvas px-3 py-1.5" onKeyDown={(e) => e.key === "Escape" && setDraft(null)}>
          {!isText ? (
            <MathField label="Edit before adding" className="text-[21px]" value={draft} onChange={setDraft} onEnter={(latex) => void words.accept(id, latex)} onEscape={() => setDraft(null)} onReady={(handle) => handle.focus("end")} />
          ) : (
            <AutoTextarea autoFocus aria-label="Edit before adding" value={draft} onChange={(e) => setDraft(e.target.value)} className="leading-6" />
          )}
        </div>
      ) : (
        <div className="overflow-x-auto py-1.5">
          <Shown option={option!} className="text-[21px]" isLarge />
          {name && <span className="ml-6 text-muted">({name})</span>}
        </div>
      )}

      {option?.note && draft === null && <p className="text-[13px] text-muted"><InlineText text={option.note} /></p>}
      {others.length > 0 && draft === null && reason !== "remove" && (
        <p className="mt-0.5 flex flex-wrap items-center gap-1 text-[13px] text-faint">
          Or
          {others.map(({ o, i }) => (
            <button key={i} type="button" onClick={() => words.choose(id, i)} className="rounded px-1.5 py-0.5 text-muted hover:bg-panel-strong hover:text-ink">
              <Shown option={o} className="text-[14px]" />
            </button>
          ))}
        </p>
      )}

      <div className="mt-1 -ml-2 flex items-center gap-1">
        {chosen !== null && (
          <button type="button" onClick={accept} className={`${ACTION} font-medium ${reason === "remove" ? "text-danger" : "text-accent"}`}>
            <Check size={14} aria-hidden /> {reason === "remove" ? "Remove" : "Accept"}
          </button>
        )}
        {editable !== null && draft === null && (
          <button type="button" onClick={() => setDraft(editable)} className={QUIET}>
            <Pencil size={13} aria-hidden /> Edit
          </button>
        )}
        <button type="button" onClick={() => (draft === null ? words.reject(id) : setDraft(null))} className={QUIET}>
          <X size={14} aria-hidden /> {draft !== null ? "Cancel" : reason === "remove" ? "Keep" : "Reject"}
        </button>
      </div>
    </section>
  );
}

function Shown({ option, className, isLarge = false }: { option: Option; className: string; isLarge?: boolean }) {
  if (option.step.kind === "text") return <RichTextView doc={markdownToRichText(option.step.markdown)} />;
  return (
    <>
      {isLarge && option.step.kind === "equation" && option.step.before && <RichTextView doc={markdownToRichText(option.step.before)} />}
      {option.latex && <MathStatic latex={option.latex} display={isLarge} className={className} />}
      {option.label && <span className={option.latex ? "ml-2 text-[12px] text-muted" : ""}><InlineText text={option.label} /></span>}
    </>
  );
}
