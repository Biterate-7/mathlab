import { z } from "zod";

/** The part of the plane a graph shows. */
export const DEFAULT_VIEWPORT = { xMin: -10, xMax: 10, yMin: -6, yMax: 6 };
export const viewportSchema = z
  .object({
    xMin: z.number().finite(),
    xMax: z.number().finite(),
    yMin: z.number().finite(),
    yMax: z.number().finite(),
  })
  .refine((v) => v.xMin < v.xMax && v.yMin < v.yMax, "Minimum must be below maximum");
export type Viewport = z.infer<typeof viewportSchema>;
