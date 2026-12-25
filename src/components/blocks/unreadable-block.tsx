"use client";

import type { UnreadableBlock as Unreadable } from "@/lib/notebook/model";

export function UnreadableBlock({ block }: { block: Unreadable }) {
  return (
    <div className="my-1 rounded-md border border-line bg-panel px-4 py-3">
      <p className="font-medium">This block can’t be shown</p>
      <p className="text-muted">{block.content.reason} Its data has been kept.</p>
      <details className="mt-2">
        <summary className="cursor-pointer text-muted">Stored data</summary>
        <pre className="mt-2 max-h-60 overflow-auto text-xs">{JSON.stringify(block.content.record, null, 2)}</pre>
      </details>
    </div>
  );
}
