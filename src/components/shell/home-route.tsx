"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import type { WorkspaceState } from "@/lib/store/workspace";
import { useWorkspace, workspace } from "@/lib/store";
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

/** Reopens the last notebook, or welcomes someone who has none. */
export function HomeRoute() {
  const router = useRouter();
  const target = useWorkspace((s) => {
    const last = s.settings.lastNotebookId;
    const notebookId = last && s.notebooks[last] ? last : s.notebookOrder[0];
    return notebookId ? openingPage(s, notebookId) : null;
  });
  useEffect(() => {
    if (target) router.replace(target);
  }, [router, target]);

  if (target) return null;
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
