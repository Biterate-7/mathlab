"use client";

import { useStore } from "zustand";
import { createId } from "@/lib/id";
import { adoptGraphs, createJournal, getLocalStorage, replayJournals } from "@/lib/persistence/journal";
import { IndexedDbRepository } from "@/lib/persistence/repository";
import { History } from "@/lib/versions/history";
import { saveOpenGraphs } from "./open-graphs";
import { showToast } from "./ui";
import { UndoStack } from "./undo";
import { Workspace, type WorkspaceState } from "./workspace";

const SYNC_CHANNEL = "mathlab:sync";

const storage = getLocalStorage();
const repository = new IndexedDbRepository();
let channel: BroadcastChannel | null = null;

export const workspace = new Workspace({
  repository,
  journal: storage ? createJournal(storage, createId("tab")) : undefined,
  onSaved: () => channel?.postMessage("saved"),
});

export const history = new History({ repository, workspace, announce: () => channel?.postMessage("saved") });

/** What was done on graphs themselves, to be taken back. `history` keeps versions of whole pages. */
export const steps = new UndoStack(workspace, showToast);

export function useWorkspace<T>(selector: (state: WorkspaceState) => T): T {
  return useStore(workspace.store, selector);
}

/** Opens the database and wires up unload protection and cross-tab updates. */
export function startWorkspace(): () => void {
  const { autosaver } = workspace;

  void (async () => {
    try {
      if (storage) await replayJournals(storage, (batch) => repository.replay(batch));
    } catch (error) {
      console.error("Could not recover unsaved changes from the last session", error);
    }
    try {
      const moved = await adoptGraphs(storage, (unsaved) => repository.adoptGraphs(unsaved));
      if (moved > 0) {
        channel?.postMessage("saved");
        showToast(moved === 1 ? "Graphs are part of notebooks now. Yours is in the notebook called Graphs." : `Graphs are part of notebooks now. Your ${moved} graphs are in the notebook called Graphs.`);
      }
    } catch (error) {
      // They stay where they are, and are moved the next time the app opens.
      console.error("Could not move graphs into a notebook", error);
    }
    await workspace.load();
    // Ask the browser not to evict notebooks when the disk runs low.
    await navigator.storage?.persist?.().catch(() => false);
  })();

  const onPageHide = () => {
    saveOpenGraphs();
    autosaver.protect();
  };
  const onHide = () => {
    if (document.visibilityState === "hidden") onPageHide();
  };
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("pagehide", onPageHide);

  if (typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel(SYNC_CHANNEL);
    channel.onmessage = () => {
      workspace.refresh().catch((error: unknown) => console.error("Could not sync with another tab", error));
    };
  }

  return () => {
    document.removeEventListener("visibilitychange", onHide);
    window.removeEventListener("pagehide", onPageHide);
    channel?.close();
    channel = null;
  };
}
