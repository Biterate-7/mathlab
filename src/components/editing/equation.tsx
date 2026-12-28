"use client";

import { shortened } from "@/lib/sketch/describe";
import { MathStatic } from "@/components/math/math-static";

/** An equation on one line. One in many pieces is named instead, since a row of tiny cases can’t be read. */
export function ShortEquation({ latex }: { latex: string }) {
  const { latex: shown, pieces } = shortened(latex);
  return (
    <>
      <MathStatic latex={shown} />
      {pieces !== null && <span className="ml-1.5 text-muted">in {pieces} pieces</span>}
    </>
  );
}
