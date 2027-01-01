"use client";

import { GraphEditor } from "@/components/grapher/graph-editor";
import { useOpenGraph } from "@/components/grapher/use-open-graph";
import type { BlockViewProps } from "./types";

/** Hosts the graphing engine. The block holds the graph, and the engine works on it for as long as it is on the page. */
export function GraphBlock({ block }: BlockViewProps<"graph">) {
  const session = useOpenGraph(block.id);
  if (!session) return <div className="my-1 rounded-md border border-line bg-panel" style={{ height: block.content.height + 48 }} aria-busy="true" />;
  return <GraphEditor blockId={block.id} session={session} />;
}
