import type { Modifier } from "@dnd-kit/core";

/** Lines are only ever dragged up and down. */
export const restrictToVerticalAxis: Modifier = ({ transform }) => ({ ...transform, x: 0 });
