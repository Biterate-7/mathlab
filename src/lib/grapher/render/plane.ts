import type { Pt, Shape } from "../engine/values";
import { GROUNDS, type Ground } from "../project/colors";
import type { GraphSettings, ShownSettings, Style, View } from "../project/model";
import type { Layer, Mark, Picture } from "../runtime/layers";
import { scaleOf, type Scale, type Size } from "../runtime/view";
import type { Fill } from "../sampling/area";
import type { Pen } from "./pen";
import { ticksFor, type Ticks } from "./ticks";

/** Everything the plane is drawn from. */
export interface Scene {
  view: View;
  size: Size;
  settings: ShownSettings;
  /** Steps set by hand, worked out, or null. */
  steps: { x: number | null; y: number | null };
  layers: readonly Layer[];
  pictures: readonly Picture[];
  imageOf(source: string): CanvasImageSource | null;
}
const FONT = '"Instrument Sans Variable", "Instrument Sans", ui-sans-serif, system-ui, sans-serif';
export const fontOf = (size: number, weight = ""): string => `${weight ? `${weight} ` : ""}${size}px ${FONT}`;

export function paintPlane(pen: Pen, scene: Scene): void {
  const { view, size, settings } = scene;
  const ground = GROUNDS[settings.theme];
  const scale = scaleOf(view, size);
  pen.globalAlpha = 1;
  pen.fillStyle = ground.paper;
  pen.beginPath();
  pen.rect(0, 0, size.width, size.height);
  pen.fill();
  pen.lineJoin = "round";
  pictures(pen, scene, scale, true);
  grid(pen, scene, scale, ground);
  pictures(pen, scene, scale, false);
  for (const layer of scene.layers) fills(pen, layer, scale);
  for (const layer of scene.layers) lines(pen, layer, scene, scale);
  for (const layer of scene.layers) marks(pen, layer, scale, ground);
  for (const layer of scene.layers) label(pen, layer, scene, scale, ground);
}

function pictures(pen: Pen, scene: Scene, scale: Scale, isBehind: boolean): void {
  for (const picture of scene.pictures) {
    if (picture.isBehind !== isBehind) continue;
    const image = scene.imageOf(picture.source);
    if (!image) continue;
    const [w, h] = [picture.width * scale.kx, picture.height * scale.ky];
    pen.save();
    pen.globalAlpha = picture.opacity;
    pen.translate(scale.toX(picture.x), scale.toY(picture.y));
    pen.rotate(-picture.angle);
    pen.drawImage(image, -w / 2, -h / 2, w, h);
    pen.restore();
  }
}

// ---------------------------------------------------------------- grid

/** Half a pixel off, so that a thin line fills one pixel instead of half of two. */
const crisp = (v: number): number => Math.round(v) + 0.5;

export const ticksOf = ({ view, size, settings, steps }: Pick<Scene, "view" | "size" | "steps"> & { settings: GraphSettings }): { x: Ticks; y: Ticks } => {
  const wish = { divisions: settings.divisions, isPi: settings.isPi && !settings.isDegrees };
  const apart = 78 * settings.textSize ** 0.5;
  return { x: ticksFor(view.x, size.width, { ...wish, step: steps.x }, apart), y: ticksFor(view.y, size.height, { ...wish, step: steps.y, isPi: false }, apart * 0.82) };
};

function grid(pen: Pen, scene: Scene, scale: Scale, ground: Ground): void {
  const { size, settings, view } = scene;
  const ticks = ticksOf(scene);
  const rule = (across: readonly number[], up: readonly number[], color: string) => {
    pen.strokeStyle = color;
    pen.lineWidth = 1;
    pen.beginPath();
    for (const x of across) {
      const px = crisp(scale.toX(x));
      pen.moveTo(px, 0);
      pen.lineTo(px, size.height);
    }
    for (const y of up) {
      const py = crisp(scale.toY(y));
      pen.moveTo(0, py);
      pen.lineTo(size.width, py);
    }
    pen.stroke();
  };
  pen.setLineDash([]);
  pen.lineCap = "butt";
  if (settings.grid === "all") rule(ticks.x.minor, ticks.y.minor, ground.minor);
  if (settings.grid === "all" || settings.grid === "major") rule(ticks.x.major, ticks.y.major, ground.major);
  if (settings.grid === "polar") polarGrid(pen, scene, scale, ground, ticks.x);
  if (settings.hasAxes) {
    pen.strokeStyle = ground.axis;
    pen.lineWidth = settings.theme === "contrast" ? 2 : 1.25;
    pen.beginPath();
    const [x0, y0] = [crisp(scale.toX(0)), crisp(scale.toY(0))];
    if (view.y[0] <= 0 && view.y[1] >= 0) {
      pen.moveTo(0, y0);
      pen.lineTo(size.width, y0);
      for (const x of ticks.x.major) if (settings.grid === "none") {
        pen.moveTo(crisp(scale.toX(x)), y0 - 4);
        pen.lineTo(crisp(scale.toX(x)), y0 + 4);
      }
    }
    if (view.x[0] <= 0 && view.x[1] >= 0) {
      pen.moveTo(x0, 0);
      pen.lineTo(x0, size.height);
      for (const y of ticks.y.major) if (settings.grid === "none") {
        pen.moveTo(x0 - 4, crisp(scale.toY(y)));
        pen.lineTo(x0 + 4, crisp(scale.toY(y)));
      }
    }
    pen.stroke();
    if (settings.hasArrows) {
      pen.fillStyle = ground.axis;
      if (view.y[0] <= 0 && view.y[1] >= 0) for (const [x, way] of [[size.width, 0], [0, Math.PI]] as const) arrowhead(pen, x, y0, way, 9);
      if (view.x[0] <= 0 && view.x[1] >= 0) for (const [y, way] of [[0, -Math.PI / 2], [size.height, Math.PI / 2]] as const) arrowhead(pen, x0, y, way, 9);
    }
  }
  if (settings.hasNumbers) numbers(pen, scene, scale, ground, ticks);
  names(pen, scene, scale, ground);
}

function numbers(pen: Pen, { size, settings }: Scene, scale: Scale, ground: Ground, ticks: { x: Ticks; y: Ticks }): void {
  const height = 12 * settings.textSize;
  pen.font = fontOf(height);
  pen.fillStyle = ground.text;
  pen.strokeStyle = ground.halo;
  pen.lineWidth = 3;
  const write = (text: string, x: number, y: number) => {
    pen.strokeText(text, x, y);
    pen.fillText(text, x, y);
  };
  const [x0, y0] = [scale.toX(0), scale.toY(0)];
  // Beside the axes where they can be seen, and along the nearest side where they can't.
  const below = Math.min(size.height - height - 6, Math.max(4, y0 + 6));
  pen.textAlign = "center";
  pen.textBaseline = "top";
  const isOriginSeen = settings.hasAxes && x0 >= 0 && x0 <= size.width && y0 >= 0 && y0 <= size.height;
  for (const x of ticks.x.major) {
    if (Math.abs(x) < ticks.x.step * 1e-9 && isOriginSeen) continue;
    const text = ticks.x.label(x);
    const [at, half] = [scale.toX(x), pen.measureText(text).width / 2];
    if (at - half > 2 && at + half < size.width - 2) write(text, at, below);
  }
  pen.textBaseline = "middle";
  const labels = ticks.y.major.map((y) => ticks.y.label(y));
  const widest = Math.max(0, ...labels.map((text) => pen.measureText(text).width));
  const isLeft = x0 - 8 - widest >= 2;
  pen.textAlign = isLeft ? "right" : "left";
  const beside = isLeft ? Math.min(size.width - 6, x0 - 8) : Math.max(6, x0 + 8);
  ticks.y.major.forEach((y, i) => {
    if (Math.abs(y) < ticks.y.step * 1e-9 && isOriginSeen) return;
    const at = scale.toY(y);
    if (at > height * 0.6 && at < size.height - height * 0.6) write(labels[i]!, beside, at);
  });
  if (isOriginSeen && settings.hasOrigin) {
    pen.textAlign = isLeft ? "right" : "left";
    pen.textBaseline = "top";
    write("0", isLeft ? x0 - 7 : x0 + 7, below);
  }
}

function names(pen: Pen, { size, settings }: Scene, scale: Scale, ground: Ground): void {
  const height = 14 * settings.textSize;
  pen.font = fontOf(height, "600");
  pen.fillStyle = ground.strong;
  pen.strokeStyle = ground.halo;
  pen.lineWidth = 4;
  const write = (text: string, x: number, y: number) => {
    pen.strokeText(text, x, y);
    pen.fillText(text, x, y);
  };
  const [x0, y0] = [Math.min(size.width - 14, Math.max(4, scale.toX(0))), Math.min(size.height - 12, Math.max(height + 14, scale.toY(0)))];
  if (settings.xLabel.trim()) {
    pen.textAlign = "right";
    pen.textBaseline = "bottom";
    write(settings.xLabel, size.width - 12, y0 - 7);
  }
  if (settings.yLabel.trim()) {
    const isRight = x0 + 12 + pen.measureText(settings.yLabel).width < size.width;
    pen.textAlign = isRight ? "left" : "right";
    pen.textBaseline = "top";
    write(settings.yLabel, isRight ? x0 + 10 : x0 - 10, 12);
  }
}

function polarGrid(pen: Pen, { view, size, settings }: Scene, scale: Scale, ground: Ground, ticks: Ticks): void {
  const far = Math.hypot(Math.max(...view.x.map(Math.abs)), Math.max(...view.y.map(Math.abs)));
  const [x0, y0] = [scale.toX(0), scale.toY(0)];
  const ring = (r: number) => {
    // With unequal scales a circle is an ellipse, so it is drawn as many short lines.
    for (let i = 0; i <= 120; i += 1) {
      const a = (i * Math.PI) / 60;
      const [x, y] = [x0 + r * scale.kx * Math.cos(a), y0 + r * scale.ky * Math.sin(a)];
      if (i === 0) pen.moveTo(x, y);
      else pen.lineTo(x, y);
    }
  };
  const count = Math.min(200, Math.ceil(far / ticks.step));
  const nearest = Math.max(0, view.x[0], -view.x[1], view.y[0], -view.y[1]);
  const first = Math.max(1, Math.floor(nearest / ticks.step));
  for (const [color, isMajor] of [[ground.minor, false], [ground.major, true]] as const) {
    pen.strokeStyle = color;
    pen.lineWidth = 1;
    pen.beginPath();
    for (let k = first; k <= Math.min(first + 200, Math.ceil(far / ticks.step)); k += 1) if (isMajor) ring(k * ticks.step);
      else if (count < 60) ring((k - 0.5) * ticks.step);
    for (let k = 0; k < 24; k += 1) if ((k % 2 === 0) === isMajor) {
      const a = (k * Math.PI) / 12;
      pen.moveTo(x0, y0);
      pen.lineTo(x0 + far * scale.kx * Math.cos(a), y0 - far * scale.ky * Math.sin(a));
    }
    pen.stroke();
  }
  if (!settings.hasNumbers || x0 < 0 || x0 > size.width || y0 < 0 || y0 > size.height) return;
  // Angles go round the edge of what can be seen.
  const height = 12 * settings.textSize;
  const angles = settings.isDegrees ? (k: number) => `${k * 30}°` : (k: number) => ["0", "π/6", "π/3", "π/2", "2π/3", "5π/6", "π", "7π/6", "4π/3", "3π/2", "5π/3", "11π/6"][k]!;
  pen.font = fontOf(height);
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.fillStyle = ground.text;
  pen.strokeStyle = ground.halo;
  pen.lineWidth = 3;
  for (let k = 0; k < 12; k += 1) if (k % 3 !== 0) {
    const a = (k * Math.PI) / 6;
    const [c, s] = [Math.cos(a), -Math.sin(a)];
    const reach = Math.min(c > 0 ? (size.width - 22 - x0) / c : (22 - x0) / c, s > 0 ? (size.height - 14 - y0) / s : (14 - y0) / s);
    pen.strokeText(angles(k), x0 + c * reach, y0 + s * reach);
    pen.fillText(angles(k), x0 + c * reach, y0 + s * reach);
  }
}

// --------------------------------------------------------------- areas

function trace(pen: Pen, points: ArrayLike<number>, scale: Scale): void {
  for (let i = 0; i + 1 < points.length; i += 2) {
    const [x, y] = [scale.toX(points[i]!), scale.toY(points[i + 1]!)];
    if (i === 0) pen.moveTo(x, y);
    else pen.lineTo(x, y);
  }
}
function fills(pen: Pen, layer: Layer, scale: Scale): void {
  const { drawn, style, color, shapes } = layer;
  if (style.fill === 0) return;
  pen.fillStyle = color;
  const strength = style.opacity * style.fill;
  for (const fill of drawn?.fills ?? []) {
    pen.beginPath();
    for (const loop of fill.loops) {
      trace(pen, loop, scale);
      pen.closePath();
    }
    pen.globalAlpha = fill.sign < 0 ? strength * 0.55 : strength;
    pen.fill("evenodd");
    if (fill.sign < 0) hatch(pen, fill, layer, scale);
  }
  pen.globalAlpha = strength;
  for (const shape of shapes) {
    if (shape.s !== "polygon" && shape.s !== "circle") continue;
    outline(pen, shape, scale, null);
    pen.fill();
  }
  pen.globalAlpha = 1;
}
/** Area that counts as negative is striped as well as fainter, so that it doesn't take colour to see which it is. */
function hatch(pen: Pen, { loops }: Fill, { color, style }: Layer, scale: Scale): void {
  let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const loop of loops) for (let i = 0; i < loop.length; i += 2) {
    const [x, y] = [scale.toX(loop[i]!), scale.toY(loop[i + 1]!)];
    [left, right, top, bottom] = [Math.min(left, x), Math.max(right, x), Math.min(top, y), Math.max(bottom, y)];
  }
  [left, right, top, bottom] = [Math.max(left, -50), Math.min(right, 6000), Math.max(top, -50), Math.min(bottom, 6000)];
  if (!(right > left) || !(bottom > top)) return;
  pen.save();
  pen.clip("evenodd");
  pen.globalAlpha = style.opacity * 0.5;
  pen.strokeStyle = color;
  pen.lineWidth = 1;
  pen.setLineDash([]);
  pen.beginPath();
  const tall = bottom - top;
  for (let x = Math.floor((left - tall) / 8) * 8; x < right; x += 8) {
    pen.moveTo(x, bottom);
    pen.lineTo(x + tall, top);
  }
  pen.stroke();
  pen.restore();
}

// -------------------------------------------------------------- curves

export function dashOf(style: Style, isDashed: boolean): number[] {
  const { width } = style;
  if (isDashed || style.line === "dashed") return [Math.max(5, width * 3), Math.max(5, width * 2.4)];
  return style.line === "dotted" ? [0.01, width * 2.2] : [];
}
function lines(pen: Pen, layer: Layer, { size, view }: Scene, scale: Scale): void {
  const { drawn, style, color, isSelected, shapes, joined, hasArrows } = layer;
  pen.strokeStyle = color;
  pen.globalAlpha = style.opacity;
  pen.lineWidth = style.width + (isSelected ? 1 : 0);
  pen.lineCap = "round";
  for (const isDashed of [false, true]) {
    pen.setLineDash(dashOf(style, isDashed));
    pen.beginPath();
    for (const stroke of drawn?.strokes ?? []) if (stroke.isDashed === isDashed) trace(pen, stroke.points, scale);
    if (!isDashed) for (const run of joined) trace(pen, run, scale);
    pen.stroke();
  }
  pen.setLineDash(dashOf(style, false));
  for (const shape of shapes) {
    outline(pen, shape, scale, view);
    pen.stroke();
  }
  pen.setLineDash([]);
  pen.fillStyle = color;
  for (const shape of shapes) if (shape.s === "vector") {
    const [a, b] = [shape.a, shape.b].map((p) => [scale.toX(p[0]!), scale.toY(p[1]!)]) as [number[], number[]];
    const length = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!);
    if (length > 1) arrowhead(pen, b[0]!, b[1]!, Math.atan2(b[1]! - a[1]!, b[0]! - a[0]!), Math.min(length, 7 + style.width * 2.2));
  }
  if (hasArrows) for (const stroke of drawn?.strokes ?? []) directions(pen, stroke.points, scale, size, 6 + style.width * 1.8);
  pen.globalAlpha = 1;
}
/** Small arrows along a curve that show which way it runs. */
function directions(pen: Pen, points: Float64Array, scale: Scale, size: Size, length: number): void {
  const every = 130;
  let along = every / 2;
  for (let i = 2; i < points.length; i += 2) {
    const [x, y, u, v] = [scale.toX(points[i - 2]!), scale.toY(points[i - 1]!), scale.toX(points[i]!), scale.toY(points[i + 1]!)];
    const step = Math.hypot(u - x, v - y);
    along += step;
    if (along < every || step === 0) continue;
    along = 0;
    if (u > -20 && u < size.width + 20 && v > -20 && v < size.height + 20) arrowhead(pen, u + ((u - x) / step) * length * 0.4, v + ((v - y) / step) * length * 0.4, Math.atan2(v - y, u - x), length);
  }
}
export function arrowhead(pen: Pen, x: number, y: number, way: number, length: number): void {
  pen.beginPath();
  pen.moveTo(x, y);
  for (const side of [0.42, -0.42]) pen.lineTo(x - length * Math.cos(way + side), y - length * Math.sin(way + side));
  pen.closePath();
  pen.fill();
}

/** The path of a shape. Lines without an end are cut off at the edge of what is seen. */
export function outline(pen: Pen, shape: Shape, scale: Scale, view: View | null): void {
  const at = (p: Pt): [number, number] => [scale.toX(p[0]!), scale.toY(p[1]!)];
  pen.beginPath();
  switch (shape.s) {
    case "polygon":
      shape.pts.forEach((p, i) => (i === 0 ? pen.moveTo(...at(p)) : pen.lineTo(...at(p))));
      return pen.closePath();
    case "circle": case "sphere": case "arc": {
      const [from, by] = shape.s === "arc" ? [shape.from, shape.by] : [0, 2 * Math.PI];
      const steps = Math.max(24, Math.min(720, Math.ceil(Math.abs(by) * Math.sqrt(shape.r * Math.max(scale.kx, scale.ky)) * 2)));
      for (let i = 0; i <= steps; i += 1) {
        const a = from + (by * i) / steps;
        const p = at([shape.c[0]! + shape.r * Math.cos(a), shape.c[1]! + shape.r * Math.sin(a)]);
        if (i === 0) pen.moveTo(...p);
        else pen.lineTo(...p);
      }
      if (shape.s !== "arc") pen.closePath();
      return;
    }
    default: {
      const ends = view && (shape.s === "line" || shape.s === "ray") ? throughView(shape.a, shape.b, view, shape.s === "line" ? -Infinity : 0) : [shape.a, shape.b];
      if (!ends) return;
      pen.moveTo(...at(ends[0]!));
      pen.lineTo(...at(ends[1]!));
    }
  }
}
export function throughView(a: Pt, b: Pt, view: View, from: number): [Pt, Pt] | null {
  let [low, high] = [from, Infinity];
  for (const [i, [near, far]] of [view.x, view.y].entries()) {
    const [start, way] = [a[i]!, b[i]! - a[i]!];
    const slack = (far - near) * 0.05;
    if (way === 0) {
      if (start < near - slack || start > far + slack) return null;
      continue;
    }
    const [s, t] = [(near - slack - start) / way, (far + slack - start) / way];
    [low, high] = [Math.max(low, Math.min(s, t)), Math.min(high, Math.max(s, t))];
  }
  if (!(low < high) || !Number.isFinite(low) || !Number.isFinite(high)) return null;
  const place = (t: number): Pt => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t];
  return [place(low), place(high)];
}

// -------------------------------------------------------------- points

function marks(pen: Pen, { marks: all, drawn, style, color, isSelected }: Layer, scale: Scale, ground: Ground): void {
  pen.globalAlpha = style.opacity;
  for (const mark of all) mark1(pen, mark, style, color, scale, ground, isSelected);
  for (const dot of drawn?.dots ?? []) mark1(pen, { at: [dot.x, dot.y], handle: null }, style, color, scale, ground, isSelected);
  pen.globalAlpha = 1;
}
function mark1(pen: Pen, { at, handle }: Mark, style: Style, color: string, scale: Scale, ground: Ground, isSelected: boolean): void {
  const [x, y] = [scale.toX(at[0]!), scale.toY(at[1]!)];
  const r = style.size / 2 + (isSelected ? 1 : 0);
  if (x < -40 || y < -40 || x > 1e5 || y > 1e5) return;
  if (handle) {
    // A soft ring says that this one can be moved.
    const { globalAlpha } = pen;
    pen.globalAlpha = globalAlpha * 0.28;
    pen.fillStyle = color;
    pen.beginPath();
    pen.arc(x, y, r + 5, 0, 2 * Math.PI);
    pen.fill();
    pen.globalAlpha = globalAlpha;
  }
  dot(pen, x, y, r, style.point, color, ground.paper);
}
export function dot(pen: Pen, x: number, y: number, r: number, kind: Style["point"], color: string, paper: string): void {
  pen.setLineDash([]);
  pen.beginPath();
  if (kind === "cross") {
    pen.strokeStyle = color;
    pen.lineWidth = Math.max(2, r * 0.5);
    pen.lineCap = "round";
    const d = r * 0.8;
    pen.moveTo(x - d, y - d);
    pen.lineTo(x + d, y + d);
    pen.moveTo(x - d, y + d);
    pen.lineTo(x + d, y - d);
    return pen.stroke();
  }
  if (kind === "square") pen.rect(x - r * 0.88, y - r * 0.88, r * 1.76, r * 1.76);
  else if (kind === "diamond") {
    pen.moveTo(x, y - r * 1.2);
    pen.lineTo(x + r * 1.2, y);
    pen.lineTo(x, y + r * 1.2);
    pen.lineTo(x - r * 1.2, y);
    pen.closePath();
  } else pen.arc(x, y, r, 0, 2 * Math.PI);
  if (kind === "ring") {
    pen.fillStyle = paper;
    pen.fill();
    pen.strokeStyle = color;
    pen.lineWidth = Math.max(1.75, r * 0.42);
    return pen.stroke();
  }
  // A thin edge in the colour of the paper keeps points apart where they overlap.
  pen.strokeStyle = paper;
  pen.lineWidth = 2;
  pen.stroke();
  pen.fillStyle = color;
  pen.fill();
}

// -------------------------------------------------------------- labels

export function writeOver(pen: Pen, text: string, x: number, y: number, ground: Ground, height: number, weight = "500"): void {
  pen.font = fontOf(height, weight);
  pen.strokeStyle = ground.halo;
  pen.fillStyle = ground.strong;
  pen.lineWidth = 4;
  pen.lineJoin = "round";
  pen.strokeText(text, x, y);
  pen.fillText(text, x, y);
}
function label(pen: Pen, layer: Layer, { size, settings }: Scene, scale: Scale, ground: Ground): void {
  if (!layer.label) return;
  const height = 14 * settings.textSize;
  pen.globalAlpha = 1;
  pen.setLineDash([]);
  pen.textAlign = "left";
  pen.textBaseline = "middle";
  if (layer.marks.length > 0) {
    for (const { at } of layer.marks.slice(0, 200)) writeOver(pen, layer.label, scale.toX(at[0]!) + layer.style.size / 2 + 7, scale.toY(at[1]!) - height * 0.75, ground, height);
    return;
  }
  const place = shapePlace(layer.shapes[0], scale) ?? curvePlace(layer, scale, size);
  if (!place) return;
  pen.font = fontOf(height, "500");
  const width = pen.measureText(layer.label).width;
  writeOver(pen, layer.label, Math.min(size.width - width - 8, Math.max(8, place[0] + 8)), Math.min(size.height - height, Math.max(height, place[1] - height)), ground, height);
}
function shapePlace(shape: Shape | undefined, scale: Scale): [number, number] | null {
  if (!shape) return null;
  if ("c" in shape) return [scale.toX(shape.c[0]! + shape.r * Math.SQRT1_2), scale.toY(shape.c[1]! + shape.r * Math.SQRT1_2)];
  const pts = shape.s === "polygon" ? shape.pts : [shape.a, shape.b];
  return [scale.toX(pts.reduce((sum, p) => sum + p[0]!, 0) / pts.length), scale.toY(pts.reduce((sum, p) => sum + p[1]!, 0) / pts.length)];
}
/** Near the right-hand end of what can be seen of a curve, where its label is out of the way. */
function curvePlace({ drawn }: Layer, scale: Scale, { width, height }: Size): [number, number] | null {
  let best: [number, number] | null = null;
  const wanted = width * 0.86;
  for (const { points } of drawn?.strokes ?? []) for (let i = 0; i + 1 < points.length; i += 2) {
    const [x, y] = [scale.toX(points[i]!), scale.toY(points[i + 1]!)];
    if (x < 10 || x > width - 10 || y < 24 || y > height - 16) continue;
    if (!best || Math.abs(x - wanted) < Math.abs(best[0] - wanted)) best = [x, y];
  }
  return best;
}
