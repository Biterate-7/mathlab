import { describeFigure } from "@/lib/notebook/figure-definitions";
import { getBlockPlainText } from "@/lib/notebook/block-definitions";
import { UNTITLED_NOTEBOOK, UNTITLED_PAGE, type Block, type BlockLink, type Notebook, type Page } from "@/lib/notebook/model";
import { originOf } from "@/lib/notebook/origin";
import { LIMITS } from "./protocol";
import { expressionsOf } from "./refs";
import type { ResultStore } from "./results";

/** What a finished command leaves behind for the ones after it. */
export interface PastCommand {
  instruction: string;
  /** "" while the outcome is unknown. */
  message: string;
  status: "done" | "failed" | "stopped";
  resultIds: string[];
  createdBlockIds: string[];
  /** Questions asked along the way, with their answers. */
  answers: { question: string; answer: string }[];
  explained: boolean;
}

export interface ContextInput {
  notebook: Notebook;
  pages: Page[];
  page: Page;
  blocks: Block[];
  selectedId: string | null;
  past: PastCommand[];
  results: ResultStore;
}

export interface BuiltContext {
  text: string;
  /** What left the computer, to tell the person. */
  sent: { blocks: number; shortened: number; omitted: number; pastCommands: number };
}

const REMEMBERED = 6;
const BUDGET = LIMITS.context - 8000;
const PREVIEW = 90;
const NEARBY = 2;

const quoted = (text: string, limit: number) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return JSON.stringify(flat.length > limit ? `${flat.slice(0, limit)}…` : flat);
};
const cut = (text: string, limit: number) => (text.length > limit ? `${text.slice(0, limit)}…` : text);

const LINKS: Record<BlockLink["relation"], string> = { "derived-from": "from", graphs: "graph of", explains: "about", visualises: "picture of" };
const FIGURES = { summation: "summation visualisation", area: "integral visualisation", solid: "3D solid", revolution: "solid of revolution", surface: "3D surface", form: "drawn shape" } as const;

/** One block on one line. Prose is quoted, so that it reads as content and not as instructions. */
export function describeBlock(block: Block, proseLimit: number): { line: string; shortened: boolean } {
  if (block.type === "unreadable") return { line: `${block.id} unreadable block`, shortened: false };
  const origin = originOf(block);
  const links = block.links.map((l) => `${LINKS[l.relation]} ${l.blockId}`);
  const made = origin ? [origin.author === "engine" ? `worked out by MathLab${origin.operation ? ` with ${origin.operation}` : ""}` : "written by Claude"] : [];
  const facts = [...made, ...links].join(", ");
  const tail = facts ? ` (${facts})` : "";
  const text = getBlockPlainText(block);

  switch (block.type) {
    case "equation":
    case "calculation": {
      const latex = block.content.latex;
      const degrees = block.type === "calculation" && block.content.angleUnit === "degrees" ? " [degrees]" : "";
      const operand = origin?.operand && origin.operand !== latex ? ` [used as ${origin.operand}]` : "";
      return { line: `${block.id} ${block.type}${degrees}: ${latex.trim() ? cut(latex, 700) : "(empty)"}${operand}${tail}`, shortened: latex.length > 700 };
    }
    case "graph": {
      const { viewport: v } = block.content;
      const curves = expressionsOf(block).map((e, i) => `#${i + 1} ${cut(e, 300)}`);
      return { line: `${block.id} graph, x from ${round(v.xMin)} to ${round(v.xMax)}: ${curves.join("; ") || "(empty)"}${tail}`, shortened: false };
    }
    case "visualisation": {
      const { figure, title } = block.content;
      const maths = expressionsOf(block).map((e, i) => `#${i + 1} ${cut(e, 300)}`).join("; ");
      return { line: `${block.id} ${FIGURES[figure.kind]}${title ? ` ${quoted(title, 120)}` : ""}${maths ? ` of ${maths}` : ""}, ${describeFigure(figure)}${tail}`, shortened: false };
    }
    case "table":
      return { line: `${block.id} table, ${block.content.rows.length} rows of ${block.content.columns.join(", ")}${tail}`, shortened: false };
    case "heading":
      return { line: `${block.id} heading: ${quoted(text, 200)}`, shortened: false };
    default: {
      const maths = expressionsOf(block);
      const kind = block.type === "note" ? block.content.kind : "text";
      const list = maths.length > 0 ? ` with maths ${maths.slice(0, 12).map((e, i) => `#${i + 1} ${cut(e, 200)}`).join("; ")}` : "";
      return { line: `${block.id} ${kind}: ${text ? quoted(text, proseLimit) : "(empty)"}${list}${tail}`, shortened: text.length > proseLimit };
    }
  }
}
const round = (value: number) => Number(value.toPrecision(4));

/**
 * Describes the open page to Claude: its mathematics in full, prose in full
 * only near the selection, and the last few commands with their results. Other
 * pages are listed by title, to be read only if a command needs them.
 */
export function buildContext({ notebook, pages, page, blocks, selectedId, past, results }: ContextInput): BuiltContext {
  const selected = blocks.findIndex((b) => b.id === selectedId);
  const lastMade = past.at(-1)?.createdBlockIds ?? [];
  const recent = blocks.findIndex((b) => lastMade.includes(b.id));
  const focus = selected >= 0 ? selected : recent >= 0 ? recent : blocks.length - 1;

  const described = blocks.map((block, i) => ({ i, ...describeBlock(block, Math.abs(i - focus) <= NEARBY ? 1500 : PREVIEW) }));
  // When a page is too long, blocks nearest the focus are kept.
  const kept = new Set<number>();
  let used = 0;
  for (const { i, line } of [...described].sort((a, b) => Math.abs(a.i - focus) - Math.abs(b.i - focus))) {
    if (used + line.length > BUDGET * 0.75) break;
    used += line.length + 8;
    kept.add(i);
  }
  const shown = described.filter(({ i }) => kept.has(i));
  const omitted = blocks.length - shown.length;

  const remembered = past.slice(-REMEMBERED);
  const lines = [
    `Notebook: ${quoted(notebook.title || UNTITLED_NOTEBOOK, 120)}`,
    `Pages: ${pages.slice(0, 60).map((p, i) => `${i + 1}. ${p.id} ${quoted(p.title || UNTITLED_PAGE, 80)}${p.id === page.id ? " [open]" : ""}`).join("; ")}`,
    selected >= 0 ? `Selected: ${selectedId} (block ${selected + 1})` : "Selected: nothing",
    "",
    blocks.length === 0 ? "The open page is empty." : "Blocks of the open page, in order:",
    ...shown.map(({ i, line }) => `${i + 1}. ${line}${i === selected ? " [SELECTED]" : ""}`),
    ...(omitted > 0 ? [`(${omitted} blocks further away are not shown. read_page lists them.)`] : []),
  ];
  if (remembered.length > 0) {
    lines.push("", "Earlier commands in this notebook, oldest first:");
    for (const command of remembered) lines.push(...describePast(command, results));
  }
  return {
    // The page can't close the tag it is wrapped in and pose as the instruction.
    text: lines.join("\n").replace(/<(?=\/?\s*(?:notebook|instruction)\b)/gi, "‹").slice(0, LIMITS.context),
    sent: { blocks: shown.length, shortened: shown.filter((s) => s.shortened).length, omitted, pastCommands: remembered.length },
  };
}

function describePast(command: PastCommand, results: ResultStore): string[] {
  const outcome = { done: "", failed: " [failed]", stopped: " [stopped by the person]" }[command.status];
  const lines = [`- ${quoted(command.instruction, 300)}${outcome}`];
  for (const { question, answer } of command.answers) lines.push(`  asked ${quoted(question, 200)}, answered ${quoted(answer, 200)}`);
  for (const id of command.resultIds.slice(-8)) {
    const result = results.get(id);
    if (!result) continue;
    const { value, sources, operation, blockId } = result;
    const from = [...new Set(sources.map((s) => s.blockId))].join(", ");
    const parts = value.parts.slice(0, 8).map((p, i) => `${id}.${i + 1} ${p.latex}${p.label ? ` (${p.label})` : ""}`);
    lines.push(`  ${id} ${operation}${from ? ` from ${from}` : ""}: ${cut(value.latex, 400)}${parts.length > 1 ? ` | parts: ${parts.join("; ")}` : ""}${blockId ? ` | on the page as ${blockId}` : ""}`);
  }
  if (command.createdBlockIds.length > 0) lines.push(`  added ${command.createdBlockIds.join(", ")}`);
  if (command.message) lines.push(`  outcome: ${quoted(command.message, 300)}${command.explained ? " (an explanation was shown)" : ""}`);
  return lines;
}
