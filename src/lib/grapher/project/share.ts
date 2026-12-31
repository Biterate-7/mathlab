import { toLatex } from "../language/latex";
import type { Session } from "../runtime/session";
import { GRAPH_VERSION, copiesOf, readGraph, type Graph } from "./model";

/** Ways for a graph to leave this browser and come back: a link that holds all of it, and a file. */

const LINK = "g1.";
/** Longer than this, and many programs cut a link short. */
export const LONGEST_LINK = 24_000;
/** Far more than any real graph, so that a small link can't unpack to something that fills the memory. */
const MOST_UNPACKED = 12_000_000;

const toText = (bytes: Uint8Array): string => {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};
const toBytes = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

async function through(stream: ReadableStream<Uint8Array>, most = Infinity): Promise<Uint8Array<ArrayBuffer>> {
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > most) {
      await reader.cancel();
      throw new Error("This graph is too large to open.");
    }
    parts.push(value);
  }
  const all = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

/** What goes after # in a link. Pictures are left out, as a link can't hold them. */
export async function packed(graph: Graph): Promise<{ text: string; dropped: number }> {
  const items = graph.items.filter((item) => item.type !== "image");
  const plain = new Blob([JSON.stringify({ ...graph, items, version: GRAPH_VERSION })]);
  const bytes = await through(plain.stream().pipeThrough(new CompressionStream("deflate-raw")));
  return { text: LINK + toText(bytes), dropped: graph.items.length - items.length };
}
export const isPacked = (text: string): boolean => text.startsWith(LINK);
/** Reads such a link. It becomes a graph of its own, whoever made it. Null if there is no graph in it. */
export async function unpacked(text: string): Promise<{ graph: Graph; skipped: number } | null> {
  if (!isPacked(text)) return null;
  try {
    const stream = new Blob([toBytes(text.slice(LINK.length))]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const read = asNew(JSON.parse(new TextDecoder().decode(await through(stream, MOST_UNPACKED))));
    if (!read) return null;
    // A link made here never holds a picture.
    const items = read.graph.items.filter((item) => item.type !== "image");
    return { graph: { ...read.graph, items }, skipped: read.skipped + read.graph.items.length - items.length };
  } catch {
    return null;
  }
}
export function asNew(raw: unknown): { graph: Graph; skipped: number } | null {
  const read = readGraph(raw);
  if (!read) return null;
  return { graph: { ...read.graph, items: copiesOf(read.graph.items) }, skipped: read.skipped };
}

const KIND = "mathlab-graph";
export const fileOf = (graph: Graph): string => JSON.stringify({ kind: KIND, graph: { ...graph, version: GRAPH_VERSION } }, null, 1);
export function fromFile(text: string): { graph: Graph; skipped: number } | null {
  try {
    const raw = JSON.parse(text) as { kind?: unknown; graph?: unknown } | null;
    return raw?.kind === KIND ? asNew(raw.graph) : null;
  } catch {
    return null;
  }
}

/** Every line as LaTeX, one to a line, which can be pasted back in. */
export function listText(session: Session): string {
  return session.store.items.flatMap((item): string[] => {
    switch (item.type) {
      case "expression": return item.latex.trim() ? [session.latexOf(item.id)] : [];
      case "note": return item.text.trim() ? item.text.split("\n").map((line) => `" ${line}`) : [];
      case "folder": return [`" ${item.title || "Folder"}`];
      case "study": {
        const node = session.statement(item.id)?.node;
        return node ? [toLatex(node)] : [];
      }
      default: return [];
    }
  }).join("\n");
}
