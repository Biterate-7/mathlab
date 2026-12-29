import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { beforeAll, describe, expect, it } from "vitest";
import { compose, type ComposeOptions } from "@/lib/document/compose";
import { Fonts } from "@/lib/document/fonts";
import { piecesOf, typeset } from "@/lib/document/formula";
import { Setter, paginate, type Row } from "@/lib/document/flow";
import type { LaidOutDocument, Op } from "@/lib/document/ops";
import { writePdf } from "@/lib/document/pdf";
import { operations } from "@/lib/math/dispatch";
import { Draft } from "@/lib/diagram/edit";
import { newDiagram } from "@/lib/diagram/model";
import { createBlock, createNotebook, createPage, type NewBlock } from "@/lib/notebook/factory";
import { newVisualisation } from "@/lib/notebook/figure-definitions";
import type { FigureOf } from "@/lib/notebook/figures";
import { markdownToRichText } from "@/lib/notebook/markdown";
import { DEFAULT_SETTINGS, type Block } from "@/lib/notebook/model";
import { originMetadata, originOf } from "@/lib/notebook/origin";
import type { Calculate } from "@/lib/visualisation/worked";
import type { Contents } from "@/lib/versions/model";

const fonts = new Fonts(async (file) => new Uint8Array(await readFile(`public/fonts/stix-two-text/${file}`)));
const calculate: Calculate = async (operation, input) => (operations[operation] as (i: unknown) => never)(input);
const NOW = Date.UTC(2026, 11, 25, 12);
const notebook = (...pages: [string, NewBlock[]][]): Contents => {
  const book = { ...createNotebook("Calculus notes"), description: "Autumn term" };
  return {
    notebook: book,
    pages: pages.map(([title, specs]) => {
      const page = createPage(book.id, title);
      return { page, blocks: specs.map((spec) => createBlock(page.id, spec, DEFAULT_SETTINGS)) };
    }),
  };
};
const make = (contents: Contents, options: Partial<ComposeOptions> = {}, signal = new AbortController().signal) =>
  compose(contents, { mode: "full", paper: "a4", pageId: null, now: NOW, ...options }, { fonts, calculate, signal });
const flat = (ops: Op[]): Op[] => ops.flatMap((op) => (op.op === "group" ? [op, ...flat(op.ops)] : [op]));
/** The words of a page in the order they were set. */
const wordsOn = (ops: Op[]) => flat(ops).flatMap((op) => (op.op === "text" ? [op.text] : [])).join(" ");
const words = (doc: LaidOutDocument) => doc.pages.map(wordsOn).join("\n");
const text = (markdown: string): NewBlock => ({ type: "text", content: { doc: markdownToRichText(markdown) } });
const equation = (latex: string): NewBlock => ({ type: "equation", content: { latex } });

beforeAll(() => fonts.load("a"), 20_000);

describe("named equations", () => {
  it("have their name beside them", async () => {
    const plain = notebook(["Page", [equation("x=1")]]);
    const numbered = structuredClone(plain);
    numbered.pages[0]!.blocks[0]!.metadata.name = "7";
    const glyphs = async (contents: Contents) => flat((await make(contents)).pages.flatMap((p) => p)).filter((op) => op.op === "glyph").length;
    expect(await glyphs(numbered)).toBe((await glyphs(plain)) + 3);
  });
});

describe("formulas", () => {
  it("are set from the maths font with sensible sizes", () => {
    const half = typeset("\\frac{1}{2}", true)!;
    expect(half.height).toBeGreaterThan(1);
    expect(half.depth).toBeGreaterThan(0.5);
    expect(half.marks.filter((m) => m.kind === "outline")).toHaveLength(2);
    expect(half.marks.filter((m) => m.kind === "bar")).toHaveLength(1);
  });
  it.each(["\\int_0^1x^2\\differentialD x", "\\exponentialE^{\\imaginaryI\\pi}", "\\mleft(\\frac{a}{b}\\mright)", "\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}", "\\begin{cases}x&x>0\\\\0&\\text{otherwise}\\end{cases}", "x\\in\\R", "\\placeholder{}+1", "30\\degree", "\\sum_{k=1}^{\\infty}\\frac{1}{k^2}=\\frac{\\pi^2}{6}"])("reads what the editor writes: %s", (latex) => {
    expect(typeset(latex, true)?.marks.length).toBeGreaterThan(0);
  });
  it("reports what isn’t LaTeX instead of drawing an error", () => {
    expect(typeset("\\frac{1", true)).toBeNull();
    expect(typeset("\\nonsense", true)).toBeNull();
  });
  it("breaks only at signs that aren’t inside anything", () => {
    expect(piecesOf("a+b=c-(d+e)\\cdot\\left(f-g\\right)")).toEqual(["a", "+b", "=c", "-(d+e)\\cdot\\left(f-g\\right)"]);
    expect(piecesOf("x=-1+e^{-x+1}")).toEqual(["x", "=-1", "+e^{-x+1}"]);
    expect(piecesOf("\\begin{pmatrix}1+a&2\\end{pmatrix}+B")).toEqual(["\\begin{pmatrix}1+a&2\\end{pmatrix}", "+B"]);
  });
  it("keeps a formula wider than the page inside the margins, at a readable size", () => {
    const setter = new Setter(fonts);
    const long = Array.from({ length: 40 }, (_, i) => `a_{${i}}x^{${i}}`).join("+");
    const rows = setter.display(long, 460, { size: 11.5 });
    expect(rows.length).toBeGreaterThan(2);
    const reach = rows.flatMap((r) => r.draw(0, 0, 0)).map((op) => (op.op === "glyph" ? op.matrix[4] : 0));
    expect(Math.max(...reach)).toBeLessThanOrEqual(460);
    const sizes = rows.flatMap((r) => r.draw(0, 0, 0)).map((op) => (op.op === "glyph" ? op.matrix[0] : 1));
    expect(Math.max(...sizes.filter((s) => s < 1))).toBeCloseTo(0.0115, 5);
  });
});

describe("pages", () => {
  const row = (height: number, more: Partial<Row> = {}): Row => ({ height, gap: 0, draw: (x, y) => [{ op: "rect", x, y, width: 1, height }], ...more });
  const frame = { x: 0, y: 0, width: 100, height: 100 };
  it("keep a heading with what follows it", () => {
    const { pages } = paginate([row(80), row(10, { keep: true }), row(20)], frame);
    expect(pages.map((p) => p.length)).toEqual([1, 2]);
  });
  it("repeat a table’s head, and never lose or overflow anything", () => {
    const head = row(10);
    const { pages } = paginate([{ ...head, keep: true }, ...Array.from({ length: 30 }, () => row(12, { repeat: head }))], frame);
    expect(pages.flat()).toHaveLength(31 + pages.length - 1);
    for (const ops of pages) for (const op of ops) if (op.op === "rect") expect(op.y + op.height).toBeLessThanOrEqual(100);
  });
  it("split a group taller than a page", () => {
    const { pages } = paginate(Array.from({ length: 9 }, () => row(30, { keep: true })), frame);
    expect(pages.map((p) => p.length)).toEqual([3, 3, 3]);
  });
});

const solid = { ...newVisualisation("solid") };
const sample = () => notebook(
  ["Areas", [
    { type: "heading", content: { text: "The region", level: 1 } },
    text("We want $\\int_0^2 x^2\\,dx$ **exactly**.\n\n- first\n- second"),
    { type: "note", content: { kind: "definition", doc: markdownToRichText("An *antiderivative* of $f$ has derivative $f$.") } },
    { type: "calculation", content: { latex: "\\frac{1}{3}+\\frac{1}{6}", angleUnit: "radians" } },
    { type: "graph", content: { expressions: [{ id: "expr_1", latex: "y=\\sin(x)", color: "blue", visible: true }], viewport: { xMin: -5, xMax: 5, yMin: -2, yMax: 2 }, settings: { height: 300, showAxes: true, showGrid: true, showLabels: true, equalScale: false } } },
    { type: "visualisation", content: newVisualisation("area") },
    { type: "text" }, { type: "equation" },
  ]],
  ["Volumes", [{ type: "visualisation", content: solid }, { type: "visualisation", content: newVisualisation("summation") }, { type: "table", content: { columns: ["x", "x^2"], rows: [["1", "1"], ["2", "4"]] } }]],
  ["Empty", []],
);

describe("the three editions", () => {
  it("full: everything, with description, contents, date and settings", async () => {
    const doc = await make(sample());
    const all = words(doc);
    for (const expected of ["Calculus", "Autumn", "Contents", "Exported", "antiderivative", "Definition", "3D", "Shown", "This page is empty."].join(" ").split(" ")) expect(all).toContain(expected);
    expect(doc.outline.map((o) => o.title)).toEqual(["Areas", "Volumes", "Empty"]);
    expect(doc.warnings).toEqual([]);
    expect(wordsOn(doc.pages[0]!)).toMatch(/1 \/ \d/);
  });
  it("clean: no editor details, no empty page, and shorter", async () => {
    const [full, clean] = await Promise.all([make(sample()), make(sample(), { mode: "clean" })]);
    const all = words(clean);
    for (const absent of ["Autumn", "Contents", "Exported", "Shown", "empty"]) expect(all).not.toContain(absent);
    expect(all).toContain("antiderivative");
    expect(clean.pages.length).toBeLessThan(full.pages.length);
  });
  it("study: gathers definitions and results that are in the notebook, and nothing else", async () => {
    const doc = await make(sample(), { mode: "study" });
    const last = words({ ...doc, pages: doc.pages.slice(doc.pages.findIndex((p) => wordsOn(p).includes("Review"))) });
    expect(last).toContain("Definitions and theorems".split(" ")[0]);
    expect(last).toContain("antiderivative");
    expect(last).toContain("Volume");
    const plain = await make(notebook(["Notes", [text("Only words here.")]]), { mode: "study" });
    expect(words(plain)).not.toContain("Review");
    // A margin is left to write in.
    const edges = flat(doc.pages[0]!).flatMap((op) => (op.op === "rect" ? [op.x + op.width] : []));
    expect(Math.max(...edges)).toBeLessThanOrEqual(595.28 - 132 + 0.01);
  });
  it("say where results and explanations came from, except in clean notes", async () => {
    const contents = notebook(["P", [equation("2x")]]);
    const block = contents.pages[0]!.blocks[0]! as Extract<Block, { type: "equation" }>;
    block.metadata = originMetadata("equation", block.content, { author: "engine", operation: "differentiate", operand: null, check: { status: "verified", how: "Compared at 12 points." } });
    expect(words(await make(contents))).toContain("Compared at 12 points.".split(" ")[0]);
    expect(words(await make(contents, { mode: "clean" }))).not.toContain("Compared");
  });
  it("say when writing in an older notebook wasn’t checked, whoever it names as its author", async () => {
    const contents = notebook(["P", [equation("2x")]]);
    const block = contents.pages[0]!.blocks[0]! as Extract<Block, { type: "equation" }>;
    const { origin } = originMetadata("equation", block.content, { author: "unchecked", operation: null, operand: null, check: null });
    block.metadata = { origin: { ...origin, author: "someone else" } };
    expect(originOf(block)).toEqual(origin);
    expect(words(await make(contents))).toContain("Not checked by the maths engine.");
    expect(words(await make(contents, { mode: "clean" }))).not.toContain("Not checked");
  });
  it("can hold one page only, and say so when there is nothing", async () => {
    const contents = sample();
    const doc = await make(contents, { pageId: contents.pages[1]!.page.id });
    expect(doc.title).toBe("Volumes");
    expect(words(doc)).not.toContain("antiderivative");
    await expect(make(notebook(["A", []]), { mode: "clean" })).rejects.toThrow("nothing to export");
  });
});

describe("content", () => {
  it("follows the figure as it is set now", async () => {
    const at = async (radius: number) => words(await make(notebook(["P", [{ type: "visualisation", content: { ...solid, figure: { ...(solid.figure as FigureOf<"solid">), radius } } }]])));
    expect(await at(3)).toContain("radius 3".split(" ")[1]);
    expect(await at(3)).not.toEqual(await at(5));
  });
  it("draws a diagram, and works out what is measured on it", async () => {
    const draft = new Draft(newDiagram());
    draft.polygon([[0, 0], [4, 0], [4, 3], [0, 3]], "rectangle");
    draft.add({ kind: "stroke", dots: [[0, 1, 0.5], [1, 2, 0.5], [2, 1, 0.5]] });
    const contents = notebook(["P", [{ type: "diagram", content: { ...newDiagram(), title: "A sketch", objects: draft.objects, constraints: draft.constraints } }]]);
    const [page] = contents.pages;
    page!.blocks.push(createBlock(page!.page.id, { type: "calculation", content: { latex: "\\frac{1}{2}AB\\times BC", angleUnit: "degrees" }, links: [{ relation: "measures", blockId: page!.blocks[0]!.id }] }, DEFAULT_SETTINGS));
    const doc = await make(contents);
    expect(doc.warnings).toEqual([]);
    expect(words(doc)).toMatch(/A sketch[\s\S]*Measured on the diagram/);
    expect(flat(doc.pages.flat()).some((op) => op.op === "path" && op.hasRoundEnds)).toBe(true);
    expect((await writePdf(doc, fonts, new AbortController().signal)).length).toBeGreaterThan(1000);
  });
  it("explains what can’t be drawn or set, in place and as a warning", async () => {
    const broken = notebook(["P", [equation("\\frac{1"), { type: "visualisation", content: { ...newVisualisation("area"), figure: { ...(newVisualisation("area").figure as FigureOf<"area">), expression: "\\frac{1}{x}", from: "-1", to: "1" } } }]]);
    broken.pages[0]!.blocks.push({ id: "blk_x", pageId: broken.pages[0]!.page.id, links: [], metadata: {}, createdAt: 0, updatedAt: 0, type: "unreadable", content: { reason: "", record: {} } });
    const doc = await make(broken);
    expect(doc.warnings).toHaveLength(3);
    expect(words(doc)).toContain("\\frac{1");
  });
  it("uses the maths font for signs the text font lacks, and warns about the rest", async () => {
    const doc = await make(notebook(["Ünïcode Ωλ Жук", [text("a ≤ b → c, and 漢")]]));
    expect(doc.warnings).toEqual([expect.stringContaining("漢")]);
    expect(flat(doc.pages[0]!).some((op) => op.op === "glyph")).toBe(true);
  });
  it("stops when asked", async () => {
    const abort = new AbortController();
    const run = make(sample(), {}, abort.signal);
    abort.abort();
    await expect(run).rejects.toThrow();
  });
  it("keeps everything on the page in a long notebook", async () => {
    const paragraph = text("The quick brown fox jumps over the lazy dog, again and again, until $x^2+y^2=z^2$ holds. ".repeat(6));
    const long = notebook(...Array.from({ length: 12 }, (_, i): [string, NewBlock[]] => [`Page ${i + 1}`, Array.from({ length: 12 }, (_, j) => (j % 3 === 2 ? equation(`a_{${j}}=\\frac{${i}}{${j}}`) : paragraph))]));
    for (const paper of ["a4", "letter"] as const) {
      const doc = await make(long, { paper });
      expect(doc.pages.length).toBeGreaterThan(24);
      for (const page of doc.pages) for (const op of flat(page)) {
        const [x, y] = op.op === "glyph" ? [op.matrix[4], op.matrix[5]] : op.op === "text" || op.op === "rect" ? [op.x, op.y] : [100, 100];
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThan(doc.width);
        expect(y).toBeLessThan(doc.height - 30);
      }
    }
  });
});

it("writes a PDF that opens, with its pages, title and outline", async () => {
  const doc = await make(sample());
  const bytes = await writePdf(doc, fonts, new AbortController().signal);
  if (process.env.KEEP_PDF) await (await import("node:fs/promises")).writeFile(`${process.env.KEEP_PDF}/full.pdf`, bytes);
  if (process.env.KEEP_PDF) for (const mode of ["clean", "study"] as const) await (await import("node:fs/promises")).writeFile(`${process.env.KEEP_PDF}/${mode}.pdf`, await writePdf(await make(sample(), { mode }), fonts, new AbortController().signal));
  const read = await PDFDocument.load(bytes);
  expect(read.getPageCount()).toBe(doc.pages.length);
  expect(read.getTitle()).toBe("Calculus notes");
  expect(bytes.length).toBeLessThan(600_000);
  const abort = new AbortController();
  abort.abort();
  await expect(writePdf(doc, fonts, abort.signal)).rejects.toThrow();
}, 20_000);
