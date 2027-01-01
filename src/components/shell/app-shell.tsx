"use client";

import { useEffect, type ReactNode } from "react";
import { mathClient } from "@/lib/math/client";
import { describeStorageError } from "@/lib/persistence/repository";
import { startWorkspace, useWorkspace, workspace } from "@/lib/store";
import { loadMathLive } from "@/components/math/mathlive";
import { Button } from "@/components/ui/button";
import { Toast } from "@/components/ui/toast";
import { FloatingControls } from "./floating-controls";
import { Sidebar } from "./sidebar";
import { TopBar } from "./top-bar";

export function AppShell({ children }: { children: ReactNode }) {
  const status = useWorkspace((s) => s.status);
  const loadError = useWorkspace((s) => s.loadError);
  const skipped = useWorkspace((s) => s.skippedRecords);

  useEffect(() => startWorkspace(), []);
  useEffect(() => {
    // Fetched ahead of need, so the first equation can be typed into at once.
    loadMathLive().catch((error: unknown) => console.error("MathLive failed to load", error));
    const timer = setTimeout(() => mathClient.warm(), 200);
    return () => clearTimeout(timer);
  }, []);
  useWarnBeforeLosingWork();

  if (status === "error") {
    return (
      <main className="mx-auto max-w-md px-6 py-32">
        <h1 className="font-serif text-2xl font-semibold">Your notebooks couldn’t be opened</h1>
        <p className="mt-2 text-muted">{describeStorageError(loadError)} Nothing has been changed or deleted.</p>
        <Button className="mt-5" variant="primary" onClick={() => void workspace.load()}>
          Try again
        </Button>
      </main>
    );
  }
  if (status !== "ready") return <ShellSkeleton />;

  return (
    <div className="flex h-dvh overflow-hidden">
      <a
        href="#canvas"
        className="fixed top-2 left-2 z-50 -translate-y-16 rounded bg-accent-fill px-3 py-2 text-white focus:translate-y-0"
      >
        Skip to notebook
      </a>
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        {skipped > 0 && (
          <p role="alert" className="border-b border-line bg-danger-soft px-4 py-2 text-danger">
            {skipped === 1 ? "One stored item is" : `${skipped} stored items are`} damaged and couldn’t be opened. The
            data has been left in place.
          </p>
        )}
        <main id="canvas" tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
          {children}
        </main>
      </div>
      <FloatingControls />
      <Toast />
    </div>
  );
}

/** Matches the real layout, so nothing jumps when notebooks appear. */
function ShellSkeleton() {
  return (
    <div className="flex h-dvh" aria-busy="true">
      <div className="hidden w-60 border-r border-line bg-panel md:block" />
      <p className="sr-only" role="status">
        Opening your notebooks
      </p>
    </div>
  );
}

function useWarnBeforeLosingWork() {
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (workspace.state.save.status === "error" && workspace.autosaver.hasUnsaved) event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);
}
