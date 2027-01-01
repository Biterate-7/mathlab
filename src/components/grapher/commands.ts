import { createId } from "@/lib/id";
import { pointLatex, rounded } from "@/lib/grapher/engine/write";
import { headingName } from "@/lib/grapher/project/lines";
import { newColumn, newExpression, nextColor, isFolded, type Item, type ItemOf } from "@/lib/grapher/project/model";
import type { Session } from "@/lib/grapher/runtime/session";
import { lineFocus } from "./context";

/** What the buttons, the menus and the keyboard all do to the list. */
const base = () => ({ id: createId("gi"), folder: null });

export function addExpression(session: Session, after: string | null, latex = "", color = nextColor(session.store.items, latex.trim() ? after : null)): string {
  const item = newExpression({ latex, color });
  session.store.add([item], after);
  session.store.select(item.id);
  lineFocus.focus(item.id);
  return item.id;
}
export function addNote(session: Session, after: string | null, text = ""): void {
  const item: ItemOf<"note"> = { ...base(), type: "note", text };
  session.store.add([item], after);
  session.store.select(item.id);
  lineFocus.focus(item.id);
}
export function addFolder(session: Session, after: string | null): void {
  const item: ItemOf<"folder"> = { ...base(), type: "folder", title: "", isOpen: true, isHidden: false };
  session.store.add([item], after);
  session.store.select(item.id);
  lineFocus.focus(item.id);
}
/** x₁ and y₁, or whichever numbers are free. */
export function columnNames(session: Session): [string, string] {
  for (let k = 1; ; k += 1) if (session.engine.ownerOf(`x_${k}`) === null && session.engine.ownerOf(`y_${k}`) === null) return [`x_{${k}}`, `y_{${k}}`];
}
export function addTable(session: Session, after: string | null, rows: readonly (readonly string[])[] = [], headers: readonly string[] = []): string {
  const { items } = session.store;
  const color = nextColor(items, after);
  const [x, y] = columnNames(session);
  const sub = /\{(\d+)\}/.exec(x)?.[1] ?? "1";
  const width = Math.max(2, ...rows.map((row) => row.length));
  const letters = ["x", "y", "z", "u", "v", "w"];
  const names = Array.from({ length: width }, (_, i) => headers[i] ?? (i === 0 ? x : i === 1 ? y : letters[i] ? `${letters[i]}_{${sub}}` : `c_{${sub}${i}}`));
  const height = Math.max(5, rows.length);
  const item: ItemOf<"table"> = {
    ...base(), type: "table", isHidden: false, hasStatistics: false,
    columns: names.map((header, i) => newColumn({ header, color, cells: Array.from({ length: height }, (_, row) => rows[row]?.[i] ?? "") })),
  };
  // Each column of heights has a colour to itself.
  const others = item.columns.slice(2);
  for (const [i, column] of others.entries()) column.color = nextColor([...items, { ...item, columns: item.columns.slice(0, i + 2) }], after);
  session.store.add([item], after);
  session.store.select(item.id);
  return item.id;
}
/** Cells copied from a spreadsheet, or null if this isn't a table of values. */
export function readCells(text: string): { rows: string[][]; headers: string[] } | null {
  const lines = text.replace(/\r/g, "").replace(/\n+$/, "").split("\n");
  const mark = lines.some((line) => line.includes("\t")) ? "\t" : lines.every((line) => /[;,]/.test(line)) ? (lines.some((line) => line.includes(";")) ? ";" : ",") : /^\s*[-+\d.]+(\s+[-+\d.]+)+\s*$/.test(lines.at(-1)!) ? /\s+/ : null;
  if (mark === null && lines.length < 2) return null;
  const rows = lines.map((line) => (mark === null ? [line.trim()] : line.trim().split(mark).map((cell) => cell.trim().replace(/^"(.*)"$/, "$1"))));
  const isNumber = (cell: string) => cell === "" || Number.isFinite(Number(cell.replace("−", "-")));
  const hasHeader = rows.length > 1 && rows[0]!.some((cell) => !isNumber(cell)) && rows[1]!.every(isNumber);
  const body = (hasHeader ? rows.slice(1) : rows).map((row) => row.map((cell) => cell.replace("−", "-")));
  const known = body.flat().filter((cell) => cell !== "");
  if (known.length === 0 || known.filter(isNumber).length < known.length * 0.8) return null;
  const headers = hasHeader ? rows[0]!.map((cell) => (/^[a-zA-Z]$/.test(cell) && !/^[xyei]$/.test(cell) ? cell : "")) : [];
  return { rows: body, headers: headers.every((h) => h !== "") ? headers : [] };
}
/** Pasted text becomes a table if it is one, and otherwise a line for each line. */
export function pasteMany(session: Session, after: string, text: string): boolean {
  const cells = readCells(text);
  if (cells && cells.rows.some((row) => row.length > 1)) {
    addTable(session, after, cells.rows, cells.headers);
    return true;
  }
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return false;
  const items: Item[] = [];
  const tidy = session.engine.tidied(lines);
  lines.forEach((line, i) => {
    // A line that begins with a quotation mark is a note, as it is when typed.
    if (line.startsWith('"')) items.push({ type: "note", id: createId("gi"), folder: null, text: line.slice(1).trim() });
    else items.push(newExpression({ latex: tidy[i]!, color: nextColor([...session.store.items, ...items], after) }));
  });
  session.store.add(items, after);
  session.store.select(items.at(-1)!.id);
  return true;
}

const shownItems = (session: Session) => session.store.items.filter((item) => !isFolded(session.store.items, item));
/** Moves the caret to the line above or below. */
export function stepLine(session: Session, from: string, way: "previous" | "next"): boolean {
  const items = shownItems(session);
  const at = items.findIndex((item) => item.id === from);
  const next = items[at + (way === "previous" ? -1 : 1)];
  if (!next) return false;
  session.store.select(next.id);
  lineFocus.focus(next.id, way === "previous" ? "end" : "start");
  return true;
}
/** Puts the caret in the first line, or in the last. */
export function focusEdge(session: Session, edge: "start" | "end"): void {
  const item = shownItems(session).at(edge === "start" ? 0 : -1);
  if (!item) return void addExpression(session, null);
  session.store.select(item.id);
  lineFocus.focus(item.id, edge);
}
/** Takes a line away and leaves the caret on the one before it. */
export function removeLine(session: Session, id: string): void {
  const items = shownItems(session);
  const at = items.findIndex((item) => item.id === id);
  const next = items[at - 1] ?? items[at + 1];
  session.store.remove(id);
  if (session.store.items.length === 0) addExpression(session, null);
  else if (next && session.store.item(next.id)) {
    session.store.select(next.id);
    lineFocus.focus(next.id);
  }
}
/** A copy keeps its letter only if nothing else would then have the same one. */
export function duplicateItem(session: Session, id: string): void {
  const taken = new Set<string>();
  const free = (n: string): string => {
    const letter = n.split("_")[0]!;
    for (let k = 1; ; k += 1) {
      const name = `${letter}_${k}`;
      if (!taken.has(name) && session.engine.ownerOf(name) === null && session.engine.freeName([name]) === name) {
        taken.add(name);
        return name;
      }
    }
  };
  const written = (n: string) => n.replace(/_(.+)/, "_{$1}");
  const copy = session.store.duplicate(id, (item) => {
    if (item.type === "expression") {
      const name = headingName(item.latex);
      if (name && !/^[xyr]$/.test(name) && /^\s*\\?[a-zA-Z]+(_\{?\w+\}?)?\s*(=|\\left\(|\()/.test(item.latex)) return { ...item, latex: item.latex.replace(/^\s*\\?[a-zA-Z]+(_\{[^}]*\}|_\w)?/, written(free(name))) };
      return item;
    }
    if (item.type !== "table") return item;
    return { ...item, columns: item.columns.map((column) => (headingName(`${column.header}=1`) ? { ...column, header: written(free(headingName(`${column.header}=1`)!)) } : column)) };
  });
  if (copy) session.store.select(copy);
}
export const pointText = (x: number, y: number, precision = 10): string => pointLatex([rounded(x, precision), rounded(y, precision)]);
export const pointText3 = (p: readonly number[]): string => pointLatex(p.map((v) => rounded(v, 4)));
