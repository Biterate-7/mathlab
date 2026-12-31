"use client";

import { MousePointerClick, Play, Repeat, Square } from "lucide-react";
import { useState } from "react";
import type { Statement } from "@/lib/grapher/engine/engine";
import type { Expression } from "@/lib/grapher/project/model";
import { IconButton } from "@/components/ui/button";
import { useBlockId, useGraph, useLive, useSession, useStatement } from "./context";
import { SmallField, Switch, TextField } from "./controls";
import { focusNeighbour } from "@/lib/block-actions";
import { GraphField } from "./field";
import { addExpression, addNote, pasteMany, removeLine, stepLine } from "./commands";
import { DomainFields, ProblemNote, Readings } from "./readings";
import { Row, nameOfRow } from "./row";
import { SliderRow } from "./slider-row";
import { ColorPicker, StyleControls } from "./style-controls";

/** Only their opacity can be changed. */
const SURFACES: ReadonlySet<string> = new Set(["surface", "surface-parametric", "implicit3", "solid", "revolved"]);
/** Which parts of a line's look there are to change. */
export function looksOf(statement: Statement | null): { line: boolean; fill: boolean; point: boolean } {
  const has = { line: false, fill: false, point: false };
  for (const plot of statement?.plots ?? []) {
    if (plot.p === "points" || plot.p === "sequence" || plot.p === "roots") has.point = true;
    else if (plot.p === "shapes") {
      has.line = true;
      if (plot.shapes.some((s) => s.s === "polygon" || s.s === "circle")) has.fill = true;
    } else if (!SURFACES.has(plot.p)) {
      has.line = true;
      if (["region", "band", "strips", "sweep"].includes(plot.p)) has.fill = true;
    }
  }
  return has;
}

export function ExpressionRow({ item, index, depth }: { item: Expression; index: number; depth: number }) {
  const session = useSession();
  const blockId = useBlockId();
  const { store } = session;
  const statement = useStatement(item.id);
  const isActive = useGraph((s) => s.selected === item.id);
  const latex = useLive((s) => s.latexOf(item.id));
  const isMoving = useLive((s) => s.isLive(item.id));
  const [hasClick, setHasClick] = useState(item.onClick !== "");
  const [isNewClick, setIsNewClick] = useState(false);
  const draws = (statement?.plots.length ?? 0) > 0 && !statement?.problem;
  const has = looksOf(statement);
  const name = nameOfRow(item, index);
  const update = (change: Partial<Expression>, key: string) => store.update<Expression>(item.id, change, { tag: `${item.id}/${key}` });

  return (
    <Row
      item={item}
      index={index}
      depth={depth}
      color={draws ? item.color : null}
      isHidden={item.isHidden}
      onHide={() => store.update<Expression>(item.id, { isHidden: !item.isHidden })}
      menu={draws ? [{ label: hasClick ? "Forget the click action" : "Do something when clicked", icon: <MousePointerClick size={14} />, run: () => {
        if (hasClick) update({ onClick: "" }, "click");
        setHasClick(!hasClick);
        setIsNewClick(!hasClick);
        store.select(item.id);
      } }] : []}
      looks={draws ? (
        <div className="space-y-3">
          <ColorPicker value={item.color} onChange={(color) => update({ color }, "color")} />
          <StyleControls style={item.style} has={has} onChange={(style, key) => update({ style }, key)} />
          <div className="border-t border-line pt-2">
            <Switch label="Label" isOn={item.hasLabel} onChange={(hasLabel) => update({ hasLabel }, "label")} />
            {item.hasLabel && <TextField label="Label text" value={item.label} placeholder={has.point ? "Coordinates, or your own words" : "Your own words, with ${a} for a value"} className="mt-1 w-full" onChange={(label) => update({ label }, "label-text")} />}
            {statement?.plots.some((plot) => plot.p === "parametric" || plot.p === "polar") && <Switch label="Arrows along it" isOn={item.hasArrows} onChange={(hasArrows) => update({ hasArrows }, "arrows")} />}
          </div>
        </div>
      ) : undefined}
    >
      <GraphField
        focusId={item.id}
        // While it moves it is only typeset, since the editor would hold everything else up.
        value={latex}
        label={name}
        isActive={isActive && !isMoving}
        className="text-[length:calc(17px*var(--size,1))]"
        onChange={(next) => update({ latex: next }, "latex")}
        onEnter={() => addExpression(session, item.id)}
        onRemove={() => removeLine(session, item.id)}
        onLeave={(way) => stepLine(session, item.id, way) || focusNeighbour(blockId, way)}
        onPasteMany={(text) => pasteMany(session, item.id, text)}
        onQuote={() => {
          addNote(session, item.id);
          store.remove(item.id);
        }}
      />
      <SliderRow item={item} />
      <Readings id={item.id} />
      <ProblemNote id={item.id} isActive={isActive} />
      {(isActive || item.fields.from || item.fields.to) && <DomainFields item={item} />}
      <ActionButtons id={item.id} />
      {hasClick && (
        <div className="mb-2 border-l border-line-strong pl-2">
          <span className="text-xs text-muted">When clicked</span>
          <GraphField value={item.onClick} label={`What clicking ${name.toLowerCase()} does`} placeholder="a → a + 1" isActive={isActive} takesCaret={isNewClick} onChange={(onClick) => update({ onClick }, "click")} />
          <ProblemNote id={`${item.id}:click`} isActive={isActive} />
        </div>
      )}
    </Row>
  );
}

/** For lines such as a → a + 1: carry it out once, or again and again. */
function ActionButtons({ id }: { id: string }) {
  const session = useSession();
  const statement = useStatement(id);
  const isRepeating = useLive((s) => s.isRepeating(id));
  const [every, setEvery] = useState("100");
  if (statement?.type?.kind !== "action" || statement.problem) return null;
  const ms = Number(every);
  return (
    <div className="flex items-center gap-1.5 pb-2">
      <button type="button" className="chip" onClick={() => session.perform(id)}>
        <Play size={12} aria-hidden /> Run
      </button>
      <IconButton label={isRepeating ? "Stop repeating" : "Repeat"} aria-pressed={isRepeating} disabled={!(ms >= 30)} onClick={() => session.repeat(id, isRepeating ? null : ms)}>
        {isRepeating ? <Square size={13} fill="currentColor" /> : <Repeat size={14} />}
      </IconButton>
      <span className="text-xs text-muted">every</span>
      <SmallField label="Milliseconds between runs" value={every} className="w-14" onChange={(text) => {
        setEvery(text);
        if (isRepeating && Number(text) >= 30) session.repeat(id, Number(text));
      }} />
      <span className="text-xs text-muted">ms</span>
    </div>
  );
}
