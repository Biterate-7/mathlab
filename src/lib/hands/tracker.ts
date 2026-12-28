import { cleanHand, flatDistance, palmCentre, type CleanHand } from "./landmarks";
import { PointFilter, trustIn, type Smoothing } from "./smoothing";
import type { Point, RawFrame, Side } from "./types";

/** A hand followed from picture to picture. */
export interface TrackedHand {
  /** Stays the same for as long as it is the same hand. */
  id: number;
  side: Side;
  /** Smoothed. In heights of the picture, mirrored. */
  points: Point[];
  /** Smoothed. In metres about the middle of the hand. */
  world: Point[];
  palm: number;
  /** Palm lengths a second. */
  velocity: { x: number; y: number };
  /** How far to trust it, from 0 to 1. */
  confidence: number;
  /** False for a hand that was there a moment ago and may come back. */
  present: boolean;
  /** Seen for long enough to act on. */
  steady: boolean;
}

interface Track {
  id: number;
  image: PointFilter[];
  metres: PointFilter[];
  points: Point[];
  world: Point[];
  centre: Point;
  palm: number;
  velocity: { x: number; y: number };
  confidence: number;
  /** Above 0 for a right hand, below for a left one, further from 0 the surer. */
  leaning: number;
  side: Side;
  since: number;
  frames: number;
  seen: number;
}

/** A hand missing for less than this keeps its identity. */
export const REMEMBER_MS = 250;
/** A hand in the last picture hasn't gone missing because the next one is late, as it can be on a busy computer. */
const LATE_PICTURE_MS = 1200;
const STEADY_MS = 100;
const STEADY_FRAMES = 3;
/** Palm lengths a hand may cover between two pictures and still be the same hand: a fixed part and a part for each second. */
const REACH = { at: 1, perSecond: 26 };
/** Two reports closer than this, in palm lengths, are one hand seen twice. */
const SAME_PLACE = 0.4;

export class HandTracker {
  private tracks: Track[] = [];
  private count = 0;
  private time = -Infinity;

  /** `steadying` says how to smooth a hand that is trusted so far, from 0 to 1. */
  update(frame: RawFrame, steadying: (trust: number) => Smoothing): TrackedHand[] {
    if (!Number.isFinite(frame.time) || frame.time <= this.time) return this.hands();
    const before = this.time;
    this.time = frame.time;
    this.tracks = this.tracks.filter((t) => frame.time - t.seen <= (t.seen === before ? LATE_PICTURE_MS : REMEMBER_MS));
    const found = separate(frame.hands.flatMap((raw) => cleanHand(raw, frame.aspect) ?? []));
    for (const [track, hand] of this.match(found)) {
      if (track) this.follow(track, hand, steadying);
      else this.tracks.push(this.begin(hand, steadying));
    }
    return this.hands();
  }

  reset(): void {
    this.tracks = [];
    this.time = -Infinity;
  }

  /** Decides which hand is which by where they were, and only then by what the model calls them. */
  private match(found: CleanHand[]): [Track | null, CleanHand][] {
    const cost = (track: Track, hand: CleanHand): number => {
      const seconds = (this.time - track.seen) / 1000;
      // Where it was heading, so that two hands passing each other keep their names.
      const ahead = Math.min(seconds, 0.1) * track.palm;
      const expected = { x: track.centre.x + track.velocity.x * ahead, y: track.centre.y + track.velocity.y * ahead };
      const away = flatDistance(expected, palmCentre(hand.points)) / Math.max(track.palm, hand.palm);
      if (away > REACH.at + REACH.perSecond * seconds) return Infinity;
      const leans = Math.sign(track.leaning) === (hand.side === "right" ? 1 : -1) ? 0 : Math.min(1, Math.abs(track.leaning));
      return away + leans * 0.6;
    };
    const pairs = this.tracks
      .flatMap((track) => found.map((hand) => ({ track, hand, cost: cost(track, hand) })))
      .filter((p) => p.cost < Infinity);
    // With at most two hands, the best pairing is either the cheapest pair or the two others.
    let best: typeof pairs = [];
    let bestScore = Infinity;
    const wanted = Math.min(this.tracks.length, found.length);
    for (const first of pairs) {
      const rest = pairs.filter((p) => p.track !== first.track && p.hand !== first.hand).sort((a, b) => a.cost - b.cost)[0];
      const choice = rest ? [first, rest] : [first];
      // A hand left without a match costs more than any match.
      const score = choice.reduce((sum, p) => sum + p.cost, 0) + (wanted - choice.length) * 100;
      if (score < bestScore) [best, bestScore] = [choice, score];
    }
    return found.map((hand) => [best.find((p) => p.hand === hand)?.track ?? null, hand]);
  }

  private begin(hand: CleanHand, steadying: (trust: number) => Smoothing): Track {
    this.count += 1;
    const track: Track = {
      id: this.count,
      image: hand.points.map(() => new PointFilter()),
      metres: hand.world.map(() => new PointFilter()),
      points: hand.points,
      world: hand.world,
      centre: palmCentre(hand.points),
      palm: hand.palm,
      velocity: { x: 0, y: 0 },
      confidence: hand.score * hand.inside,
      leaning: (hand.side === "right" ? 1 : -1) * hand.score * 0.5,
      side: hand.side,
      since: this.time,
      frames: 0,
      seen: this.time,
    };
    this.follow(track, hand, steadying);
    return track;
  }

  private follow(track: Track, hand: CleanHand, steadying: (trust: number) => Smoothing): void {
    const seconds = (this.time - track.seen) / 1000;
    const smoothing = steadying(trustIn(track.confidence));
    const unit = track.palm;
    track.points = hand.points.map((p, i) => track.image[i]!.next(p, this.time, unit, smoothing));
    // Metres are already the size of a hand. Bends of the fingers are judged from these, so they are smoothed the same way.
    track.world = hand.world.map((p, i) => track.metres[i]!.next(p, this.time, 0.09, smoothing));
    const centre = palmCentre(track.points);
    if (seconds > 0) {
      const by = Math.min(1, seconds / 0.08);
      const speed = (from: number, to: number) => (to - from) / seconds / unit;
      track.velocity = {
        x: track.velocity.x + (speed(track.centre.x, centre.x) - track.velocity.x) * by,
        y: track.velocity.y + (speed(track.centre.y, centre.y) - track.velocity.y) * by,
      };
    }
    track.centre = centre;
    // Hands don't change size suddenly. When one seems to, something else was probably seen.
    const consistent = Math.max(0, 1 - Math.max(0, Math.abs(Math.log(hand.palm / track.palm)) - 0.15) * 1.6);
    track.palm += (hand.palm - track.palm) * 0.35;
    const now = hand.score * Math.min(1, Math.max(0, (hand.inside - 0.5) / 0.4)) * consistent;
    // Doubt counts at once and trust is earned back slowly.
    track.confidence += (now - track.confidence) * (now < track.confidence ? 0.7 : 0.35);
    track.leaning += ((hand.side === "right" ? 1 : -1) * hand.score - track.leaning) * 0.12;
    if (Math.abs(track.leaning) > 0.25) track.side = track.leaning > 0 ? "right" : "left";
    track.frames += 1;
    track.seen = this.time;
  }

  private hands(): TrackedHand[] {
    const [a, b] = this.tracks;
    const hands = this.tracks.map((t): TrackedHand => ({
      id: t.id, side: t.side, points: t.points, world: t.world, palm: t.palm, velocity: t.velocity, confidence: t.confidence,
      present: t.seen === this.time,
      steady: t.frames >= STEADY_FRAMES && t.seen - t.since >= STEADY_MS,
    }));
    // Nobody has two right hands: the surer of the two keeps its name.
    if (a && b && hands.length === 2 && a.side === b.side) {
      const doubtful = Math.abs(a.leaning) < Math.abs(b.leaning) ? 0 : 1;
      hands[doubtful]!.side = a.side === "right" ? "left" : "right";
    }
    return hands;
  }
}

/** At most two hands, none of them the same hand twice. */
function separate(hands: CleanHand[]): CleanHand[] {
  const kept: CleanHand[] = [];
  for (const hand of [...hands].sort((a, b) => b.score * b.inside - a.score * a.inside)) {
    const centre = palmCentre(hand.points);
    if (kept.some((k) => flatDistance(palmCentre(k.points), centre) < SAME_PLACE * Math.max(k.palm, hand.palm))) continue;
    kept.push(hand);
  }
  return kept.slice(0, 2);
}
