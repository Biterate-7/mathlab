import type { Scene } from "@/lib/visualisation/scene";
import type { Face, Fonts } from "./fonts";
import { piecesOf, typeset, type Formula } from "./formula";
import type { Op } from "./ops";

/** Something as wide as the text, placed whole. Pages are filled by stacking these. */
export interface Row {
  height: number;
  /** Space above, dropped at the top of a page. */
  gap: number;
  /** Has to be on the same page as the row after it. */
  keep?: boolean;
  /** Starts a new page. */
  fresh?: boolean;
  /** Drawn again at the top if a page starts with this row, as for the head of a table. */
  repeat?: Row;
  /** `gap` is the space actually left above. */
  draw(x: number, y: number, gap: number): Op[];
  /** A place other parts of the document can refer to. */
  anchor?: string;
  /** Shows the page number of an anchor at its right end. */
  refersTo?: string;
}

export interface Style {
  size: number;
  /** Distance between baselines. */
  leading: number;
  face?: Face;
  color?: string;
}
export type Inline =
  | { kind: "text"; text: string; face?: Face; code?: boolean; strike?: boolean }
  | { kind: "math"; latex: string }
  | { kind: "break" };

export const INK = "#16191d";
export const MUTED = "#59626d";
export const RULE = "#c3c9d0";

/** One unbreakable part of a line. */
interface Piece {
  width: number;
  height: number;
  depth: number;
  draw(x: number, baseline: number): Op[];
}

/** Turns text and formulas into rows of a given width. */
export class Setter {
  /** Formulas shown as LaTeX because they couldn't be typeset. */
  failedFormulas = 0;
  readonly missingCharacters = new Set<string>();

  constructor(readonly fonts: Fonts) {}

  formula(formula: Formula, size: number, color: string): Piece {
    return {
      width: formula.width * size, height: formula.height * size, depth: formula.depth * size,
      draw: (x, y) => formula.marks.flatMap((mark): Op[] => {
        if (mark.kind === "bar") return [{ op: "rect", x: x + mark.x * size, y: y + mark.y * size, width: mark.width * size, height: mark.height * size, fill: color }];
        if (mark.kind === "text") return this.text(mark.text, "regular", mark.size * size, color).draw(x + mark.x * size, y + mark.y * size);
        const [a, b, c, d, e, f] = mark.matrix;
        const { clip } = mark;
        return [{
          op: "glyph", d: mark.d, color, matrix: [a * size, b * size, c * size, d * size, x + e * size, y + f * size],
          ...(clip ? { clip: { x: x + clip.x * size, y: y + clip.y * size, width: clip.width * size, height: clip.height * size } } : {}),
        }];
      }),
    };
  }

  /** A formula on its own, or its LaTeX if it can't be typeset. */
  math(latex: string, size: number, color = INK, display = false): Piece {
    const formula = typeset(latex, display);
    if (formula) return this.formula(formula, size, color);
    this.failedFormulas += 1;
    return this.text(latex, "regular", size * 0.9, color);
  }

  text(text: string, face: Face, size: number, color: string): Piece {
    const parts = this.fonts.stretches(text.replace(/[\t\u00a0]/g, " "), face, size).map((s): Piece => {
      if (s.font !== null) return { width: s.width, height: size * 0.72, depth: size * 0.22, draw: (x, y) => [{ op: "text", x, y, text: s.text, font: s.font, size, color }] };
      return joined([...s.text].map((char) => this.symbol(char, size, color)));
    });
    return parts.length === 1 ? parts[0]! : joined(parts);
  }

  /** A sign the text font lacks, such as ≤ or →, taken from the maths font if it has it. */
  private symbol(char: string, size: number, color: string): Piece {
    if (/[\p{Cc}\p{Cf}\p{M}\ufe0f]/u.test(char)) return joined([]);
    const formula = typeset(char.replace(/[\\{}$&#^_%~]/, ""), false);
    if (formula && formula.marks.length > 0 && formula.marks.every((m) => m.kind === "outline")) return this.formula(formula, size, color);
    this.missingCharacters.add(char);
    const side = size * 0.6;
    return { width: side + 1, height: side, depth: 0, draw: (x, y) => [{ op: "rect", x: x + 0.5, y: y - side, width: side, height: side, stroke: color, strokeWidth: 0.5 }] };
  }

  /** Breaks text into lines. At least two lines of a paragraph stay together at either end of a page. */
  paragraph(runs: Inline[], width: number, style: Style, { gap = 0, indent = 0, marker }: { gap?: number; indent?: number; marker?: string } = {}): Row[] {
    const { size, leading, color = INK } = style;
    const room = width - indent;
    const lines: Piece[][] = [[]];
    let used = 0;
    let space = 0;
    let word: Piece[] = [];
    const wordWidth = () => word.reduce((sum, p) => sum + p.width, 0);
    const feed = () => {
      lines.push([]);
      [used, space] = [0, 0];
    };
    const place = () => {
      if (word.length === 0) return;
      if (used > 0 && used + space + wordWidth() > room) feed();
      const line = lines.at(-1)!;
      if (used > 0 && space > 0) line.push({ width: space, height: 0, depth: 0, draw: () => [] });
      line.push(...word);
      used += (used > 0 ? space : 0) + wordWidth();
      [word, space] = [[], 0];
    };
    const spaceWidth = (face: Face) => this.text(" ", face, size, color).width;
    for (const run of runs) {
      if (run.kind === "break") {
        place();
        feed();
      } else if (run.kind === "math") {
        let piece = this.math(run.latex, size, color);
        if (piece.width > room) piece = shrunk(piece, room / piece.width);
        word.push(piece);
      } else {
        const face = run.face ?? style.face ?? "regular";
        for (const part of run.text.split(/(\s+)/)) {
          if (part === "") continue;
          if (/^\s/.test(part)) {
            place();
            space = spaceWidth(face);
            continue;
          }
          let piece = this.text(part, face, size, color);
          if (run.code) piece = shaded(piece);
          if (run.strike) piece = struck(piece, size, color);
          if (piece.width <= room) word.push(piece);
          // A word longer than a line is cut wherever it has to be.
          else for (const char of part) {
            const letter = this.text(char, face, size, color);
            if (used + space + wordWidth() + letter.width > room) {
              place();
              feed();
            }
            word.push(letter);
          }
        }
      }
    }
    place();
    if (lines.length > 1 && lines.at(-1)!.length === 0) lines.pop();

    return lines.map((line, i): Row => {
      const above = Math.max(leading * 0.72, ...line.map((p) => p.height + 1.5));
      const below = Math.max(leading * 0.28, ...line.map((p) => p.depth + 1.5));
      return {
        height: above + below, gap: i === 0 ? gap : 0,
        keep: lines.length > 1 && (i === 0 || i === lines.length - 2),
        draw: (x, y) => {
          const ops = joined(line).draw(x + indent, y + above);
          if (i > 0 || !marker) return ops;
          const mark = this.text(marker, "regular", size, color);
          return [...mark.draw(x + indent - mark.width - 5, y + above), ...ops];
        },
      };
    });
  }

  /** A formula on lines of its own. One too wide is broken at its signs, and made smaller only if that isn't enough. */
  display(latex: string, width: number, { size, color = INK, gap = 0, indent = 0, most = 560 }: { size: number; color?: string; gap?: number; indent?: number; most?: number }): Row[] {
    const room = width - indent;
    if (!typeset(latex, true)) {
      this.failedFormulas += 1;
      return this.paragraph([{ kind: "text", text: latex }], width, { size: size * 0.85, leading: size * 1.3, color: MUTED }, { gap, indent });
    }
    const hang = size * 1.5;
    const lines: { piece: Piece; shift: number }[] = [];
    const whole = this.math(latex, size, color, true);
    if (whole.width <= room) lines.push({ piece: whole, shift: 0 });
    else {
      let line = "";
      const add = (part: string) => {
        const shift = lines.length > 0 ? hang : 0;
        let piece = this.math(`{}${part}`, size, color, true);
        if (piece.width > room - shift) piece = shrunk(piece, (room - shift) / piece.width);
        lines.push({ piece, shift });
      };
      const pieces = piecesOf(latex);
      // A part that can't be set by itself means the breaks were read wrongly.
      if (!pieces.every((p) => typeset(`{}${p}`, true))) lines.push({ piece: shrunk(whole, room / whole.width), shift: 0 });
      else {
        for (const part of pieces) {
          const longer = line + part;
          if (line && typeset(`{}${longer}`, true)!.width * size > room - (lines.length > 0 ? hang : 0)) {
            add(line);
            line = part;
          } else line = longer;
        }
        add(line);
      }
    }
    return lines.map(({ piece: full, shift }, i): Row => {
      const tall = full.height + full.depth;
      const piece = tall > most ? shrunk(full, most / tall) : full;
      const pad = size * 0.25;
      return {
        height: piece.height + piece.depth + 2 * pad, gap: i === 0 ? gap : 0, keep: i < lines.length - 1,
        draw: (x, y) => piece.draw(x + indent + shift, y + pad + piece.height),
      };
    });
  }

  /** A drawing at a given size, with its lettering set in the document's font. */
  scene({ items, width, height, label }: Scene, x: number, y: number, scale: number): Op {
    const [px, py] = [(v: number) => x + v * scale, (v: number) => y + v * scale];
    const line = (w: number | undefined) => (w === undefined ? undefined : w * scale);
    const ops = items.flatMap((item): Op[] => {
      switch (item.kind) {
        case "path":
          return [{ op: "path", lines: item.lines.map((l) => l.map(([a, b]): [number, number] => [px(a), py(b)])), closed: item.closed, fill: item.fill, fillOpacity: item.fillOpacity, isEvenOdd: item.isEvenOdd, stroke: item.stroke, strokeOpacity: item.strokeOpacity, strokeWidth: line(item.strokeWidth), dash: item.dash?.map((d) => d * scale), hasRoundEnds: item.hasRoundEnds }];
        case "rect":
          return [{ op: "rect", x: px(item.x), y: py(item.y), width: item.width * scale, height: item.height * scale, fill: item.fill, fillOpacity: item.fillOpacity, stroke: item.stroke, strokeWidth: line(item.strokeWidth), dash: item.dash?.map((d) => d * scale) }];
        case "circle":
          return [{ op: "circle", x: px(item.x), y: py(item.y), radius: item.radius * scale, fill: item.fill, fillOpacity: item.fillOpacity, stroke: item.stroke, strokeOpacity: item.strokeOpacity, strokeWidth: line(item.strokeWidth) }];
        case "image":
          return [{ op: "image", x: px(item.x), y: py(item.y), width: item.width * scale, height: item.height * scale, href: item.href, angle: item.angle, opacity: item.opacity }];
        case "text": {
          // Small drawings keep their lettering readable.
          const size = Math.max(7, item.size * scale);
          const piece = this.text(item.text, item.italic ? "italic" : "regular", size, item.color);
          const left = px(item.x) - (item.anchor === "middle" ? piece.width / 2 : item.anchor === "end" ? piece.width : 0);
          const back: Op[] = item.halo ? [{ op: "rect", x: left - 1, y: py(item.y) - size * 0.75, width: piece.width + 2, height: size, fill: "#ffffff", fillOpacity: 0.75 }] : [];
          return [...back, ...piece.draw(left, py(item.y))];
        }
      }
    });
    return { op: "group", x, y, width: width * scale, height: height * scale, label, ops };
  }
}

const joined = (pieces: Piece[]): Piece => ({
  width: pieces.reduce((sum, p) => sum + p.width, 0),
  height: Math.max(0, ...pieces.map((p) => p.height)),
  depth: Math.max(0, ...pieces.map((p) => p.depth)),
  draw: (x, y) => {
    let at = x;
    return pieces.flatMap((p) => {
      const ops = p.draw(at, y);
      at += p.width;
      return ops;
    });
  },
});

const shaded = (piece: Piece): Piece => ({
  ...piece, width: piece.width + 4,
  draw: (x, y) => [{ op: "rect", x, y: y - piece.height - 2, width: piece.width + 4, height: piece.height + piece.depth + 3, fill: "#eef0f2" }, ...piece.draw(x + 2, y)],
});

const struck = (piece: Piece, size: number, color: string): Piece => ({
  ...piece, draw: (x, y) => [...piece.draw(x, y), { op: "rect", x, y: y - size * 0.26, width: piece.width, height: size * 0.055, fill: color }],
});

/** The same thing smaller, still starting at the same point of its baseline. */
export const shrunk = (piece: Piece, by: number): Piece => ({
  width: piece.width * by, height: piece.height * by, depth: piece.depth * by,
  draw: (x, y) => piece.draw(0, 0).map((op) => scaled(op, by, x, y)),
});
function scaled(op: Op, k: number, x: number, y: number): Op {
  switch (op.op) {
    case "text": return { ...op, x: x + op.x * k, y: y + op.y * k, size: op.size * k };
    case "glyph": {
      const [a, b, c, d, e, f] = op.matrix;
      return { ...op, matrix: [a * k, b * k, c * k, d * k, x + e * k, y + f * k], ...(op.clip ? { clip: { x: x + op.clip.x * k, y: y + op.clip.y * k, width: op.clip.width * k, height: op.clip.height * k } } : {}) };
    }
    case "rect": return { ...op, x: x + op.x * k, y: y + op.y * k, width: op.width * k, height: op.height * k };
    // Only text and formulas are ever made smaller.
    default: return op;
  }
}

export interface Placed {
  pages: Op[][];
  anchors: Map<string, number>;
  references: { page: number; to: string; right: number; baseline: number }[];
}

/** Stacks rows into pages, keeping together what belongs together. */
export function paginate(rows: Row[], frame: { x: number; y: number; width: number; height: number }): Placed {
  const pages: Op[][] = [[]];
  const anchors: Placed["anchors"] = new Map();
  const references: Placed["references"] = [];
  let used = 0;
  let empty = true;
  const turn = () => {
    if (empty) return;
    pages.push([]);
    [used, empty] = [0, true];
  };
  const put = (row: Row) => {
    const gap = empty ? 0 : row.gap;
    const top = frame.y + used + gap;
    pages.at(-1)!.push(...row.draw(frame.x, top, gap));
    const page = pages.length - 1;
    if (row.anchor) anchors.set(row.anchor, page);
    if (row.refersTo) references.push({ page, to: row.refersTo, right: frame.x + frame.width, baseline: top + row.height * 0.72 });
    used += gap + row.height;
    empty = false;
  };
  for (let i = 0; i < rows.length; ) {
    let end = i;
    while (rows[end]!.keep && end + 1 < rows.length && !rows[end + 1]!.fresh) end += 1;
    const together = rows.slice(i, end + 1);
    const tall = together.reduce((sum, r, j) => sum + r.height + (j === 0 && empty ? 0 : r.gap), 0);
    if (rows[i]!.fresh || used + tall > frame.height) turn();
    for (const row of together) {
      // Only when what belongs together is taller than a page.
      if (used + row.gap + row.height > frame.height) turn();
      if (empty && row.repeat) put(row.repeat);
      put(row);
    }
    i = end + 1;
  }
  if (empty && pages.length > 1) pages.pop();
  return { pages, anchors, references };
}
