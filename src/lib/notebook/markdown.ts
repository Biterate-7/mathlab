import type { RichText } from "./model";

/**
 * Turns the light Markdown that explanations are written in into the document
 * the text editor stores: paragraphs, lists, bold, italic, code and maths
 * between dollar signs. Anything else is kept as plain text.
 */
interface Node {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string }[];
  content?: Node[];
  [key: string]: unknown;
}

const INLINE = new RegExp(
  [
    String.raw`\\\$`, // an escaped dollar
    String.raw`\$\$([\s\S]+?)\$\$`,
    String.raw`\$((?:\\.|[^$\\])+?)\$`,
    String.raw`\\\(([\s\S]+?)\\\)`,
    String.raw`\\\[([\s\S]+?)\\\]`,
    "`([^`]+)`",
    String.raw`\*\*(?=\S)([\s\S]+?)(?<=\S)\*\*`,
    String.raw`(?<![\w*])\*(?=\S)([^*]+?)(?<=\S)\*(?![\w*])`,
    String.raw`(?<!\w)_(?=\S)([^_]+?)(?<=\S)_(?!\w)`,
  ].join("|"),
  "g",
);

function inline(source: string, marks: { type: string }[] = []): Node[] {
  const nodes: Node[] = [];
  const text = (value: string) => {
    if (!value) return;
    const last = nodes.at(-1);
    if (last?.type === "text" && !last.marks?.some((m) => !marks.includes(m))) last.text += value;
    else nodes.push({ type: "text", text: value, ...(marks.length ? { marks } : {}) });
  };
  let end = 0;
  for (const match of source.matchAll(INLINE)) {
    text(source.slice(end, match.index));
    end = match.index + match[0].length;
    const [whole, display, dollar, round, square, code, bold, star, underscore] = match;
    const latex = display ?? dollar ?? round ?? square;
    if (latex !== undefined) nodes.push({ type: "inlineMath", attrs: { latex: latex.trim() } });
    else if (code !== undefined) nodes.push({ type: "text", text: code, marks: [...marks, { type: "code" }] });
    else if (bold !== undefined) nodes.push(...inline(bold, [...marks, { type: "bold" }]));
    else if (star ?? underscore) nodes.push(...inline((star ?? underscore)!, [...marks, { type: "italic" }]));
    else text(whole.slice(1));
  }
  text(source.slice(end));
  return nodes;
}

const paragraph = (source: string): Node => {
  const content = inline(source.trim());
  return content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" };
};

const BULLET = /^\s*[-*•]\s+(?!\*)/;
const NUMBER = /^\s*(\d{1,3})[.)]\s+/;

interface Run {
  kind: "paragraph" | "bulletList" | "orderedList";
  lines: string[];
}

export function markdownToRichText(markdown: string): RichText {
  const content: Node[] = [];
  let open = null as Run | null;

  const close = () => {
    if (!open) return;
    const { kind, lines } = open;
    open = null;
    if (kind === "paragraph") {
      content.push(paragraph(lines.join(" ")));
      return;
    }
    const marker = kind === "bulletList" ? BULLET : NUMBER;
    const start = kind === "orderedList" ? Number(NUMBER.exec(lines[0]!)?.[1] ?? 1) : 1;
    content.push({
      type: kind,
      ...(start > 1 ? { attrs: { start } } : {}),
      content: lines.map((line) => ({ type: "listItem", content: [paragraph(line.replace(marker, ""))] })),
    });
  };

  // Displayed maths may span lines. It becomes one line here.
  const source = markdown.replace(/\r/g, "").replace(/\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]/g, (math) => `\n\n${math.replace(/\s*\n\s*/g, " ")}\n\n`);
  for (const line of source.split("\n")) {
    if (line.trim() === "") {
      // A blank line between items does not end a list.
      if (open?.kind === "paragraph") close();
      continue;
    }
    const heading = /^#{1,6}\s+(.*?)\s*#*$/.exec(line);
    const kind = heading ? "heading" : BULLET.test(line) ? "bulletList" : NUMBER.test(line) ? "orderedList" : "paragraph";
    if (kind === "heading") {
      close();
      content.push({ type: "paragraph", content: inline(heading![1]!, [{ type: "bold" }]) });
    } else if (kind === "paragraph" && open && open.kind !== "paragraph" && /^\s{2,}/.test(line)) {
      open.lines[open.lines.length - 1] += ` ${line.trim()}`;
    } else {
      if (open?.kind !== kind) close();
      open ??= { kind, lines: [] };
      open.lines.push(line.trim());
    }
  }
  close();
  return { type: "doc", content: content.length > 0 ? content : [{ type: "paragraph" }] } as RichText;
}
