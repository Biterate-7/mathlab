"use client";

import { Plus } from "lucide-react";
import { findIn, titleOf } from "@/lib/diagram/describe";
import { measuresOf } from "@/lib/diagram/measure";
import type { Diagram } from "@/lib/diagram/model";
import { resolve } from "@/lib/diagram/resolve";
import { answerTo, canCalculateWith, filledIn, freeSymbol, measuredBy, saysItself, type NamedMeasure } from "@/lib/diagram/values";
import type { BlockOf } from "@/lib/notebook/model";
import { useWorkspace, workspace } from "@/lib/store";
import { MathStatic } from "@/components/math/math-static";
import { useMath } from "@/components/math/use-math";
import { stepThroughMenu, useDisclosure } from "@/components/ui/menu";
import { Popover } from "@/components/ui/popover";
import { Result } from "./calculation-block";

/** The answer to a calculation that reads a diagram, with what each letter in it stands for. It changes when the diagram does. */
export default function MeasuredResult({ block }: { block: BlockOf<"calculation"> }) {
  const { blockId = "", names = [] } = measuredBy(block) ?? {};
  const diagram = useWorkspace((s) => {
    const source = s.blocks[blockId];
    return source?.type === "diagram" ? source.content : null;
  });
  const { latex, angleUnit } = block.content;
  const filled = diagram ? filledIn(latex, diagram, names) : null;
  const { result, pending } = useMath(block.id, "evaluate", { latex: filled?.latex ?? latex, angleUnit });
  if (!diagram || !filled) return <p className="py-0.5 text-danger">The diagram this was measured on is no longer here.</p>;
  const missing = filled.missing.length > 0;
  return (
    <>
      {missing ? <p className="py-0.5 text-danger">{lost(filled.missing)}</p> : <Result result={answerTo(result, filled.isRounded)} pending={pending} />}
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[13px] text-muted">
        {filled.used.map(({ symbol, latex: value, name }) => (
          <span key={symbol} title={name}>
            <MathStatic latex={`${symbol}${value.startsWith("\\approx") ? "" : "="}${value}`} />
          </span>
        ))}
        <button type="button" className="rounded hover:text-ink hover:underline" onClick={() => document.querySelector(`[data-block-id="${blockId}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" })}>
          Measured on the diagram
        </button>
        <AddMeasure block={block} diagram={diagram} names={names} />
      </div>
    </>
  );
}

const lost = (letters: readonly string[]) => {
  const plain = letters.map((letter) => letter.replace(/\\theta/g, "θ").replace(/\\angle /g, "∠").replace(/[{}\\]/g, ""));
  return `${plain.join(" and ")} ${plain.length > 1 ? "are" : "is"} no longer on the diagram.`;
};

/** Puts another measurement of the same diagram at the end of the calculation. */
function AddMeasure({ block, diagram, names }: { block: BlockOf<"calculation">; diagram: Diagram; names: readonly NamedMeasure[] }) {
  const menu = useDisclosure();
  const add = (id: string, measure: ReturnType<typeof measuresOf>[number]) => {
    menu.close();
    const known = names.find((name) => name.id === id && name.part === measure.part);
    const symbol = known?.symbol ?? (saysItself(measure) ? measure.symbol : freeSymbol(measure, names));
    if (!known && !saysItself(measure)) workspace.setBlockMetadata(block.id, { measures: [...names, { symbol, id, part: measure.part }] });
    workspace.updateBlock(block.id, "calculation", { latex: `${block.content.latex}${symbol}` });
  };
  return (
    <>
      <button type="button" aria-haspopup="menu" className="flex items-center gap-0.5 rounded text-accent hover:underline" {...menu.trigger}>
        <Plus size={12} aria-hidden /> Measurement
      </button>
      {menu.anchor && (
        <Popover anchor={menu.anchor} onClose={menu.close}>
          <Measurements diagram={diagram} onChoose={add} />
        </Popover>
      )}
    </>
  );
}

function Measurements({ diagram, onChoose }: { diagram: Diagram; onChoose(id: string, measure: ReturnType<typeof measuresOf>[number]): void }) {
  const resolved = resolve(diagram.objects);
  const groups = diagram.objects.flatMap(({ id, kind }) => {
    const found = kind === "point" ? [] : measuresOf(diagram, resolved, id).filter(canCalculateWith);
    return found.length > 0 ? [{ id, name: titleOf(diagram, findIn(diagram, id)!), found }] : [];
  });
  if (groups.length === 0) return <p className="p-3 text-muted">There is nothing to measure on the diagram yet.</p>;
  return (
    <div role="menu" aria-label="Measurements" className="max-h-80 min-w-48 overflow-y-auto p-1" onKeyDown={stepThroughMenu}>
      {groups.map(({ id, name, found }, i) => (
        <div key={id} role="group" aria-label={name}>
          <p className="px-2 pt-1.5 pb-0.5 text-xs text-muted">{name}</p>
          {found.map((measure, j) => (
            <button key={measure.part} type="button" role="menuitem" data-autofocus={i + j === 0 ? "" : undefined} className="block w-full rounded px-2 py-1 text-left hover:bg-panel focus-visible:bg-panel focus-visible:outline-none" onClick={() => onChoose(id, measure)}>
              {measure.name}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
