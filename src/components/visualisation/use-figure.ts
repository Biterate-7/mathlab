"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import type { Figure, FigureKind, FigureOf } from "@/lib/notebook/figures";
import type { BlockOf } from "@/lib/notebook/model";
import { steps, workspace } from "@/lib/store";
import { Placing } from "@/lib/space/placing";
import { Change } from "@/lib/visualisation/change";
import { figureIn, pauseFigure, playFigure, stopIfChanged } from "@/lib/visualisation/play";
import { atMoment, player, usePlayback } from "@/lib/visualisation/playback";

export interface FigureViewProps<K extends FigureKind> {
  block: BlockOf<"visualisation">;
  figure: FigureOf<K>;
  /** The figure as it is at this moment, which while playing is ahead of what is saved. */
  live: FigureOf<K>;
  playing: boolean;
  update(patch: Partial<FigureOf<K>>): void;
  play(): void;
  pause(): void;
}

export function useFigure(block: BlockOf<"visualisation">): Omit<FigureViewProps<FigureKind>, "block"> {
  const { id } = block;
  const { figure } = block.content;
  const moment = usePlayback((s) => s[id]);
  const live = useMemo(() => (moment === undefined ? figure : atMoment(figure, moment)), [figure, moment]);
  // Any change made while playing, by hand, by a command or in another tab, wins over the animation.
  useEffect(() => stopIfChanged(id, figure), [id, figure]);
  useEffect(() => () => void player.stop(id), [id]);
  const update = useCallback(
    (patch: object) => {
      player.stop(id);
      const current = figureIn(id);
      if (current) workspace.updateBlock(id, "visualisation", { figure: { ...current, ...patch } as Figure });
    },
    [id],
  );
  return { figure, live, playing: moment !== undefined, update, play: () => void playFigure(id), pause: () => void pauseFigure(id) };
}

/**
 * Changes a figure by taking hold of it. `patchOf` says what is to be saved of a
 * change. `isPending` is true while the engine still works on what was saved last.
 */
export function useChange<T, K extends FigureKind>(blockId: string, patchOf: (change: T) => Partial<FigureOf<K>>, isPending: boolean): { change: Change<T>; now: T | null; isHeld: boolean } {
  const [change] = useState(
    () =>
      new Change<T>(
        (label, made) =>
          steps.change(blockId, label, () => {
            const current = figureIn(blockId);
            if (current) workspace.updateBlock(blockId, "visualisation", { figure: { ...current, ...patchOf(made) } as Figure });
          }),
        () => void pauseFigure(blockId),
      ),
  );
  const state = useStore(change.store);
  useEffect(() => {
    if (!isPending) change.settle();
  }, [change, state, isPending]);
  return { change, ...state };
}

/** Moves and turns a figure as a whole. `drawn` is what is on screen, which is new once what a hand did has been taken in. */
export function usePlacing(blockId: string, drawn: unknown): Placing {
  const [placing] = useState(() => new Placing(() => void pauseFigure(blockId)));
  useEffect(() => placing.settled(), [placing, drawn]);
  return placing;
}
