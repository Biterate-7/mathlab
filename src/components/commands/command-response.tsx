"use client";

import { Check, LoaderCircle, Plus, TriangleAlert, Undo2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { commands, useCommands } from "@/lib/commands";
import { isLive, type CommandEntry } from "@/lib/commands/center";
import type { Confirmation, OperationRecord } from "@/lib/commands/executor";
import { blockDefinitions } from "@/lib/notebook/block-definitions";
import { markdownToRichText } from "@/lib/notebook/markdown";
import { useWorkspace } from "@/lib/store";
import { showToast } from "@/lib/store/ui";
import { MathStatic } from "@/components/math/math-static";
import { InlineText, RichTextView } from "@/components/text/rich-text-view";
import { Button, IconButton } from "@/components/ui/button";

function reveal(blockId: string): void {
  // Some browsers return a promise here, which an effect would take for its clean-up function.
  void document.querySelector(`[data-block-id="${CSS.escape(blockId)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
}

/** What came of the latest command. It never holds the only copy of a result: those are on the page. */
export function CommandResponse({ notebookId, pageId, onRetry }: { notebookId: string; pageId: string; onRetry(): void }) {
  const all = useCommands((s) => s.entries);
  const dismissed = useCommands((s) => s.dismissed);
  const [showsEarlier, setShowsEarlier] = useState(false);
  const entries = all.filter((e) => e.notebookId === notebookId);
  const entry = entries.at(-1);
  const newest = entry?.pageId === pageId ? entry.createdBlockIds.at(-1) : undefined;
  const shown = useRef(newest);

  // Brings what was just added into view. A graph takes a moment to reach its full height.
  useEffect(() => {
    if (!newest || shown.current === newest) return;
    shown.current = newest;
    const timer = setTimeout(() => reveal(newest), 80);
    return () => clearTimeout(timer);
  }, [newest]);

  if (!entry || (dismissed && !isLive(entry))) return null;
  const earlier = entries.slice(0, -1);
  return (
    <section aria-label="Command result" className="mb-2 rounded-lg border border-line bg-canvas">
      {showsEarlier && (
        <ol aria-label="Earlier commands" className="max-h-44 overflow-y-auto border-b border-line px-4 py-2 text-[13px]">
          {earlier.map((e) => (
            <li key={e.id} className="py-1">
              <span className="font-medium">{e.instruction}</span>{" "}
              <span className="text-muted"><InlineText text={e.message} /></span>
            </li>
          ))}
        </ol>
      )}
      <div className="flex items-start gap-3 py-2.5 pr-2 pl-4">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] text-muted" title={entry.instruction}>{entry.instruction}</p>
          <Outcome key={entry.id} entry={entry} pageId={pageId} onRetry={onRetry} />
        </div>
        {earlier.length > 0 && (
          <button type="button" aria-expanded={showsEarlier} onClick={() => setShowsEarlier(!showsEarlier)} className="shrink-0 rounded px-1.5 py-1 text-[12px] text-faint hover:bg-panel-strong hover:text-ink">
            {showsEarlier ? "Hide earlier" : "Earlier"}
          </button>
        )}
        {!isLive(entry) && (
          <IconButton label="Close" onClick={() => commands.dismiss()}><X size={14} /></IconButton>
        )}
      </div>
    </section>
  );
}

function Outcome({ entry, pageId, onRetry }: { entry: CommandEntry; pageId: string; onRetry(): void }) {
  switch (entry.status) {
    case "running":
      return (
        <p role="status" className="mt-0.5 flex items-center gap-2">
          <LoaderCircle size={14} className="animate-spin text-accent" aria-hidden /> {entry.progress}…
        </p>
      );
    case "asking":
      return <Asking entry={entry} />;
    case "confirming":
      return <Confirming confirmation={entry.confirmation!} />;
    case "failed":
      return (
        <div role="alert" className="mt-0.5">
          <p className="flex items-start gap-2 text-danger">
            <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden />
            <span className="command-text"><InlineText text={entry.message} /></span>
          </p>
          <Actions entry={entry} pageId={pageId}>
            <button type="button" onClick={onRetry} className={ACTION}>Edit and try again</button>
          </Actions>
        </div>
      );
    default:
      return (
        <div className="mt-0.5">
          <p role="status" className="command-text"><InlineText text={entry.message} /></p>
          {entry.explanation && <Explanation entry={entry} markdown={entry.explanation} />}
          <Actions entry={entry} pageId={pageId} />
        </div>
      );
  }
}

function Asking({ entry }: { entry: CommandEntry }) {
  const { text, options } = entry.question!;
  return (
    <div className="mt-0.5" role="group" aria-label="Question">
      <p role="status" className="command-text font-medium"><InlineText text={text} /></p>
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map((option, i) => (
          <button
            key={i}
            type="button"
            onClick={() => commands.answer(option.blockId ? `${option.label} (${option.blockId})` : option.label)}
            onMouseEnter={() => option.blockId && reveal(option.blockId)}
            className="rounded-md border border-line-strong bg-canvas px-3 py-1.5 text-left hover:bg-accent-soft"
          >
            <InlineText text={option.label} />
          </button>
        ))}
        <button type="button" onClick={() => commands.stop()} className="px-2 py-1.5 text-muted hover:text-ink">Cancel</button>
      </div>
    </div>
  );
}

function Confirming({ confirmation: { action, before, after, blockId } }: { confirmation: Confirmation }) {
  useEffect(() => reveal(blockId), [blockId]);
  return (
    <div className="mt-0.5" role="alertdialog" aria-label={action === "delete" ? "Delete this block?" : "Change this block?"}>
      <p className="font-medium">{action === "delete" ? "Delete this block?" : "Change this block?"}</p>
      <div className="mt-1.5 max-h-40 space-y-1 overflow-y-auto rounded border border-line bg-panel px-3 py-2 command-text">
        <p>{after !== null && <span className="text-faint">Now: </span>}<InlineText text={before || "(empty)"} /></p>
        {after !== null && <p><span className="text-faint">New: </span><InlineText text={after} /></p>}
      </div>
      <div className="mt-2 flex gap-2">
        <Button variant={action === "delete" ? "danger" : "primary"} className="h-8" onClick={() => commands.confirm(true)}>{action === "delete" ? "Delete" : "Change it"}</Button>
        <Button className="h-8" onClick={() => commands.confirm(false)}>Keep it</Button>
      </div>
    </div>
  );
}

function Explanation({ entry, markdown }: { entry: CommandEntry; markdown: string }) {
  const doc = useMemo(() => markdownToRichText(markdown), [markdown]);
  const isAdded = useWorkspace((s) => entry.explanationBlockId !== null && s.blocks[entry.explanationBlockId] !== undefined);
  const add = async () => {
    try {
      await commands.addExplanation(entry.id);
    } catch (error) {
      console.error("Could not add the explanation", error);
      showToast("The explanation couldn’t be added to the page");
    }
  };
  return (
    <div className="mt-2">
      <div tabIndex={0} role="region" aria-label="Explanation" className="max-h-64 overflow-y-auto rounded border border-line px-4 py-3">
        <RichTextView doc={doc} className="text-[16px]!" />
      </div>
      <p className="mt-1 text-[12px] text-faint">Written by Claude, using results from the maths engine.</p>
      {isAdded ? (
        <p className="mt-1 flex items-center gap-1.5 text-[13px] text-muted"><Check size={14} aria-hidden /> Added to the page</p>
      ) : (
        <Button className="mt-1.5 h-8" onClick={() => void add()}><Plus size={14} aria-hidden /> Add to page</Button>
      )}
    </div>
  );
}

const ACTION = "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[13px] text-accent hover:bg-accent-soft";

function Actions({ entry, pageId, children }: { entry: CommandEntry; pageId: string; children?: React.ReactNode }) {
  const router = useRouter();
  const [showsDetails, setShowsDetails] = useState(false);
  const blocks = useWorkspace((s) => s.blocks);
  const created = entry.createdBlockIds.flatMap((id) => (blocks[id] ? [blocks[id]] : []));
  const go = (blockId: string) => {
    if (entry.pageId !== pageId) router.push(`/n/${entry.notebookId}/${entry.pageId}`);
    else reveal(blockId);
  };
  return (
    <>
      <div className="mt-1.5 -ml-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
        {children}
        {created.map((block) => (
          <button key={block.id} type="button" onClick={() => go(block.id)} className={ACTION}>
            Show {block.type === "unreadable" ? "block" : blockDefinitions[block.type].label.toLowerCase()}
          </button>
        ))}
        {entry.canUndo && <button type="button" onClick={() => commands.undo(entry.id)} className={ACTION}><Undo2 size={13} aria-hidden /> Undo</button>}
        <button type="button" aria-expanded={showsDetails} onClick={() => setShowsDetails(!showsDetails)} className="rounded px-1.5 py-0.5 text-[13px] text-faint hover:bg-panel-strong hover:text-ink">
          {showsDetails ? "Hide details" : "Details"}
        </button>
      </div>
      {showsDetails && <Details entry={entry} />}
    </>
  );
}

const count = (n: number, thing: string) => `${n.toLocaleString("en-GB")} ${thing}${n === 1 ? "" : "s"}`;

/** What was done, how each answer was checked, and what left the computer. */
function Details({ entry }: { entry: CommandEntry }) {
  const { record, sent, usage, model } = entry;
  const input = usage.input + usage.cacheRead + usage.cacheWrite;
  return (
    <div className="mt-2 max-h-56 space-y-2 overflow-y-auto border-t border-line pt-2 text-[13px]" data-testid="command-details">
      {record.length > 0 && <ol className="space-y-1.5">{record.map((item, i) => <Operation key={i} item={item} />)}</ol>}
      {sent && (
        <p className="text-muted">
          Sent to Claude: your instruction, {count(sent.blocks, "block")} from this page{sent.shortened > 0 && ` (${sent.shortened} shortened)`}, the titles of this notebook’s pages
          {sent.pastCommands > 0 && `, and a summary of ${count(sent.pastCommands, "earlier command")}`}.
        </p>
      )}
      {model && <p className="text-muted">{model}: {count(input, "token")} read ({count(usage.cacheRead, "token")} from cache), {count(usage.output, "token")} written.</p>}
    </div>
  );
}

function Operation({ item }: { item: OperationRecord }) {
  return (
    <li>
      <span className="font-medium">{item.tool.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())}</span>{" "}
      {item.latex && <span className="break-words"><MathStatic latex={item.latex} /></span>}
      {item.check && (
        <span className="block text-muted">{item.check.status === "verified" ? "Verified. " : "Not independently checked. "}{item.check.how}</span>
      )}
      {item.issue && <span className="block text-danger"><InlineText text={item.issue} /></span>}
    </li>
  );
}
