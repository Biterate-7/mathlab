import { niceStep } from "@/lib/shape/types";

/** Rounds to a step of 1, 2 or 5 no larger than `finest` allows, without catching on anything. */
export function snapless(v: number, finest: number): number {
  const step = niceStep(finest) > finest * 1.001 ? niceStep(finest / 2.5) : niceStep(finest);
  const digits = Math.min(12, Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)));
  const rounded = Number((Math.round(v / step) * step).toFixed(digits));
  return rounded === 0 ? 0 : rounded;
}
