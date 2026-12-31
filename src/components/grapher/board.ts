"use client";

import { createContext, use } from "react";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";
import { construct, nameFor, placePoint, suits, toolNamed, type ToolId } from "@/lib/grapher/project/construct";
import type { CurveHit } from "@/lib/grapher/runtime/hits";
import type { Session } from "@/lib/grapher/runtime/session";
import type { Pt, Shape } from "@/lib/grapher/engine/values";
import { showToast } from "@/lib/store/ui";

export interface Pin {
  x: number;
  y: number;
  /** What it is, such as a maximum. */
  what: string;
  of: string | null;
}
/** What the person is in the middle of doing. None of it is part of the graph. */
export interface BoardState {
  tool: ToolId | null;
  /** Names of what has been pressed so far for the tool in hand. */
  picked: string[];
  trace: CurveHit | null;
  pins: Pin[];
  panel: "analysis" | "settings" | null;
  hasList: boolean;
  hasKeypad: boolean;
  /** Read out by screen readers. */
  said: string;
}
export type Board = StoreApi<BoardState>;
export const createBoard = (): Board => createStore<BoardState>(() => ({ tool: null, picked: [], trace: null, pins: [], panel: null, hasList: true, hasKeypad: false, said: "" }));

export const BoardContext = createContext<Board | null>(null);
export function useBoardApi(): Board {
  const board = use(BoardContext);
  if (!board) throw new Error("There is no graph open here.");
  return board;
}
export function useBoard<T>(selector: (state: BoardState) => T): T {
  return useStore(useBoardApi(), selector);
}

export const takeTool = (board: Board, tool: ToolId | null): void => board.setState({ tool, picked: [], trace: null });

/** Where the points pressed so far stand now. */
export function pickedPlaces(session: Session, picked: readonly string[]): { x: number; y: number }[] {
  return picked.flatMap((name) => {
    const value = session.engine.valueOf(name);
    return value?.kind === "point" && !value.list ? [{ x: (value.value as Pt)[0]!, y: (value.value as Pt)[1]! }] : [];
  });
}
/** One press for the tool in hand. `on` is the line that was pressed, if any, and x and y the place. */
export function pick(session: Session, board: Board, on: { point: string | null; thing: string | null }, x: number, y: number): void {
  const { tool, picked } = board.getState();
  if (!tool) return;
  const { steps, isOpenEnded } = toolNamed(tool);
  const step = steps[isOpenEnded ? 0 : picked.length];
  if (!step) return;
  let name: string | null = null;
  if (step.wants === "point") {
    const known = on.point !== null && suits(session, on.point, "point") ? nameFor(session, on.point) : null;
    name = known ?? placePoint(session, x, y);
    if (tool === "point") return board.setState({ picked: [], said: `Point ${name} placed` });
    const isClosing = isOpenEnded && name === picked[0];
    if (picked.includes(name) && !isClosing) return;
    if (isClosing) {
      if (picked.length >= 3) finish(session, board, tool, picked);
      return;
    }
  } else {
    const chosen = [on.point, on.thing].find((id) => id !== null && suits(session, id, step.wants));
    if (!chosen) {
      showToast({ line: "That isn’t a line, segment, ray or vector.", round: "That isn’t a circle.", closed: "That isn’t a polygon or a circle.", thing: "There is nothing drawn there that this can use.", point: "" }[step.wants]);
      return;
    }
    name = nameFor(session, chosen);
  }
  if (!name) return;
  const next = [...picked, name];
  if (!isOpenEnded && next.length === steps.length) return finish(session, board, tool, next);
  board.setState({ picked: next, said: isOpenEnded ? `${next.length} corners` : (steps[next.length]?.says ?? "") });
}
function finish(session: Session, board: Board, tool: ToolId, names: readonly string[]): void {
  const made = construct(session, tool, names);
  board.setState({ picked: [], said: `${toolNamed(tool).label} added` });
  if (!made) return;
  session.store.select(made);
  const problem = session.statement(made)?.problem;
  if (problem) showToast(problem.message);
}
export const shapeOf = (session: Session, id: string): Shape | null => {
  const statement = session.statement(id);
  return statement?.type?.kind === "shape" && !statement.type.list ? (statement.value as Shape) : null;
};
