import type { Figure } from "@/lib/notebook/figures";
import { workspace } from "@/lib/store";
import { player, settle, trackOf } from "./playback";

/** Playing the figures on the page. Only pausing or stepping writes to the notebook. */
export const figureIn = (blockId: string): Figure | null => {
  const block = workspace.state.blocks[blockId];
  return block?.type === "visualisation" ? block.content.figure : null;
};

export const prefersCalm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The figure each animation started from. */
const startedFrom = new Map<string, Figure>();

/** Starts a figure from where it is. Returns false if it has nothing to play. */
export function playFigure(blockId: string): boolean {
  const figure = figureIn(blockId);
  const track = figure && trackOf(figure);
  if (!track) return false;
  startedFrom.set(blockId, figure);
  player.play(blockId, track, { calm: prefersCalm(), onEnd: () => startedFrom.delete(blockId) });
  return true;
}
/** Stops a figure and keeps the moment it stopped at. */
export function pauseFigure(blockId: string): boolean {
  const value = player.stop(blockId);
  const figure = figureIn(blockId);
  if (value === null || !figure) return false;
  workspace.updateBlock(blockId, "visualisation", { figure: settle(figure, value) });
  return true;
}
/** A change to a figure while it plays wins over the animation. */
export function stopIfChanged(blockId: string, figure: Figure): void {
  if (startedFrom.get(blockId) === figure) return;
  startedFrom.delete(blockId);
  player.stop(blockId);
}
