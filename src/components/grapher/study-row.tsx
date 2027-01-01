"use client";

import { nextColor, type Item, type ItemOf } from "@/lib/grapher/project/model";
import { canBe, curvesIn, shortName, studiable, studyInfo, type StudyInfo } from "@/lib/grapher/project/studies";
import type { Session } from "@/lib/grapher/runtime/session";
import { createId } from "@/lib/id";
import { useSession, useSessionVersion, useStatement } from "./context";
import { Choice, SmallField } from "./controls";
import { Readings } from "./readings";
import { Row } from "./row";
import { ColorPicker } from "./style-controls";

type Study = ItemOf<"study">;

/** Adds a study of a line, under it. */
export function addStudy(session: Session, of: string, info: StudyInfo): string {
  const second = info.hasSecond ? (curvesIn(session, studiable(session, of)).find((item) => item.id !== of)?.id ?? "") : "";
  const item: Study = {
    type: "study", id: createId("gi"), folder: null, study: info.kind, of, with: second, option: info.options?.choices[0]!.value ?? "",
    fields: Object.fromEntries(info.fields.map(({ key, start }) => [key, start])), color: nextColor(session.store.items), isHidden: false,
  };
  session.store.add([item], of);
  return item.id;
}

export function StudyRow({ item, index, depth }: { item: Study; index: number; depth: number }) {
  const session = useSession();
  useSessionVersion();
  const statement = useStatement(item.id);
  const info = studyInfo(item.study);
  const update = (change: Partial<Study>, tag?: string) => session.store.update<Study>(item.id, change, { tag: tag && `${item.id}/${tag}` });
  const curves: Item[] = session.store.items.filter((other) => canBe(session, other.id, item.study));
  const options = (chosen: string) => [...(curves.some((c) => c.id === chosen) ? [] : [{ value: chosen, label: "Choose a line" }]), ...curves.map((c) => ({ value: c.id, label: shortName(session, c.id) }))];

  return (
    <Row item={item} index={index} depth={depth} color={item.color} isHidden={item.isHidden} onHide={() => update({ isHidden: !item.isHidden })} looks={<ColorPicker value={item.color} onChange={(color) => update({ color })} />}>
      <div className="space-y-2 pt-1 pb-1.5">
        <h3 className="font-medium">{info.label}</h3>
        <div className="flex flex-wrap items-center gap-1.5">
          <Choice label="Line it is about" value={item.of} options={options(item.of)} onChange={(of) => update({ of })} className="max-w-44" />
          {info.hasSecond && (
            <>
              <span className="text-muted">and</span>
              <Choice label="Second line" value={item.with} options={options(item.with)} onChange={(other) => update({ with: other })} className="max-w-44" />
            </>
          )}
          {info.options && <Choice label={info.options.label} value={item.option} options={info.options.choices} onChange={(option) => update({ option })} />}
        </div>
        {info.fields.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {info.fields.map(({ key, label, start }) => (
              <span key={key} className="flex items-center gap-1.5">
                <span className="text-muted">{label}</span>
                <SmallField label={label} value={item.fields[key] ?? ""} placeholder={start} problem={statement?.fieldProblems[key]} className="w-16" onChange={(text) => session.store.setField(item.id, key, text)} />
              </span>
            ))}
          </div>
        )}
      </div>
      {statement?.problem ? <p className="pb-2 text-xs text-danger">{statement.problem.message}</p> : <Readings id={item.id} />}
      {statement?.note && !statement.problem && <p className="pb-2 text-xs text-muted">{statement.note}</p>}
    </Row>
  );
}
