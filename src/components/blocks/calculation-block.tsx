"use client";

import { lazy, Suspense } from "react";
import { focusNeighbour, insertAfter, removeBlock } from "@/lib/block-actions";
import type { AngleUnit } from "@/lib/notebook/model";
import type { CalculationResult } from "@/lib/math/types";
import { workspace } from "@/lib/store";
import { registerFocus } from "@/lib/store/ui";
import { MathField } from "@/components/math/math-field";
import { MathStatic } from "@/components/math/math-static";
import { useMath } from "@/components/math/use-math";
import type { BlockViewProps } from "./types";

/** Fetched only for the calculations that read a diagram. */
const MeasuredResult = lazy(() => import("./measured-result"));

const USES_ANGLES = /\\(arc)?(sin|cos|tan|sec|csc|cot)(?![a-z])/;

export function CalculationBlock({ block }: BlockViewProps<"calculation">) {
  const { latex, angleUnit } = block.content;
  const isMeasured = block.links.some(({ relation }) => relation === "measures");

  return (
    <div className="my-1 rounded-md border border-line focus-within:border-line-strong">
      <div className="flex items-center gap-3 px-4 py-2">
        <MathField
          label="Calculation"
          placeholder="Type a calculation"
          isNumeric
          className="flex-1 text-[21px]"
          value={latex}
          onChange={(next) => workspace.updateBlock(block.id, "calculation", { latex: next })}
          onEnter={() => insertAfter(block.id, { type: "calculation", content: { latex: "", angleUnit } })}
          onRemove={() => removeBlock(block.id)}
          onLeave={(direction) => focusNeighbour(block.id, direction)}
          onReady={(handle) => registerFocus(block.id, handle.focus)}
        />
        {USES_ANGLES.test(latex) && (
          <select
            aria-label="Angle unit"
            value={angleUnit}
            onChange={(e) => workspace.updateBlock(block.id, "calculation", { angleUnit: e.target.value as AngleUnit })}
            className="shrink-0 cursor-pointer rounded bg-transparent px-1 py-0.5 text-muted hover:bg-hover hover:text-ink"
          >
            <option value="radians">Radians</option>
            <option value="degrees">Degrees</option>
          </select>
        )}
      </div>
      <div
        role="status"
        aria-label="Result"
        className="min-h-11 rounded-b-[5px] border-t border-line bg-panel px-4 py-2"
      >
        {isMeasured ? (
          <Suspense fallback={<Result result={null} pending />}>
            <MeasuredResult block={block} />
          </Suspense>
        ) : (
          <PlainResult block={block} />
        )}
      </div>
    </div>
  );
}

function PlainResult({ block }: BlockViewProps<"calculation">) {
  const { latex, angleUnit } = block.content;
  const { result, pending } = useMath(block.id, "evaluate", { latex, angleUnit });
  return <Result result={result} pending={pending} />;
}

export function Result({ result, pending }: { result: CalculationResult | null; pending: boolean }) {
  if (!result) return <p className="py-0.5 text-muted">{pending ? "Working…" : ""}</p>;
  if (result.status === "empty") return <p className="py-0.5 text-muted">The result appears here.</p>;
  if (result.status === "issue") {
    const unfinished = result.issue.code === "incomplete";
    return <p className={`py-0.5 ${unfinished ? "text-muted" : "text-danger"}`}>{result.issue.message}</p>;
  }
  const { exact, decimal, note } = result.value;
  return (
    // An answer to the previous input is dimmed until the new one arrives.
    <div className={pending ? "opacity-50" : ""}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 overflow-x-auto text-[21px]">
        {exact !== null && <Part relation="=" latex={exact} />}
        {decimal && <Part relation={decimal.relation} latex={decimal.latex} subdued={exact !== null} />}
      </div>
      {note && <p className="mt-1 text-muted">{note}</p>}
    </div>
  );
}

function Part({ relation, latex, subdued = false }: { relation: "=" | "≈"; latex: string; subdued?: boolean }) {
  return (
    <span className={`flex items-center gap-2.5 ${subdued ? "text-muted" : ""}`}>
      <span className="font-serif text-muted">{relation}</span>
      <MathStatic latex={latex} display />
    </span>
  );
}
