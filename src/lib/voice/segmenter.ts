/**
 * Finds speech in sound and cuts it where people pause, so that a sentence
 * isn't split down the middle. It goes by loudness against the room's own
 * noise, which it keeps measuring.
 */
export const SAMPLE_RATE = 16_000;
const FRAME = 320; // 20 ms
const FRAME_MS = (FRAME / SAMPLE_RATE) * 1000;

export interface Segment {
  audio: Float32Array;
  /** Milliseconds from the start of listening. */
  start: number;
  end: number;
}

export interface SegmenterOptions {
  /** How long a silence ends an utterance. */
  pauseMs: number;
  /** Sound kept from before speech was noticed, so that first letters aren't lost. */
  leadMs: number;
  /** Anything shorter is a click or a cough. */
  shortestMs: number;
  /** The loudest a room is taken to be, so that steady speech isn't mistaken for it. */
  loudestNoise: number;
  /** The recogniser takes at most 30 seconds at once. */
  longestMs: number;
}
const DEFAULTS: SegmenterOptions = { pauseMs: 900, leadMs: 320, shortestMs: 240, loudestNoise: 0.025, longestMs: 26_000 };

/** Quieter than this is silence however quiet the room is. */
const LEAST_LEVEL = 0.0035;
const ABOVE_NOISE = 2.8;

const loudness = (frame: Float32Array) => {
  let sum = 0;
  for (const x of frame) sum += x * x;
  return Math.sqrt(sum / frame.length);
};

export class Segmenter {
  private readonly options: SegmenterOptions;
  private rest = new Float32Array(0);
  /** Frames of the utterance under way, or the last few while waiting for one. */
  private frames: { audio: Float32Array; level: number }[] = [];
  private speaking = false;
  private loud = 0;
  private quiet = 0;
  private voiced = 0;
  private count = 0;
  /** The recent levels the room's noise is judged by. */
  private readonly recent: number[] = [];
  private noise = LEAST_LEVEL / ABOVE_NOISE;

  constructor(
    private readonly onSegment: (segment: Segment) => void,
    private readonly onSpeaking: (speaking: boolean) => void = () => {},
    options: Partial<SegmenterOptions> = {},
  ) {
    this.options = { ...DEFAULTS, ...options };
  }

  push(samples: Float32Array): void {
    const joined = new Float32Array(this.rest.length + samples.length);
    joined.set(this.rest);
    joined.set(samples, this.rest.length);
    let at = 0;
    for (; at + FRAME <= joined.length; at += FRAME) this.frame(joined.slice(at, at + FRAME));
    this.rest = joined.slice(at);
  }

  private frame(audio: Float32Array): void {
    const level = loudness(audio);
    this.count += 1;
    this.listenToRoom(level);
    const isLoud = level > Math.max(LEAST_LEVEL, this.noise * ABOVE_NOISE);
    this.frames.push({ audio, level });
    this.loud = isLoud ? this.loud + 1 : 0;
    this.quiet = isLoud ? 0 : this.quiet + 1;

    if (!this.speaking) {
      const lead = Math.ceil(this.options.leadMs / FRAME_MS);
      if (this.loud >= 3) {
        this.speaking = true;
        this.voiced = this.loud;
        this.onSpeaking(true);
      } else if (this.frames.length > lead) this.frames.shift();
      return;
    }
    if (isLoud) this.voiced += 1;
    if (this.quiet * FRAME_MS >= this.options.pauseMs) this.end();
    else if (this.frames.length * FRAME_MS >= this.options.longestMs) this.splitAtQuietest();
  }

  /** The quietest tenth of the last few seconds is taken to be the room. */
  private listenToRoom(level: number): void {
    this.recent.push(level);
    if (this.recent.length > 250) this.recent.shift();
    if (this.count % 10 === 0 || this.count < 10) {
      const sorted = [...this.recent].sort((a, b) => a - b);
      // Someone may begin speaking at once, so the first second says little about the room.
      this.noise = Math.min(sorted[Math.floor(sorted.length / 10)]!, this.count < 50 ? 0.004 : this.options.loudestNoise);
    }
  }

  private send(frames: { audio: Float32Array }[], endsAt: number): void {
    const audio = new Float32Array(frames.length * FRAME);
    frames.forEach((f, i) => audio.set(f.audio, i * FRAME));
    this.onSegment({ audio, start: Math.round((endsAt - frames.length) * FRAME_MS), end: Math.round(endsAt * FRAME_MS) });
  }

  private end(): void {
    const isLongEnough = this.voiced * FRAME_MS >= this.options.shortestMs;
    // A little of the silence is kept, which recognisers do better with.
    const spare = Math.max(0, this.quiet - 12);
    if (isLongEnough) this.send(this.frames.slice(0, this.frames.length - spare), this.count - spare);
    this.frames = [];
    this.speaking = false;
    this.loud = this.voiced = 0;
    this.onSpeaking(false);
  }

  /** Someone who doesn't pause is cut at the quietest moment of the last third. */
  private splitAtQuietest(): void {
    const from = Math.floor((this.frames.length * 2) / 3);
    let best = from;
    for (let i = from; i < this.frames.length - 2; i += 1) {
      const level = (k: number) => this.frames[k]!.level + this.frames[k + 1]!.level + this.frames[k + 2]!.level;
      if (level(i) < level(best)) best = i;
    }
    const kept = this.frames.slice(best + 1);
    this.send(this.frames.slice(0, best + 1), this.count - kept.length);
    this.frames = kept;
    this.voiced = kept.length;
  }

  /** The microphone has been turned off: whatever was being said is complete. */
  flush(): void {
    if (this.speaking) this.end();
    this.rest = new Float32Array(0);
    this.frames = [];
  }
}

/** Brings sound down to the rate the recogniser needs, keeping its place between pieces. */
export class Resampler {
  private readonly step: number;
  private readonly half: number;
  private history = new Float32Array(0);
  /** Position of the next output sample within the history. */
  private at: number;

  constructor(from: number, to = SAMPLE_RATE) {
    this.step = from / to;
    // Wide enough to take out what the lower rate can't carry, which would come back as noise.
    this.half = Math.ceil(8 * Math.max(1, this.step));
    this.at = this.half;
    this.history = new Float32Array(this.half);
  }

  push(input: Float32Array): Float32Array {
    if (this.step === 1) return input;
    const data = new Float32Array(this.history.length + input.length);
    data.set(this.history);
    data.set(input, this.history.length);
    const cutoff = Math.min(1, 1 / this.step) * 0.95;
    const out: number[] = [];
    for (; this.at + this.half < data.length; this.at += this.step) {
      const centre = Math.floor(this.at);
      let sum = 0;
      let total = 0;
      for (let k = centre - this.half + 1; k <= centre + this.half; k += 1) {
        const d = k - this.at;
        const x = Math.PI * d * cutoff;
        const weight = (Math.abs(x) < 1e-9 ? 1 : Math.sin(x) / x) * (0.5 + 0.5 * Math.cos((Math.PI * d) / (this.half + 1)));
        sum += (data[k] ?? 0) * weight;
        total += weight;
      }
      out.push(sum / total);
    }
    const keep = Math.max(0, Math.floor(this.at) - this.half);
    this.history = data.slice(keep);
    this.at -= keep;
    return Float32Array.from(out);
  }
}
