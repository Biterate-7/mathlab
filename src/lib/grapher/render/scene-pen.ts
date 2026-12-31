import type { SceneItem, Spot } from "@/lib/visualisation/scene";
import type { Pen } from "./pen";

type Rule = "nonzero" | "evenodd";
interface State {
  strokeStyle: string; fillStyle: string; lineWidth: number; lineCap: Pen["lineCap"]; lineJoin: Pen["lineJoin"]; globalAlpha: number; font: string; textAlign: Pen["textAlign"]; textBaseline: Pen["textBaseline"];
  dash: number[];
  /** Outlines that lines are cut off at, if there are any. */
  inside: Spot[][] | null;
  x: number;
  y: number;
  angle: number;
}
const START: State = { strokeStyle: "#000000", fillStyle: "#000000", lineWidth: 1, lineCap: "butt", lineJoin: "miter", globalAlpha: 1, font: "10px sans-serif", textAlign: "left", textBaseline: "alphabetic", dash: [], inside: null, x: 0, y: 0, angle: 0 };

/** About how wide text is, where there is no browser to ask. */
const roughly = (text: string, font: string): number => text.length * 0.55 * Number(/([\d.]+)px/.exec(font)?.[1] ?? 12);
let ruler: CanvasRenderingContext2D | null | undefined;
export function widthOf(text: string, font: string): number {
  ruler ??= typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  if (!ruler) return roughly(text, font);
  ruler.font = font;
  return ruler.measureText(text).width;
}

/**
 * Turns what is drawn into the parts of a scene, for an earlier version of a
 * page and for documents. Only what the painter does is catered for: pictures
 * are the only things that are turned, and lines the only things that are cut off.
 */
export class ScenePen implements Pen {
  readonly items: SceneItem[] = [];
  private lines: Spot[][] = [];
  /** Set while the path is one whole circle and nothing else. */
  private circle: { x: number; y: number; radius: number } | null = null;
  private state: State = { ...START };
  private readonly stack: State[] = [];
  private outlined: string | null = null;

  constructor(private readonly sourceOf: (image: CanvasImageSource) => string = () => "") {}

  save(): void { this.stack.push({ ...this.state }); }
  restore(): void { this.state = this.stack.pop() ?? { ...START }; }
  beginPath(): void {
    this.lines = [];
    this.circle = null;
  }
  closePath(): void {
    const line = this.lines.at(-1);
    if (line && line.length > 1) line.push(line[0]!);
  }
  moveTo(x: number, y: number): void {
    this.circle = null;
    this.lines.push([[x, y]]);
  }
  lineTo(x: number, y: number): void {
    const line = this.lines.at(-1);
    if (line) line.push([x, y]);
    else this.lines.push([[x, y]]);
  }
  rect(x: number, y: number, w: number, h: number): void {
    this.circle = null;
    this.lines.push([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]);
  }
  arc(x: number, y: number, r: number, from: number, to: number, isBackwards = false): void {
    const isWhole = Math.abs(to - from) >= 2 * Math.PI - 1e-9;
    if (isWhole && this.lines.length === 0) {
      this.circle = { x, y, radius: r };
      return;
    }
    const by = isBackwards ? -Math.abs(from - to) : to - from;
    for (let i = 0; i <= 48; i += 1) this.lineTo(x + r * Math.cos(from + (by * i) / 48), y + r * Math.sin(from + (by * i) / 48));
  }
  private get faded(): { strokeOpacity?: number } {
    return this.state.globalAlpha < 1 ? { strokeOpacity: this.state.globalAlpha } : {};
  }
  stroke(): void {
    const { strokeStyle: stroke, lineWidth: strokeWidth, lineCap, dash, inside } = this.state;
    if (this.circle) {
      this.items.push({ kind: "circle", ...this.circle, stroke, strokeWidth, ...this.faded });
      return;
    }
    const drawn = this.lines.filter((line) => line.length > 1);
    const lines = inside ? drawn.flatMap((line) => cut(line, inside)) : drawn;
    if (lines.length > 0) this.items.push({ kind: "path", lines, stroke, strokeWidth, ...this.faded, ...(dash.length > 0 ? { dash } : {}), ...(lineCap === "round" ? { hasRoundEnds: true } : {}) });
  }
  fill(rule: Rule = "nonzero"): void {
    const { fillStyle: fill, globalAlpha } = this.state;
    const faded = globalAlpha < 1 ? { fillOpacity: globalAlpha } : {};
    if (this.circle) this.items.push({ kind: "circle", ...this.circle, fill, ...faded });
    else if (this.lines.length > 0) this.items.push({ kind: "path", lines: this.lines.map((line) => [...line]), closed: true, fill, ...faded, ...(rule === "evenodd" ? { isEvenOdd: true } : {}) });
  }
  clip(): void { this.state.inside = this.lines.map((line) => [...line]); }
  setLineDash(pattern: number[]): void { this.state.dash = pattern; }
  strokeText(text: string): void { this.outlined = text; }
  fillText(text: string, x: number, y: number): void {
    const { font, textAlign, textBaseline, fillStyle: color } = this.state;
    const size = Number(/([\d.]+)px/.exec(font)?.[1] ?? 12);
    const down = size * ({ top: 0.8, hanging: 0.8, middle: 0.35, bottom: -0.2, alphabetic: 0, ideographic: 0 }[textBaseline]);
    const anchor = ({ left: "start", start: "start", center: "middle", right: "end", end: "end" } as const)[textAlign];
    this.items.push({ kind: "text", x, y: y + down, text, size, color, anchor, ...(this.outlined === text ? { halo: true } : {}) });
    this.outlined = null;
  }
  measureText(text: string): { width: number } { return { width: widthOf(text, this.state.font) }; }
  translate(x: number, y: number): void { [this.state.x, this.state.y] = [this.state.x + x, this.state.y + y]; }
  rotate(angle: number): void { this.state.angle += angle; }
  drawImage(image: CanvasImageSource, x: number, y: number, width: number, height: number): void {
    const href = this.sourceOf(image);
    const { globalAlpha: opacity, angle } = this.state;
    if (href) this.items.push({ kind: "image", x: this.state.x + x, y: this.state.y + y, width, height, href, ...(angle !== 0 ? { angle } : {}), ...(opacity < 1 ? { opacity } : {}) });
  }

  get strokeStyle(): string { return this.state.strokeStyle; }
  set strokeStyle(v: string | CanvasGradient | CanvasPattern) { this.state.strokeStyle = String(v); }
  get fillStyle(): string { return this.state.fillStyle; }
  set fillStyle(v: string | CanvasGradient | CanvasPattern) { this.state.fillStyle = String(v); }
  get lineWidth(): number { return this.state.lineWidth; }
  set lineWidth(v: number) { this.state.lineWidth = v; }
  get lineCap(): Pen["lineCap"] { return this.state.lineCap; }
  set lineCap(v: Pen["lineCap"]) { this.state.lineCap = v; }
  get lineJoin(): Pen["lineJoin"] { return this.state.lineJoin; }
  set lineJoin(v: Pen["lineJoin"]) { this.state.lineJoin = v; }
  get globalAlpha(): number { return this.state.globalAlpha; }
  set globalAlpha(v: number) { this.state.globalAlpha = v; }
  get font(): string { return this.state.font; }
  set font(v: string) { this.state.font = v; }
  get textAlign(): Pen["textAlign"] { return this.state.textAlign; }
  set textAlign(v: Pen["textAlign"]) { this.state.textAlign = v; }
  get textBaseline(): Pen["textBaseline"] { return this.state.textBaseline; }
  set textBaseline(v: Pen["textBaseline"]) { this.state.textBaseline = v; }
}

/** The parts of a line that lie inside some outlines, counting what is inside two of them as outside. */
function cut(line: Spot[], outlines: readonly Spot[][]): Spot[][] {
  const kept: Spot[][] = [];
  for (let i = 1; i < line.length; i += 1) {
    const [[ax, ay], [bx, by]] = [line[i - 1]!, line[i]!];
    const [dx, dy] = [bx - ax, by - ay];
    const crossings: number[] = [];
    for (const outline of outlines) for (let j = 0; j < outline.length; j += 1) {
      const [[px, py], [qx, qy]] = [outline[j]!, outline[(j + 1) % outline.length]!];
      // Which side of the line each end of this edge is on. An edge that only touches it counts once.
      const [p, q] = [dx * (py - ay) - dy * (px - ax), dx * (qy - ay) - dy * (qx - ax)];
      if (p < 0 === q < 0) continue;
      const [x, y] = [px + ((qx - px) * p) / (p - q), py + ((qy - py) * p) / (p - q)];
      crossings.push(Math.abs(dx) > Math.abs(dy) ? (x - ax) / dx : (y - ay) / dy);
    }
    crossings.sort((a, b) => a - b);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const [from, to] = [Math.max(0, crossings[k]!), Math.min(1, crossings[k + 1]!)];
      if (to > from) kept.push([[ax + dx * from, ay + dy * from], [ax + dx * to, ay + dy * to]]);
    }
  }
  return kept;
}
