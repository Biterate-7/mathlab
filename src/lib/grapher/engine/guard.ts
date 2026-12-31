/**
 * Keeps long work from freezing anything. Loops report what they do here, and
 * once the time allowed has passed the work stops with a problem to show. A
 * graph may come from someone else, so every loop whose length an expression
 * decides has to report.
 */
export class TooSlow extends Error {
  constructor() {
    super("This takes too long to work out, so it was stopped.");
    this.name = "TooSlow";
  }
}

/** The most that work without a limit of its own may take before anything else gets a turn. */
const UNLIMITED = 2500;

let deadline = Infinity;
let since = 0;
/** When the work now going on without a limit was first noticed. */
let began: number | null = null;

export function tick(steps = 1): void {
  since += steps;
  if (since < 4096) return;
  since = 0;
  const now = performance.now();
  if (deadline === Infinity && began === null) {
    began = now;
    // Runs as soon as the work is over and the page is free again.
    queueMicrotask(() => {
      began = null;
    });
  }
  if (now > (deadline === Infinity ? began! + UNLIMITED : deadline)) throw new TooSlow();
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
/** The same, with something else to go on with if it takes too long. */
export function unlessSlow<T, U>(ms: number, run: () => T, otherwise: U): T | U {
  try {
    return withLimit(ms, run);
  } catch (error) {
    if (error instanceof TooSlow) return otherwise;
    throw error;
  }
}
