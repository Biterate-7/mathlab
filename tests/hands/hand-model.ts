/**
 * A made-up hand with real proportions, posed by numbers. Unit tests use its
 * landmarks directly; browser tests draw it and show it to the real model.
 */
export type V3 = [x: number, y: number, z: number];

export interface HandPose {
  /** 0 straight, 1 folded into the palm: index, middle, ring, little finger. */
  curls: [number, number, number, number];
  /** `out` sticks out sideways, `across` lies over the palm, `pinch` meets the index fingertip. */
  thumb: "out" | "across" | "side" | "pinch";
  /** Metres between the thumb and index fingertips when pinching. */
  gap?: number;
}

export interface Placement {
  /** Where the wrist-to-knuckles middle of the hand is, as fractions of the camera picture, not mirrored. */
  x: number;
  y: number;
  /** Height of the palm as a fraction of the picture's height. */
  size?: number;
  /** Degrees. Roll turns the hand in the picture; yaw and pitch turn it out of it. */
  roll?: number;
  yaw?: number;
  pitch?: number;
  /** The person's own hand, seen from the camera. */
  side?: "left" | "right";
  /** Random shake, in fractions of the picture's height. */
  jitter?: number;
}

export const POSES = {
  palm: { curls: [0, 0, 0, 0], thumb: "out" },
  fist: { curls: [1, 1, 1, 1], thumb: "across" },
  point: { curls: [0, 1, 1, 1], thumb: "across" },
  two: { curls: [0, 0, 1, 1], thumb: "across" },
  rotate: { curls: [0, 1, 1, 1], thumb: "out" },
  pinch: { curls: [0.5, 0.3, 0.2, 0.12], thumb: "pinch", gap: 0.012 },
  /** Pinching with the other fingers folded, as from pointing. */
  tightPinch: { curls: [0.5, 0.9, 1, 1], thumb: "pinch", gap: 0.012 },
  relaxed: { curls: [0.4, 0.45, 0.5, 0.5], thumb: "side" },
} satisfies Record<string, HandPose>;
export type PoseName = keyof typeof POSES;

const KNUCKLES: V3[] = [[0.026, 0.088, 0], [0.006, 0.092, 0], [-0.0135, 0.087, 0], [-0.032, 0.077, 0]];
const BONES = [[0.042, 0.026, 0.022], [0.046, 0.03, 0.023], [0.042, 0.028, 0.023], [0.033, 0.021, 0.02]] as const;
const FAN = [6, 0, -6, -13];
const PALM = 0.092;
const rad = (d: number) => (d * Math.PI) / 180;

/** Landmarks in metres for a right hand held up with its palm to the camera: x right, y up, z towards the camera. */
export function joints({ curls, thumb, gap = 0.014 }: HandPose): V3[] {
  const points: V3[] = [[0, 0, 0]];
  const fingers = curls.map((curl, i) => {
    let [x, y, z] = KNUCKLES[i]!;
    const chain: V3[] = [[x, y, z]];
    const fan = rad(FAN[i]! * (1 - curl));
    let bend = 0;
    [82, 100, 68].forEach((most, bone) => {
      bend += rad(most * curl);
      const length = BONES[i]![bone]!;
      const out = Math.cos(bend) * length;
      [x, y, z] = [x + Math.sin(fan) * out, y + Math.cos(fan) * out, z + Math.sin(bend) * length];
      chain.push([x, y, z]);
    });
    return chain;
  });
  const base: V3 = [0.024, 0.02, 0.006];
  const chains: Record<HandPose["thumb"], V3[]> = {
    out: [base, [0.049, 0.04, 0.008], [0.076, 0.053, 0.008], [0.101, 0.062, 0.008]],
    side: [base, [0.044, 0.045, 0.012], [0.05, 0.073, 0.018], [0.052, 0.096, 0.022]],
    across: [base, [0.044, 0.046, 0.022], [0.036, 0.069, 0.046], [0.008, 0.077, 0.06]],
    pinch: (() => {
      const tip = fingers[0]![3]!;
      const end: V3 = [tip[0] + gap * 0.8, tip[1] - gap * 0.6, tip[2]];
      const knuckle: V3 = [0.046, 0.044, 0.018];
      return [base, knuckle, [(knuckle[0] + end[0]) / 2 + 0.01, (knuckle[1] + end[1]) / 2, (knuckle[2] + end[2]) / 2 + 0.004], end];
    })(),
  };
  points.push(...chains[thumb]);
  for (const chain of fingers) points.push(...chain);
  return points;
}

/** Repeatable noise, so that a failing test fails again. */
export function noise(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296 - 0.5;
  };
}

export interface Placed {
  /** As the tracker reports them: fractions of the picture, z in the same scale as x and smaller when nearer. */
  image: { x: number; y: number; z: number }[];
  /** Metres about the middle of the hand, y down. */
  world: { x: number; y: number; z: number }[];
}

export function placeHand(pose: HandPose, at: Placement, aspect = 4 / 3, random: () => number = () => 0): Placed {
  const { x, y, size = 0.25, roll = 0, yaw = 0, pitch = 0, side = "right", jitter = 0 } = at;
  const flip = side === "right" ? 1 : -1;
  const [cr, sr, cy, sy, cp, sp] = [Math.cos(rad(roll)), Math.sin(rad(roll)), Math.cos(rad(yaw)), Math.sin(rad(yaw)), Math.cos(rad(pitch)), Math.sin(rad(pitch))];
  const turned = joints(pose).map(([px, py, pz]): V3 => {
    let [a, b, c] = [px * flip, py - PALM / 2, pz];
    [a, c] = [a * cy + c * sy, -a * sy + c * cy];
    [b, c] = [b * cp - c * sp, b * sp + c * cp];
    return [a * cr - b * sr, a * sr + b * cr, c];
  });
  const scale = size / PALM;
  const shake = () => random() * 2 * jitter;
  return {
    image: turned.map(([a, b, c]) => ({ x: x + (a * scale + shake()) / aspect, y: y - b * scale + shake(), z: (-c * scale + shake()) / aspect })),
    world: turned.map(([a, b, c]) => ({ x: a + shake() / scale, y: -b + shake() / scale, z: -c + shake() / scale })),
  };
}
