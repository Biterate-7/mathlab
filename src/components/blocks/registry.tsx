"use client";

import { ChartSpline, DraftingCompass, Equal, Shapes, Heading, Pilcrow, Radical, StickyNote, Table, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { Block, BlockType } from "@/lib/notebook/model";
import { CalculationBlock } from "./calculation-block";
import { EquationBlock } from "./equation-block";
import { HeadingBlock } from "./heading-block";
import { TableBlock } from "./table-block";
import { NoteBlock, TextBlock } from "./text-block";
import type { BlockView } from "./types";
import { UnreadableBlock } from "./unreadable-block";

/**
 * A view whose code is only fetched once a block needs it. `dynamic` would do,
 * but React keeps what that fetched out of sight until its placeholder has been
 * up for 0.3 s, which is longer than everything else in opening a graph.
 */
function fetched<T extends BlockType>(fetchView: () => Promise<BlockView<T>>, height: string): BlockView<T> {
  let known: BlockView<T> | null = null;
  return function Fetched(props) {
    const [View, setView] = useState<BlockView<T> | null>(() => known);
    const [failure, setFailure] = useState<{ error: unknown } | null>(null);
    useEffect(() => {
      if (View) return;
      let isGone = false;
      fetchView().then(
        (found) => {
          known = found;
          if (!isGone) setView(() => found);
        },
        (error: unknown) => {
          if (!isGone) setFailure({ error });
        },
      );
      return () => {
        isGone = true;
      };
    }, [View]);
    // The block's own error message takes over, and offers to try again.
    if (failure) throw failure.error;
    return View ? <View {...props} /> : <div className={`my-1 rounded-md border border-line bg-panel ${height}`} aria-busy="true" />;
  };
}

const GraphBlock = fetched<"graph">(() => import("./graph-block").then((m) => m.GraphBlock), "h-[380px]");
const VisualisationBlock = fetched<"visualisation">(() => import("./visualisation-block").then((m) => m.VisualisationBlock), "h-[460px]");
const DiagramBlock = fetched<"diagram">(() => import("./diagram-block").then((m) => m.DiagramBlock), "h-[604px]");

/** How each block type appears. Data and behaviour live in `block-definitions`. */
export const blockViews: { [T in BlockType]: { icon: LucideIcon; View: BlockView<T> } } = {
  text: { icon: Pilcrow, View: TextBlock },
  heading: { icon: Heading, View: HeadingBlock },
  equation: { icon: Radical, View: EquationBlock },
  calculation: { icon: Equal, View: CalculationBlock },
  graph: { icon: ChartSpline, View: GraphBlock },
  note: { icon: StickyNote, View: NoteBlock },
  table: { icon: Table, View: TableBlock },
  visualisation: { icon: Shapes, View: VisualisationBlock },
  diagram: { icon: DraftingCompass, View: DiagramBlock },
};

export function BlockContentView({ block }: { block: Block }) {
  if (block.type === "unreadable") return <UnreadableBlock block={block} />;
  const { View } = blockViews[block.type] as { View: BlockView<typeof block.type> };
  return <View block={block as never} />;
}
