import type { Spot } from "@/lib/hands/types";

/** A hand is rarely quite on what it takes hold of. The two keep their distance, so that nothing jumps when it is taken. */
export const pulledFrom = (place: Spot, from: Spot) => (to: Spot): Spot => ({ left: place.left + to.left - from.left, top: place.top + to.top - from.top });
