import { z } from "zod";

/** The colours things are drawn in. How each looks is in `lib/graph/colors.ts`. */
export const graphColorSchema = z.enum(["blue", "red", "green", "violet", "ochre", "graphite"]);
export type GraphColor = z.infer<typeof graphColorSchema>;
