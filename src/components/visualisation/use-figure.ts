"use client";

import { useCallback, useEffect, useMemo } from "react";
import type { Figure, FigureKind, FigureOf } from "@/lib/notebook/figures";
import type { BlockOf } from "@/lib/notebook/model";
import { workspace } from "@/lib/store";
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
