"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useHands } from "@/lib/hands";
import { PRESS, pressId } from "@/lib/hands/presses";

/** A button that can be clicked, or pointed at and pinched. It lights up while a hand points at it. */
export function HandPress({ name, className = "", children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { name: string; children: ReactNode }) {
  const isUnder = useHands((s) => s.over?.id === pressId(name));
  return (
    <button type="button" {...{ [PRESS]: name }} className={`${className} ${isUnder ? "ring-2 ring-[#8fbdf2]" : ""}`} {...props}>
      {children}
    </button>
  );
}
