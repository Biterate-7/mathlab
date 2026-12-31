/** The colours of curves. Each is a different shade on dark and on light, chosen so that neighbours can be told apart by everyone. */
export const CURVE_COLORS = ["blue", "orange", "green", "violet", "ochre", "rose", "graphite"] as const;
export type CurveColor = (typeof CURVE_COLORS)[number];
export type Theme = "dark" | "light" | "contrast";

export const COLOR_NAMES: Record<CurveColor, string> = { blue: "Blue", orange: "Orange", green: "Green", violet: "Violet", ochre: "Ochre", rose: "Rose", graphite: "Grey" };

const SHADES: Record<Theme, Record<CurveColor, string>> = {
  dark: { blue: "#5b9cf0", orange: "#e2703a", green: "#35a37a", violet: "#a582ee", ochre: "#b98a1e", rose: "#dd6a94", graphite: "#c3c8cf" },
  light: { blue: "#1d5fa8", orange: "#c2502a", green: "#1f7f5c", violet: "#7048b6", ochre: "#9a6a00", rose: "#b8406c", graphite: "#3d444d" },
  contrast: { blue: "#7db8ff", orange: "#ff9a5c", green: "#4fe0a8", violet: "#cbb0ff", ochre: "#ffd24a", rose: "#ff9cc2", graphite: "#ffffff" },
};
export const shadeOf = (color: CurveColor, theme: Theme): string => SHADES[theme][color];

/** What the graph itself is drawn with, apart from the curves. */
export interface Ground {
  paper: string;
  /** Grid lines, from the faintest to the axes. */
  minor: string;
  major: string;
  axis: string;
  text: string;
  /** Behind text, so that it can be read over a line. */
  halo: string;
  strong: string;
}
export const GROUNDS: Record<Theme, Ground> = {
  dark: { paper: "#121315", minor: "#1c1e21", major: "#2a2d32", axis: "#7b828c", text: "#9da4ae", halo: "#121315", strong: "#f1f2f4" },
  light: { paper: "#ffffff", minor: "#eff1f3", major: "#dadee3", axis: "#555d67", text: "#59626d", halo: "#ffffff", strong: "#16191d" },
  contrast: { paper: "#000000", minor: "#2c2c2c", major: "#565656", axis: "#ffffff", text: "#ffffff", halo: "#000000", strong: "#ffffff" },
};
