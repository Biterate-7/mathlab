"use client";

import { Minus, Plus } from "lucide-react";
import { useId, useMemo } from "react";
import { pdfOf, type Outcome, type Tail } from "@/lib/grapher/analysis/inference";
import { plainNumber } from "@/lib/grapher/engine/write";
import { nameLatex } from "@/lib/grapher/language/latex";
import { GROUNDS, shadeOf } from "@/lib/grapher/project/colors";
import type { ItemOf, TestKind } from "@/lib/grapher/project/model";
import { fieldsOf, listNames, resultOf, sourceOf, TESTS, testInfo, type TestItem } from "@/lib/grapher/project/tests";
import type { Session } from "@/lib/grapher/runtime/session";
import { createId } from "@/lib/id";
import { MathStatic } from "@/components/math/math-static";
import { IconButton } from "@/components/ui/button";
import { useGraph, useSession, useSessionVersion } from "./context";
import { Choice, Segments, SmallField, Switch } from "./controls";
import { Row } from "./row";

/** A test, already pointed at the columns of a table if there is one. */
export function addTest(session: Session, test: TestKind, after: string | null): string {
  const info = testInfo(test);
  const lists = listNames(session);
  const item: ItemOf<"test"> = {
    type: "test", id: createId("gi"), folder: null, test, title: "", source: info.data && (lists.length > 0 || !info.summary) ? "data" : "summary", tail: "two",
    fields: Object.fromEntries((info.data ?? []).filter((f) => f.isList).map((f, i) => [f.key, test === "fit" && i > 0 ? "" : (lists[i] ?? "")])),
    rows: test === "independence" ? [["", ""], ["", ""]] : [], isOpen: true,
  };
  session.store.add([item], after);
  session.store.select(item.id);
  return item.id;
}

const TAILS: Record<Tail, string> = { two: "\\ne", less: "<", greater: ">" };
const small = (p: number): string => (p < 1e-4 ? "< 0.0001" : plainNumber(p, 4));

export function TestRow({ item, index, depth }: { item: TestItem; index: number; depth: number }) {
  const session = useSession();
  useSessionVersion();
  const listId = useId();
  const precision = useGraph((s) => Math.min(6, s.graph.settings.precision));
  const info = testInfo(item.test);
  const source = sourceOf(item);
  const update = (change: Partial<TestItem>, tag?: string) => session.store.update<TestItem>(item.id, change, { tag: tag && `${item.id}/${tag}` });
  const setField = (key: string, text: string) => session.store.setField(item.id, key, text);
  const result = resultOf(session, item);
  const write = (v: number) => plainNumber(v, precision);
  const against = item.fields.against?.trim() || info.against?.start;

  return (
    <Row item={item} index={index} depth={depth} color={null}>
      <div className="space-y-2.5 pt-1 pb-3">
        <Choice label="Test" value={item.test} options={TESTS.map((t) => ({ value: t.kind, label: t.label }))} className="w-full font-medium" onChange={(test) => update({ test, ...(test === "independence" && item.rows.length < 2 ? { rows: [["", ""], ["", ""]] } : {}) })} />
        {info.data && info.summary && (
          <Segments label="Worked out from" value={source} options={[{ value: "data", label: "Data" }, { value: "summary", label: "Summary figures" }]} onChange={(next) => update({ source: next })} />
        )}
        <datalist id={listId}>
          {listNames(session).map((n) => <option key={n} value={n} />)}
        </datalist>
        <div className="space-y-1.5">
          {fieldsOf(item).map(({ key, label, start, isList }) => (
            <label key={key} className="flex items-center justify-between gap-3">
              <span className="text-muted">{label}</span>
              {isList ? (
                <input list={listId} value={item.fields[key] ?? ""} placeholder={start || "x_1 or [1, 2, 3]"} spellCheck={false} autoComplete="off" onChange={(event) => setField(key, event.target.value)} className="h-7 w-36 rounded border border-line bg-canvas px-1.5 hover:border-line-strong focus:border-accent focus:outline-none" />
              ) : (
                <SmallField label={label} value={item.fields[key] ?? ""} placeholder={start} className="w-20" onChange={(text) => setField(key, text)} />
              )}
            </label>
          ))}
          {item.test === "independence" && <Counts item={item} onChange={(rows) => update({ rows }, "rows")} />}
          {item.test === "means-t" && <Switch label="Same spread in both" hint="Pools the two standard deviations" isOn={item.fields.pooled === "yes"} onChange={(isOn) => setField("pooled", isOn ? "yes" : "")} />}
          <label className="flex items-center justify-between gap-3">
            <span className="text-muted">Significance level α</span>
            <SmallField label="Significance level" value={item.fields.alpha ?? ""} placeholder="0.05" className="w-20" onChange={(text) => setField("alpha", text)} />
          </label>
        </div>
        {info.hasTail && (
          <Segments
            label="Alternative"
            value={item.tail}
            options={(Object.keys(TAILS) as Tail[]).map((tail) => ({ value: tail, label: <MathStatic latex={`${info.symbol}${TAILS[tail]}${info.against ? toShort(against) : "0"}`} />, name: tail === "two" ? "Different either way" : tail === "less" ? "Less" : "Greater" }))}
            onChange={(tail) => update({ tail })}
          />
        )}
        {"problem" in result ? (
          <p className={`text-xs ${result.isUnfinished ? "text-muted" : "text-danger"}`}>{result.problem}</p>
        ) : (
          <>
            <Curve outcome={result.outcome} tail={info.hasTail ? item.tail : "greater"} />
            <dl className="space-y-1">
              <Line name="H₀" latex={info.symbol ? `${info.symbol}=${info.against ? toShort(against) : "0"}` : item.test === "fit" ? "\\text{the counts are as expected}" : "\\text{rows and columns are independent}"} />
              <Line name="H₁" latex={info.symbol ? `${info.symbol}${TAILS[item.tail]}${info.against ? toShort(against) : "0"}` : item.test === "fit" ? "\\text{they are not}" : "\\text{they are related}"} />
              {result.outcome.estimate && <Line name={result.outcome.estimate.label} text={write(result.outcome.estimate.value)} />}
              {result.outcome.estimate && <Line name="Standard error" text={write(result.outcome.estimate.error)} />}
              <Line name={{ z: "z", t: "t", chi: "χ²" }[result.outcome.distribution.type]} text={write(result.outcome.statistic)} />
              {result.outcome.distribution.type !== "z" && <Line name="Degrees of freedom" text={write(result.outcome.distribution.df)} />}
              <Line name={result.outcome.critical.length > 1 ? "Critical values" : "Critical value"} text={result.outcome.critical.length > 1 ? `±${write(Math.abs(result.outcome.critical[0]!))}` : write(result.outcome.critical[0]!)} />
              <Line name="p-value" text={small(result.outcome.p)} isStrong />
              {result.outcome.interval && <Line name={`${write(result.outcome.interval.level * 100)}% confidence interval`} text={`${write(result.outcome.interval.low)} to ${write(result.outcome.interval.high)}`} />}
            </dl>
            {result.outcome.expected && <p className="text-xs text-muted">Expected counts: {result.outcome.expected.map((row) => row.map((v) => plainNumber(v, 4)).join(", ")).join("; ")}</p>}
            <p aria-live="polite">
              <strong className="font-medium">{result.outcome.p < result.alpha ? "Reject H₀" : "Do not reject H₀"}</strong>
              <span className="text-muted"> at the {write(result.alpha * 100)}% level.</span>
            </p>
            {result.outcome.warnings.map((text) => <p key={text} className="text-xs text-muted">{text}</p>)}
          </>
        )}
      </div>
    </Row>
  );
}
/** Letters stay letters, and anything longer is shown as it was typed. */
const toShort = (text: string | undefined): string => (text === undefined ? "0" : /^[a-zA-Z](_\w+)?$/.test(text) ? nameLatex(text) : /^[-\d./]+$/.test(text) ? text : `\\text{${text.replace(/[\\{}$]/g, "")}}`);

const Line = ({ name, text, latex, isStrong = false }: { name: string; text?: string; latex?: string; isStrong?: boolean }) => (
  <div className="flex items-baseline justify-between gap-3">
    <dt className="text-muted">{name}</dt>
    <dd className={`text-right tabular-nums ${isStrong ? "font-semibold" : ""}`}>{latex ? <MathStatic latex={latex} /> : text}</dd>
  </div>
);

function Counts({ item, onChange }: { item: TestItem; onChange(rows: string[][]): void }) {
  const width = item.rows[0]?.length ?? 0;
  const set = (i: number, j: number, text: string) => onChange(item.rows.map((row, r) => (r === i ? row.map((cell, c) => (c === j ? text : cell)) : row)));
  return (
    <div>
      <table aria-label="Observed counts" className="border-separate border-spacing-1">
        <tbody>
          {item.rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j}><SmallField label={`Count in row ${i + 1}, column ${j + 1}`} value={cell} className="w-14" onChange={(text) => set(i, j, text)} /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center gap-1 pl-1 text-xs text-muted">
        Rows
        <IconButton label="Take away a row" disabled={item.rows.length <= 2} onClick={() => onChange(item.rows.slice(0, -1))}><Minus size={13} /></IconButton>
        <IconButton label="Add a row" disabled={item.rows.length >= 12} onClick={() => onChange([...item.rows, Array<string>(width).fill("")])}><Plus size={13} /></IconButton>
        <span className="ml-2">Columns</span>
        <IconButton label="Take away a column" disabled={width <= 2} onClick={() => onChange(item.rows.map((row) => row.slice(0, -1)))}><Minus size={13} /></IconButton>
        <IconButton label="Add a column" disabled={width >= 12} onClick={() => onChange(item.rows.map((row) => [...row, ""]))}><Plus size={13} /></IconButton>
      </div>
    </div>
  );
}

const [WIDE, HIGH, FOOT] = [300, 120, 20];
/** The distribution if H₀ is true: the significant ends outlined, and the chance of a result this far out filled in. */
function Curve({ outcome, tail }: { outcome: Outcome; tail: Tail }) {
  const theme = useGraph((s) => s.graph.settings.theme);
  const { statistic, distribution, critical, p } = outcome;
  const ground = GROUNDS[theme];
  const [low, high] = useMemo(() => {
    const reach = Math.max(...critical.map(Math.abs), Math.min(Math.abs(statistic), 12)) * 1.2;
    return distribution.type === "chi" ? [0, Math.max(reach, distribution.df * 2, 4)] : [-Math.max(4, reach), Math.max(4, reach)];
  }, [critical, statistic, distribution]);
  const steps = 160;
  const xs = Array.from({ length: steps + 1 }, (_, i) => low + ((high - low) * i) / steps);
  // One degree of freedom goes up without end at zero.
  const top = Math.max(...xs.slice(distribution.type === "chi" ? 3 : 0).map((x) => pdfOf(distribution, x)));
  const toX = (x: number) => ((x - low) / (high - low)) * WIDE;
  const toY = (y: number) => HIGH - (Math.min(y, top) / top) * (HIGH - 8);
  const path = (from: number, to: number): string => {
    const [a, b] = [Math.max(low, from), Math.min(high, to)];
    if (!(b > a)) return "";
    const inside = [a, ...xs.filter((x) => x > a && x < b), b];
    return `M${toX(a)},${HIGH}${inside.map((x) => `L${toX(x).toFixed(2)},${toY(pdfOf(distribution, x)).toFixed(2)}`).join("")}L${toX(b)},${HIGH}Z`;
  };
  const past = (at: number): [number, number][] => (tail === "less" ? [[low, at]] : tail === "greater" ? [[at, high]] : [[low, -Math.abs(at)], [Math.abs(at), high]]);
  const line = xs.map((x, i) => `${i ? "L" : "M"}${toX(x).toFixed(2)},${toY(pdfOf(distribution, x)).toFixed(2)}`).join("");
  const here = Math.min(high, Math.max(low, statistic));
  return (
    <figure>
      <svg viewBox={`0 0 ${WIDE} ${HIGH + FOOT}`} role="img" aria-label={`Distribution of the test statistic. It came out as ${plainNumber(statistic, 4)}, and p is ${small(p)}.`} className="w-full">
        {past(statistic).map(([a, b], i) => <path key={i} d={path(a, b)} fill={shadeOf("blue", theme)} opacity={0.4} />)}
        {critical.map((at) => (
          <g key={at}>
            <path d={path(...(tail === "two" ? (at < 0 ? [low, at] : [at, high]) : tail === "less" ? [low, at] : [at, high]) as [number, number])} fill="none" stroke={shadeOf("orange", theme)} strokeWidth={1.25} strokeDasharray="4 3" />
            <text x={Math.min(WIDE - 14, Math.max(14, toX(at)))} y={HIGH + 14} textAnchor="middle" fontSize={11} fill={ground.text}>{plainNumber(at, 3)}</text>
          </g>
        ))}
        <path d={line} fill="none" stroke={ground.strong} strokeWidth={1.75} strokeLinejoin="round" />
        <line x1={0} x2={WIDE} y1={HIGH} y2={HIGH} stroke={ground.axis} />
        <line x1={toX(here)} x2={toX(here)} y1={HIGH} y2={4} stroke={shadeOf("blue", theme)} strokeWidth={2} />
      </svg>
      <figcaption className="flex flex-wrap gap-x-4 text-xs text-muted">
        <span className="flex items-center gap-1.5"><span aria-hidden className="h-3 w-3 border-l-2" style={{ borderColor: shadeOf("blue", theme), background: `color-mix(in srgb, ${shadeOf("blue", theme)} 40%, transparent)` }} />Your result and p</span>
        <span className="flex items-center gap-1.5"><span aria-hidden className="h-3 w-3 border border-dashed" style={{ borderColor: shadeOf("orange", theme) }} />Significant</span>
      </figcaption>
    </figure>
  );
}
