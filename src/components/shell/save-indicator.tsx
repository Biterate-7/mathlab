"use client";

import { Check, CircleAlert, LoaderCircle } from "lucide-react";
import { describeStorageError } from "@/lib/persistence/repository";
import { useWorkspace, workspace } from "@/lib/store";

export function SaveIndicator() {
  const save = useWorkspace((s) => s.save);
  if (save.status === "error") {
    return (
      <div role="alert" className="flex items-center gap-2 text-danger" title={describeStorageError(save.error)}>
        <CircleAlert size={14} aria-hidden />
        <span>Unable to save</span>
        <button
          type="button"
          className="rounded px-1.5 py-0.5 font-medium underline underline-offset-2 hover:bg-danger-soft"
          onClick={() => void workspace.autosaver.flush()}
        >
          Try again
        </button>
      </div>
    );
  }
  const saving = save.status === "saving";
  return (
    <div className="flex items-center gap-1.5 text-muted" data-testid="save-state">
      {saving ? <LoaderCircle size={14} aria-hidden /> : <Check size={14} aria-hidden />}
      <span>{saving ? "Saving…" : "Saved"}</span>
    </div>
  );
}
