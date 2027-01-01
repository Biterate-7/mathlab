"use client";

import { useState } from "react";
import type { Statement } from "@/lib/grapher/engine/engine";
import { exactly, rounded, typedNumber, valueLatex } from "@/lib/grapher/engine/write";
import { name, num, replace, sub, usesOf, type Node } from "@/lib/grapher/language/ast";
import { nameLatex, toLatex } from "@/lib/grapher/language/latex";
import { nextColor, newExpression, type Expression } from "@/lib/grapher/project/model";
import { MathStatic } from "@/components/math/math-static";
import { useGraph, useLive, useSession, useStatement } from "./context";
import { SmallField } from "./controls";

/** Numbers written out already say what they come to. */
const isWrittenOut = (node: Node): boolean =>
  node.t === "num" || (node.t === "neg" && isWrittenOut(node.a)) || ((node.t === "tuple" || node.t === "list") && node.items.every(isWrittenOut)) || (node.t === "matrix" && node.rows.every((row) => row.every(isWrittenOut)));

function hasValueToShow(statement: Statement): boolean {
  const { type, value, node, slider } = statement;
  if (!type || value === null || !node || slider !== null || statement.fit) return false;
  if (type.kind === "action" || type.kind === "shape") return false;
  // Too large to work out, which its note says.
  if (statement.note !== null && Math.abs(value as number) === Infinity) return false;
  const body = node.t === "rel" && node.signs.length === 1 && (statement.defines || node.signs[0] === "=") ? node.args[1]! : node;
  return !isWrittenOut(body);
}

/** What a line comes to, with the exact form a press away where there is one. */
export function Readings({ id }: { id: string }) {
  const statement = useStatement(id);
  const precision = useGraph((s) => s.graph.settings.precision);
  const [isExact, setIsExact] = useState(false);
  if (!statement || statement.problem) return null;
  const { type, value, readings } = statement;
  const exact = type?.kind === "num" && !type.list && hasValueToShow(statement) ? exactly(value as number) : null;
  return (
    <>
      {hasValueToShow(statement) && type && (
        <div className="flex justify-end overflow-x-auto overflow-y-hidden pb-1.5 [scrollbar-width:thin]">
          {exact ? (
            <button type="button" className="rounded px-1.5 hover:bg-panel-strong" title={isExact ? "Show as a decimal" : "Show exactly"} onClick={() => setIsExact(!isExact)}>
              <MathStatic latex={`=${isExact ? exact : valueLatex(value!, type, precision)}`} />
            </button>
          ) : (
            <span className="px-1.5"><MathStatic latex={`=${valueLatex(value!, type, precision)}`} /></span>
          )}
        </div>
      )}
      {readings.length > 0 && (
        <dl className="space-y-1 pb-1.5">
          {readings.map(({ label, value: v, type: t, latex }) => (
            <div key={label} className="flex items-baseline justify-between gap-3">
              <dt className="text-muted">{label}</dt>
              <dd className="overflow-x-auto overflow-y-hidden text-right [scrollbar-width:thin]"><MathStatic latex={latex ?? (v === null ? "" : valueLatex(v, t, precision))} /></dd>
            </div>
          ))}
        </dl>
      )}
      {statement.fit && <FitReading id={id} />}
    </>
  );
}

/** What a line of best fit found, and how good it is. */
function FitReading({ id }: { id: string }) {
  const session = useSession();
  const statement = useStatement(id);
  const precision = useGraph((s) => s.graph.settings.precision);
  if (!statement?.fit) return null;
  const { params, r2, r, rmse } = statement.fit;
  const number = { kind: "num", list: false } as const;
  const write = (v: number) => valueLatex(v, number, precision);
  const { node } = statement;
  const column = node?.t === "regress" ? [...usesOf(node.right).names].find((n) => !params.some((p) => p.n === n) && session.engine.valueOf(n)?.list) : undefined;
  const add = (latex: string) => session.store.add([newExpression({ latex, color: nextColor(session.store.items) })], id);
  // Written with the names themselves, so that both keep up with the data.
  const plotResiduals = () => {
    if (node?.t === "regress" && column) add(`\\left(${nameLatex(column)},${toLatex(sub(node.left, node.right))}\\right)`);
  };
  const writeCurve = () => {
    if (node?.t !== "regress" || !column) return;
    const curve = params.reduce((body, { n, value }) => replace(body, n, num(rounded(value, 8))), replace(node.right, column, name("x")));
    add(`y=${toLatex(curve)}`);
  };
  return (
    <div className="space-y-1.5 pb-2">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
        {params.map(({ n, value }) => (
          <div key={n} className="flex items-baseline justify-between gap-2">
            <dt><MathStatic latex={`${nameLatex(n)}=`} /></dt>
            <dd className="tabular-nums"><MathStatic latex={write(value)} /></dd>
          </div>
        ))}
      </dl>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 border-t border-line pt-1.5 text-muted">
        <Pair name="R²" latex={write(r2)} />
        {r !== null && <Pair name="r" latex={write(r)} />}
        <Pair name="Typical error" latex={write(rmse)} />
      </dl>
      <div className="flex gap-1.5">
        {column && !statement.fit.isExact && <button type="button" className="chip" onClick={plotResiduals}>Plot residuals</button>}
        {column && <button type="button" className="chip" onClick={writeCurve}>Add the equation</button>}
      </div>
    </div>
  );
}
const Pair = ({ name, latex }: { name: string; latex: string }) => (
  <div className="flex items-baseline justify-between gap-2">
    <dt>{name}</dt>
    <dd className="text-ink"><MathStatic latex={latex} /></dd>
  </div>
);
/** What is wrong with a line, and sliders for the letters it lacks. */
export function ProblemNote({ id, isActive }: { id: string; isActive: boolean }) {
  const session = useSession();
  const statement = useStatement(id);
  const failure = session.failure(id);
  const isBlank = useLive((s) => s.isBlank(id));
  const problem = statement?.problem;
  if (!problem) {
    const text = failure ?? statement?.note ?? (isBlank && isActive ? "There is nothing to draw in this part of the graph." : null);
    return text ? <p className="pb-1.5 text-xs text-muted">{text}</p> : null;
  }
  const { missing } = problem;
  if (missing.length > 0) {
    const make = (names: string[]) => session.makeSliders(names, id);
    return (
      <div className="flex flex-wrap items-center gap-1.5 pb-2 text-muted">
        <span>{missing.length === 1 ? "Create slider for" : "Create sliders for"}</span>
        {missing.map((n) => (
          <button key={n} type="button" className="chip" aria-label={`Create slider for ${n.replace("_", " ")}`} onClick={() => make([n])}>
            <MathStatic latex={nameLatex(n)} />
          </button>
        ))}
        {missing.length > 1 && (
          <button type="button" className="chip" onClick={() => make(missing)}>All</button>
        )}
      </div>
    );
  }
  // Something half typed isn't a mistake yet.
  if (problem.isUnfinished && isActive) return null;
  const item = session.store.item(id);
  const text = item?.type === "expression" ? item.latex : "";
  const near = problem.at !== null && text ? text.slice(Math.max(0, problem.at - 14), problem.at + 10) : "";
  return (
    <p role={isActive ? undefined : "note"} className={`pb-1.5 text-xs ${problem.isUnfinished ? "text-muted" : "text-danger"}`} title={near ? `Near ${near}` : undefined}>
      {problem.message}
    </p>
  );
}

/** Where a letter starts and stops, for curves that are followed as it grows. */
export function DomainFields({ item }: { item: Pick<Expression, "id" | "fields"> }) {
  const session = useSession();
  const statement = useStatement(item.id);
  if (!statement || statement.problem || statement.letters.length === 0) return null;
  const ranges = statement.plots.flatMap((plot) => (plot.p === "parametric" || plot.p === "polar" ? [plot.range()] : plot.p === "surface-parametric" ? plot.ranges.map((range) => range()) : []));
  const shown = (v: number | undefined) => (v === undefined ? "" : typedNumber(v));
  return (
    <div className="space-y-1 pb-2">
      {statement.letters.map((letter, i) => {
        const [from, to] = i === 0 ? ["from", "to"] : ["from2", "to2"];
        return (
          <div key={letter} className="flex items-center gap-1.5">
            <SmallField label={`Where ${letter} starts`} value={item.fields[from] ?? ""} placeholder={shown(ranges[i]?.[0])} problem={statement.fieldProblems[from]} className="w-16" onChange={(text) => session.store.setField(item.id, from, text)} />
            <MathStatic latex={`\\le ${nameLatex(letter)}\\le `} />
            <SmallField label={`Where ${letter} stops`} value={item.fields[to] ?? ""} placeholder={shown(ranges[i]?.[1])} problem={statement.fieldProblems[to]} className="w-16" onChange={(text) => session.store.setField(item.id, to, text)} />
          </div>
        );
      })}
    </div>
  );
}
