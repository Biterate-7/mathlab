"use client";

import { X } from "lucide-react";
import { useEffect } from "react";
import { dismissToast, useUi } from "@/lib/store/ui";

const VISIBLE_MS = 8000;

export function Toast() {
  const toast = useUi((s) => s.toast);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(dismissToast, VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <div role="status" data-over-stage className="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex justify-center">
      {toast && (
        <div className="pointer-events-auto flex items-center gap-3 rounded-md bg-ink py-2 pr-2 pl-4 text-canvas shadow-pop">
          {toast.message}
          {toast.action && (
            <button
              type="button"
              className="rounded px-2 py-1 font-semibold underline underline-offset-2 hover:bg-canvas/10 focus-visible:outline-canvas"
              onClick={() => {
                toast.action?.run();
                dismissToast();
              }}
            >
              {toast.action.label}
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss"
            className="rounded p-1 hover:bg-canvas/10 focus-visible:outline-canvas"
            onClick={dismissToast}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
