import { readConfig } from "./config";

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

const THIS_COMPUTER = ["localhost", "127.0.0.1", "[::1]"];

/**
 * Whether a request comes from one of MathLab's own pages. The name it was sent
 * to has to be known, or another site could point its own name at this computer
 * and pass for MathLab. Forwarding headers are not believed, since anyone can
 * write them.
 *
 * This keeps other websites out. It is not a sign-in: a program that can reach
 * the server can send any headers it likes.
 */
export function isSameOrigin(request: Request, hosts: string[] = readConfig().hosts): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const host = request.headers.get("host")?.toLowerCase();
  if (!host) return false;
  try {
    const { hostname } = new URL(`http://${host}`);
    if (!THIS_COMPUTER.includes(hostname) && !hosts.includes(hostname)) return false;
    const origin = request.headers.get("origin");
    return origin ? new URL(origin).host === host : site === "same-origin";
  } catch {
    return false;
  }
}

/** Reads a body, giving up as soon as it is too big or too slow, so that it never fills the memory. */
export async function readBody(request: Request, limit: { bytes: number; ms: number }): Promise<{ text: string } | { refused: "too-large" | "too-slow" }> {
  if (Number(request.headers.get("content-length")) > limit.bytes) return { refused: "too-large" };
  const reader = request.body?.getReader();
  if (!reader) return { text: "" };
  let slow = false;
  // Cancelling also ends a read that is waiting.
  const timer = setTimeout(() => {
    slow = true;
    void reader.cancel().catch(() => {});
  }, limit.ms);
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (slow) return { refused: "too-slow" };
      if (done) return { text: text + decoder.decode() };
      bytes += value.byteLength;
      if (bytes > limit.bytes) {
        void reader.cancel().catch(() => {});
        return { refused: "too-large" };
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    clearTimeout(timer);
  }
}
