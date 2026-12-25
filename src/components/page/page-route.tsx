"use client";

import { useEffect } from "react";
import { useWorkspace, workspace } from "@/lib/store";
import { setTool, useUi } from "@/lib/store/ui";
import { UNTITLED_NOTEBOOK, UNTITLED_PAGE } from "@/lib/notebook/model";
import { Button } from "@/components/ui/button";
import { Message, MissingMessage } from "@/components/shell/home-route";
import { PageView } from "./page-view";

export function PageRoute({ notebookId, pageId }: { notebookId: string; pageId: string }) {
  const exists = useWorkspace((s) => s.pages[pageId]?.notebookId === notebookId);
  const notebookExists = useWorkspace((s) => s.notebooks[notebookId] !== undefined);
  const status = useWorkspace((s) => s.pageStatus[pageId]);
  const title = useWorkspace(
    (s) => `${s.pages[pageId]?.title || UNTITLED_PAGE} · ${s.notebooks[notebookId]?.title || UNTITLED_NOTEBOOK}`,
  );

  useEffect(() => {
    if (!exists) return;
    void workspace.loadPage(pageId);
    workspace.rememberLocation(notebookId, pageId);
    return () => {
      setTool(null);
      useUi.setState({ activeBlockId: null, insertMenu: null });
    };
  }, [exists, notebookId, pageId]);

  useEffect(() => {
    document.title = exists ? title : "MathLab";
  }, [exists, title]);

  if (!exists) return <MissingMessage what={notebookExists ? "page" : "notebook"} />;
  if (status === "error") {
    return (
      <Message title="This page couldn’t be opened">
        <p>The browser had trouble reading it from local storage. Nothing has been changed.</p>
        <Button variant="primary" className="mt-5" onClick={() => void workspace.loadPage(pageId)}>
          Try again
        </Button>
      </Message>
    );
  }
  return <PageView notebookId={notebookId} pageId={pageId} ready={status === "ready"} />;
}
