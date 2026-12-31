"use client";

import { ChartSpline, Plus, Table2 } from "lucide-react";
import { useState, type MouseEvent } from "react";
import { plainNumber, typedNumber, valueLatex } from "@/lib/grapher/engine/write";
import { add, mul, name, num, replace } from "@/lib/grapher/language/ast";
import { nameLatex, toLatex } from "@/lib/grapher/language/latex";
import { studiesFor } from "@/lib/grapher/project/studies";
import { FEATURE_NAMES, placeText } from "@/lib/grapher/render/overlay";
import type { Asymptote, Feature, FeatureKind } from "@/lib/grapher/sampling/features";
import type { Session } from "@/lib/grapher/runtime/session";
import { MathStatic } from "@/components/math/math-static";
import { useBoardApi } from "./board";
import { columnNames, addTable, pointText } from "./commands";
import { useGraph, useSession, useSessionVersion } from "./context";
import { SmallField } from "./controls";
import { addStudy } from "./study-row";

const ORDER: FeatureKind[] = ["zero", "intercept", "max", "min", "inflection", "crossing", "hole", "end"];
const PLURALS: Record<FeatureKind, string> = { zero: "Zeros", intercept: "y-intercept", max: "Maxima", min: "Minima", inflection: "Points of inflection", hole: "Holes", end: "Ends", crossing: "Intersections" };

/** What is known about the chosen curve, with everything ready to be put in the list. */
export function AnalysisPanel() {
  const session = useSession();
  useSessionVersion();
  const selected = useGraph((s) => s.selected);
  const settings = useGraph((s) => s.graph.settings);
  const board = useBoardApi();
  /** What is added has numbers to fill in, so its line is shown at once where this panel has taken the place of the list. */
  const put = (add: () => string | null) => ({ currentTarget }: MouseEvent<HTMLElement>) => {
    const made = add();
    const list = currentTarget.closest("[data-graph-editor]")?.querySelector("[data-lines]");
    if (!list || list.checkVisibility()) return;
    board.setState({ panel: null });
    if (made) session.store.select(made);
  };
  // Beside a study, what can be said about the curve it is a study of.
  const id = selected && session.subject;
  const item = id ? session.store.item(id) : undefined;
  const statement = id ? session.statement(id) : null;
  if (!item || !statement || statement.problem || statement.plots.every((plot) => plot.p === "points" || plot.p === "shapes")) return <p className="text-muted">Choose a curve, on the graph or in the list, to see what can be found out about it.</p>;
  const studies = studiesFor(session, item.id);
  const source = session.engine.source(item.id);
  const found = session.findings?.id === item.id ? session.findings.found : null;
  const is2d = settings.dimension === 2;
  return (
    <div className="space-y-5">
      {item.type === "expression" && <div className="overflow-x-auto overflow-y-hidden py-0.5 text-base [scrollbar-width:thin]"><MathStatic latex={item.latex} /></div>}
      {source?.type === "explicit" && source.axis === "y" && <Evaluate session={session} id={item.id} letter={source.letter} />}
      {studies.length > 0 && (
        <section>
          <h3 className="pb-1.5 font-medium">Add</h3>
          <div className="flex flex-wrap gap-1.5">
            {studies.map((info) => <button key={info.kind} type="button" className="chip" onClick={put(() => addStudy(session, item.id, info))}><ChartSpline size={13} aria-hidden />{info.label}</button>)}
            {source?.type === "explicit" && source.axis === "y" && <button type="button" className="chip" onClick={put(() => tabulate(session, item.id))}><Table2 size={13} aria-hidden />Table of values</button>}
            {is2d && source?.type === "explicit" && <button type="button" className="chip" onClick={put(() => addInverse(session, item.id))}><Plus size={13} aria-hidden />Inverse</button>}
          </div>
        </section>
      )}
      {is2d && (found ? (
        <>
          {ORDER.map((kind) => {
            const points = found.features.filter((f) => f.kind === kind);
            return points.length > 0 && <Features key={kind} title={points.length === 1 ? FEATURE_NAMES[kind] : PLURALS[kind]} points={points} />;
          })}
          {found.asymptotes.length > 0 && <Asymptotes list={found.asymptotes} />}
          {found.stretches.length > 0 && (
            <section>
              <h3 className="pb-1 font-medium">Rising and falling</h3>
              <ul className="space-y-0.5">
                {found.stretches.map(({ from, to, way }) => <li key={from} className="flex justify-between gap-3 tabular-nums"><span className="text-muted">{way === "rising" ? "Increasing" : way === "falling" ? "Decreasing" : "Level"}</span><span>{plainNumber(from, 5)} &lt; x &lt; {plainNumber(to, 5)}</span></li>)}
              </ul>
            </section>
          )}
          {found.features.length + found.asymptotes.length + found.stretches.length === 0 && <p className="text-muted">Nothing stands out in the part that can be seen.</p>}
          <p className="text-xs text-muted">Found numerically in the part of the graph that can be seen, to about {settings.precision} figures. Move the graph to look elsewhere.</p>
        </>
      ) : <p role="status" className="text-muted">Looking for points of interest</p>)}
    </div>
  );
}

function Features({ title, points: all }: { title: string; points: readonly Feature[] }) {
  const session = useSession();
  const board = useBoardApi();
  const settings = useGraph((s) => s.graph.settings);
  // Several curves through one point meet this one there once.
  const points = [...new Map(all.map((point) => [placeText(point.x, point.y, settings), point])).values()];
  const add = (chosen: readonly Feature[]) => {
    for (const { x, y } of [...chosen].reverse()) session.addLine(pointText(x, y), session.selected, { color: "graphite", hasLabel: true });
  };
  return (
    <section>
      <div className="flex items-center justify-between pb-1">
        <h3 className="font-medium">{title}</h3>
        {points.length > 1 && <button type="button" className="chip" onClick={() => add(points.slice(0, 20))}>Add all</button>}
      </div>
      <ul>
        {points.slice(0, 40).map((point) => (
          <li key={placeText(point.x, point.y, settings)} className="flex items-center justify-between gap-2 rounded hover:bg-panel">
            <button type="button" title="Show on the graph" className="flex-1 rounded px-1 py-0.5 text-left tabular-nums" onClick={() => board.setState(({ pins }) => ({ pins: [...pins.filter((p) => p.x !== point.x || p.y !== point.y), { x: point.x, y: point.y, what: FEATURE_NAMES[point.kind], of: point.of }], said: `${FEATURE_NAMES[point.kind]} at ${placeText(point.x, point.y, settings)}` }))}>
              {placeText(point.x, point.y, settings)}
            </button>
            <button type="button" aria-label={`Add ${placeText(point.x, point.y, settings)} to the list`} title="Add to the list" className="flex size-6 items-center justify-center rounded text-muted hover:bg-panel-strong hover:text-ink" onClick={() => add([point])}><Plus size={14} /></button>
          </li>
        ))}
      </ul>
    </section>
  );
}
function asymptoteLatex({ kind, at, m, c }: Asymptote): string {
  const n = (v: number) => num(Number(v.toPrecision(10)));
  if (kind === "vertical") return `x=${toLatex(n(at))}`;
  return `y=${toLatex(kind === "horizontal" ? n(c) : add(mul(n(m), name("x")), n(c)))}`;
}
function Asymptotes({ list }: { list: readonly Asymptote[] }) {
  const session = useSession();
  return (
    <section>
      <h3 className="pb-1 font-medium">{list.length === 1 ? "Asymptote" : "Asymptotes"}</h3>
      <ul>
        {list.map((a) => {
          const latex = asymptoteLatex(a);
          return (
            <li key={latex} className="flex items-center justify-between gap-2">
              <span className="px-1"><MathStatic latex={latex} /></span>
              <button type="button" aria-label="Add this asymptote to the list" title="Add to the list" className="flex size-6 items-center justify-center rounded text-muted hover:bg-panel-strong hover:text-ink" onClick={() => {
                const id = session.addLine(latex, session.selected, { color: "graphite" });
                session.store.update(id, (line) => ("style" in line ? { style: { ...line.style, line: "dashed" as const, width: 1.5 } } : {}));
              }}><Plus size={14} /></button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The value of a function wherever it is asked for. */
function Evaluate({ session, id, letter }: { session: Session; id: string; letter: string }) {
  const [text, setText] = useState("");
  const { precision } = session.store.graph.settings;
  let shown: string | null = null;
  let at = NaN;
  const source = session.engine.source(id);
  if (text.trim() && source?.type === "explicit") {
    try {
      const x = session.engine.calculate(text);
      if (x.kind === "num" && !x.list) {
        at = x.run() as number;
        const y = session.engine.calculate(toLatex(replace(source.body, letter, num(at))));
        shown = valueLatex(y.run(), { kind: y.kind, list: y.list }, precision);
      }
    } catch {
      shown = null;
    }
  }
  return (
    <div className="flex items-center gap-2">
      <MathStatic latex={`${nameLatex(letter)}=`} />
      <SmallField label={`Value of ${letter}`} value={text} placeholder="2" className="w-20" onChange={setText} />
      <span aria-live="polite" className="min-w-0 overflow-x-auto overflow-y-hidden">{shown !== null && <MathStatic latex={`\\to ${shown}`} />}</span>
      {shown !== null && Number.isFinite(at) && /^-?[\d.]+$/.test(shown) && <button type="button" className="chip ml-auto" onClick={() => session.addLine(pointText(at, Number(shown), 12), id, { color: "graphite", hasLabel: true })}>Add point</button>}
    </div>
  );
}

/** A table of values that follows the function: its second column is worked out from the first. */
export function tabulate(session: Session, id: string): string | null {
  const source = session.engine.source(id);
  if (source?.type !== "explicit") return null;
  const [x] = columnNames(session);
  const plain = x.replace(/[{}]/g, "");
  const { x: [from, to] } = session.view;
  const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100].find((s) => (to - from) / s <= 21) ?? (to - from) / 20;
  const cells = Array.from({ length: 21 }, (_, i) => Number(((Math.ceil(from / step) + i) * step).toPrecision(8))).filter((v) => v <= to);
  const table = addTable(session, id, cells.map((v) => [typedNumber(v).includes("π") ? String(v) : String(v), ""]), [x, toLatex(replace(source.body, source.letter, name(plain)))]);
  session.store.select(table);
  return table;
}
/** The curve with x and y changed over. */
export function addInverse(session: Session, id: string): string | null {
  const source = session.engine.source(id);
  if (source?.type !== "explicit") return null;
  const [from, to] = source.axis === "y" ? ["x", "y"] : ["y", "x"];
  const latex = `${from}=${toLatex(replace(source.body, source.letter, name(to!)))}`;
  const line = session.addLine(latex, id);
  session.store.select(line);
  return line;
}
