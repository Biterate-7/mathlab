"use client";

import { FileDown, History, PanelLeft } from "lucide-react";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useUi } from "@/lib/store/ui";
import { useWorkspace, workspace } from "@/lib/store";
import { IconButton } from "@/components/ui/button";
import { ExportDialog } from "@/components/document/export-dialog";
import { HistoryDialog } from "@/components/versions/history-dialog";
import { ToolStrip } from "./tool-strip";
import { SaveIndicator } from "./save-indicator";

export function TopBar() {
  const collapsed = useWorkspace((s) => s.settings.sidebarCollapsed);
  const { notebookId, pageId } = useParams<{ notebookId?: string; pageId?: string }>();
  const open = useWorkspace((s) => notebookId !== undefined && s.notebooks[notebookId] !== undefined);
  const [dialog, setDialog] = useState<"history" | "export" | null>(null);
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-3">
      <IconButton label="Open notebooks" className="md:hidden" onClick={() => useUi.setState({ drawerOpen: true })}>
        <PanelLeft size={16} />
      </IconButton>
      {collapsed && (
        <IconButton
          label="Show sidebar"
          className="max-md:hidden"
          onClick={() => workspace.updateSettings({ sidebarCollapsed: false })}
        >
          <PanelLeft size={16} />
        </IconButton>
      )}
      <ToolStrip />
      <div className="ml-auto flex shrink-0 items-center gap-1 pl-2">
        <SaveIndicator />
        {open && (
          <>
            <IconButton label="Version history" onClick={() => setDialog("history")}>
              <History size={16} />
            </IconButton>
            <IconButton label="Export as PDF" onClick={() => setDialog("export")}>
              <FileDown size={16} />
            </IconButton>
          </>
        )}
      </div>
      {open && dialog === "history" && <HistoryDialog notebookId={notebookId!} onClose={() => setDialog(null)} />}
      {open && dialog === "export" && <ExportDialog notebookId={notebookId!} pageId={pageId} onClose={() => setDialog(null)} />}
    </header>
  );
}
