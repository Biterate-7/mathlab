"use client";

import { useEffect } from "react";
import { followTheme } from "@/lib/theme/store";

/** Keeps every page in the chosen theme. The first one is set by THEME_SCRIPT. */
export function ThemeFollower() {
  useEffect(followTheme, []);
  return null;
}
