"use client";

import { create, useStore } from "zustand";
import type { Look } from "@/lib/grapher/project/colors";
import { GraphLibrary, type LibraryState } from "@/lib/grapher/project/library";
import { getLocalStorage } from "@/lib/persistence/journal";
import { repository } from "./index";

const CHANNEL = "mathlab:graphs";
let channel: BroadcastChannel | null = null;

/** The graphs that stand on their own, apart from those inside notebooks. */
export const graphs = new GraphLibrary({ repository, storage: getLocalStorage(), announce: (id) => channel?.postMessage(id) });

export function useGraphs<T>(selector: (state: LibraryState) => T): T {
  return useStore(graphs.state, selector);
}

/** The colours chosen for the open graph, which the whole window takes on while it is open. */
export const useShellTheme = create<{ theme: Look }>(() => ({ theme: "app" }));

export function startGraphs(): () => void {
  void graphs.load();
  const protect = () => graphs.protect();
  const onHide = () => {
    if (document.visibilityState === "hidden") protect();
  };
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("pagehide", protect);
  if (typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = ({ data }) => {
      graphs.refresh(String(data)).catch((error: unknown) => console.error("Could not sync a graph with another tab", error));
    };
  }
  return () => {
    document.removeEventListener("visibilitychange", onHide);
    window.removeEventListener("pagehide", protect);
    channel?.close();
    channel = null;
  };
}
