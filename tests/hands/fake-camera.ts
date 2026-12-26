import { renderHand } from "./draw-hand";
import { POSES, placeHand, type Placement, type PoseName } from "./hand-model";

/**
 * Stands in for a webcam in browser tests: a stream of pictures of drawn hands,
 * which the real model then has to find. Runs in the page.
 */
export interface Shown extends Omit<Placement, "x" | "y" | "jitter"> {
  pose: PoseName;
  /** As the person sees themselves in the preview: 0 is the left of a mirror. */
  x: number;
  y: number;
}
export type Answer = "allow" | "NotAllowedError" | "NotFoundError" | "NotReadableError";

const [WIDTH, HEIGHT] = [640, 480];
const RATE = 25;

export class FakeCamera {
  /** What the next request for the camera gets. */
  answer: Answer = "allow";
  requests: MediaStreamConstraints[] = [];
  readonly tracks: MediaStreamTrack[] = [];
  private readonly canvas = Object.assign(document.createElement("canvas"), { width: WIDTH, height: HEIGHT });
  private readonly sprites = new Map<string, OffscreenCanvas>();
  private hands: { sprite: OffscreenCanvas; from: Shown; to: Shown }[] = [];
  private began = 0;
  private lasts = 0;

  constructor() {
    navigator.mediaDevices.getUserMedia = async (constraints = {}) => {
      this.requests.push(constraints);
      if (this.answer !== "allow") throw new DOMException("Refused by the test", this.answer);
      this.draw();
      const stream = this.canvas.captureStream(RATE);
      this.tracks.push(...stream.getTracks());
      return stream;
    };
    setInterval(() => this.draw(), 1000 / RATE);
  }

  get isOn(): boolean {
    return this.tracks.some((t) => t.readyState === "live");
  }

  /** Drawing a hand for the first time holds the page up for long enough to be taken for a hand that has gone. */
  prepare(...hands: Omit<Shown, "x" | "y">[]): void {
    for (const hand of hands) this.spriteOf({ ...hand, x: 0.5, y: 0.5 });
  }

  show(...hands: Shown[]): void {
    this.hands = hands.map((to) => ({ sprite: this.spriteOf(to), from: to, to }));
    this.lasts = 0;
    this.draw();
  }

  /** Moves the hands in view, in the same order. Resolves once they are there. */
  async move(milliseconds: number, ...places: { x?: number; y?: number }[]): Promise<void> {
    this.hands = this.hands.map(({ sprite, to }, i) => ({ sprite, from: to, to: { ...to, ...places[i] } }));
    this.began = performance.now();
    this.lasts = milliseconds;
    await new Promise((done) => setTimeout(done, milliseconds + 1000 / RATE));
  }

  /** Drawing a hand is slow without a graphics card, so each is drawn once and then only moved about. */
  private spriteOf({ x: _x, y: _y, pose, ...placement }: Shown): OffscreenCanvas {
    const key = JSON.stringify([pose, placement]);
    const known = this.sprites.get(key);
    if (known) return known;
    const sprite = new OffscreenCanvas(WIDTH, HEIGHT);
    sprite.getContext("2d")!.drawImage(renderHand(placeHand(POSES[pose], { ...placement, x: 0.5, y: 0.5 }, WIDTH / HEIGHT).image, WIDTH, HEIGHT), 0, 0);
    this.sprites.set(key, sprite);
    return sprite;
  }

  private draw(): void {
    const context = this.canvas.getContext("2d")!;
    context.fillStyle = "#5d6b70";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    const part = this.lasts > 0 ? Math.min(1, (performance.now() - this.began) / this.lasts) : 1;
    const eased = part * part * (3 - 2 * part);
    for (const { sprite, from, to } of this.hands) {
      const at = (key: "x" | "y") => from[key] + (to[key] - from[key]) * eased;
      context.drawImage(sprite, (0.5 - at("x")) * WIDTH, (at("y") - 0.5) * HEIGHT);
    }
  }
}
