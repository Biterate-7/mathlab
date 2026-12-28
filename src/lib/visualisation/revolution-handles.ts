import { formatCoordinate } from "@/lib/graph/viewport";
import type { Grip, Handle } from "@/lib/hands/handles";
import type { Spot } from "@/lib/hands/types";
import type { FunctionValue } from "@/lib/math/area";
import { compile } from "@/lib/math/compile";
import { latexOf, significant } from "@/lib/math/formula";
import { integrate, isBounded } from "@/lib/math/integrate";
import type { MathJson } from "@/lib/math/types";
import type { Revolution, Vector } from "@/lib/notebook/figures";
import { snap, type Window } from "@/lib/shape";
import { add, scaled, sweptSlice, upright } from "@/lib/space/geometry";
import { INSIDE } from "@/lib/space/hull";
import type { Sight } from "@/lib/space/sight";
import type { Hold } from "./change";
import { functionIn, heightened, profileOf, writtenAs } from "./profile";
import { pulledFrom, pulledRound, type Hands } from "./pull";
import { PALETTE, label as short } from "./scene";
import { stretchedRevolution } from "./stretch";

/** The region that is turned, as numbers. */
export type Turned = Pick<FunctionValue, "json" | "variable"> & { low: number; high: number };
/** What a solid of revolution becomes while something of it is held. */
export interface RevolutionChange {
  /** What will be saved. */
  patch: Partial<Pick<Revolution, "expression" | "from" | "to" | "angle" | "slice" | "placement">>;
  /** The same region as numbers, to draw it from until the engine has read what was saved. */
  region: Turned;
}

const ACROSS: Vector = upright([1, 0, 0]);
const UP: Vector = upright([0, 1, 0]);
/** Out of the plane that the region lies in. */
const OUT: Vector = upright([0, 0, 1]);
const SAMPLES = 96;

const pointsOf = (low: number, high: number) => Array.from({ length: SAMPLES + 1 }, (_, i) => low + ((high - low) * i) / SAMPLES);

/** The part of the plane the region takes up, with a little room above and below. */
export function windowOf({ json, variable, low, high }: Turned): Window {
  const f = compile(json, [variable]);
  const heights = pointsOf(low, high).map((x) => f(x)).filter(Number.isFinite);
  const [least, most] = [Math.min(0, ...heights), Math.max(0, ...heights)];
  const room = (most - least || 2) * 0.15;
  return { left: low, right: high, bottom: least - room, top: most + room };
}

/** Whether the function has a value all the way along. A solid can’t be made of anything else. */
const isWhole = ({ json, variable, low, high }: Turned) => low < high && isBounded(compile(json, [variable]), low, high, 1e7);

/** Everything on a solid of revolution that can be taken hold of: its slice, its limits, how far it is turned, and the curve it is made from. */
export function revolutionHandles(figure: Revolution, region: Turned, sight: Sight, hold: Hold<RevolutionChange>): Handle[] {
  const { low, high, json, variable } = region;
  const f = compile(json, [variable]);
  const window = windowOf(region);
  const width = high - low;
  const heightAt = (x: number) => (Number.isFinite(f(x)) ? f(x) : 0);
  const handles: Handle[] = [];

  /** Something that runs along the x-axis from a place. */
  const alongX = (place: Vector, x: number, label: string, next: (x: number) => RevolutionChange | null) => (from: Spot): Grip => {
    const pulled = pulledFrom(sight.spot(place), from);
    return hold(label, (to) => {
      const moved = sight.onLine(pulled(to), place, ACROSS);
      return moved === null ? null : next(x + moved);
    });
  };

  if (figure.slice !== null && sight.canFollow(upright([low, 0, 0]), ACROSS)) {
    const x = low + width * figure.slice;
    const middle = upright([x, heightAt(x) / 2, 0]);
    const slide = alongX(middle, x, "Slice moved", (to) => {
      const slice = Math.min(1, Math.max(0, (snap(to, width) - low) / width));
      return { patch: { slice: Number(slice.toFixed(5)) }, region };
    });
    const text = { label: "Slice", value: `${variable} = ${short(x)}`, color: PALETTE.ochre, moves: "x" as const };
    handles.push({ id: "slice", ...text, spot: sight.shown(middle), grab: slide });
    if (figure.angle > 0 && Math.abs(heightAt(x)) > 1e-9) {
      const { wires } = sweptSlice(heightAt(x), x, figure.axis, figure.angle);
      const outline = figure.axis === "x" ? (figure.angle >= 360 ? wires[0]! : [upright([x, 0, 0]), ...wires[0]!]) : [...wires[0]!, ...wires[1]!.toReversed()];
      // The whole of the slice can be taken hold of, not only the mark on it.
      handles.push({ id: "slice:body", ...text, look: "body", spot: null, distance: (at) => (sight.isInside(outline, at) ? 0 : sight.distanceTo(outline, at)) + INSIDE, grab: slide });
    }
  }

  for (const [key, label, x] of [["from", "Lower limit", low], ["to", "Upper limit", high]] as const) {
    // Just below the axis, clear of the points of a curve that starts on it.
    const place = add(upright([x, 0, 0]), scaled(UP, -sight.unitAt(upright([x, 0, 0])) * 22));
    if (!sight.canFollow(place, ACROSS)) continue;
    const gap = width * 0.02;
    handles.push({
      id: key, label, value: `${variable} = ${short(x)}`, color: PALETTE.green, moves: "x", spot: sight.shown(place),
      grab: alongX(place, x, `${label} moved`, (to) => {
        let next = snap(to, width * 1.5);
        next = key === "from" ? Math.min(next, high - gap) : Math.max(next, low + gap);
        // Turned about the y-axis, a region on both sides of it would overlap itself.
        if (figure.axis === "y") next = low >= 0 ? Math.max(0, next) : Math.min(0, next);
        next = Number(next.toPrecision(6));
        const changed = { ...region, [key === "from" ? "low" : "high"]: next };
        return isWhole(changed) ? { patch: { [key]: latexOf(next) }, region: changed } : null;
      }),
    });
  }

  const turn = turnHandle(figure, region, sight, hold);
  if (turn) handles.push(turn);

  const shape = profileOf(region, window);
  if (shape && sight.faces(upright([(low + high) / 2, 0, 0]), OUT)) {
    const become = (next: MathJson): RevolutionChange | null => {
      const changed = { ...region, json: next };
      return isWhole(changed) ? { patch: { expression: writtenAs(figure.expression, next) }, region: changed } : null;
    };
    const controls = shape.controls(window).filter((c) => c.x >= low - width * 1e-6 && c.x <= high + width * 1e-6);
    for (const control of controls) {
      const place = upright([control.x, control.y, 0]);
      handles.push({
        id: `profile:${control.id}`, label: control.label, value: `(${formatCoordinate(control.x, width)}, ${formatCoordinate(control.y, window.top - window.bottom)})`,
        color: PALETTE.green, moves: control.moves, spot: sight.shown(place),
        grab: (from) => {
          const pulled = pulledFrom(sight.spot(place), from);
          return hold(`${control.label} moved`, (to) => {
            const hit = sight.onPlane(pulled(to), place, OUT);
            return hit && become(functionIn(shape.drag(control.id, { x: hit[0], y: hit[2] }, window)));
          });
        },
      });
    }
    // A curve whose own points all lie outside the region can still be pulled taller.
    if (controls.length === 0) {
      const x = pointsOf(low, high).reduce((best, v) => (Math.abs(heightAt(v)) > Math.abs(heightAt(best)) ? v : best));
      const place = upright([x, heightAt(x), 0]);
      if (heightAt(x) !== 0 && sight.canFollow(place, UP)) {
        handles.push({
          id: "profile:height", label: "Height", value: short(heightAt(x)), color: PALETTE.green, moves: "y", spot: sight.shown(place),
          grab: (from) => {
            const pulled = pulledFrom(sight.spot(place), from);
            return hold("Height changed", (to) => {
              const by = sight.onLine(pulled(to), place, UP);
              const factor = by === null ? 0 : (heightAt(x) + by) / heightAt(x);
              return factor > 0.02 ? become(heightened(json, variable, factor)) : null;
            });
          },
        });
      }
    }
    const curve = pointsOf(low, high).map((x) => upright([x, heightAt(x), 0]));
    handles.push({
      id: "profile:body", label: shape.name, look: "body", color: PALETTE.green, spot: null,
      distance: (at) => sight.distanceTo(curve, at),
      grab: (from) => {
        const start = sight.onPlane(from, curve[0]!, OUT);
        return hold(`${shape.name} moved`, (to) => {
          const end = sight.onPlane(to, curve[0]!, OUT);
          return start && end && become(functionIn(shape.shift(end[0] - start[0], end[2] - start[2], window)));
        });
      },
    });
  }
  return handles;
}

/** Both hands draw the solid out: along the axis it is turned about, or away from that, or both. */
export function gatherRevolution(figure: Revolution, region: Turned, sight: Sight, hands: Hands, hold: Hold<RevolutionChange>): Grip {
  const f = compile(region.json, [region.variable]);
  const x = (region.low + region.high) / 2;
  const middle = figure.axis === "x" ? upright([x, 0, 0]) : upright([0, (Number.isFinite(f(x)) ? f(x) : 0) / 2, 0]);
  const way = pulledRound(sight, hands, middle, figure.axis === "x" ? ACROSS : UP);
  // Turned about the x-axis, the length of the solid runs along x. Turned about the y-axis, its radius does.
  const [isAcross, isUp] = way === null ? [true, true] : (way === "along") === (figure.axis === "x") ? [true, false] : [false, true];
  return hold(way === null ? "Size changed" : way === "along" ? "Length changed" : "Radius changed", () => null, ({ factor }) => {
    const by = significant(factor, 3);
    const next = stretchedRevolution(figure, region, isAcross ? by : 1, isUp ? by : 1);
    return isWhole(next.region) ? next : null;
  });
}

/** A ring round the solid, just outside it, that is pulled round to turn the region. */
function turnHandle(figure: Revolution, region: Turned, sight: Sight, hold: Hold<RevolutionChange>): Handle | null {
  const { low, high, json, variable } = region;
  const f = compile(json, [variable]);
  const xs = pointsOf(low, high);
  const height = (x: number) => (Number.isFinite(f(x)) ? f(x) : 0);
  const widest = xs.reduce((best, x) => (Math.abs(height(x)) > Math.abs(height(best)) ? x : best));
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const outer = Math.abs(low) > Math.abs(high) ? low : high;
  const room = 1.14;
  const place = (degrees: number): Vector => {
    const [c, s] = [Math.cos(radians(degrees)), Math.sin(radians(degrees))];
    if (figure.axis === "y") return upright([outer * room * c, height(outer) / 2, -outer * room * s]);
    const r = height(widest) * room;
    return upright([widest, r * c, r * s]);
  };
  if (figure.axis === "x" && height(widest) === 0) return null;
  const track = Array.from({ length: 61 }, (_, i) => sight.spot(place(i * 6)));
  return {
    id: "turn", label: "Turn", value: `${Math.round(figure.angle)}°`, look: "ring", color: PALETTE.blue, spot: sight.shown(place(figure.angle)), track,
    grab: (from) => {
      const pulled = pulledFrom(sight.spot(place(figure.angle)), from);
      let last = figure.angle;
      return hold("Turned", (to) => {
        const at = pulled(to);
        // The front and the back of a ring may be seen at the same spot, so it is followed round from where it was.
        let [best, least] = [last, Infinity];
        for (let degrees = Math.max(0, last - 70); degrees <= Math.min(360, last + 70); degrees += 1) {
          const { left, top } = sight.spot(place(degrees));
          const away = Math.hypot(left - at.left, top - at.top);
          if (away < least) [best, least] = [degrees, away];
        }
        last = best;
        const quarter = Math.round(best / 45) * 45;
        return { patch: { angle: Math.abs(best - quarter) <= 3 ? quarter : Math.round(best) }, region };
      });
    },
  };
}

/** The volume and the area of the region, worked out quickly while they change. */
export function quickRevolution({ json, variable, low, high }: Turned, axis: Revolution["axis"]): { volume: number; region: number } {
  const f = compile(json, [variable]);
  return {
    volume: axis === "x" ? Math.PI * integrate((x) => f(x) ** 2, low, high) : 2 * Math.PI * integrate((x) => Math.abs(x * f(x)), low, high),
    region: integrate((x) => Math.abs(f(x)), low, high),
  };
}
