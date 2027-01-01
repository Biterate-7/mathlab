"use client";

import { create } from "zustand";
import { getLocalStorage } from "@/lib/persistence/journal";
import { DARK_DEVICE, THEME_KEY, choiceIn, themeFor, type Theme, type ThemeChoice } from "./theme";

interface ThemeState {
  choice: ThemeChoice;
  /** What that comes to on this device, now. */
  theme: Theme;
}

const isDeviceDark = () => typeof matchMedia === "function" && matchMedia(DARK_DEVICE).matches;
const stateFor = (choice: ThemeChoice): ThemeState => ({ choice, theme: themeFor(choice, isDeviceDark()) });

function storedChoice(): ThemeChoice {
  try {
    return choiceIn(getLocalStorage()?.getItem(THEME_KEY) ?? null);
  } catch {
    return "system";
  }
}

export const useTheme = create<ThemeState>(() => stateFor(storedChoice()));

/** The page changes first, so whoever is told can already read the new colours from it. */
function show(choice: ThemeChoice): void {
  const next = stateFor(choice);
  document.documentElement.setAttribute("theme", next.theme);
  useTheme.setState(next);
}

export function chooseTheme(choice: ThemeChoice): void {
  try {
    getLocalStorage()?.setItem(THEME_KEY, choice);
  } catch {
    // Storage full or blocked. It still holds until the page is closed.
  }
  show(choice);
}

/** Follows the device, and a choice made in another tab. */
export function followTheme(): () => void {
  const device = matchMedia(DARK_DEVICE);
  const onDevice = () => show(useTheme.getState().choice);
  // The key is null when everything was cleared.
  const onStorage = ({ key }: StorageEvent) => void ((key === THEME_KEY || key === null) && show(storedChoice()));
  // A page brought back by the Back button was asleep, and may have missed either.
  const onReturn = ({ persisted }: PageTransitionEvent) => void (persisted && show(storedChoice()));
  show(useTheme.getState().choice);
  device.addEventListener("change", onDevice);
  window.addEventListener("storage", onStorage);
  window.addEventListener("pageshow", onReturn);
  return () => {
    device.removeEventListener("change", onDevice);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("pageshow", onReturn);
  };
}
