"use client";

import { useRef, type KeyboardEvent } from "react";
import type { Editor, Writing } from "@/lib/diagram/editor";
import { findIn, titleOf } from "@/lib/diagram/describe";
import { isModel, type Diagram } from "@/lib/diagram/model";
import { useEditorState } from "./use-editor";

/** What is typed on the drawing itself: text, the name of a point, a label, or what a part of a model says. */
export function WritingBox({ editor, diagram, origin, scale, onDone }: { editor: Editor; diagram: Diagram; origin: { left: number; top: number }; scale: number; onDone(): void }) {
  const writing = useEditorState(editor, (s) => s.writing);
  const place = writing && editor.writingSpot(writing);
  if (!writing || !place) return null;
  return <Field key={`${JSON.stringify(writing)}${scale}`} editor={editor} writing={writing} label={labelFor(diagram, writing)} left={origin.left + place.at[0]} top={origin.top + place.at[1]} size={place.size} onDone={onDone} />;
}

function labelFor(diagram: Diagram, writing: Writing): string {
  if (writing.kind === "new-text") return "Text";
  const object = findIn(diagram, writing.id);
  if (!object) return "Text";
  if (writing.kind === "text") return "Text";
  if (writing.kind === "name") return `Name of ${titleOf(diagram, object)}`;
  return writing.kind === "slot" && isModel(object) ? `Part of ${titleOf(diagram, object)}` : `Label on ${titleOf(diagram, object)}`;
}

function Field({ editor, writing, label, left, top, size, onDone }: { editor: Editor; writing: Writing; label: string; left: number; top: number; size: number; onDone(): void }) {
  const isText = writing.kind === "text" || writing.kind === "new-text";
  const isOver = useRef(false);
  const finish = (text: string | null) => {
    if (isOver.current) return;
    isOver.current = true;
    if (text === null) editor.write(null);
    else editor.finishWriting(text);
  };
  const shared = {
    "aria-label": label,
    autoFocus: true,
    defaultValue: editor.written(writing),
    onFocus: (event: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) => event.currentTarget.select(),
    onBlur: (event: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) => finish(event.currentTarget.value),
    onKeyDown: (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape") finish(null);
      else if (event.key === "Enter" && !(isText && event.shiftKey)) finish(event.currentTarget.value);
      else return;
      event.preventDefault();
      event.stopPropagation();
      onDone();
    },
  };
  const look = "absolute rounded border border-accent bg-canvas/95 px-1 focus-visible:outline-none [field-sizing:content]";
  if (isText) return <textarea {...shared} rows={1} placeholder="Text" className={`${look} max-w-[80%] min-w-24 resize-none leading-[1.3]`} style={{ left: left - 5, top: top - size * 0.65 - 2, fontSize: size }} />;
  return <input {...shared} maxLength={120} className={`${look} min-w-10 -translate-1/2 text-center`} style={{ left, top, fontSize: Math.max(12, size) }} />;
}
