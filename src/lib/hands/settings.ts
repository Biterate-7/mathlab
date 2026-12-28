import { z } from "zod";

/** Choices about hand tracking. Kept in this browser. Nothing seen by the camera is ever among them. */
const between = (low: number, high: number, usual: number) => z.number().min(low).max(high).catch(usual);

export const RANGES = {
  sensitivity: { min: 0.5, max: 2, step: 0.05 },
  pan: { min: 0.3, max: 3, step: 0.1 },
  zoom: { min: 0.3, max: 3, step: 0.1 },
  rotate: { min: 0.3, max: 3, step: 0.1 },
  care: { min: 0, max: 1, step: 0.05 },
  smoothing: { min: 0, max: 1, step: 0.05 },
  area: { min: 0.35, max: 0.95, step: 0.05 },
  pinch: { min: 0.2, max: 0.5, step: 0.01 },
} as const;

const settingsSchema = z.object({
  /** How far the cursor, and everything that follows it, moves with the hand. */
  sensitivity: between(RANGES.sensitivity.min, RANGES.sensitivity.max, 1),
  pan: between(RANGES.pan.min, RANGES.pan.max, 1),
  zoom: between(RANGES.zoom.min, RANGES.zoom.max, 1),
  rotate: between(RANGES.rotate.min, RANGES.rotate.max, 1),
  /** How sure MathLab must be before it acts: 0 is quick to act, 1 is hard to set off by accident. */
  care: between(0, 1, 0.5),
  smoothing: between(0, 1, 0.5),
  /** The share of the camera's picture that stands for the whole graph. */
  area: between(RANGES.area.min, RANGES.area.max, 0.65),
  /** Fingertip distance that counts as a pinch, in palm lengths. See the README for where this comes from. */
  pinch: between(RANGES.pinch.min, RANGES.pinch.max, 0.32),
  /** Which hand points, moves and turns. Zooming always takes both. */
  hand: z.enum(["either", "left", "right"]).catch("either"),
  /** What becomes of a drawing: what was meant by it, the drawing itself without its tremble, or what was meant on round numbers. */
  drawing: z.enum(["smart", "smooth", "precise"]).catch("smart"),
  preview: z.enum(["small", "large", "hidden"]).catch("small"),
  /** The introduction has been finished or skipped. */
  introduced: z.boolean().catch(false),
});
export type HandSettings = z.infer<typeof settingsSchema>;
export const DEFAULT_SETTINGS: HandSettings = settingsSchema.parse({});

const KEY = "mathlab:hand-tracking";

export function loadSettings(storage: Pick<Storage, "getItem"> | null): HandSettings {
  try {
    const stored: unknown = JSON.parse(storage?.getItem(KEY) ?? "{}");
    return settingsSchema.parse(stored !== null && typeof stored === "object" ? stored : {});
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Best effort: with storage full or forbidden, the choices last until the page is closed. */
export function saveSettings(storage: Pick<Storage, "setItem"> | null, settings: HandSettings): void {
  try {
    storage?.setItem(KEY, JSON.stringify(settings));
  } catch (error) {
    console.warn("The hand tracking settings could not be saved", error);
  }
}

/** What `care` means to the gesture engine. */
export const caution = ({ care, pinch }: Pick<HandSettings, "care" | "pinch">) => ({
  /** Trust below this suspends everything. Correctly seen hands can score as low as 0.6. */
  confidence: 0.4 + 0.25 * care,
  /** Multiplies how long a shape must be held. */
  patience: 0.6 + 0.8 * care,
  pinch: pinch * (1.1 - 0.2 * care),
});
