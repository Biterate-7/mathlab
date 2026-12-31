"use client";

import { ChevronRight, Folder, FolderOpen } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ItemOf } from "@/lib/grapher/project/model";
import { withContents } from "@/lib/grapher/project/model";
import { AutoTextarea } from "@/components/ui/auto-textarea";
import type { FocusEdge } from "@/lib/store/ui";
import { lineFocus, useGraph, useSession, useStatement } from "./context";
import { Range, SmallField, Switch, TextField } from "./controls";
import { addExpression, removeLine, stepLine } from "./commands";
import { Row } from "./row";

/** Lets the list put the caret in an ordinary text box. */
function useLineFocus<T extends HTMLInputElement | HTMLTextAreaElement>(id: string) {
  const ref = useRef<T>(null);
  useEffect(() => lineFocus.register(id, (edge: FocusEdge) => {
    const box = ref.current;
    box?.focus();
    const at = edge === "end" ? (box?.value.length ?? 0) : 0;
    box?.setSelectionRange(at, at);
  }), [id]);
  return ref;
}

export function NoteRow({ item, index, depth }: { item: ItemOf<"note">; index: number; depth: number }) {
  const session = useSession();
  const box = useLineFocus<HTMLTextAreaElement>(item.id);
  return (
    <Row item={item} index={index} depth={depth} color={null}>
      <AutoTextarea
        ref={box}
        aria-label={`Note ${index + 1}`}
        value={item.text}
        placeholder="Write a note"
        className="py-1 pb-2 leading-relaxed text-muted"
        onChange={(event) => session.store.update<ItemOf<"note">>(item.id, { text: event.target.value }, { tag: `${item.id}/text` })}
        onKeyDown={(event) => {
          const { selectionStart, selectionEnd, value } = event.currentTarget;
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            addExpression(session, item.id);
          } else if (event.key === "Backspace" && value === "") {
            event.preventDefault();
            removeLine(session, item.id);
          } else if (event.key === "ArrowUp" && selectionEnd === 0 && !event.altKey && stepLine(session, item.id, "previous")) event.preventDefault();
          else if (event.key === "ArrowDown" && selectionStart === value.length && !event.altKey && stepLine(session, item.id, "next")) event.preventDefault();
        }}
      />
    </Row>
  );
}

export function FolderRow({ item, index, depth }: { item: ItemOf<"folder">; index: number; depth: number }) {
  const session = useSession();
  const { store } = session;
  const box = useLineFocus<HTMLInputElement>(item.id);
  const count = useGraph((s) => withContents(s.graph.items, item.id).length - 1);
  const update = (change: Partial<ItemOf<"folder">>, tag?: string) => store.update<ItemOf<"folder">>(item.id, change, { tag });
  const name = item.title || "folder";
  return (
    <Row item={item} index={index} depth={depth} color="graphite" isHidden={item.isHidden} onHide={() => update({ isHidden: !item.isHidden })} menu={[{ label: "Remove folder, keep contents", icon: <FolderOpen size={14} />, run: () => store.remove(item.id, { keepsContents: true }) }]}>
      <div className="flex h-9 items-center gap-1.5">
        <button type="button" aria-expanded={item.isOpen} aria-label={`${item.isOpen ? "Close" : "Open"} ${name}`} className="flex items-center gap-1 rounded py-1 pr-1 text-muted hover:text-ink" onClick={() => update({ isOpen: !item.isOpen })}>
          <ChevronRight size={14} className={`transition-transform ${item.isOpen ? "rotate-90" : ""}`} />
          {item.isOpen ? <FolderOpen size={15} /> : <Folder size={15} />}
        </button>
        <input ref={box} aria-label={`Name of folder ${index + 1}`} value={item.title} placeholder="Folder" onChange={(event) => update({ title: event.target.value }, `${item.id}/title`)} onKeyDown={(event) => {
          if (event.key === "Enter") addExpression(session, item.id);
          if (event.key === "ArrowUp" && !event.altKey && stepLine(session, item.id, "previous")) event.preventDefault();
          if (event.key === "ArrowDown" && !event.altKey && stepLine(session, item.id, "next")) event.preventDefault();
        }} className="writing-surface min-w-0 flex-1 bg-transparent font-medium focus:outline-none" />
        {!item.isOpen && count > 0 && <span className="text-xs text-muted">{count === 1 ? "1 line" : `${count} lines`}</span>}
      </div>
    </Row>
  );
}

const PLACE = [["x", "Centre x", "0"], ["y", "Centre y", "0"], ["width", "Width", "6"], ["height", "Height", "4"], ["angle", "Turned by", "0"]] as const;
export function ImageRow({ item, index, depth }: { item: ItemOf<"image">; index: number; depth: number }) {
  const session = useSession();
  const statement = useStatement(item.id);
  const update = (change: Partial<ItemOf<"image">>, tag?: string) => session.store.update<ItemOf<"image">>(item.id, change, { tag });
  return (
    <Row item={item} index={index} depth={depth} color="graphite" isHidden={item.isHidden} onHide={() => update({ isHidden: !item.isHidden })}>
      <div className="flex gap-3 pt-1 pb-2">
        {/* The picture is a data URL kept in the graph itself, which the image optimiser can’t serve. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={item.source} alt="" className="size-12 shrink-0 rounded border border-line object-cover" />
        <div className="min-w-0 flex-1 space-y-2">
          <TextField label="What the image shows" value={item.title} placeholder="What it shows" className="w-full" onChange={(title) => update({ title })} />
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
            {PLACE.map(([key, label, start]) => (
              <span key={key} className="flex items-center justify-between gap-1.5">
                <span className="text-xs text-muted">{label}</span>
                <SmallField label={label} value={item.fields[key] ?? ""} placeholder={start} problem={statement?.fieldProblems[key]} onChange={(text) => session.store.setField(item.id, key, text)} />
              </span>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-muted">Opacity</span>
            <Range label="Opacity" value={item.opacity} min={0.05} max={1} step={0.05} text={`${Math.round(item.opacity * 100)}%`} className="min-w-0 flex-1" onChange={(opacity) => update({ opacity }, `${item.id}/opacity`)} />
          </div>
          <Switch label="Behind the grid" isOn={item.isBehind} onChange={(isBehind) => update({ isBehind })} />
        </div>
      </div>
    </Row>
  );
}
