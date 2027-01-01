"use client";

import type { EditableCurve } from "@/lib/graph/curve-editor";
import type { Shape } from "@/lib/shape";
import { onScreen } from "@/lib/theme/ink";
import { MathStatic } from "@/components/math/math-static";

/** The equation of the curve being changed, as it changes. */
export function LiveEquation({ curves, live, selectedId }: { curves: EditableCurve[]; live: { id: string; shape: Shape; latex: string } | null; selectedId: string | null }) {
  const curve = curves.find((c) => c.id === (live?.id ?? selectedId)) ?? curves.find((c) => c.json !== null);
  return (
    <section aria-label="Equation" data-testid="live-equation" className="hud pointer-events-none absolute bottom-3 left-3 z-20 max-w-[min(26rem,calc(100%-5rem))] rounded-lg px-3 py-2 shadow-pop">
      {curve ? (
        <div className="flex max-h-28 items-center gap-2 overflow-hidden text-[16px]">
          <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: onScreen(curve.color), boxShadow: "0 0 0 1.5px var(--color-line-strong)" }} />
          <MathStatic latex={live?.id === curve.id ? live.latex : curve.latex} />
        </div>
      ) : (
        <p>Nothing on this graph can be moved yet. Draw a curve, or write one.</p>
      )}
    </section>
  );
}
