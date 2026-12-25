"use client";

import { ChartSpline, Equal, Shapes, Heading, Pilcrow, Radical, StickyNote, Table, type LucideIcon } from "lucide-react";
import dynamic from "next/dynamic";
import type { Block, BlockType } from "@/lib/notebook/model";
import { CalculationBlock } from "./calculation-block";
import { EquationBlock } from "./equation-block";
import { HeadingBlock } from "./heading-block";
import { TableBlock } from "./table-block";
import { NoteBlock, TextBlock } from "./text-block";
import type { BlockView } from "./types";
import { UnreadableBlock } from "./unreadable-block";

const GraphBlock = dynamic(() => import("./graph-block").then((m) => m.GraphBlock), {
  ssr: false,
  loading: () => <div className="my-1 h-[380px] rounded-md border border-line bg-panel" aria-busy="true" />,
});

const VisualisationBlock = dynamic(() => import("./visualisation-block").then((m) => m.VisualisationBlock), {
  ssr: false,
  loading: () => <div className="my-1 h-[460px] rounded-md border border-line bg-panel" aria-busy="true" />,
});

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
};

export function BlockContentView({ block }: { block: Block }) {
  if (block.type === "unreadable") return <UnreadableBlock block={block} />;
  const { View } = blockViews[block.type] as { View: BlockView<typeof block.type> };
  return <View block={block as never} />;
}
