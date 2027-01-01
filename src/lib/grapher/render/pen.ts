/**
 * What the graph is drawn with: the part of a canvas's drawing commands that is
 * needed, so that the same code can also write a vector file.
 */
export interface Pen {
  save(): void;
  restore(): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, r: number, from: number, to: number, isBackwards?: boolean): void;
  rect(x: number, y: number, w: number, h: number): void;
  stroke(): void;
  fill(rule?: "nonzero" | "evenodd"): void;
  clip(rule?: "nonzero" | "evenodd"): void;
  setLineDash(pattern: number[]): void;
  fillText(text: string, x: number, y: number): void;
  strokeText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  drawImage(image: CanvasImageSource, x: number, y: number, w: number, h: number): void;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  fillStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineCap: "butt" | "round" | "square";
  lineJoin: "bevel" | "round" | "miter";
  globalAlpha: number;
  font: string;
  textAlign: "left" | "right" | "center" | "start" | "end";
  textBaseline: "top" | "middle" | "bottom" | "alphabetic" | "hanging" | "ideographic";
}

interface State {
  strokeStyle: string; fillStyle: string; lineWidth: number; lineCap: Pen["lineCap"]; lineJoin: Pen["lineJoin"]; globalAlpha: number; font: string; textAlign: Pen["textAlign"]; textBaseline: Pen["textBaseline"];
  dash: number[];
  /** Groups opened since the last save, which have to be closed again. */
  groups: number;
}
const START: State = { strokeStyle: "#000", fillStyle: "#000", lineWidth: 1, lineCap: "butt", lineJoin: "miter", globalAlpha: 1, font: "10px sans-serif", textAlign: "left", textBaseline: "alphabetic", dash: [], groups: 0 };
const n = (v: number): string => String(Math.round(v * 100) / 100);
const escaped = (text: string): string => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Writes what is drawn as SVG. */
export class SvgPen implements Pen {
  private readonly out: string[] = [];
  private path = "";
  private state: State = { ...START };
  private readonly stack: State[] = [];
  private clips = 0;

  constructor(private readonly width: number, private readonly height: number, private readonly measure: (text: string, font: string) => number, private readonly sourceOf: (image: CanvasImageSource) => string = () => "") {}

  toString(title: string): string {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(this.width)}" height="${n(this.height)}" viewBox="0 0 ${n(this.width)} ${n(this.height)}" role="img"><title>${escaped(title)}</title>${this.out.join("")}</svg>`;
  }
  save(): void {
    this.stack.push({ ...this.state });
    this.state = { ...this.state, groups: 0 };
  }
  restore(): void {
    this.out.push("</g>".repeat(this.state.groups));
    this.state = this.stack.pop() ?? { ...START };
  }
  private open(attributes: string): void {
    this.out.push(`<g ${attributes}>`);
    this.state.groups += 1;
  }
  beginPath(): void { this.path = ""; }
  closePath(): void { this.path += "Z"; }
  moveTo(x: number, y: number): void { this.path += `M${n(x)} ${n(y)}`; }
  lineTo(x: number, y: number): void { this.path += `L${n(x)} ${n(y)}`; }
  rect(x: number, y: number, w: number, h: number): void { this.path += `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`; }
  arc(x: number, y: number, r: number, from: number, to: number, isBackwards = false): void {
    const turn = 2 * Math.PI;
    const raw = isBackwards ? from - to : to - from;
    const sweep = Math.abs(raw) >= turn ? turn : ((raw % turn) + turn) % turn;
    const at = (a: number) => `${n(x + r * Math.cos(a))} ${n(y + r * Math.sin(a))}`;
    const way = isBackwards ? -1 : 1;
    this.path += `${this.path === "" || this.path.endsWith("Z") ? "M" : "L"}${at(from)}`;
    // An arc all the way round starts and ends at one place, so it is written as two halves.
    for (const part of sweep > Math.PI ? [sweep / 2, sweep] : [sweep]) this.path += `A${n(r)} ${n(r)} 0 0 ${isBackwards ? 0 : 1} ${at(from + way * part)}`;
  }
  private get faded(): string {
    return this.state.globalAlpha < 1 ? ` opacity="${n(this.state.globalAlpha)}"` : "";
  }
  private get outline(): string {
    const { strokeStyle, lineWidth, lineCap, lineJoin, dash } = this.state;
    return `stroke="${strokeStyle}" stroke-width="${n(lineWidth)}"${lineCap === "butt" ? "" : ` stroke-linecap="${lineCap}"`}${lineJoin === "miter" ? "" : ` stroke-linejoin="${lineJoin}"`}${dash.length ? ` stroke-dasharray="${dash.map(n).join(" ")}"` : ""}`;
  }
  stroke(): void {
    if (this.path) this.out.push(`<path d="${this.path}" fill="none" ${this.outline}${this.faded}/>`);
  }
  fill(rule: "nonzero" | "evenodd" = "nonzero"): void {
    if (this.path) this.out.push(`<path d="${this.path}" fill="${this.state.fillStyle}"${rule === "evenodd" ? ' fill-rule="evenodd"' : ""}${this.faded}/>`);
  }
  clip(rule: "nonzero" | "evenodd" = "nonzero"): void {
    this.clips += 1;
    this.out.push(`<clipPath id="c${this.clips}"><path d="${this.path}"${rule === "evenodd" ? ' clip-rule="evenodd"' : ""}/></clipPath>`);
    this.open(`clip-path="url(#c${this.clips})"`);
  }
  setLineDash(pattern: number[]): void { this.state.dash = pattern; }
  private text(text: string, x: number, y: number, how: string): void {
    const { font, textAlign, textBaseline } = this.state;
    const [, weight, size, family] = /^(?:(\S+) )?([\d.]+)px (.+)$/.exec(font) ?? [null, undefined, "12", "sans-serif"];
    const anchor = { left: "", start: "", center: ' text-anchor="middle"', right: ' text-anchor="end"', end: ' text-anchor="end"' }[textAlign];
    // Written as a shift, since programs disagree about dominant-baseline.
    const down = Number(size) * ({ top: 0.8, hanging: 0.8, middle: 0.35, bottom: -0.2, alphabetic: 0, ideographic: 0 }[textBaseline]);
    this.out.push(`<text x="${n(x)}" y="${n(y + down)}" font-size="${size}" font-family="${escaped(family!)}"${weight ? ` font-weight="${weight}"` : ""}${anchor} ${how}${this.faded}>${escaped(text)}</text>`);
  }
  fillText(text: string, x: number, y: number): void { this.text(text, x, y, `fill="${this.state.fillStyle}"`); }
  strokeText(text: string, x: number, y: number): void { this.text(text, x, y, `fill="none" ${this.outline}`); }
  measureText(text: string): { width: number } { return { width: this.measure(text, this.state.font) }; }
  translate(x: number, y: number): void { this.open(`transform="translate(${n(x)} ${n(y)})"`); }
  rotate(angle: number): void { this.open(`transform="rotate(${n((angle * 180) / Math.PI)})"`); }
  drawImage(image: CanvasImageSource, x: number, y: number, w: number, h: number): void {
    const source = this.sourceOf(image);
    if (source) this.out.push(`<image x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" preserveAspectRatio="none" href="${escaped(source)}"${this.faded}/>`);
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
