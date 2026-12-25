import { z } from "zod";

/** Choices for a PDF. Remembered with the other settings. */
export const exportSettingsSchema = z.object({
  mode: z.enum(["full", "clean", "study"]).catch("full"),
  paper: z.enum(["a4", "letter"]).catch("a4"),
  scope: z.enum(["notebook", "page"]).catch("notebook"),
});
export type ExportSettings = z.infer<typeof exportSettingsSchema>;
export type ExportMode = ExportSettings["mode"];
