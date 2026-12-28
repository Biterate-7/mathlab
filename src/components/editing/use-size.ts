"use client";

import { useEffect, useState, type RefObject } from "react";

/** How large a box is on screen, in pixels. */
export function useSize(frame: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 1, height: 1 });
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth || 1, height: element.clientHeight || 1 }));
    observer.observe(element);
    return () => observer.disconnect();
  }, [frame]);
  return size;
}
