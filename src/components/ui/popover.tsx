"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

export type Anchor = Element | DOMRect;

const GAP = 4;
const MARGIN = 8;

const rectOf = (anchor: Anchor) => (anchor instanceof Element ? anchor.getBoundingClientRect() : anchor);

/**
 * A floating panel in the browser's top layer, so no scroll container can clip
 * it. "auto" closes on Escape or an outside click; "manual" leaves that to the
 * owner.
 */
export function Popover({
  anchor,
  onClose,
  mode = "auto",
  align = "start",
  className = "",
  children,
}: {
  anchor: Anchor;
  onClose(): void;
  mode?: "auto" | "manual";
  align?: "start" | "end";
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    const place = () => {
      const target = rectOf(anchor);
      const { offsetWidth: width, offsetHeight: height } = panel;
      const below = target.bottom + GAP;
      const fitsBelow = below + height <= innerHeight - MARGIN;
      const top = fitsBelow ? below : Math.max(MARGIN, target.top - GAP - height);
      const start = align === "start" ? target.left : target.right - width;
      panel.style.top = `${top}px`;
      panel.style.left = `${Math.max(MARGIN, Math.min(start, innerWidth - width - MARGIN))}px`;
    };
    panel.showPopover();
    place();
    panel.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onToggle = (event: Event) => {
      if ((event as ToggleEvent).newState === "closed") close.current();
    };
    const observer = new ResizeObserver(place);
    observer.observe(panel);
    panel.addEventListener("toggle", onToggle);
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    return () => {
      observer.disconnect();
      panel.removeEventListener("toggle", onToggle);
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
    };
  }, [anchor, align]);

  return (
    <div
      ref={ref}
      popover={mode}
      className={`elevated rounded-lg border border-line bg-canvas shadow-pop ${className}`}
    >
      {children}
    </div>
  );
}
