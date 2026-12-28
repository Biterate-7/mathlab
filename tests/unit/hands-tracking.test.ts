import { describe, expect, it } from "vitest";
import { cleanHand, flatDistance, palmCentre } from "@/lib/hands/landmarks";
import { PointFilter, smoothingFor } from "@/lib/hands/smoothing";
import { HandTracker, type TrackedHand } from "@/lib/hands/tracker";
import type { RawHand } from "@/lib/hands/types";
import { ASPECT, Performer, rawHand, type Acted } from "../hands/performer";
import { noise } from "../hands/hand-model";

const smoothing = () => smoothingFor(0.5);

describe("reading reported landmarks", () => {
  it("mirrors them and measures both ways in heights of the picture", () => {
    const hand = cleanHand(rawHand({ pose: "palm", x: 0.25, y: 0.4 }), ASPECT)!;
    // The placement is halfway from the wrist to the knuckles.
    const middle = { x: (hand.points[0]!.x + hand.points[9]!.x) / 2, y: (hand.points[0]!.y + hand.points[9]!.y) / 2 };
    expect(middle.x).toBeCloseTo(0.25 * ASPECT, 1);
    expect(middle.y).toBeCloseTo(0.4, 2);
    // The same hand in a wide picture covers the same number of heights.
    const square = (aspect: number) => cleanHand({ ...rawHand({ pose: "palm" }), image: rawHand({ pose: "palm" }).image.map((p) => ({ ...p, x: 0.5 + ((p.x - 0.5) * ASPECT) / aspect })) }, aspect)!;
    expect(square(16 / 9).palm).toBeCloseTo(square(ASPECT).palm, 6);
  });
  it("measures the palm alike at any distance, lean or side", () => {
    for (const at of [{ size: 0.12 }, { size: 0.4 }, { size: 0.2, roll: 40 }, { size: 0.2, yaw: 30 }, { size: 0.2, side: "left" as const }]) {
      const { palm } = cleanHand(rawHand({ pose: "point", ...at }), ASPECT)!;
      expect(palm / at.size).toBeGreaterThan(0.9);
      expect(palm / at.size).toBeLessThan(1.25);
    }
  });
  it("counts how much of a hand is in the picture", () => {
    expect(cleanHand(rawHand({ pose: "palm" }), ASPECT)!.inside).toBe(1);
    expect(cleanHand(rawHand({ pose: "palm", x: 0.02 }), ASPECT)!.inside).toBeLessThan(0.8);
  });
  it.each<[string, (hand: RawHand) => RawHand, number?]>([
    ["too few points", (h) => ({ ...h, image: h.image.slice(0, 20) })],
    ["no points", (h) => ({ ...h, image: [], world: [] })],
    ["a point that is not a number", (h) => ({ ...h, image: h.image.map((p, i) => (i === 8 ? { ...p, x: NaN } : p)) })],
    ["an infinite point", (h) => ({ ...h, world: h.world.map((p, i) => (i === 3 ? { ...p, z: Infinity } : p)) })],
    ["every point in one place", (h) => ({ ...h, image: h.image.map(() => ({ x: 0.5, y: 0.5, z: 0 })) })],
    ["a hand larger than the picture", (h) => ({ ...h, image: h.image.map((p) => ({ x: p.x * 9, y: p.y * 9, z: 0 })) })],
    ["no measurements in space", (h) => ({ ...h, world: h.world.map(() => ({ x: 0, y: 0, z: 0 })) })],
    ["a score that is not a number", (h) => ({ ...h, score: NaN })],
    ["a picture without a shape", (h) => h, 0],
    ["missing data", (h) => ({ ...h, image: undefined as unknown as RawHand["image"] })],
  ])("rejects %s", (_, spoil, aspect = ASPECT) => {
    expect(cleanHand(spoil(rawHand({ pose: "palm" })), aspect)).toBeNull();
  });
});

describe("smoothing", () => {
  const run = (path: (seconds: number) => number, shake: number, seconds: number, amount = 0.5) => {
    const [filter, random] = [new PointFilter(), noise(3)];
    const out: number[] = [];
    for (let t = 0; t <= seconds; t += 1 / 30) out.push(filter.next({ x: path(t) + random() * 2 * shake, y: 0, z: 0 }, 1000 + t * 1000, 0.25, smoothingFor(amount)).x);
    return out;
  };
  const spread = (values: number[]) => Math.max(...values) - Math.min(...values);

  it("takes most of the shake out of a still hand", () => {
    const raw = 0.004;
    expect(spread(run(() => 0.5, raw, 3).slice(15))).toBeLessThan(raw);
    expect(spread(run(() => 0.5, raw, 3, 1).slice(15))).toBeLessThan(spread(run(() => 0.5, raw, 3, 0).slice(15)));
  });
  it("keeps up with a quick movement", () => {
    const speed = 1;
    const out = run((t) => t * speed, 0, 1);
    // Less than a picture and a half behind.
    expect(1 - out.at(-1)!).toBeLessThan(speed * 0.05);
  });
  it("starts afresh after a gap, and ignores a repeated time", () => {
    const filter = new PointFilter();
    filter.next({ x: 0, y: 0, z: 0 }, 1000, 0.25, smoothing());
    expect(filter.next({ x: 1, y: 0, z: 0 }, 1000, 0.25, smoothing()).x).toBe(0);
    expect(filter.next({ x: 1, y: 0, z: 0 }, 2000, 0.25, smoothing()).x).toBe(1);
  });
});

describe("following hands", () => {
  const follow = () => {
    const tracker = new HandTracker();
    let hands: TrackedHand[] = [];
    const seen: TrackedHand[][] = [];
    const performer = new Performer((raw, time) => {
      hands = tracker.update({ time, aspect: ASPECT, hands: raw }, smoothing);
      seen.push(hands);
    });
    return { performer, seen, now: () => hands, feed: (raw: RawHand[]) => (hands = tracker.update({ time: (performer.time += 33), aspect: ASPECT, hands: raw }, smoothing)) };
  };
  const left: Acted = { pose: "palm", side: "left", x: 0.3 };
  const right: Acted = { pose: "palm", side: "right", x: 0.7 };

  it("trusts a hand only once it has been seen for a moment", () => {
    const { performer, now } = follow();
    performer.picture(right);
    expect(now()[0]).toMatchObject({ present: true, steady: false });
    performer.hold(200, right);
    expect(now()[0]!.steady).toBe(true);
    expect(now()[0]!.confidence).toBeGreaterThan(0.85);
  });
  it("keeps two hands apart whatever order they are reported in", () => {
    const { performer, now, feed } = follow();
    performer.hold(300, left, right);
    const idOf = (side: string) => now().find((h) => h.side === side)!.id;
    const ids = [idOf("left"), idOf("right")];
    feed([rawHand(right), rawHand(left)]);
    feed([rawHand(left), rawHand(right)]);
    expect([idOf("left"), idOf("right")]).toEqual(ids);
  });
  it("isn't fooled when the model mixes up left and right for a few pictures", () => {
    const { performer, now, feed } = follow();
    performer.hold(500, left, right);
    const before = now().map(({ id, side }) => ({ id, side }));
    for (let i = 0; i < 4; i += 1) feed([{ ...rawHand(left), side: "right" }, { ...rawHand(right), side: "left" }]);
    expect(now().map(({ id, side }) => ({ id, side }))).toEqual(before);
  });
  it("keeps names straight as hands pass each other", () => {
    const { performer, now } = follow();
    performer.hold(300, { ...left, y: 0.35 }, { ...right, y: 0.65 });
    const ids = ["left", "right"].map((side) => now().find((h) => h.side === side)!.id);
    performer.move(700, { hand: { ...left, y: 0.35 }, to: { x: 0.7 } }, { hand: { ...right, y: 0.65 }, to: { x: 0.3 } });
    const [first, second] = ids.map((id) => now().find((h) => h.id === id)!);
    expect(palmCentre(first!.points).x).toBeGreaterThan(palmCentre(second!.points).x);
  });
  it("remembers a hand that is hidden briefly, and forgets one that has gone", () => {
    const { performer, now } = follow();
    performer.hold(300, right);
    const { id } = now()[0]!;
    performer.hold(150);
    expect(now()[0]).toMatchObject({ id, present: false });
    performer.hold(100, right);
    expect(now()[0]).toMatchObject({ id, present: true });
    performer.hold(400);
    expect(now()).toEqual([]);
    performer.hold(100, right);
    expect(now()[0]!.id).not.toBe(id);
  });
  it("doesn't take a late picture for a hand that has gone", () => {
    const { performer, now } = follow();
    performer.hold(300, right);
    const { id } = now()[0]!;
    performer.time += 700;
    performer.picture(right);
    expect(now()).toEqual([expect.objectContaining({ id, present: true, steady: true })]);
    // But nobody can say whose hand it is after several seconds.
    performer.time += 3000;
    performer.picture(right);
    expect(now()[0]!.id).not.toBe(id);
  });
  it("takes a hand that appears elsewhere for another one, not for a jump", () => {
    const { performer, now, feed } = follow();
    performer.hold(300, { ...right, x: 0.2, size: 0.15 });
    const { id } = now()[0]!;
    feed([rawHand({ ...right, x: 0.8, size: 0.15 })]);
    expect(now().find((h) => h.present)!.id).not.toBe(id);
  });
  it("counts one hand reported twice as one", () => {
    const { feed, now } = follow();
    feed([rawHand(right), rawHand({ ...right, x: 0.71, side: "left", score: 0.6 })]);
    expect(now()).toHaveLength(1);
  });
  it("loses trust at once in a doubtful or half-hidden hand, and earns it back slowly", () => {
    const { performer, now } = follow();
    performer.hold(400, right);
    performer.hold(60, { ...right, score: 0.3 });
    expect(now()[0]!.confidence).toBeLessThan(0.5);
    performer.picture(right);
    expect(now()[0]!.confidence).toBeLessThan(0.7);
    performer.hold(400, right);
    expect(now()[0]!.confidence).toBeGreaterThan(0.85);
  });
  it("skips broken reports and pictures out of order", () => {
    const { performer, now } = follow();
    const tracker = new HandTracker();
    performer.hold(200, right);
    const good = now();
    expect(tracker.update({ time: NaN, aspect: ASPECT, hands: [rawHand(right)] }, smoothing)).toEqual([]);
    tracker.update({ time: 100, aspect: ASPECT, hands: [rawHand(right)] }, smoothing);
    const [then] = tracker.update({ time: 50, aspect: ASPECT, hands: [rawHand(left)] }, smoothing);
    expect(then).toMatchObject({ side: "right" });
    expect(tracker.update({ time: 133, aspect: ASPECT, hands: [{ ...rawHand(right), image: [] }] }, smoothing)[0]).toMatchObject({ present: false });
    expect(good).toHaveLength(1);
  });
  it("measures speed and direction", () => {
    const { performer, now } = follow();
    performer.hold(200, { ...right, x: 0.3 });
    performer.move(500, { hand: { ...right, x: 0.3 }, to: { x: 0.6 } });
    const { velocity, points, palm } = now()[0]!;
    expect(velocity.x).toBeGreaterThan(1.5);
    expect(Math.abs(velocity.y)).toBeLessThan(0.5);
    expect(flatDistance(points[0]!, points[9]!) / palm).toBeCloseTo(1, 1);
  });
});
