import { newDiagram } from "@/lib/diagram/model";
import { describeDiagram } from "@/lib/diagram/describe";
import { createId } from "@/lib/id";
import { describeFigure, figureExpressions, figureLabel, isFigureEmpty, newVisualisation } from "./figure-definitions";
import {
  DEFAULT_GRAPH_SETTINGS,
  DEFAULT_VIEWPORT,
  type Block,
  type BlockContent,
  type BlockType,
  type GraphColor,
  type GraphExpression,
  type RichText,
  type Settings,
} from "./model";

/** A mathematical expression found in a block, addressable without the DOM. */
export interface ExpressionRef {
  blockId: string;
  /** Set when a block holds several expressions, such as a graph. */
  expressionId?: string;
  role: "equation" | "calculation" | "graph" | "inline" | "figure";
  latex: string;
}

interface BlockDefinition<T extends BlockType> {
  label: string;
  hint: string;
  keywords: string[];
  createContent(settings: Settings): BlockContent<T>;
  isEmpty(content: BlockContent<T>): boolean;
  expressions(content: BlockContent<T>): Omit<ExpressionRef, "blockId">[];
  plainText(content: BlockContent<T>): string;
}

export const GRAPH_COLORS: GraphColor[] = ["blue", "red", "green", "violet", "ochre", "graphite"];

export function createGraphExpression(latex = "", existing: GraphExpression[] = []): GraphExpression {
  const used = new Set(existing.map((e) => e.color));
  const color =
    GRAPH_COLORS.find((c) => !used.has(c)) ??
    GRAPH_COLORS[existing.length % GRAPH_COLORS.length] ??
    "blue";
  return { id: createId("expr"), latex, color, visible: true };
}

export const emptyRichText = (): RichText => ({ type: "doc", content: [{ type: "paragraph" }] });

type RichNode = { type?: unknown; text?: unknown; attrs?: unknown; content?: unknown };

function walk(node: RichNode, visit: (node: RichNode) => void) {
  visit(node);
  if (Array.isArray(node.content)) for (const child of node.content) walk(child as RichNode, visit);
}

const inlineLatex = (node: RichNode): string =>
  String((node.attrs as { latex?: unknown } | undefined)?.latex ?? "");

export function richTextToPlainText(doc: RichText): string {
  let out = "";
  walk(doc, (node) => {
    if (node.type === "text") out += String(node.text ?? "");
    else if (node.type === "inlineMath") out += `$${inlineLatex(node)}$`;
    else if (node.type === "hardBreak") out += "\n";
    else if (node.type === "paragraph" && out && !out.endsWith("\n")) out += "\n";
  });
  return out.trim();
}

function richTextExpressions(doc: RichText): Omit<ExpressionRef, "blockId">[] {
  const found: Omit<ExpressionRef, "blockId">[] = [];
  walk(doc, (node) => {
    if (node.type === "inlineMath") found.push({ role: "inline", latex: inlineLatex(node) });
  });
  return found;
}

export const blockDefinitions: { [T in BlockType]: BlockDefinition<T> } = {
  text: {
    label: "Text",
    hint: "Write in words, with inline maths",
    keywords: ["paragraph", "prose", "write"],
    createContent: () => ({ doc: emptyRichText() }),
    isEmpty: (c) => richTextToPlainText(c.doc) === "",
    expressions: (c) => richTextExpressions(c.doc),
    plainText: (c) => richTextToPlainText(c.doc),
  },
  heading: {
    label: "Heading",
    hint: "Start a new section",
    keywords: ["title", "section", "h1", "h2", "h3"],
    createContent: () => ({ text: "", level: 2 }),
    isEmpty: (c) => c.text.trim() === "",
    expressions: () => [],
    plainText: (c) => c.text,
  },
  equation: {
    label: "Equation",
    hint: "Typeset an expression",
    keywords: ["math", "maths", "formula", "latex"],
    createContent: () => ({ latex: "" }),
    isEmpty: (c) => c.latex.trim() === "",
    expressions: (c) => [{ role: "equation", latex: c.latex }],
    plainText: (c) => `$$${c.latex}$$`,
  },
  calculation: {
    label: "Calculation",
    hint: "Evaluate an expression",
    keywords: ["compute", "evaluate", "calculator", "solve"],
    createContent: (settings) => ({ latex: "", angleUnit: settings.defaultAngleUnit }),
    isEmpty: (c) => c.latex.trim() === "",
    expressions: (c) => [{ role: "calculation", latex: c.latex }],
    plainText: (c) => `$$${c.latex}$$`,
  },
  graph: {
    label: "Graph",
    hint: "Plot functions and curves",
    keywords: ["plot", "function", "curve", "chart"],
    createContent: () => ({
      expressions: [createGraphExpression()],
      viewport: { ...DEFAULT_VIEWPORT },
      settings: { ...DEFAULT_GRAPH_SETTINGS },
    }),
    isEmpty: (c) => c.expressions.every((e) => e.latex.trim() === ""),
    expressions: (c) =>
      c.expressions.map((e) => ({ expressionId: e.id, role: "graph" as const, latex: e.latex })),
    plainText: (c) => c.expressions.map((e) => `$$${e.latex}$$`).join("\n"),
  },
  note: {
    label: "Note",
    hint: "Explanation, definition or proof",
    keywords: ["explanation", "definition", "theorem", "proof", "remark", "example"],
    createContent: () => ({ kind: "explanation", doc: emptyRichText() }),
    isEmpty: (c) => richTextToPlainText(c.doc) === "",
    expressions: (c) => richTextExpressions(c.doc),
    plainText: (c) => richTextToPlainText(c.doc),
  },
  table: {
    label: "Table",
    hint: "Values worked out by MathLab",
    keywords: ["values"],
    createContent: () => ({ columns: ["x"], rows: [] }),
    isEmpty: (c) => c.rows.length === 0,
    expressions: () => [],
    plainText: (c) => [c.columns, ...c.rows].map((row) => row.map((cell) => `$${cell}$`).join(" | ")).join("\n"),
  },
  visualisation: {
    label: "Visualisation",
    hint: "A sum, an integral or a solid to explore",
    keywords: ["visualise"],
    createContent: () => newVisualisation("summation"),
    isEmpty: (c) => isFigureEmpty(c.figure),
    expressions: (c) => figureExpressions(c.figure).map((latex) => ({ role: "figure" as const, latex })),
    plainText: (c) =>
      [c.title, `${figureLabel(c.figure.kind)}: ${describeFigure(c.figure)}`, ...figureExpressions(c.figure).slice(0, 1).map((e) => `$$${e}$$`)].filter(Boolean).join("\n"),
  },
  diagram: {
    label: "Diagram",
    hint: "Draw, construct and measure shapes",
    keywords: ["draw", "drawing", "sketch", "geometry", "shape", "triangle", "circle", "construct", "bar model", "number line", "venn"],
    createContent: newDiagram,
    isEmpty: (c) => c.objects.length === 0 && c.title.trim() === "",
    expressions: (c) => c.objects.flatMap((object) => (object.kind === "curve" ? [{ expressionId: object.id, role: "figure" as const, latex: object.latex }] : [])),
    plainText: describeDiagram,
  },
};

/** What a block is called. A visualisation goes by the kind of figure it holds. */
export const blockLabel = (block: Block): string =>
  block.type === "unreadable" ? "Unreadable block" : block.type === "visualisation" ? figureLabel(block.content.figure.kind) : blockDefinitions[block.type].label;

/** Looks a block's definition up without losing the type/content pairing. */
function withDefinition<R>(
  block: Block,
  fallback: R,
  read: <T extends BlockType>(definition: BlockDefinition<T>, content: BlockContent<T>) => R,
): R {
  if (block.type === "unreadable") return fallback;
  return read(blockDefinitions[block.type] as BlockDefinition<BlockType>, block.content);
}

export const getBlockExpressions = (block: Block): ExpressionRef[] =>
  withDefinition<ExpressionRef[]>(block, [], (definition, content) =>
    definition
      .expressions(content)
      .filter((e) => e.latex.trim() !== "")
      .map((e) => ({ ...e, blockId: block.id })),
  );

export const getBlockPlainText = (block: Block): string =>
  withDefinition(block, "", (definition, content) => definition.plainText(content));

export const isBlockEmpty = (block: Block): boolean =>
  withDefinition(block, false, (definition, content) => definition.isEmpty(content));
