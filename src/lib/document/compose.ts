import type { Diagram } from "@/lib/diagram/model";
import { diagramScene } from "@/lib/diagram/scene";
import { answerTo, filledIn, measuredBy } from "@/lib/diagram/values";
import { figureLabel, describeFigure, isFigureEmpty } from "@/lib/notebook/figure-definitions";
import { blockDefinitions } from "@/lib/notebook/block-definitions";
import { UNTITLED_NOTEBOOK, UNTITLED_PAGE, type Block, type BlockOf, type NoteKind, type RichText } from "@/lib/notebook/model";
import { named, nameOf } from "@/lib/notebook/names";
import { originOf } from "@/lib/notebook/origin";
import { workOutGraph } from "@/lib/visualisation/graph-scene";
import type { Scene } from "@/lib/visualisation/scene";
import { workOut, type Calculate, type DrawSpace, type FigureFact } from "@/lib/visualisation/worked";
import type { Contents } from "@/lib/versions/model";
import type { Face, Fonts } from "./fonts";
import { INK, MUTED, RULE, Setter, paginate, type Inline, type Row, type Style } from "./flow";
import type { ExportMode, ExportSettings } from "./options";
import type { LaidOutDocument, Op } from "./ops";

/**
 * Turns a notebook into pages. The three editions show the same blocks and
 * differ in what they put around them. Nothing is written that isn't in the
 * notebook or worked out by the maths engine.
 */
export interface ComposeOptions extends Pick<ExportSettings, "mode" | "paper"> {
  /** Null for the whole notebook. */
  pageId: string | null;
  now: number;
}
export interface ComposeTools {
  fonts: Fonts;
  calculate: Calculate;
  drawSpace?: DrawSpace;
  signal: AbortSignal;
  onProgress?(done: number, total: number): void;
}
export class NothingToExport extends Error {
  override name = "NothingToExport";
}

const PAPER = { a4: [595.28, 841.89], letter: [612, 792] } as const;
const BODY: Style = { size: 10.5, leading: 15.5 };
const SMALL: Style = { size: 8.8, leading: 12.5, color: MUTED };
const MATHS = 11.5;
const FIGURE_WIDTH = 640;
const REVIEW = "review";
const NOTE_LABELS: Record<NoteKind, string> = { explanation: "Explanation", definition: "Definition", theorem: "Theorem", proof: "Proof", example: "Example", remark: "Remark" };
const HEADINGS = { 1: { size: 15.5, leading: 20, face: "bold" }, 2: { size: 13, leading: 17.5, face: "bold" }, 3: { size: 11.2, leading: 16, face: "bold-italic" } } as const;

/** Something found on the way that the study edition gathers at the end. */
interface Finding {
  page: string;
  label: string;
  latex: string;
}

export async function compose(contents: Contents, options: ComposeOptions, tools: ComposeTools): Promise<LaidOutDocument> {
  const { signal, fonts, onProgress } = tools;
  const { mode } = options;
  const chosen = contents.pages.filter(({ page }) => options.pageId === null || page.id === options.pageId);
  await fonts.load(textOf(contents.notebook.title, contents.notebook.description, chosen));
  signal.throwIfAborted();

  const [width, height] = PAPER[options.paper];
  // The study edition leaves a wide margin to write in.
  const [left, right, top, bottom] = [62, mode === "study" ? 132 : 62, 68, 62];
  const room = width - left - right;
  const diagrams = new Map(contents.pages.flatMap(({ blocks }) => blocks.flatMap((block): [string, Diagram][] => (block.type === "diagram" ? [[block.id, block.content]] : []))));
  const writer = new Writer(new Setter(fonts), room, mode, tools, diagrams);

  const sections: { id: string; title: string; rows: Row[] }[] = [];
  const total = chosen.reduce((sum, p) => sum + p.blocks.length, 0);
  let done = 0;
  let last = performance.now();
  for (const { page, blocks } of chosen) {
    const title = page.title || UNTITLED_PAGE;
    writer.page = page.id;
    const rows: Row[] = [];
    for (const block of blocks) {
      rows.push(...(await writer.block(block)));
      onProgress?.((done += 1), total);
      signal.throwIfAborted();
      if (performance.now() - last > 16) {
        // Lets the page respond while a long notebook is being set.
        await new Promise((resolve) => setTimeout(resolve, 0));
        last = performance.now();
      }
    }
    if (rows.length === 0 && mode !== "full") continue;
    const description = mode === "clean" || !page.description ? [] : writer.words(page.description, { ...BODY, color: MUTED }, 4);
    sections.push({ id: page.id, title, rows: [...description, ...(rows.length > 0 ? rows : writer.words("This page is empty.", { ...BODY, color: MUTED }, 10))] });
  }
  if (sections.length === 0) throw new NothingToExport(options.pageId ? "This page is empty, so there is nothing to export." : "This notebook is empty, so there is nothing to export.");

  const review = writer.review(new Map(sections.map((s) => [s.id, s.title])));
  const parts = [...sections, ...(review.length > 0 ? [{ id: REVIEW, title: "Review" }] : [])];
  const title = contents.notebook.title || UNTITLED_NOTEBOOK;
  const exported = new Date(options.now).toLocaleDateString(undefined, { dateStyle: "long" });
  const rows: Row[] = [];
  if (options.pageId === null) {
    rows.push(...writer.words(title, { size: 23, leading: 29, face: "bold" }, 0));
    if (contents.notebook.description && mode !== "clean") rows.push(...writer.words(contents.notebook.description, { ...BODY, color: MUTED }, 5));
    if (mode !== "clean") rows.push(...writer.words(`${mode === "study" ? "Study edition" : "Full notebook"} · Exported ${exported}`, SMALL, 5));
    if (mode !== "clean" && sections.length > 2) {
      rows.push(...writer.heading("Contents", 2, 22));
      for (const s of parts) rows.push(...writer.entry(s.title, s.id));
    }
    rows.push(writer.rule(12));
  }
  sections.forEach((section, i) => {
    // With only one page in the notebook its title follows the notebook's.
    const fresh = mode === "clean" ? false : i > 0 || (options.pageId === null && sections.length > 2);
    const heading = writer.words(section.title, { size: 18, leading: 23, face: "bold" }, i === 0 && options.pageId !== null ? 0 : 26);
    heading.forEach((row) => (row.keep = true));
    heading[0] = { ...heading[0]!, fresh, anchor: section.id };
    rows.push(...heading, ...section.rows);
  });
  rows.push(...review);

  const { pages, anchors, references } = paginate(rows, { x: left, y: top, width: room, height: height - top - bottom });
  const { setter } = writer;
  for (const { page, to, right: edge, baseline } of references) {
    const number = setter.text(String((anchors.get(to) ?? 0) + 1), "regular", BODY.size, INK);
    pages[page]!.push(...number.draw(edge - number.width, baseline));
  }
  // Running heads and page numbers, now that every page is known.
  const starts = parts.map((s) => ({ title: s.title, page: anchors.get(s.id) ?? 0 }));
  pages.forEach((ops, i) => {
    const foot = setter.text(`${i + 1} / ${pages.length}`, "regular", 8.5, MUTED);
    ops.push(...foot.draw(left + room - foot.width, height - 34));
    if (mode === "full") ops.push(...setter.text(`Exported from MathLab · ${exported}`, "regular", 8.5, MUTED).draw(left, height - 34));
    if (i === 0 || mode === "clean") return;
    const section = starts.filter((s) => s.page <= i).at(-1)?.title ?? "";
    const head = fitted(setter, options.pageId === null ? title : section, room * (options.pageId === null ? 0.48 : 1));
    ops.push(...head.draw(left, 42), { op: "rect", x: left, y: 49, width: room, height: 0.5, fill: RULE });
    if (options.pageId === null && section !== title) {
      const name = fitted(setter, section, room * 0.48);
      ops.push(...name.draw(left + room - name.width, 42));
    }
  });

  const warnings = [...writer.warnings()];
  return { title: options.pageId === null ? title : sections[0]!.title, width, height, pages, outline: starts, warnings, createdAt: options.now };
}

function fitted(setter: Setter, text: string, room: number) {
  let shown = text;
  let piece = setter.text(shown, "regular", 8.5, MUTED);
  while (piece.width > room && shown.length > 1) {
    shown = shown.slice(0, -1);
    piece = setter.text(`${shown.trimEnd()}…`, "regular", 8.5, MUTED);
  }
  return piece;
}

/** Every character that may be written, to know which fonts to load. */
const textOf = (title: string, description: string, pages: Contents["pages"]): string =>
  [title, description, ...pages.flatMap(({ page, blocks }) => [page.title, page.description, ...blocks.map((b) => JSON.stringify(b.content))])].join("");

interface Node {
  type: string;
  text?: string;
  attrs?: { latex?: string; start?: number };
  marks?: { type: string }[];
  content?: Node[];
}
function inlineOf(nodes: Node[] = []): Inline[] {
  return nodes.flatMap((node): Inline[] => {
    if (node.type === "inlineMath") return [{ kind: "math", latex: node.attrs?.latex ?? "" }];
    if (node.type === "hardBreak") return [{ kind: "break" }];
    if (node.type !== "text") return inlineOf(node.content);
    const has = (mark: string) => node.marks?.some((m) => m.type === mark) ?? false;
    const face: Face = has("bold") ? (has("italic") ? "bold-italic" : "bold") : has("italic") ? "italic" : "regular";
    return [{ kind: "text", text: node.text ?? "", face, code: has("code"), strike: has("strike") }];
  });
}
/** Text with maths between $ signs. */
const mixed = (text: string): Inline[] => text.split("$").flatMap((part, i): Inline[] => (part === "" ? [] : i % 2 === 1 ? [{ kind: "math", latex: part }] : [{ kind: "text", text: part }]));

class Writer {
  page = "";
  private readonly findings: Finding[] = [];
  private readonly statements: { page: string; block: BlockOf<"note"> }[] = [];
  private unreadable = 0;
  private undrawn = 0;

  constructor(readonly setter: Setter, private readonly room: number, private readonly mode: ExportMode, private readonly tools: ComposeTools, private readonly diagrams: ReadonlyMap<string, Diagram>) {}

  words(text: string, style: Style, gap: number): Row[] {
    return this.setter.paragraph([{ kind: "text", text }], this.room, style, { gap });
  }
  heading(text: string, level: 1 | 2 | 3, gap: number): Row[] {
    return this.words(text, HEADINGS[level], gap).map(kept);
  }
  rule(gap: number): Row {
    return { height: 0.6, gap, draw: (x, y) => [{ op: "rect", x, y, width: this.room, height: 0.6, fill: RULE }] };
  }
  /** A line of the contents. Its page number is filled in once pages are known. */
  entry(title: string, to: string): Row[] {
    const lines = this.setter.paragraph([{ kind: "text", text: title }], this.room - 40, BODY, { gap: 2 });
    return lines.map((row, i) => (i === lines.length - 1 ? { ...row, refersTo: to } : row));
  }

  *warnings(): Iterable<string> {
    const { failedFormulas, missingCharacters } = this.setter;
    if (this.unreadable > 0) yield this.unreadable === 1 ? "One block is damaged, so its contents are left out." : `${this.unreadable} blocks are damaged, so their contents are left out.`;
    if (this.undrawn > 0) yield this.undrawn === 1 ? "One figure couldn’t be drawn. The reason is given in its place." : `${this.undrawn} figures couldn’t be drawn. The reasons are given in their place.`;
    if (failedFormulas > 0) yield failedFormulas === 1 ? "One formula isn’t valid LaTeX, so it is shown as written." : `${failedFormulas} formulas aren’t valid LaTeX, so they are shown as written.`;
    if (missingCharacters.size > 0) yield `These characters aren’t in the document’s fonts and appear as boxes: ${[...missingCharacters].slice(0, 12).join(" ")}`;
  }

  async block(block: Block): Promise<Row[]> {
    if (block.type === "unreadable") {
      this.unreadable += 1;
      return this.mode === "full" ? this.words("A block here is damaged and couldn’t be exported.", { ...SMALL, face: "italic" }, 9) : [];
    }
    if (block.type === "visualisation" ? isFigureEmpty(block.content.figure) : (blockDefinitions[block.type].isEmpty as (c: unknown) => boolean)(block.content)) return [];
    switch (block.type) {
      case "heading": return this.heading(block.content.text, block.content.level, { 1: 22, 2: 18, 3: 14 }[block.content.level]);
      case "text": return this.richText(block.content.doc);
      case "note": {
        if (block.content.kind === "definition" || block.content.kind === "theorem") this.statements.push({ page: this.page, block });
        return [...this.note(block), ...this.provenance(block)];
      }
      case "equation": {
        const { latex } = block.content;
        const origin = originOf(block);
        if (origin?.author === "engine") this.findings.push({ page: this.page, label: "", latex });
        return this.withProvenance(this.setter.display(named(latex, nameOf(block)), this.room, { size: MATHS, gap: 8, indent: 14 }), block);
      }
      case "calculation": return this.calculation(block);
      case "table": return this.withProvenance(this.table(block.content), block);
      case "graph": return this.withProvenance(await this.graph(block), block);
      case "visualisation": return this.visualisation(block);
      case "diagram": return this.diagram(block);
    }
  }

  /** Says where something came from, and for the engine's results how they were checked. */
  private provenance(block: Block): Row[] {
    const origin = this.mode === "clean" ? null : originOf(block);
    if (!origin || (origin.author === "engine" && !origin.check)) return [];
    const text = origin.author === "unchecked" ? "Not checked by the maths engine." : `Worked out by MathLab. ${origin.check!.how}`;
    return this.setter.paragraph(mixed(text), this.room, SMALL, { gap: 2, indent: 14 });
  }
  private withProvenance(rows: Row[], block: Block): Row[] {
    const source = this.provenance(block);
    const last = rows.at(-1);
    return source.length > 0 && last ? [...rows.slice(0, -1), { ...last, keep: true }, ...source] : rows;
  }

  private richText(doc: RichText, { gap = 8, indent = 0, room = this.room } = {}): Row[] {
    const visit = (nodes: Node[], depth: number, first: number): Row[] =>
      nodes.flatMap((node, i): Row[] => {
        const above = i === 0 ? first : 6;
        const inset = indent + depth * 18;
        if (node.type === "bulletList" || node.type === "orderedList") {
          const start = node.attrs?.start ?? 1;
          return (node.content ?? []).flatMap((item, n) => {
            const marker = node.type === "bulletList" ? "•" : `${start + n}.`;
            const [lead, ...rest] = item.content ?? [];
            return [
              ...this.setter.paragraph(inlineOf(lead?.content), room, BODY, { gap: n === 0 ? above : 3, indent: inset + 18, marker }),
              ...visit(rest, depth + 1, 3),
            ];
          });
        }
        return this.setter.paragraph(inlineOf(node.content), room, BODY, { gap: above, indent: inset });
      });
    return visit((doc.content ?? []) as unknown as Node[], 0, gap);
  }

  private note(block: BlockOf<"note">): Row[] {
    const { kind, doc } = block.content;
    const label = this.setter.paragraph([{ kind: "text", text: NOTE_LABELS[kind] }], this.room, { ...BODY, face: "bold", color: "#1a4b84" }, { gap: 11, indent: 14 });
    label.at(-1)!.keep = true;
    const body = this.richText(doc, { gap: 1, indent: 14 });
    if (kind === "proof") {
      const end = this.setter.text("∎", "regular", BODY.size, MUTED);
      body.push({ height: 11, gap: 0, draw: (x, y) => end.draw(x + this.room - end.width, y + 8) });
      if (body.length > 1) body[body.length - 2]!.keep = true;
    }
    const rows = [...label, ...body];
    return rows.map((row, i) => ({
      ...row,
      draw: (x, y, gap) => {
        const above = i === 0 ? 0 : gap;
        return [{ op: "rect", x, y: y - above, width: 1.4, height: row.height + above, fill: "#8aa5c4" }, ...row.draw(x, y, gap)];
      },
    }));
  }

  private async calculation(block: BlockOf<"calculation">): Promise<Row[]> {
    const { latex, angleUnit } = block.content;
    // What it reads from a diagram is put in, wherever in the notebook that is.
    const measured = measuredBy(block);
    const diagram = measured && this.diagrams.get(measured.blockId);
    const filled = diagram ? filledIn(latex, diagram, measured.names) : null;
    const result = answerTo(await this.tools.calculate("evaluate", { latex: filled?.latex ?? latex, angleUnit }), filled?.isRounded ?? false);
    if (result.status !== "value") {
      const rows = this.setter.display(latex, this.room, { size: MATHS, gap: 8, indent: 14 });
      if (result.status !== "issue" || this.mode === "clean") return rows;
      rows.at(-1)!.keep = true;
      return [...rows, ...this.setter.paragraph(mixed(result.issue.message), this.room, SMALL, { gap: 1, indent: 14 })];
    }
    const { exact, decimal, note } = result.value;
    const whole = `${latex}${exact === null ? "" : `=${exact}`}${decimal ? `${decimal.relation === "=" ? "=" : "\\approx "}${decimal.latex}` : ""}`;
    this.findings.push({ page: this.page, label: "", latex: whole });
    const rows = this.setter.display(whole, this.room, { size: MATHS, gap: 8, indent: 14 });
    const degrees = angleUnit === "degrees" && /\\(arc)?(sin|cos|tan|sec|csc|cot)(?![a-z])/.test(latex) ? ["Angles in degrees."] : [];
    const where = filled && filled.used.length > 0 ? [`Measured on the diagram: ${filled.used.map(({ symbol, latex: value }) => `$${symbol}${value.startsWith("\\approx") ? "" : "="}${value}$`).join(", ")}.`] : [];
    const said = [...degrees, ...where, ...(note ? [note] : [])].join(" ");
    if (!said) return rows;
    rows.at(-1)!.keep = true;
    return [...rows, ...this.setter.paragraph(mixed(said), this.room, SMALL, { gap: 1, indent: 14 })];
  }

  private table({ columns, rows }: BlockOf<"table">["content"]): Row[] {
    const size = 10;
    const cells = [columns, ...rows].map((row) => row.map((latex) => this.setter.math(latex, size)));
    const widths = columns.map((_, c) => Math.max(...cells.map((row) => row[c]?.width ?? 0)) + 24);
    // A table too wide for the page has its columns brought closer, then its cells made smaller.
    const all = widths.reduce((sum, w) => sum + w, 0);
    const fit = Math.min(1, this.room / all);
    const lines = cells.map((row, r): Row => {
      const set = row.map((cell, c) => (cell.width > widths[c]! * fit - 4 ? this.setter.math((r === 0 ? columns : rows[r - 1]!)[c]!, size * Math.max(0.4, (widths[c]! * fit - 4) / cell.width)) : cell));
      const above = Math.max(10, ...set.map((c) => c.height + 3.5));
      const below = Math.max(5, ...set.map((c) => c.depth + 3.5));
      return {
        height: above + below, gap: r === 0 ? 10 : 0, keep: r === 0 || r === cells.length - 2,
        draw: (x, y) => {
          let at = x;
          const ops = set.flatMap((cell, c) => {
            at += widths[c]! * fit;
            return cell.draw(at - cell.width - 4, y + above);
          });
          return [...ops, { op: "rect", x, y: y + above + below - 0.5, width: Math.min(all, this.room), height: r === 0 ? 0.8 : 0.4, fill: r === 0 ? MUTED : RULE }];
        },
      };
    });
    return lines.map((row, i) => (i < 2 ? row : { ...row, repeat: lines[0] }));
  }

  /** A framed drawing. */
  private picture(scenes: Scene[], gap: number): Row {
    const wide = this.mode === "clean" ? this.room * 0.8 : this.room;
    const full = scenes.reduce((sum, s) => sum + s.width, 0);
    const scale = wide / full;
    const height = Math.max(...scenes.map((s) => s.height)) * scale;
    return {
      height, gap, keep: true,
      draw: (x, y) => {
        let at = x;
        const drawn = scenes.map((scene): Op => {
          const op = this.setter.scene(scene, at, y, scale);
          at += scene.width * scale;
          return op;
        });
        return [...drawn, { op: "rect", x, y, width: wide, height, stroke: RULE, strokeWidth: 0.6 }];
      },
    };
  }

  private async graph({ content }: BlockOf<"graph">): Promise<Row[]> {
    if (content.items.every((item) => item.type === "note" || (item.type === "expression" && !item.latex.trim()))) return [];
    const { scene, key } = await workOutGraph(content, FIGURE_WIDTH, Math.min(content.height, 520));
    const heading = content.title ? this.words(content.title, { ...BODY, face: "bold" }, 13).map(kept) : [];
    if (!scene) this.undrawn += 1;
    const picture = scene ? [this.picture([scene], heading.length > 0 ? 4 : 12)] : [];
    const captions = key.flatMap(({ latex, color, problem }, i) => {
      if (problem) this.undrawn += 1;
      const lines = this.setter.paragraph([{ kind: "math", latex }, ...(problem ? [{ kind: "text", text: "  " } as const, ...mixed(problem)] : [])], this.room, { size: 9.8, leading: 14 }, { gap: i === 0 ? 5 : 1, indent: 22 });
      return lines.map((row, l): Row => (l > 0 ? row : { ...row, keep: i < key.length - 1, draw: (x, y, gap) => [...(color ? [{ op: "rect", x: x + 2, y: y + row.height / 2 - 0.6, width: 14, height: 1.6, fill: color } as const] : []), ...row.draw(x, y, gap)] }));
    });
    return [...heading, ...picture, ...captions];
  }

  private diagram({ content }: BlockOf<"diagram">): Row[] {
    const heading = content.title ? this.words(content.title, { ...BODY, face: "bold" }, 13).map(kept) : [];
    return loose([...heading, this.picture([diagramScene(content, FIGURE_WIDTH, Math.min(content.height, 520))], heading.length > 0 ? 4 : 13)]);
  }

  private async visualisation(block: BlockOf<"visualisation">): Promise<Row[]> {
    const { figure, title, height } = block.content;
    const worked = await workOut(figure, this.tools.calculate);
    const heading = title || (this.mode === "clean" ? "" : figureLabel(figure.kind));
    const rows = heading ? this.words(heading, { ...BODY, face: "bold" }, 13).map(kept) : [];
    // The height was chosen for the width of the screen, and paper is narrower.
    if (worked.draw) rows.push(this.picture(worked.draw(FIGURE_WIDTH, Math.min(height, 520), this.tools.drawSpace), heading ? 4 : 13));
    if (worked.issue) {
      this.undrawn += 1;
      return [...rows, ...this.setter.paragraph(mixed(worked.issue.message), this.room, SMALL, { gap: 5 })];
    }
    const facts = this.mode === "clean" ? worked.facts.filter((f) => f.name !== "Added so far") : worked.facts;
    for (const { name, latex } of facts) this.findings.push({ page: this.page, label: name, latex });
    rows.push(...facts.flatMap((fact, i) => this.fact(fact, i === 0 ? 6 : 1)));
    if (this.mode === "clean") return loose(rows);
    for (const note of worked.notes) rows.push(...this.setter.paragraph(mixed(note), this.room, SMALL, { gap: 3 }));
    if (this.mode === "full") {
      const settings = describeFigure(figure);
      rows.push(...this.words(`Shown with: ${settings}.`, SMALL, 3));
    }
    return loose(rows);
  }

  /** A name on the left and what was found on the right. */
  private fact({ name, latex }: FigureFact, gap: number): Row[] {
    const column = Math.min(150, this.room * 0.32);
    const names = this.setter.paragraph([{ kind: "text", text: name }], column - 10, { size: 9.4, leading: 13, color: MUTED });
    const values = this.setter.display(latex, this.room, { size: 10.2, gap, indent: column });
    const first = values[0]!;
    // Long names run on beneath, beside the value.
    const tall = names.reduce((sum, r) => sum + r.height, 0);
    const height = Math.max(first.height, tall + 2);
    values[0] = {
      ...first, height,
      draw: (x, y, above) => {
        let at = y + Math.max(1, (first.height - names[0]!.height) / 2);
        return [...names.flatMap((row) => {
          const ops = row.draw(x, at, 0);
          at += row.height;
          return ops;
        }), ...first.draw(x, y, above)];
      },
    };
    return values;
  }

  /** The end of the study edition: what the notebook states and what was found in it, gathered to revise from. */
  review(titles: Map<string, string>): Row[] {
    if (this.mode !== "study") return [];
    const statements = this.statements.filter((s) => titles.has(s.page));
    const findings = this.findings.filter((f) => titles.has(f.page));
    if (statements.length === 0 && findings.length === 0) return [];
    const rows = this.words("Review", { size: 18, leading: 23, face: "bold" }, 0).map(kept);
    rows[0] = { ...rows[0]!, fresh: true, anchor: REVIEW };
    rows.push(...this.words("Gathered from this notebook.", { ...SMALL }, 2));
    if (statements.length > 0) {
      rows.push(...this.heading("Definitions and theorems", 2, 18));
      for (const { block } of statements) rows.push(...this.note(block));
    }
    if (findings.length > 0) {
      rows.push(...this.heading("Results", 2, 20));
      for (const [id, title] of titles) {
        const own = findings.filter((f) => f.page === id);
        if (own.length === 0) continue;
        if (titles.size > 1) rows.push(...this.heading(title, 3, 12));
        for (const { label, latex } of own) rows.push(...(label ? this.fact({ name: label, latex }, 3) : this.setter.display(latex, this.room, { size: 10.2, gap: 3 })));
      }
    }
    return rows;
  }
}

const kept = (row: Row): Row => ({ ...row, keep: true });
/** Lets what follows a figure start on another page. */
const loose = (rows: Row[]): Row[] => rows.map((row, i) => (i === rows.length - 1 ? { ...row, keep: false } : row));
