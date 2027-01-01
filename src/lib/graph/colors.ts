import type { GraphColor } from "@/lib/notebook/model";
import { PALETTE } from "@/lib/visualisation/scene";

/** Curve colours, each at least 4.5:1 against white paper. `onScreen` gives the ones for the dark plot. */
export const graphColors: Record<GraphColor, { hex: string; name: string }> = {
  blue: { hex: PALETTE.blue, name: "Blue" },
  red: { hex: PALETTE.red, name: "Red" },
  green: { hex: PALETTE.green, name: "Green" },
  violet: { hex: PALETTE.violet, name: "Violet" },
  ochre: { hex: PALETTE.ochre, name: "Ochre" },
  graphite: { hex: PALETTE.graphite, name: "Graphite" },
};
