import fontkit from "@pdf-lib/fontkit";
import {
  LineCapStyle, LineJoinStyle, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFOperator, PDFOperatorNames, appendBezierCurve, beginText, clip, closePath, concatTransformationMatrix, drawObject, endPath, endText, fill, lineTo, moveTo,
  popGraphicsState, pushGraphicsState, setDashPattern, setFillingRgbColor, setFontAndSize, setGraphicsState, setLineCap, setLineJoin, setLineWidth, setStrokingRgbColor, setTextMatrix, showText, stroke,
  type PDFFont, type PDFPage, type PDFRef,
} from "pdf-lib";
import type { Fonts } from "./fonts";
import type { LaidOutDocument, Op } from "./ops";

/** Writes laid-out pages as a PDF. */
export async function writePdf(source: LaidOutDocument, fonts: Fonts, signal: AbortSignal, onProgress?: (done: number, total: number) => void): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(source.title, { showInWindowTitleBar: true });
  doc.setCreator("MathLab");
  doc.setProducer("MathLab");
  doc.setCreationDate(new Date(source.createdAt));
  doc.setModificationDate(new Date(source.createdAt));
  doc.setLanguage("en");

  const shared = new Shared(doc, fonts);
  const refs: PDFRef[] = [];
  for (const [i, ops] of source.pages.entries()) {
    signal.throwIfAborted();
    const page = doc.addPage([source.width, source.height]);
    refs.push(page.ref);
    await new PageWriter(page, shared).write(ops, source.height);
    onProgress?.(i + 1, source.pages.length);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  addOutline(doc, source.outline, refs, source.height);
  const bytes = await doc.save({ objectsPerTick: 40 });
  signal.throwIfAborted();
  return bytes;
}

/** Fonts, letter outlines and pictures used by any page, each stored once. */
class Shared {
  private readonly fontRefs = new Map<string, Promise<PDFFont>>();
  private readonly outlines = new Map<string, PDFRef>();
  private readonly images = new Map<string, Promise<PDFRef>>();
  private readonly opacities = new Map<number, PDFRef>();
  constructor(readonly doc: PDFDocument, private readonly fonts: Fonts) {}

  font(name: string): Promise<PDFFont> {
    let font = this.fontRefs.get(name);
    if (!font) this.fontRefs.set(name, (font = this.doc.embedFont(this.fonts.files.get(name)!.bytes, { subset: true })));
    return font;
  }
  outline(d: string): PDFRef {
    let ref = this.outlines.get(d);
    if (!ref) {
      const { context } = this.doc;
      const { operators, box } = pathOf(d);
      ref = context.register(context.formXObject([...operators, fill()], { BBox: context.obj(box) }));
      this.outlines.set(d, ref);
    }
    return ref;
  }
  image(href: string): Promise<PDFRef> {
    let image = this.images.get(href);
    if (!image) this.images.set(href, (image = this.doc.embedPng(href).then((png) => png.ref)));
    return image;
  }
  opacity(value: number): PDFRef {
    let ref = this.opacities.get(value);
    if (!ref) this.opacities.set(value, (ref = this.doc.context.register(this.doc.context.obj({ Type: "ExtGState", ca: value, CA: value }))));
    return ref;
  }
}

/** Reads an SVG path as MathJax writes them: absolute, or relative in lower case. */
function pathOf(d: string): { operators: PDFOperator[]; box: number[] } {
  const operators: PDFOperator[] = [];
  let [x, y, startX, startY, controlX, controlY] = [0, 0, 0, 0, 0, 0];
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  const reach = (a: number, b: number) => {
    box[0] = Math.min(box[0]!, a);
    box[1] = Math.min(box[1]!, b);
    box[2] = Math.max(box[2]!, a);
    box[3] = Math.max(box[3]!, b);
  };
  const go = (a: number, b: number) => {
    [x, y] = [a, b];
    reach(a, b);
  };
  const line = (a: number, b: number) => {
    go(a, b);
    operators.push(lineTo(a, b));
  };
  // PDF has only cubic curves. This one is the same curve exactly.
  const quadratic = (cx: number, cy: number, a: number, b: number) => {
    reach(cx, cy);
    operators.push(appendBezierCurve(x + (2 / 3) * (cx - x), y + (2 / 3) * (cy - y), a + (2 / 3) * (cx - a), b + (2 / 3) * (cy - b), a, b));
    [controlX, controlY] = [cx, cy];
    go(a, b);
  };
  for (const [, letter = "", rest = ""] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const values = (rest.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
    const relative = letter === letter.toLowerCase();
    const size = { M: 2, L: 2, H: 1, V: 1, Q: 4, T: 2, C: 6, Z: 0 }[letter.toUpperCase()];
    if (size === undefined) throw new Error(`Unknown path command ${letter}`);
    if (size === 0) {
      operators.push(closePath());
      [x, y] = [startX, startY];
      continue;
    }
    for (let i = 0; i + size <= values.length; i += size) {
      const [ox, oy] = relative ? [x, y] : [0, 0];
      const v = values.slice(i, i + size);
      switch (letter.toUpperCase()) {
        case "M":
          go(ox + v[0]!, oy + v[1]!);
          if (i === 0) {
            [startX, startY] = [x, y];
            operators.push(moveTo(x, y));
          } else operators.push(lineTo(x, y));
          break;
        case "L": line(ox + v[0]!, oy + v[1]!); break;
        case "H": line(ox + v[0]!, y); break;
        case "V": line(x, oy + v[0]!); break;
        case "Q": quadratic(ox + v[0]!, oy + v[1]!, ox + v[2]!, oy + v[3]!); break;
        case "T": quadratic(2 * x - controlX, 2 * y - controlY, ox + v[0]!, oy + v[1]!); break;
        case "C":
          reach(ox + v[0]!, oy + v[1]!);
          reach(ox + v[2]!, oy + v[3]!);
          operators.push(appendBezierCurve(ox + v[0]!, oy + v[1]!, ox + v[2]!, oy + v[3]!, ox + v[4]!, oy + v[5]!));
          go(ox + v[4]!, oy + v[5]!);
      }
      if (!"QT".includes(letter.toUpperCase())) [controlX, controlY] = [x, y];
    }
  }
  return { operators, box: Number.isFinite(box[0]) ? box : [0, 0, 0, 0] };
}

class PageWriter {
  private readonly out: PDFOperator[] = [];
  private readonly names = new Map<PDFRef, PDFName>();
  constructor(private readonly page: PDFPage, private readonly shared: Shared) {}

  async write(ops: Op[], height: number): Promise<void> {
    // From here on y runs down the page, as in the layout.
    this.out.push(pushGraphicsState(), concatTransformationMatrix(1, 0, 0, -1, 0, height), setLineJoin(LineJoinStyle.Round));
    await this.draw(ops);
    this.out.push(popGraphicsState());
    // In parts, since a detailed figure has more instructions than one call can take.
    for (let i = 0; i < this.out.length; i += 5000) this.page.pushOperators(...this.out.slice(i, i + 5000));
  }

  private name(ref: PDFRef, add: (ref: PDFRef) => PDFName): PDFName {
    let name = this.names.get(ref);
    if (!name) this.names.set(ref, (name = add(ref)));
    return name;
  }
  private xObject = (ref: PDFRef) => this.name(ref, (r) => this.page.node.newXObject("X", r));

  private async draw(ops: Op[]): Promise<void> {
    const { out } = this;
    for (const op of ops) {
      switch (op.op) {
        case "text": {
          const font = await this.shared.font(op.font);
          const name = this.name(font.ref, (ref) => this.page.node.newFontDictionary("F", ref));
          out.push(ink(op.color), beginText(), setFontAndSize(name, op.size), setTextMatrix(1, 0, 0, -1, op.x, op.y), showText(font.encodeText(op.text)), endText());
          break;
        }
        case "glyph": {
          out.push(pushGraphicsState());
          if (op.clip) out.push(...box(op.clip), clip(), endPath());
          out.push(ink(op.color), concatTransformationMatrix(...op.matrix), drawObject(this.xObject(this.shared.outline(op.d))), popGraphicsState());
          break;
        }
        case "path": {
          const trace = op.lines.flatMap((line) => [...line.map(([x, y], i) => (i === 0 ? moveTo(x, y) : lineTo(x, y))), ...(op.closed ? [closePath()] : [])]);
          this.paint(trace, op);
          break;
        }
        case "rect": this.paint(box(op), op); break;
        case "circle": {
          const { x, y, radius: r } = op;
          const k = r * 0.5522847498;
          this.paint([
            moveTo(x + r, y), appendBezierCurve(x + r, y + k, x + k, y + r, x, y + r), appendBezierCurve(x - k, y + r, x - r, y + k, x - r, y),
            appendBezierCurve(x - r, y - k, x - k, y - r, x, y - r), appendBezierCurve(x + k, y - r, x + r, y - k, x + r, y), closePath(),
          ], op);
          break;
        }
        case "image": {
          const name = this.xObject(await this.shared.image(op.href));
          out.push(pushGraphicsState());
          if (op.opacity !== undefined && op.opacity < 1) out.push(this.faded(op.opacity));
          if (op.angle) {
            const [c, s, x, y] = [Math.cos(op.angle), Math.sin(op.angle), op.x + op.width / 2, op.y + op.height / 2];
            out.push(concatTransformationMatrix(c, s, -s, c, x - c * x + s * y, y - s * x - c * y));
          }
          out.push(concatTransformationMatrix(op.width, 0, 0, -op.height, op.x, op.y + op.height), drawObject(name), popGraphicsState());
          break;
        }
        case "group":
          out.push(pushGraphicsState(), ...box(op), clip(), endPath());
          await this.draw(op.ops);
          out.push(popGraphicsState());
      }
    }
  }

  private faded(opacity: number): PDFOperator {
    return setGraphicsState(this.name(this.shared.opacity(opacity), (ref) => this.page.node.newExtGState("G", ref)));
  }

  private paint(trace: PDFOperator[], style: { fill?: string; fillOpacity?: number; isEvenOdd?: boolean; stroke?: string; strokeOpacity?: number; strokeWidth?: number; dash?: number[]; hasRoundEnds?: boolean }): void {
    if (trace.length === 0) return;
    const { out } = this;
    if (style.fill && style.fill !== "none") {
      const clear = style.fillOpacity !== undefined && style.fillOpacity < 1;
      if (clear) out.push(pushGraphicsState(), this.faded(style.fillOpacity!));
      out.push(ink(style.fill));
      for (const step of trace) out.push(step);
      out.push(style.isEvenOdd ? PDFOperator.of(PDFOperatorNames.FillEvenOdd) : fill());
      if (clear) out.push(popGraphicsState());
    }
    if (style.stroke && style.stroke !== "none") {
      const clear = style.strokeOpacity !== undefined && style.strokeOpacity < 1;
      if (clear) out.push(pushGraphicsState(), this.faded(style.strokeOpacity!));
      out.push(setStrokingRgbColor(...channels(style.stroke)), setLineWidth(style.strokeWidth ?? 1), setDashPattern(style.dash ?? [], 0), setLineCap(style.hasRoundEnds ? LineCapStyle.Round : LineCapStyle.Butt));
      for (const step of trace) out.push(step);
      out.push(stroke());
      if (clear) out.push(popGraphicsState());
    }
  }
}

const channels = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
const ink = (hex: string) => setFillingRgbColor(...channels(hex));
const box = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }) => [moveTo(x, y), lineTo(x + width, y), lineTo(x + width, y + height), lineTo(x, y + height), closePath()];

/** The list of pages a PDF reader shows at the side. */
function addOutline(doc: PDFDocument, entries: LaidOutDocument["outline"], pages: PDFRef[], height: number): void {
  if (entries.length < 2) return;
  const { context } = doc;
  const root = context.nextRef();
  const refs = entries.map(() => context.nextRef());
  entries.forEach(({ title, page }, i) => {
    const item = context.obj({ Parent: root, Dest: [pages[page]!, PDFName.of("XYZ"), PDFNumber.of(0), PDFNumber.of(height), PDFNumber.of(0)] });
    item.set(PDFName.of("Title"), PDFHexString.fromText(title));
    if (refs[i - 1]) item.set(PDFName.of("Prev"), refs[i - 1]!);
    if (refs[i + 1]) item.set(PDFName.of("Next"), refs[i + 1]!);
    context.assign(refs[i]!, item);
  });
  context.assign(root, context.obj({ Type: "Outlines", First: refs[0]!, Last: refs.at(-1)!, Count: refs.length }));
  doc.catalog.set(PDFName.of("Outlines"), root);
}
