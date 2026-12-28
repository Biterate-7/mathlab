import type { Plot } from "@/lib/math/plot";

type Path = Extract<Plot, { kind: "parametric" }>;
interface Place {
  left: number;
  top: number;
}
export interface OnPath extends Place {
  t: number;
  x: number;
  y: number;
  /** Pixels from the spot asked about. */
  away: number;
}

const STEPS = 360;

/** The place on a path nearest to a spot. A path has no formula for this, so it is searched for, coarsely and then closely. */
export function nearestOnPath(path: Path, toPlace: (x: number, y: number) => Place, spot: Place): OnPath | null {
  const at = (t: number): OnPath => {
    const [x, y] = [path.x(t), path.y(t)];
    const place = toPlace(x, y);
    const away = Math.hypot(place.left - spot.left, place.top - spot.top);
    return { t, x, y, ...place, away: Number.isFinite(away) ? away : Infinity };
  };
  let step = (path.to - path.from) / STEPS;
  let best = at(path.from);
  for (let i = 1; i <= STEPS; i += 1) {
    const next = at(path.from + i * step);
    if (next.away < best.away) best = next;
  }
  for (let i = 0; i < 18; i += 1) {
    step /= 2;
    for (const t of [best.t - step, best.t + step]) {
      if (t < path.from || t > path.to) continue;
      const next = at(t);
      if (next.away < best.away) best = next;
    }
  }
  return best.away < Infinity ? best : null;
}
