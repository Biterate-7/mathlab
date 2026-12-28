"use client";

import { create } from "zustand";

/**
 * Where a graph is shown: in its page, over the whole window with a slim bar
 * above it, or over the whole screen with nothing around it. It is the same
 * graph throughout, so its view, its expressions and its open tools carry on.
 */
export type StageMode = "page" | "window" | "screen";

interface Stage {
  /** The one graph that is enlarged. */
  id: string | null;
  /** Fills the window, or will again once it leaves the full screen. */
  isWide: boolean;
  isFull: boolean;
}
const IN_PAGE: Stage = { id: null, isWide: false, isFull: false };

export const useStage = create<Stage>(() => IN_PAGE);

export const modeOf = (stage: Stage, id: string): StageMode => (stage.id !== id ? "page" : stage.isFull ? "screen" : stage.isWide ? "window" : "page");

/** On the full screen this changes only what comes after it. */
export function fillWindow(id: string): void {
  const now = useStage.getState();
  useStage.setState({ id, isWide: true, isFull: now.id === id && now.isFull });
}

/** The graph goes back to its page, now or when it leaves the full screen. */
export function leaveWindow(): void {
  useStage.setState((now) => (now.isFull ? { isWide: false } : IN_PAGE));
}

/** Another graph takes the place of an enlarged one, and gets the same room. */
export function passTo(from: string, to: string): void {
  if (useStage.getState().id === from) useStage.setState({ id: to });
}

/** Only ever called because the person asked for it. */
export function enterFullScreen(id: string): void {
  const now = useStage.getState();
  useStage.setState({ id, isWide: now.id === id && now.isWide, isFull: true });
  void takeScreen();
}

export function leaveFullScreen(): void {
  if (!useStage.getState().isFull) return;
  useStage.setState((now) => (now.isWide ? { isFull: false } : IN_PAGE));
  giveScreenBack();
}

async function takeScreen(): Promise<void> {
  try {
    // The whole document, so that menus and messages still show over the graph.
    await document.documentElement.requestFullscreen({ navigationUI: "hide" });
  } catch {
    // Not every browser allows it. The graph still fills the window with nothing around it.
    return;
  }
  // Left again while the browser was still getting there.
  if (!useStage.getState().isFull) giveScreenBack();
}

function giveScreenBack(): void {
  // Rejected if the browser has just left by itself, which is what was wanted.
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

/** Escape and the browser's own ways out. Returns how to stop listening. */
export function watchForLeaving(): () => void {
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    // Escape means only this here, whatever has focus.
    event.stopPropagation();
    leaveFullScreen();
  };
  const onChange = () => {
    if (!document.fullscreenElement) leaveFullScreen();
  };
  window.addEventListener("keydown", onKey, true);
  document.addEventListener("fullscreenchange", onChange);
  return () => {
    window.removeEventListener("keydown", onKey, true);
    document.removeEventListener("fullscreenchange", onChange);
  };
}
