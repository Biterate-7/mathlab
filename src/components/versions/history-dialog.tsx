"use client";

import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useCommands } from "@/lib/commands";
import { isLive } from "@/lib/commands/center";
import { describeStorageError } from "@/lib/persistence/repository";
import { history, workspace } from "@/lib/store";
import { showToast } from "@/lib/store/ui";
import { diffContents, isUnchanged, summarise } from "@/lib/versions/diff";
import type { Commit, Contents } from "@/lib/versions/model";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { ErrorBoundary } from "@/components/ui/error-boundary";
import { Choice } from "@/components/visualisation/controls";
import { ChangesView, ContentsView } from "./changes-view";

/** The notebook as it is, in lists where the rest are commits. */
const NOW = "now";
const when = (time: number) => new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
type Loaded = Record<string, Contents | { error: string }>;

export function HistoryDialog({ notebookId, onClose }: { notebookId: string; onClose(): void }) {
  const [list, setList] = useState<{ commits: Commit[]; damaged: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [chosen, setChosen] = useState(NOW);
  const [loaded, setLoaded] = useState<Loaded>({});
  const [confirming, setConfirming] = useState<Commit | null>(null);
  const [busy, setBusy] = useState(false);
  const commandRunning = useCommands((s) => s.entries.some(isLive));
  const router = useRouter();
  const { pageId } = useParams<{ pageId?: string }>();

  const refresh = useCallback(async () => {
    try {
      const [next, now] = await Promise.all([history.list(notebookId), history.current(notebookId)]);
      setList(next);
      setLoaded((l) => ({ ...l, [NOW]: now }));
    } catch (error) {
      console.error("Could not read the version history", error);
      setProblem(describeStorageError(error));
    }
  }, [notebookId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set once the database answers.
    void refresh();
  }, [refresh]);

  const need = useCallback((id: string) => {
    history.contentsOf(id).then(
      (contents) => setLoaded((l) => ({ ...l, [id]: contents })),
      (error: unknown) => setLoaded((l) => ({ ...l, [id]: { error: describeStorageError(error) } })),
    );
  }, []);

  const commit = async (name: string, description: string) => {
    setProblem(null);
    setBusy(true);
    try {
      const made = await history.commit(notebookId, name, description);
      await refresh();
      setChosen(made.id);
      return true;
    } catch (error) {
      console.error("Could not commit", error);
      setProblem(describeStorageError(error));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const restore = async (target: Commit) => {
    setProblem(null);
    setBusy(true);
    try {
      await history.restore(target.id);
      showToast(`Restored “${target.name}”. What it replaced is in the version history.`);
      if (pageId && !workspace.state.pages[pageId]) router.replace(`/n/${notebookId}`);
      onClose();
    } catch (error) {
      console.error("Could not restore a version", error);
      setProblem(describeStorageError(error));
      setBusy(false);
    }
  };

  const latest = list?.commits[0];
  const selected = list?.commits.find((c) => c.id === chosen);
  return (
    <>
      <Dialog wide title="Version history" onClose={onClose}>
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <div className="flex min-h-0 flex-col border-line bg-panel max-md:max-h-[45%] max-md:border-b md:w-72 md:shrink-0 md:border-r">
            <CommitForm busy={busy || !list} onCommit={commit} />
            {problem && <p role="alert" className="border-b border-line px-4 py-2.5 text-danger">{problem}</p>}
            <ul aria-label="Versions" className="min-h-0 flex-1 overflow-y-auto p-2">
              <Row title="Now" current={chosen === NOW} onClick={() => setChosen(NOW)}>
                {latest ? <Unsaved now={loaded[NOW]} latest={loaded[latest.id]} id={latest.id} need={need} /> : list ? "Nothing committed yet" : "Loading…"}
              </Row>
              {list?.commits.map((c) => (
                <Row key={c.id} title={c.name} current={chosen === c.id} subdued={c.kind !== "manual"} onClick={() => setChosen(c.id)}>
                  {when(c.createdAt)}
                  {c.changes && summarise(c.changes) && <span className="block">{summarise(c.changes)}</span>}
                </Row>
              ))}
            </ul>
            {list !== null && list.damaged > 0 && (
              <p className="border-t border-line px-4 py-2 text-danger">
                {list.damaged === 1 ? "One entry is" : `${list.damaged} entries are`} damaged and can’t be listed.
              </p>
            )}
          </div>
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-6 py-5" key={chosen}>
            {list && (
              <ErrorBoundary fallback={() => <p className="text-danger">This version couldn’t be shown. Your notebook hasn’t been changed.</p>}>
                <Version commit={selected ?? null} commits={list.commits} loaded={loaded} need={need}>
                  {selected && (
                    <Button className="shrink-0" disabled={busy || commandRunning} title={commandRunning ? "Wait for the command to finish" : undefined} onClick={() => setConfirming(selected)}>
                      Restore
                    </Button>
                  )}
                </Version>
              </ErrorBoundary>
            )}
          </div>
        </div>
      </Dialog>
      {confirming && (
        <ConfirmDialog
          title={`Restore “${confirming.name}”?`}
          message="The whole notebook goes back to how it was then. What it holds now is committed first, so you can return to it."
          confirmLabel="Restore"
          variant="primary"
          onConfirm={() => void restore(confirming)}
          onClose={() => setConfirming(null)}
        />
      )}
    </>
  );
}

function CommitForm({ busy, onCommit }: { busy: boolean; onCommit(name: string, description: string): Promise<boolean> }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    if (await onCommit(name, description)) {
      setName("");
      setDescription("");
    }
  };
  const field = "w-full rounded border border-line-strong bg-canvas px-2.5 py-1.5 placeholder:text-faint";
  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-2 border-b border-line p-4">
      <input aria-label="Commit name" placeholder="Name this version" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={field} />
      {name.trim() && (
        <textarea aria-label="Commit description" placeholder="Description (optional)" maxLength={2000} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={`${field} block resize-none`} />
      )}
      <Button type="submit" variant="primary" className="w-full" disabled={busy || !name.trim()}>
        Commit
      </Button>
    </form>
  );
}

function Row({ title, current, subdued = false, onClick, children }: { title: string; current: boolean; subdued?: boolean; onClick(): void; children: React.ReactNode }) {
  return (
    <li>
      <button type="button" aria-current={current} onClick={onClick} className={`w-full rounded px-2.5 py-1.5 text-left ${current ? "bg-panel-strong" : "hover:bg-panel-strong"}`}>
        <span className={`block truncate ${subdued ? "text-muted" : "font-medium"}`}>{title}</span>
        <span className="block text-[13px] text-muted">{children}</span>
      </button>
    </li>
  );
}

/** Asks for a version's contents once. */
function useNeeded(id: string | null, loaded: Loaded, need: (id: string) => void): Loaded[string] | undefined {
  const missing = id !== null && id !== NOW && !loaded[id];
  useEffect(() => {
    if (missing) need(id);
  }, [missing, id, need]);
  return id === null ? undefined : loaded[id];
}

function Unsaved({ now, latest, id, need }: { now?: Loaded[string]; latest?: Loaded[string]; id: string; need(id: string): void }) {
  useNeeded(id, latest ? { [id]: latest } : {}, need);
  if (!now || !latest || "error" in now || "error" in latest) return null;
  const diff = diffContents(latest, now);
  return isUnchanged(diff) ? "Nothing new since the last commit" : `${summarise(diff.counts) ?? "Details changed"} since the last commit`;
}

function Version({ commit, commits, loaded, need, children }: { commit: Commit | null; commits: Commit[]; loaded: Loaded; need(id: string): void; children?: React.ReactNode }) {
  const others = commits.filter((c) => c.id !== commit?.id);
  const usual = commit ? (others.find((c) => c.id === commit.parentId)?.id ?? null) : (commits[0]?.id ?? null);
  const [view, setView] = useState<"changes" | "contents">(usual === null ? "contents" : "changes");
  const [picked, setPicked] = useState<string | null>(null);
  const baseId = picked ?? usual;
  const contents = useNeeded(commit?.id ?? NOW, loaded, need);
  const base = useNeeded(view === "changes" ? baseId : null, loaded, need);
  // Changes always read forwards in time, whichever of the two was opened. Commits are listed newest first.
  const age = (id: string) => (id === NOW ? -1 : commits.findIndex((c) => c.id === id));
  const nameOf = (id: string) => (id === NOW ? "Now" : `“${commits.find((c) => c.id === id)?.name ?? ""}”`);
  const backwards = baseId !== null && age(baseId) < age(commit?.id ?? NOW);
  const parentName = commits.find((c) => c.id === commit?.restoredFrom)?.name;

  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold break-words">{commit?.name ?? "Now"}</h3>
          <p className="text-muted">
            {commit ? when(commit.createdAt) : "The notebook as it is"}
            {commit?.kind === "safety" && " · Saved by MathLab before a restore"}
            {commit?.kind === "restored" && parentName && ` · A copy of “${parentName}”`}
          </p>
          {commit?.description && <p className="mt-2 whitespace-pre-line">{commit.description}</p>}
        </div>
        {children}
      </div>
      <div className="mt-4 mb-5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Choice<"changes" | "contents"> label="Show" value={view} options={[{ value: "changes" as const, label: "Changes" }, { value: "contents" as const, label: "Contents" }]} onChange={setView} />
        {view === "changes" && (others.length > 0 || commit) && (
          <label className="flex min-w-0 items-center gap-2 text-muted">
            compared with
            <select value={baseId ?? ""} onChange={(e) => setPicked(e.target.value)} className="h-8 max-w-56 min-w-0 rounded border border-line-strong bg-canvas px-2 text-ink">
              {baseId === null && <option value="">Choose a version</option>}
              {commit && <option value={NOW}>Now</option>}
              {others.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {!contents ? <p role="status" className="text-muted">Opening…</p> : "error" in contents ? <p role="alert" className="text-danger">{contents.error}</p> : view === "contents" ? (
        <ContentsView contents={contents} />
      ) : baseId === null ? (
        <p className="py-6 text-muted">{commit ? "This is the first commit, so there is nothing before it." : "Name this version and commit it to start a history. You can then compare with it or go back to it."}</p>
      ) : !base ? <p role="status" className="text-muted">Opening…</p> : "error" in base ? <p role="alert" className="text-danger">{base.error}</p> : (
        <>
          {backwards && <p className="mb-4 text-muted">What changed from {nameOf(commit?.id ?? NOW)} to {nameOf(baseId)}, which came later.</p>}
          <ChangesView key={baseId} diff={backwards ? diffContents(contents, base) : diffContents(base, contents)} />
        </>
      )}
    </>
  );
}
