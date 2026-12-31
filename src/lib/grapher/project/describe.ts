import { plainNumber } from "../engine/write";
import { FEATURE_NAMES } from "../render/overlay";
import type { Session } from "../runtime/session";
import { isConcealed, UNTITLED_GRAPH } from "./model";
import { shortName } from "./studies";

const MOST = 12;
/** The graph in words, for anyone who can't see it. */
export function describeGraph(session: Session): string {
  const { graph } = session.store;
  const { settings, space, items } = graph;
  const n = (v: number) => plainNumber(v, 4);
  const span = (letter: string, [a, b]: readonly [number, number]) => `${letter} from ${n(a)} to ${n(b)}`;
  const { x, y } = session.view;
  const parts = [settings.dimension === 3 ? `${graph.title || UNTITLED_GRAPH}, in 3D. It shows ${span("x", space.x)}, ${span("y", space.y)} and ${span("z", space.z)}.` : `${graph.title || UNTITLED_GRAPH}. It shows ${span("x", x)} and ${span("y", y)}.`];
  const drawn = items.filter((item) => {
    if (isConcealed(items, item)) return false;
    if (item.type === "table") return true;
    const statement = session.statement(item.id);
    return (item.type === "expression" || item.type === "study") && statement !== null && !statement.problem && statement.plots.length > 0;
  });
  if (drawn.length === 0) parts.push("Nothing is drawn yet.");
  else {
    const names = drawn.slice(0, MOST).map((item) => (item.type === "table" ? `a table of ${item.columns.length} columns` : shortName(session, item.id)));
    parts.push(`Drawn: ${names.join("; ")}${drawn.length > MOST ? `; and ${drawn.length - MOST} more` : ""}.`);
  }
  const { findings, subject } = session;
  if (findings && findings.id === subject) {
    const found = findings.found.features.slice(0, MOST).map((f) => `${FEATURE_NAMES[f.kind].toLowerCase()} at (${n(f.x)}, ${n(f.y)})`);
    if (found.length > 0) parts.push(`${shortName(session, subject)} has: ${found.join(", ")}.`);
  }
  return parts.join(" ");
}
