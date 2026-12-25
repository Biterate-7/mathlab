/** Allows so many events in any one minute, and so many at once. */
export class RateLimiter {
  private readonly recent: number[] = [];
  private running = 0;

  constructor(
    private readonly perMinute: () => number,
    private readonly atOnce = 6,
    private readonly now: () => number = Date.now,
  ) {}

  /** Returns a function to call when the work is over, or null if there is no room. */
  enter(): (() => void) | null {
    const cutoff = this.now() - 60_000;
    while (this.recent.length > 0 && this.recent[0]! <= cutoff) this.recent.shift();
    if (this.recent.length >= this.perMinute() || this.running >= this.atOnce) return null;
    this.recent.push(this.now());
    this.running += 1;
    let left = false;
    return () => {
      if (!left) this.running -= 1;
      left = true;
    };
  }
}

/** Only MathLab's own pages may spend this server's Claude allowance. */
export function isSameOrigin(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const origin = request.headers.get("origin");
  if (!origin) return site === "same-origin";
  try {
    return new URL(origin).host === (request.headers.get("x-forwarded-host") ?? request.headers.get("host"));
  } catch {
    return false;
  }
}
