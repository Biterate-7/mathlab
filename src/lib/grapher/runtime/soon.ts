/** Longer than a frame, for when a page out of sight gets no frames at all. */
const FALLBACK_MS = 120;

/** Runs something once before the next frame, however often it is asked for. */
export function onceAFrame(run: () => void): { (): void; cancel(): void } {
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    if (frame) cancelAnimationFrame(frame);
    clearTimeout(timer);
    frame = 0;
    timer = undefined;
  };
  const go = () => {
    cancel();
    run();
  };
  const ask = () => {
    if (timer !== undefined) return;
    if (typeof requestAnimationFrame === "function") frame = requestAnimationFrame(go);
    timer = setTimeout(go, FALLBACK_MS);
  };
  return Object.assign(ask, { cancel });
}
