import { passEditing, useEditing } from "@/lib/editing";
import { passTo } from "@/lib/graph/stage";
import { mathClient } from "@/lib/math/client";
import { createVisualisation } from "@/lib/notebook/figure-definitions";
import type { Figure } from "@/lib/notebook/figures";
import { steps, workspace } from "@/lib/store";

/** Works out what a figure needs before it can be drawn, so that it appears at once in the place of the graph it was drawn on. */
async function prepare(figure: Figure): Promise<void> {
  if (figure.kind === "form") await mathClient.request("new-figure", "paths", { latex: figure.paths });
  if (figure.kind === "revolution") {
    const { expression, from, to, axis } = figure;
    await mathClient.request("new-figure", "revolution", { expression, from, to, axis, parameters: [] });
  }
}

/** Pressed again while the first one is still being made, a button makes nothing more. */
let isMaking = false;

/** Puts a new figure below the graph it was drawn on, and hands it over ready to be changed. Undoing it goes back to that graph. */
export async function addFigure(fromId: string, figure: Figure, label: string, onReady: () => void): Promise<void> {
  if (isMaking) return;
  isMaking = true;
  try {
    await prepare(figure);
  } finally {
    isMaking = false;
  }
  const from = workspace.state.blocks[fromId];
  const page = from && workspace.state.pages[from.pageId];
  if (!page) return;
  const id = workspace.insertBlock(page.id, { type: "visualisation", content: createVisualisation(figure) }, page.blockIds.indexOf(fromId) + 1);
  if (id === null) return;
  onReady();
  const before = useEditing.getState().activity;
  const show = (isThere: boolean) => {
    passTo(isThere ? fromId : id, isThere ? id : fromId);
    passEditing(isThere ? id : fromId, isThere ? "manipulate" : before);
  };
  show(true);
  steps.added(id, label, show);
}
