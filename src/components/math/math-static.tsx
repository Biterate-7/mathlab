"use client";

import { memo, useMemo } from "react";
import { spelledOut } from "@/lib/notation/macros";
import { useMathLive } from "./mathlive";

/** Typeset, read-only mathematics. MathLive escapes its input. */
export const MathStatic = memo(function MathStatic({
  latex,
  display = false,
  className = "",
}: {
  latex: string;
  display?: boolean;
  className?: string;
}) {
  const mathlive = useMathLive();
  const markup = useMemo(
    () => mathlive?.convertLatexToMarkup(spelledOut(latex), { defaultMode: display ? "math" : "inline-math" }),
    [mathlive, latex, display],
  );
  if (markup === undefined) return <span className={`text-faint ${className}`}>{latex}</span>;
  return (
    <span className={className}>
      <span aria-hidden dangerouslySetInnerHTML={{ __html: markup }} />
      <span className="sr-only">{latex}</span>
    </span>
  );
});
