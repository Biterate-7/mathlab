"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { pageOfGraph } from "@/lib/persistence/graphs";
import type { WorkspaceState } from "@/lib/store/workspace";
import { useWorkspace, workspace } from "@/lib/store";
import { showToast } from "@/lib/store/ui";
import { Button } from "@/components/ui/button";

export const pagePath = (notebookId: string, pageId: string) => `/n/${notebookId}/${pageId}`;

/** The page a notebook should open on: the one last viewed, or its first. */
export function openingPage(state: WorkspaceState, notebookId: string): string | null {
  const notebook = state.notebooks[notebookId];
  if (!notebook) return null;
  const last = state.settings.lastPageByNotebook[notebookId];
  const pageId = last && notebook.pageIds.includes(last) ? last : notebook.pageIds[0];
  return pageId ? pagePath(notebookId, pageId) : null;
}

/** The notebook to open first: the one last used, or the first there is. */
function openingNotebook({ settings: { lastNotebookId: last }, notebooks, notebookOrder }: WorkspaceState): string | null {
  return (last && notebooks[last] ? last : notebookOrder[0]) ?? null;
}

/** The page a graph from a link is on now, or null if there is none. A shared graph gets a page of its own. */
async function pageForLink({ hash, search }: { hash: string; search: string }): Promise<string | null> {
  const moved = new URLSearchParams(search).get("graph");
  if (moved) {
    const page = workspace.state.pages[pageOfGraph(moved)];
    if (!page) showToast("That graph isn’t here. It may have been deleted, or it may be stored in a different browser.");
    return page ? pagePath(page.notebookId, page.id) : null;
  }
  if (!hash) return null;
  const { isPacked, unpacked } = await import("@/lib/grapher/project/share");
  if (!isPacked(hash)) return null;
  const read = await unpacked(hash);
  if (!read) {
    showToast("There is no graph in that link. It may have been cut short.");
    return null;
  }
  const title = read.graph.title || "Shared graph";
  const known = openingNotebook(workspace.state);
  const made = known ? { notebookId: known, pageId: workspace.createPage(known, title) } : workspace.createNotebook();
  if (!known) workspace.updatePage(made.pageId!, { title });
  if (!made.pageId) return null;
  workspace.insertBlock(made.pageId, { type: "graph", content: read.graph });
  if (read.skipped > 0) showToast(`${read.skipped === 1 ? "One line" : `${read.skipped} lines`} of the graph couldn’t be read and ${read.skipped === 1 ? "was" : "were"} left out.`);
  return pagePath(made.notebookId, made.pageId);
}

/** What came with the address and is still being opened. */
let opening: Promise<string | null> | null = null;
/** Opens what came with the address. That is taken out of it first, so that a link never adds its graph twice. */
function openLink(): Promise<string | null> {
  const [hash, search] = [location.hash.slice(1), location.search];
  if (!hash && !search) return opening ?? Promise.resolve(null);
  window.history.replaceState(window.history.state, "", location.pathname);
  const now = pageForLink({ hash, search })
    .catch((error: unknown) => {
      console.error("A link to a graph could not be opened", error);
      return null;
    })
    .finally(() => {
      if (opening === now) opening = null;
    });
  return (opening = now);
}

/** Reopens the last notebook, or welcomes someone who has none. */
export function HomeRoute() {
  const router = useRouter();
  const [isReading, setIsReading] = useState(true);
  const target = useWorkspace((s) => {
    const notebookId = openingNotebook(s);
    return notebookId ? openingPage(s, notebookId) : null;
  });
  useEffect(() => {
    let isHere = true;
    const open = () =>
      void openLink().then((page) => {
        if (!isHere) return;
        if (page) router.replace(page);
        else setIsReading(false);
      });
    open();
    // A link pasted into the address bar while this is showing doesn't load the page again.
    window.addEventListener("hashchange", open);
    return () => {
      isHere = false;
      window.removeEventListener("hashchange", open);
    };
  }, [router]);
  useEffect(() => {
    if (target && !isReading) router.replace(target);
  }, [router, target, isReading]);

  if (target || isReading) return null;
  return (
    <Message title="Start a notebook">
      <p>Write, calculate and graph in one place. Everything is saved in this browser as you work.</p>
      <Button
        variant="primary"
        className="mt-5"
        onClick={() => {
          const { notebookId, pageId } = workspace.createNotebook();
          router.push(pagePath(notebookId, pageId));
        }}
      >
        New notebook
      </Button>
    </Message>
  );
}

export function NotebookRoute({ notebookId }: { notebookId: string }) {
  const router = useRouter();
  const target = useWorkspace((s) => openingPage(s, notebookId));
  useEffect(() => {
    if (target) router.replace(target);
  }, [router, target]);
  return target ? null : <MissingMessage what="notebook" />;
}

export function MissingMessage({ what }: { what: "notebook" | "page" }) {
  const router = useRouter();
  return (
    <Message title={`This ${what} isn’t here`}>
      <p>It may have been deleted, or it may be stored in a different browser.</p>
      <Button className="mt-5" onClick={() => router.push("/")}>
        Open your notebooks
      </Button>
    </Message>
  );
}

export function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-3xl px-6 py-24 md:px-16">
      <h1 className="font-serif text-3xl font-semibold">{title}</h1>
      <div className="mt-3 max-w-md text-[15px] leading-relaxed text-muted">{children}</div>
    </div>
  );
}
