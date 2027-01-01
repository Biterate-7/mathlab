/**
 * What is on each page, as plain drawing instructions in points from the top
 * left. The preview and the PDF are both made from these, so they agree.
 */
export type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];

export type Op =
  /** `y` is the baseline. `font` names a loaded font file. */
  | { op: "text"; x: number; y: number; text: string; font: string; size: number; color: string }
  /** An outline of a letter or symbol in a formula. The same outline is stored once however often it is used. */
  | { op: "glyph"; d: string; matrix: Matrix; color: string; clip?: { x: number; y: number; width: number; height: number } }
  | { op: "path"; lines: [number, number][][]; closed?: boolean; fill?: string; fillOpacity?: number; isEvenOdd?: boolean; stroke?: string; strokeOpacity?: number; strokeWidth?: number; dash?: number[]; hasRoundEnds?: boolean }
  | { op: "rect"; x: number; y: number; width: number; height: number; fill?: string; fillOpacity?: number; stroke?: string; strokeWidth?: number; dash?: number[] }
  | { op: "circle"; x: number; y: number; radius: number; fill?: string; fillOpacity?: number; stroke?: string; strokeOpacity?: number; strokeWidth?: number }
  | { op: "image"; x: number; y: number; width: number; height: number; href: string; angle?: number; opacity?: number }
  /** Everything inside is cut off at the frame. */
  | { op: "group"; x: number; y: number; width: number; height: number; label: string; ops: Op[] };

export interface LaidOutDocument {
  title: string;
  width: number;
  height: number;
  pages: Op[][];
  /** Where each notebook page starts, for the PDF's outline. */
  outline: { title: string; page: number }[];
  /** Things the person should know before sending this to someone. */
  warnings: string[];
  createdAt: number;
}

export const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
