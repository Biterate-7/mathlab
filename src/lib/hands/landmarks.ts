import type { Point, RawHand } from "./types";

/** The 21 points of a hand, in the order the model gives them. */
export const WRIST = 0;
export const FINGERS = {
  thumb: [1, 2, 3, 4],
  index: [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  little: [17, 18, 19, 20],
} as const;
export type Finger = keyof typeof FINGERS;
export const FINGER_NAMES = Object.keys(FINGERS) as Finger[];
const COUNT = 21;

/** Pairs of points to join when drawing a hand, with the finger each belongs to. */
export const BONES: { from: number; to: number; finger: Finger | null }[] = [
  ...FINGER_NAMES.flatMap((finger) => FINGERS[finger].slice(1).map((to, i) => ({ from: FINGERS[finger][i]!, to, finger }))),
  ...[[0, 1], [0, 5], [5, 9], [9, 13], [13, 17], [0, 17]].map(([from, to]) => ({ from: from!, to: to!, finger: null })),
];

export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const flatDistance = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);
export const middleOf = (...points: Point[]): Point => ({
  x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
  y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
  z: points.reduce((sum, p) => sum + p.z, 0) / points.length,
});

/**
 * How long the palm looks in the picture: the ruler everything else is measured
 * with, so that big hands, small hands and distant hands all read the same.
 * Turning the hand shortens its length or its width, seldom both.
 */
export const palmSize = (p: Point[]): number =>
  Math.max(flatDistance(p[0]!, p[9]!), flatDistance(p[5]!, p[17]!) * 1.35, flatDistance(p[0]!, p[5]!) * 0.98, flatDistance(p[0]!, p[17]!) * 1.1);

/** The part of the hand that moves least when the fingers do. */
export const palmCentre = (p: Point[]): Point => middleOf(p[0]!, p[5]!, p[9]!, p[13]!, p[17]!);

export interface CleanHand extends Pick<RawHand, "world" | "side" | "score"> {
  /** In heights of the picture, mirrored, so that moving right moves right on the screen. */
  points: Point[];
  palm: number;
  /** The share of the hand that is inside the picture. */
  inside: number;
}

const SMALLEST_PALM = 0.03;
const LARGEST_PALM = 1.4;
const usable = (points: Point[] | undefined): points is Point[] =>
  points?.length === COUNT && points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));

/** Puts a reported hand into the coordinates used from here on, or rejects it if it can't be a hand. */
export function cleanHand(raw: RawHand, aspect: number): CleanHand | null {
  if (!(aspect > 0) || !Number.isFinite(aspect) || !Number.isFinite(raw.score) || !usable(raw.image) || !usable(raw.world)) return null;
  const points = raw.image.map(({ x, y, z }) => ({ x: (1 - x) * aspect, y, z: z * aspect }));
  const palm = palmSize(points);
  if (palm < SMALLEST_PALM || palm > LARGEST_PALM || distance(raw.world[0]!, raw.world[9]!) < 1e-4) return null;
  const inside = raw.image.filter(({ x, y }) => x >= -0.01 && x <= 1.01 && y >= -0.01 && y <= 1.01).length / COUNT;
  return { points, world: raw.world, side: raw.side, score: Math.min(1, Math.max(0, raw.score)), palm, inside };
}
