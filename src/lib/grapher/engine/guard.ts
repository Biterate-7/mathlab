/**
 * Keeps long work from freezing anything. Loops report what they do here, and
 * once the time allowed has passed the work stops with a problem to show.
 */
export class TooSlow extends Error {
  constructor() {
    super("This takes too long to work out, so it was stopped.");
    this.name = "TooSlow";
  }
}

let deadline = Infinity;
let since = 0;

export function tick(steps = 1): void {
  since += steps;
  if (since < 4096) return;
  since = 0;
  if (performance.now() > deadline) throw new TooSlow();
}

/** Allows some milliseconds. Limits inside limits never lengthen the outer one. */
export function withLimit<T>(ms: number, run: () => T): T {
  const outer = deadline;
  deadline = Math.min(outer, performance.now() + ms);
  try {
    return run();
  } finally {
    deadline = outer;
  }
}
