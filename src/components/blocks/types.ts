import type { ComponentType } from "react";
import type { BlockOf, BlockType } from "@/lib/notebook/model";

export interface BlockViewProps<T extends BlockType> {
  block: BlockOf<T>;
}
export type BlockView<T extends BlockType> = ComponentType<BlockViewProps<T>>;
