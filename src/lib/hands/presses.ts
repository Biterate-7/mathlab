import type { Handle } from "./handles";

/** Marks a button that hands can press by pointing at it and pinching. */
export const PRESS = "data-hand";
export const pressId = (name: string) => `press:${name}`;

/**
 * The buttons over a graph that hands can press, placed as they are over it.
 * Only the few that belong to working with hands are marked, so a hand can’t
 * reach the rest of the app by mistake.
 */
export function pressesOver(graph: HTMLElement): Handle[] {
  const box = graph.getBoundingClientRect();
  return [...document.querySelectorAll<HTMLElement>(`[${PRESS}]`)].flatMap((button): Handle[] => {
    const at = button.getBoundingClientRect();
    if (at.width === 0 || button.matches(":disabled") || button.closest("[inert]")) return [];
    const [left, top] = [at.left - box.left, at.top - box.top];
    return [{
      id: pressId(button.getAttribute(PRESS)!),
      label: button.getAttribute("aria-label") ?? button.textContent?.trim() ?? "",
      look: "press",
      spot: { left: left + at.width / 2, top: top + at.height / 2 },
      distance: (spot) => Math.hypot(Math.max(left - spot.left, 0, spot.left - left - at.width), Math.max(top - spot.top, 0, spot.top - top - at.height)),
      grab() {
        button.click();
        return null;
      },
    }];
  });
}
