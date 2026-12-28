import { describe, expect, it } from "vitest";
import { readFeatures } from "@/lib/hands/features";
import { classifyPose, PINCH_RELEASE, releaseOf, type Pose } from "@/lib/hands/poses";
import { DEFAULT_SETTINGS, caution } from "@/lib/hands/settings";
import { smoothingFor } from "@/lib/hands/smoothing";
import { HandTracker } from "@/lib/hands/tracker";
import type { Point, RawHand, Side } from "@/lib/hands/types";
import { POSES, placeHand, type HandPose, type PoseName } from "../hands/hand-model";
import { ASPECT, rawHand } from "../hands/performer";
import recorded from "../hands/recorded.json";

const { pinch } = caution(DEFAULT_SETTINGS);
const featuresOf = (raw: RawHand) => readFeatures(new HandTracker().update({ time: 1, aspect: ASPECT, hands: [raw] }, () => smoothingFor(0))[0]!);
const poseOf = (raw: RawHand, held: Pose = "none") => classifyPose(featuresOf(raw), held, { pinch });

/** The shape each posed hand stands for. */
const MEANT: Record<PoseName, Pose> = { palm: "palm", fist: "fist", point: "point", two: "two", rotate: "rotate", pinch: "pinch", tightPinch: "pinch", relaxed: "none" };

describe("naming shapes", () => {
  const places = [{}, { side: "left" as const }, { size: 0.12 }, { size: 0.4 }, { roll: 25 }, { roll: -25 }, { yaw: 20 }, { pitch: 15 }, { x: 0.2, y: 0.7, side: "left" as const, roll: 15 }];
  it.each(Object.entries(MEANT) as [PoseName, Pose][])("%s reads as %s wherever the hand is", (pose, meant) => {
    for (const at of places) expect(poseOf(rawHand({ pose, ...at })), JSON.stringify(at)).toBe(meant);
  });

  it("only takes a palm for open when it faces the camera", () => {
    // The back of a right hand looks like the palm of a left one.
    expect(featuresOf(rawHand({ pose: "palm" })).facing).toBeGreaterThan(0.8);
    const back = { ...rawHand({ pose: "palm", side: "left" }), side: "right" as const };
    expect(featuresOf(back).facing).toBeLessThan(-0.8);
    expect(poseOf(back)).toBe("none");
  });

  it("asks a new pinch to be closer than one already held", () => {
    const held = (gap: number, was: Pose) => {
      const pose: HandPose = { ...POSES.pinch, gap };
      return poseOf({ ...placeHand(pose, { x: 0.5, y: 0.5 }, ASPECT), side: "right", score: 1 }, was);
    };
    const gapFor = (share: number) => share * pinch * 0.092;
    expect(held(gapFor(0.7), "none")).toBe("pinch");
    expect(held(gapFor(1.2), "none")).not.toBe("pinch");
    expect(held(gapFor(1.2), "pinch")).toBe("pinch");
    expect(held(gapFor(PINCH_RELEASE * 1.25), "pinch")).not.toBe("pinch");
  });

  it("doesn't flicker as a finger is slowly folded", () => {
    let held: Pose = "none";
    const seen: Pose[] = [];
    const wobble = [0, 0.02, -0.02];
    for (let i = 0; i <= 60; i += 1) {
      const curl = Math.min(1, Math.max(0, i / 60 + wobble[i % 3]!));
      held = poseOf({ ...placeHand({ curls: [0, curl, 1, 1], thumb: "across" }, { x: 0.5, y: 0.5 }, ASPECT), side: "right", score: 1 }, held);
      if (held !== seen.at(-1)) seen.push(held);
    }
    expect(seen.filter((p) => p !== "none")).toEqual(["two", "point"]);
  });

  it("measures openness, roll, fingertips and pinching", () => {
    expect(featuresOf(rawHand({ pose: "palm" })).openness).toBeGreaterThan(0.95);
    expect(featuresOf(rawHand({ pose: "fist" })).openness).toBeLessThan(0.05);
    // Leaning to the person's right is leaning right in the mirror.
    expect(featuresOf(rawHand({ pose: "palm", roll: -20 })).roll - featuresOf(rawHand({ pose: "palm" })).roll).toBeCloseTo(-20, 0);
    expect(featuresOf(rawHand({ pose: "pinch" })).pinch).toBeLessThan(0.2);
    expect(featuresOf(rawHand({ pose: "palm" })).pinch).toBeGreaterThan(0.9);
    const { indexTip, centre } = featuresOf(rawHand({ pose: "point" }));
    expect(indexTip.y).toBeLessThan(centre.y);
  });
});

describe("a pinch that is held", () => {
  it("isn't ended by the model's own unsteadiness", () => {
    // Tips that never parted, as the model reported them while two hands began to move, and what had been their closest.
    const reported = [0.25, 0.25, 0.32, 0.36, 0.36, 0.42, 0.41, 0.41, 0.42, 0.41, 0.39];
    const second = pinch * 1.25;
    expect(Math.max(...reported)).toBeLessThan(releaseOf(second, Math.min(...reported)));
  });
  it("ends with the tips no further apart, however loose it was", () => {
    expect(releaseOf(pinch, 0.05)).toBeCloseTo(pinch, 5);
    expect(releaseOf(pinch, pinch)).toBeCloseTo(pinch * PINCH_RELEASE, 5);
  });
});

/**
 * What the real model reported for drawn hands in eight placements each, and for
 * either hand lit from either side. The
 * shapes it reads wrongly are listed, so that any change for the worse shows.
 */
describe("the model's own reports", () => {
  type Triple = [number, number, number];
  const hands = (recorded as unknown as { pose: PoseName; at: { side?: Side }; hands: { image: Triple[]; world: Triple[]; side: Side; score: number }[] }[]).flatMap(({ pose, at, hands: found }) =>
    found.slice(0, 1).map((h) => {
      const points = (all: Triple[]): Point[] => all.map(([x, y, z]) => ({ x, y, z }));
      return { pose, at, raw: { ...h, image: points(h.image), world: points(h.world) } };
    }),
  );
  const read = hands.map(({ pose, at, raw }) => ({ pose, at: JSON.stringify(at), got: poseOf(raw) }));

  it("found nearly every hand", () => expect(hands.length).toBeGreaterThanOrEqual(80));
  const name = (at: string) => at.replace(/["{}]/g, "").split(",").filter((part) => !/^(x|y|size):/.test(part)).join(" ");
  it("takes hardly any for something else", () => {
    // Each leans out of the picture by 20 degrees or more. The model puts the fingers in the wrong place, so no rule here could tell.
    expect(read.filter(({ pose, got }) => got !== MEANT[pose] && got !== "none").map(({ pose, at, got }) => `${pose} as ${got}, ${name(at)}`)).toEqual([
      "fist as pinch, pitch:-20",
      "tightPinch as fist, pitch:24",
    ]);
  });
  it("misses few", () => {
    // Mostly left hands with the fingertips in their own shadow. Beside a hand that pinches they are given more room.
    expect(read.filter(({ pose, got }) => got !== MEANT[pose] && got === "none").map(({ pose, at }) => `${pose}, ${name(at)}`)).toEqual([
      "pinch, side:left",
      "pinch, pitch:24",
      "pinch, pitch:-20",
      "pinch, side:left light:left",
      "tightPinch, side:left light:right",
    ]);
  });
});
