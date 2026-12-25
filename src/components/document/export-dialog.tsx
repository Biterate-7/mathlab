"use client";

import { Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createId } from "@/lib/id";
import { mathClient } from "@/lib/math/client";
import type { LaidOutDocument } from "@/lib/document/ops";
import type { ExportMode, ExportSettings } from "@/lib/document/options";
import { describeStorageError } from "@/lib/persistence/repository";
import { history, useWorkspace, workspace } from "@/lib/store";
import { showToast } from "@/lib/store/ui";
import { VersionError } from "@/lib/versions/model";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Choice } from "@/components/visualisation/controls";
import { PagePreview } from "./page-preview";

const MODES: { value: ExportMode; label: string; does: string }[] = [
  { value: "full", label: "Full notebook", does: "Everything, with descriptions, settings and how each result was checked." },
  { value: "clean", label: "Clean notes", does: "Only the mathematics and your writing, set closely together." },
  { value: "study", label: "Study edition", does: "Results with their explanations, a wide margin to write in, and a review section at the end." },
];

type Preview =
  | { status: "working"; done: number; total: number }
  | { status: "ready"; document: LaidOutDocument }
  | { status: "failed"; message: string };

const explain = (error: unknown): string => {
  if (error instanceof VersionError) return describeStorageError(error);
  if (error instanceof Error && error.name === "NothingToExport") return error.message;
  return "The PDF couldn’t be prepared. Your notebook hasn’t been changed.";
};

export function ExportDialog({ notebookId, pageId, onClose }: { notebookId: string; pageId: string | undefined; onClose(): void }) {
  const { mode, paper, scope } = useWorkspace((s) => s.settings.pdf);
  const [preview, setPreview] = useState<Preview>({ status: "working", done: 0, total: 0 });
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const writing = useRef<AbortController | null>(null);
  const onlyPage = scope === "page" && pageId ? pageId : null;
  const choose = (patch: Partial<ExportSettings>) => workspace.updateSettings({ pdf: { ...workspace.state.settings.pdf, ...patch } });

  useEffect(() => {
    const abort = new AbortController();
    const { signal } = abort;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new choice starts a new preview.
    setPreview({ status: "working", done: 0, total: 0 });
    setProblem(null);
    (async () => {
      const [contents, { layOut }] = await Promise.all([history.current(notebookId), import("@/lib/document")]);
      signal.throwIfAborted();
      return layOut(contents, { mode, paper, pageId: onlyPage, now: Date.now() }, {
        signal,
        calculate: (operation, input) => mathClient.request(createId("job"), operation, input),
        onProgress: (done, total) => !signal.aborted && setPreview({ status: "working", done, total }),
      });
    })().then(
      (document) => !signal.aborted && setPreview({ status: "ready", document }),
      (error: unknown) => {
        if (signal.aborted) return;
        const message = explain(error);
        if (message.startsWith("The PDF")) console.error("Could not prepare the PDF", error);
        setPreview({ status: "failed", message });
      },
    );
    return () => abort.abort();
  }, [notebookId, onlyPage, mode, paper, attempt]);
  // Closing the window stops a PDF that is being written.
  useEffect(() => () => writing.current?.abort(), []);

  const download = async (document: LaidOutDocument) => {
    const abort = new AbortController();
    writing.current = abort;
    setProblem(null);
    setSaving(0);
    try {
      const { toPdf } = await import("@/lib/document");
      const bytes = await toPdf(document, abort.signal, (done, total) => setSaving(done / total));
      const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: "application/pdf" }));
      const link = Object.assign(window.document.createElement("a"), { href: url, download: `${fileName(document.title)}.pdf` });
      link.click();
      // The browser may still be reading it.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      showToast(`Exported “${document.title}”.`);
    } catch (error) {
      if (abort.signal.aborted) return;
      console.error("Could not write the PDF", error);
      setProblem("The PDF couldn’t be written. Your notebook hasn’t been changed. Try again.");
    } finally {
      if (writing.current === abort) {
        writing.current = null;
        setSaving(null);
      }
    }
  };

  const ready = preview.status === "ready" ? preview.document : null;
  return (
    <Dialog wide title="Export as PDF" onClose={onClose}>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div className="flex min-h-0 flex-col gap-5 overflow-y-auto border-line bg-panel p-5 max-md:max-h-[50%] max-md:border-b md:w-72 md:shrink-0 md:border-r">
          <fieldset className="space-y-1">
            <legend className="mb-1.5 font-medium">Edition</legend>
            {MODES.map(({ value, label, does }) => (
              <label key={value} className={`flex cursor-pointer gap-2.5 rounded-md border p-2.5 ${mode === value ? "border-accent bg-canvas" : "border-transparent hover:bg-panel-strong"}`}>
                <input type="radio" name="edition" value={value} checked={mode === value} onChange={() => choose({ mode: value })} className="mt-1 accent-accent" />
                <span>
                  <span className="block font-medium">{label}</span>
                  <span className="block text-[13px] text-muted max-md:hidden">{does}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              Contents
              <Choice<ExportSettings["scope"]> label="Contents" value={onlyPage ? "page" : "notebook"} options={[{ value: "notebook", label: "Notebook" }, { value: "page", label: "This page" }]} onChange={(v) => choose({ scope: v })} />
            </div>
            <div className="flex items-center justify-between gap-3">
              Paper
              <Choice<ExportSettings["paper"]> label="Paper" value={paper} options={[{ value: "a4", label: "A4" }, { value: "letter", label: "Letter" }]} onChange={(v) => choose({ paper: v })} />
            </div>
          </div>
          <div className="mt-auto space-y-2.5">
            {ready && ready.warnings.length > 0 && (
              <ul aria-label="Before you export" className="space-y-1.5 text-[13px] text-danger">
                {ready.warnings.map((w) => <li key={w}>{w}</li>)}
              </ul>
            )}
            {problem && <p role="alert" className="text-danger">{problem}</p>}
            {saving !== null && <Progress label="Writing the PDF" value={saving} />}
            {saving === null ? (
              <Button variant="primary" className="w-full" disabled={!ready} onClick={() => ready && void download(ready)}>
                <Download size={15} aria-hidden /> Download PDF
              </Button>
            ) : (
              <Button className="w-full" onClick={() => writing.current?.abort()}>Cancel</Button>
            )}
          </div>
        </div>
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-panel-strong px-6 py-5" aria-busy={preview.status === "working"}>
          {preview.status === "working" && (
            <div className="mx-auto mt-24 w-64">
              <Progress label="Setting the pages" value={preview.total > 0 ? preview.done / preview.total : 0} />
            </div>
          )}
          {preview.status === "failed" && (
            <div role="alert" className="mx-auto mt-24 w-72 text-center">
              <p>{preview.message}</p>
              <Button className="mt-4" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
            </div>
          )}
          {ready && (
            <>
              <p role="status" className="mb-3 text-center text-muted">{ready.pages.length === 1 ? "1 page" : `${ready.pages.length} pages`}</p>
              <ol aria-label="Preview" className="space-y-5">
                {ready.pages.map((_, i) => <PagePreview key={i} document={ready} index={i} />)}
              </ol>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}

function Progress({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <p className="mb-1.5 text-muted">{label}…</p>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} className="h-1 overflow-hidden rounded bg-line">
        <div className="h-full bg-accent transition-[width]" style={{ width: `${Math.max(3, value * 100)}%` }} />
      </div>
    </div>
  );
}

/** A title without what file systems refuse. */
const fileName = (title: string) => title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "").slice(0, 100) || "Notebook";
