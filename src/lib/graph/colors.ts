import type { GraphColor } from "@/lib/notebook/model";

/** Curve colours, each at least 4.5:1 against the white plot. */
export const graphColors: Record<GraphColor, { hex: string; name: string }> = {
  blue: { hex: "#1d5fa8", name: "Blue" },
  red: { hex: "#c23b32", name: "Red" },
  green: { hex: "#2a7a4b", name: "Green" },
  violet: { hex: "#7048b6", name: "Violet" },
  ochre: { hex: "#9a5b00", name: "Ochre" },
  graphite: { hex: "#3d444d", name: "Graphite" },
};
