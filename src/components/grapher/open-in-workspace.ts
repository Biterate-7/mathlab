"use client";

import { useRouter } from "next/navigation";
import type { Diagram } from "@/lib/diagram/model";
import type { BlockContent } from "@/lib/notebook/model";
import { graphs } from "@/lib/store/graphs";
import { showToast } from "@/lib/store/ui";
import { graphPath } from "./paths";

/** Carries a graph or a drawing in a page to the graphing workspace, as a copy: the page keeps its own. */
export function useOpenInWorkspace(): { openGraph(content: BlockContent<"graph">): Promise<void>; openDiagram(diagram: Diagram): Promise<void> } {
  const router = useRouter();
  // The engine these need is only fetched once it is asked for.
  return {
    openGraph: async (content) => {
      const { graphFromNotebook } = await import("@/lib/grapher/project/notebook");
      router.push(graphPath(graphs.create(graphFromNotebook(content))));
    },
    openDiagram: async (diagram) => {
      const { graphFromDiagram } = await import("@/lib/grapher/project/diagrams");
      const { graph, left } = graphFromDiagram(diagram);
      router.push(graphPath(graphs.create(graph)));
      if (left > 0) showToast(`${left === 1 ? "One thing" : `${left} things`} in the drawing ${left === 1 ? "has" : "have"} no place in a graph and ${left === 1 ? "was" : "were"} left out.`);
    },
  };
}
