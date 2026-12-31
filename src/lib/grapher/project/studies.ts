import type { Session } from "../runtime/session";
import type { Item, ItemOf } from "./model";

type Kind = ItemOf<"study">["study"];
interface Field {
  key: string;
  label: string;
  /** What it stands at when it is left empty, and at first. */
  start: string;
}
export interface StudyInfo {
  kind: Kind;
  label: string;
  /** What kinds of line it is for. A sideways one is x = f(y). */
  for: readonly ("explicit" | "sideways" | "parametric" | "polar" | "surface")[];
  fields: readonly Field[];
  options?: { label: string; choices: readonly { value: string; label: string }[] };
  hasSecond?: boolean;
  dimension?: 3;
}
const at = (label = "At"): Field => ({ key: "a", label, start: "1" });
const ends: Field[] = [{ key: "a", label: "From", start: "0" }, { key: "b", label: "To", start: "3" }];
const CURVES = ["explicit", "parametric", "polar"] as const;
const ALL = [...CURVES, "sideways"] as const;

export const STUDIES: readonly StudyInfo[] = [
  { kind: "tangent", label: "Tangent", for: ALL, fields: [at()] },
  { kind: "normal", label: "Normal", for: ALL, fields: [at()] },
  { kind: "derivative", label: "Derivative", for: ["explicit"], fields: [] },
  { kind: "second", label: "Second derivative", for: ["explicit"], fields: [] },
  { kind: "area", label: "Area under it", for: CURVES, fields: ends },
  { kind: "between", label: "Area between two curves", for: ["explicit"], fields: ends, hasSecond: true },
  { kind: "sum", label: "Sum of strips", for: ["explicit"], fields: [...ends, { key: "n", label: "Strips", start: "6" }], options: { label: "Heights", choices: [{ value: "left", label: "Left ends" }, { value: "middle", label: "Midpoints" }, { value: "right", label: "Right ends" }, { value: "trapezium", label: "Trapezia" }] } },
  { kind: "accumulate", label: "Accumulated area", for: ["explicit"], fields: [{ key: "a", label: "From", start: "0" }] },
  { kind: "limit", label: "Limit", for: ["explicit"], fields: [{ key: "a", label: "As x nears", start: "0" }] },
  { kind: "length", label: "Length of a stretch", for: CURVES, fields: ends },
  { kind: "motion", label: "Position, velocity and speed", for: ["parametric"], fields: [{ key: "a", label: "At time", start: "1" }], options: { label: "Arrows", choices: [{ value: "velocity", label: "Velocity" }, { value: "both", label: "Velocity and acceleration" }] } },
  { kind: "revolve", label: "Solid of revolution", for: ["explicit"], fields: [...ends, { key: "turn", label: "Through", start: "2π" }], options: { label: "About", choices: [{ value: "x", label: "The x-axis" }, { value: "y", label: "The y-axis" }] } },
  { kind: "slice", label: "Cross-section", for: ["surface"], fields: [{ key: "a", label: "At", start: "0" }], options: { label: "Across", choices: [{ value: "z", label: "z = " }, { value: "x", label: "x = " }, { value: "y", label: "y = " }] }, dimension: 3 },
  { kind: "meet", label: "Where two surfaces meet", for: ["surface"], fields: [], hasSecond: true, dimension: 3 },
];
export const studyInfo = (kind: Kind): StudyInfo => STUDIES.find((s) => s.kind === kind)!;

/** What a line can be studied as, or null if it can't. */
export function studiable(session: Session, id: string): StudyInfo["for"][number] | null {
  const statement = session.statement(id);
  if (!statement || statement.problem) return null;
  if (session.store.graph.settings.dimension === 3 && statement.plots.some((p) => ["surface", "surface-parametric", "implicit3", "revolved"].includes(p.p))) return "surface";
  return curveType(session, id);
}
function curveType(session: Session, id: string): StudyInfo["for"][number] | null {
  const source = session.engine.source(id);
  return source?.type === "explicit" && source.axis === "x" ? "sideways" : (source?.type ?? null);
}
/** Whether a line can be studied in some way, whether or not that would be offered at the moment. */
export function canBe(session: Session, id: string, kind: Kind): boolean {
  const type = studiable(session, id);
  // In space a sheet such as y = x² is still a curve too.
  return type !== null && [type, curveType(session, id)].some((t) => t !== null && studyInfo(kind).for.includes(t));
}
/** What is worth offering. In space, what can be done with a curve in the plane is to turn it into a solid. */
export function studiesFor(session: Session, id: string): StudyInfo[] {
  const isFlat = session.engine.source(id)?.type === "explicit";
  return STUDIES.filter((s) => canBe(session, id, s.kind) && (session.store.graph.settings.dimension === 2 ? s.dimension !== 3 : s.dimension === 3 || s.kind === "revolve" || !isFlat));
}
/** Lines that could be the other curve. */
export const curvesIn = (session: Session, like: string | null): Item[] =>
  session.store.items.filter((item) => item.type === "expression" && studiable(session, item.id) !== null && (like === null || studiable(session, item.id) === like));

const round = (part: string) => (/^[\w.]+$/.test(part) ? part : `(${part})`);
/** How a line is written in a list of lines to choose from. */
export function shortName(session: Session, id: string): string {
  const index = session.store.items.findIndex((item) => item.id === id);
  const item = session.store.items[index];
  if (item?.type !== "expression") return "";
  const text = item.latex.replace(/\\left|\\right|\\operatorname/g, "").replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, (_, top: string, bottom: string) => `${round(top)}/${round(bottom)}`).replace(/\\(?:cdot|times)/g, "·").replace(/\\([a-zA-Z]+)/g, "$1").replace(/[{}]/g, "").trim();
  return `${index + 1}: ${text.length > 26 ? `${text.slice(0, 25)}…` : text}`;
}
