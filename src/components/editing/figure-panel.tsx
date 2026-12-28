"use client";

import { Fragment, type ReactNode } from "react";
import type { Measured } from "@/lib/math/area";
import { ShortEquation } from "./equation";

export interface PanelRow {
  name: string;
  /** LaTeX, or words. */
  latex?: string;
  text?: ReactNode;
}

/** A measurement as the engine found it. An exact value too long to take in at a glance is left to the page below. */
export const measured = (symbol: string, { latex, exact, decimal }: Pick<Measured, "latex" | "exact" | "decimal">): string => {
  const rounded = decimal === null ? "" : `\\approx ${Number.isFinite(Number(decimal)) ? Number(Number(decimal).toPrecision(8)) : decimal}`;
  return exact && (latex.length <= 18 || !rounded) ? `${symbol}=${latex}${rounded}` : `${symbol}${rounded || `\\approx ${latex}`}`;
};

/** The mathematics of a figure while it is being changed: small, in a corner, and always what is drawn. */
export function FigurePanel({ title, rows, note, children }: { title?: string; rows: PanelRow[]; note?: ReactNode; children?: ReactNode }) {
  return (
    <section aria-label="Equation" data-testid="live-equation" className="hud pointer-events-none absolute bottom-3 left-3 z-20 max-h-[calc(100%-6rem)] w-max max-w-[min(26rem,calc(100%-5rem))] space-y-1.5 overflow-hidden rounded-lg px-3 py-2.5 shadow-pop">
      {title && <h3 className="text-[13px] font-medium">{title}</h3>}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5">
        {rows.map(({ name, latex, text }) => (
          <Fragment key={name}>
            <dt className="text-muted">{name}</dt>
            <dd className="flex min-h-6 items-center overflow-hidden py-0.5 tabular-nums">
              {latex !== undefined && <span className="text-[15px]"><ShortEquation latex={latex} /></span>}
              {text}
            </dd>
          </Fragment>
        ))}
      </dl>
      {note && <p className="text-muted">{note}</p>}
      {children}
    </section>
  );
}
