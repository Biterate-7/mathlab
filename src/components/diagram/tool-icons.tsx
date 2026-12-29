import type { ToolId } from "@/lib/diagram/tools";

/** Drawn on a square of 20. A filled dot is a point that is chosen, and a dashed line is what was there already. */
interface Drawing {
  d?: string;
  dashed?: string;
  dots?: [number, number][];
  tint?: string;
}

const CIRCLE = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const FRAME = "M3 5h14v10h-14z";

const DRAWINGS: Record<ToolId, Drawing> = {
  point: { dots: [[10, 10]] },
  midpoint: { d: "M3 15L17 5", dots: [[10, 10]] },
  intersection: { d: "M3 4L17 16M3 16L17 4", dots: [[10, 10]] },
  centre: { d: "M10 3L17 16H3z", dots: [[10, 11.5]] },

  segment: { d: "M4 15L16 5", dots: [[4, 15], [16, 5]] },
  line: { d: "M2 17L18 3", dots: [[6.5, 13], [13.5, 7]] },
  ray: { d: "M4 15L18 3.5", dots: [[4, 15], [11.5, 8.8]] },
  vector: { d: "M4 16L16 4M16 4h-5.5M16 4v5.5" },
  "fixed-segment": { d: "M4 8H16M4 13H16M4 11v4M16 11v4", dots: [[4, 8], [16, 8]] },
  parallel: { d: "M3 13L13 3M7 17L17 7" },
  perpendicular: { d: "M3 16H17M10 16V3M10 12.5h3.5V16" },
  bisector: { d: "M4 16L17 16M4 16L9 4", dashed: "M4 16L16 7.5" },
  "perpendicular-bisector": { d: "M3 13H17M10 3V17", dots: [[3, 13], [17, 13]] },
  tangent: { d: `${CIRCLE(9, 12, 5)}M2 7H18`, dots: [[9, 7]] },
  secant: { d: `${CIRCLE(10, 11, 6)}M2 5L18 13`, dots: [[5.8, 6.9], [15.8, 11.9]] },

  triangle: { d: "M9 4L17 16H3z" },
  "right-triangle": { d: "M4 4V16H17zM4 12.5H7.5V16" },
  equilateral: { d: "M10 3.5L17.5 16.5H2.5zM5.4 9.3l2 1.2M14.6 9.3l-2 1.2M10 15.3v2.4" },
  rectangle: { d: FRAME },
  square: { d: "M4 4h12v12H4z" },
  parallelogram: { d: "M6.5 5H18L13.5 15H2z" },
  polygon: { d: "M4 7L11 3L17 9L13 16H5z" },
  "regular-polygon": { d: "M10 3L16.8 7.9L14.2 16H5.8L3.2 7.9z" },
  circle: { d: CIRCLE(10, 10, 7), dots: [[10, 10]] },
  "circle-radius": { d: `${CIRCLE(10, 10, 7)}M10 10L15 5.1`, dots: [[10, 10]] },
  ellipse: { d: "M2.5 10a7.5 4.8 0 1 0 15 0a7.5 4.8 0 1 0 -15 0" },
  arc: { d: "M16 15A12 12 0 0 0 4 4", dots: [[16, 15], [4, 4]] },
  sector: { d: "M4 16H16A12 12 0 0 0 4 4z" },
  circumcircle: { d: `${CIRCLE(10, 10, 7)}M10 3L16 13.6H4z` },
  incircle: { d: `M10 3L18 17H2z${CIRCLE(10, 12.6, 4.2)}` },

  angle: { d: "M16 16H4L13 4M10 16A6 6 0 0 0 7.6 11.2" },
  "reflex-angle": { d: "M17 10H10L15 4M14 10A4 4 0 1 1 12.6 6.9" },
  "angle-size": { d: "M16 16H4L13 4M9.5 16A5.5 5.5 0 0 0 7.3 11.6M16.5 5.2a1.5 1.5 0 1 0 .01 0" },
  "right-angle": { d: "M4 3V16H17M4 11h5v5" },

  length: { d: "M3 10H17M3 6.5v7M17 6.5v7M6 8L4 10l2 2M14 8l2 2l-2 2" },
  gradient: { d: "M4 16L16 5", dashed: "M4 16H16V5" },
  area: { d: FRAME, tint: FRAME },
  perimeter: { d: "M5 7h10v7H5z", dashed: "M2.5 4.5h15v12h-15z" },
  coordinates: { d: "M4 3V16H17", dashed: "M4 8H12M12 8V16", dots: [[12, 8]] },

  equal: { d: "M3 6H17M3 14H17M10 4v4M10 12v4" },
  "make-parallel": { d: "M3 6H17M3 14H17M9 4l2.4 2L9 8M9 12l2.4 2L9 16" },
  "make-perpendicular": { d: "M3 16H17M7 16V3M7 12h4v4" },
  horizontal: { d: "M3 10H17M3 7v6M17 7v6" },
  vertical: { d: "M10 3V17M7 3h6M7 17h6" },
  "fix-length": { d: "M3 15H17M3 12.5v5M17 12.5v5M7 9V6.5a3 3 0 0 1 6 0V9M6 9h8" },
  "fix-angle": { d: "M17 17H3L9 6M12.5 9V6.5a2 2 0 0 1 4 0V9M11.5 9h6M8 17a5 5 0 0 0-2.5-4.4" },

  translate: { d: "M2.5 16L5.5 9L8.5 16z", dashed: "M11.5 9L14.5 2L17.5 9z" },
  rotate: { d: "M15.5 6.5A7 7 0 1 0 17 10M17 3v4h-4", dots: [[10, 10]] },
  reflect: { d: "M7 5V15H2z", dashed: "M13 5V15H18zM10 2V18" },
  enlarge: { d: "M3 17V12H8V17z", dashed: "M3 17V4H16V17z" },
  symmetry: { d: "M10 5L16 15H4z", dashed: "M10 2V18" },
  compare: { d: "M2.5 15L6 8L9.5 15zM12 15L14.5 10L17 15z" },

  shade: { d: FRAME, tint: "M3 5h7v10h-7z", dashed: "M10 5v10" },
  divide: { d: `${FRAME}M6.5 5v10M10 5v10M13.5 5v10` },
  cut: { d: FRAME, dashed: "M5 18L15 2" },
};

export function ToolIcon({ id, size = 18 }: { id: ToolId; size?: number }) {
  const { d, dashed, dots, tint } = DRAWINGS[id];
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {tint && <path d={tint} fill="currentColor" fillOpacity={0.25} stroke="none" />}
      {d && <path d={d} />}
      {dashed && <path d={dashed} strokeDasharray="1.8 2.4" />}
      {dots?.map(([x, y]) => <circle key={`${x},${y}`} cx={x} cy={y} r={1.9} fill="currentColor" stroke="none" />)}
    </svg>
  );
}
