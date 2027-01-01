"use client";

import { memo, useEffect, useRef, useState } from "react";
import type { LaidOutDocument, Op } from "@/lib/document/ops";
import { turnedBy } from "@/components/visualisation/scene-svg";

const r = (n: number) => Math.round(n * 100) / 100;
const paint = (op: { fill?: string; fillOpacity?: number; isEvenOdd?: boolean; stroke?: string; strokeOpacity?: number; strokeWidth?: number; dash?: number[]; hasRoundEnds?: boolean }) => ({
  fill: op.fill ?? "none", fillOpacity: op.fillOpacity, fillRule: op.isEvenOdd ? ("evenodd" as const) : undefined, stroke: op.stroke, strokeOpacity: op.strokeOpacity, strokeWidth: op.strokeWidth, strokeDasharray: op.dash?.join(" "), strokeLinejoin: "round" as const, strokeLinecap: op.hasRoundEnds ? ("round" as const) : undefined,
});

function Drawn({ op, id }: { op: Op; id: string }) {
  switch (op.op) {
    case "text":
      return <text x={r(op.x)} y={r(op.y)} fontSize={r(op.size)} fill={op.color} style={{ fontFamily: `"${op.font}"`, fontKerning: "none", whiteSpace: "pre" }}>{op.text}</text>;
    case "glyph": {
      const outline = <path d={op.d} fill={op.color} transform={`matrix(${op.matrix.join(" ")})`} />;
      if (!op.clip) return outline;
      return (
        <>
          <clipPath id={id}><rect {...op.clip} /></clipPath>
          <g clipPath={`url(#${id})`}>{outline}</g>
        </>
      );
    }
    case "path":
      return <path d={op.lines.map((line) => `M${line.map(([x, y]) => `${r(x)} ${r(y)}`).join("L")}${op.closed ? "Z" : ""}`).join("")} {...paint(op)} />;
    case "rect":
      return <rect x={op.x} y={op.y} width={op.width} height={op.height} {...paint(op)} />;
    case "circle":
      return <circle cx={op.x} cy={op.y} r={op.radius} {...paint(op)} />;
    case "image":
      return <image x={op.x} y={op.y} width={op.width} height={op.height} href={op.href} preserveAspectRatio="none" opacity={op.opacity} transform={turnedBy(op)} />;
    case "group":
      return (
        <svg x={op.x} y={op.y} width={op.width} height={op.height} viewBox={`${op.x} ${op.y} ${op.width} ${op.height}`} role="img" aria-label={op.label}>
          {op.ops.map((inner, i) => <Drawn key={i} op={inner} id={`${id}-${i}`} />)}
        </svg>
      );
  }
}

/** A page as it will be in the PDF, drawn once it comes near the screen. */
export const PagePreview = memo(function PagePreview({ document: { pages, width, height }, index }: { document: LaidOutDocument; index: number }) {
  const frame = useRef<HTMLLIElement>(null);
  const [near, setNear] = useState(index < 2);
  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const sight = new IntersectionObserver(([entry]) => entry?.isIntersecting && setNear(true), { rootMargin: "600px", scrollMargin: "600px" } as IntersectionObserverInit);
    sight.observe(node);
    return () => sight.disconnect();
  }, []);
  return (
    <li ref={frame} aria-label={`Page ${index + 1}`} className="mx-auto w-full max-w-[38rem] border border-line bg-white shadow-sm" style={{ aspectRatio: `${width} / ${height}` }}>
      {near && (
        <svg viewBox={`0 0 ${width} ${height}`} className="block w-full">
          {pages[index]!.map((op, i) => <Drawn key={i} op={op} id={`page-${index}-${i}`} />)}
        </svg>
      )}
    </li>
  );
});
