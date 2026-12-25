"use client";

import { Placeholder } from "@tiptap/extensions";
import { EditorContent, useEditor, type Editor, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useId, useRef } from "react";
import type { RichText } from "@/lib/notebook/model";
import { registerFocus, releaseTool, setTool } from "@/lib/store/ui";
import { InlineMath } from "./inline-math";

interface RichTextEditorProps {
  blockId: string;
  doc: RichText;
  label: string;
  placeholder: string;
  onChange(doc: RichText): void;
  onSlash(caret: DOMRect): void;
  onRemove(): void;
  onLeave(direction: "previous" | "next"): boolean;
}

/** Text with formatting and inline maths, stored as a structured document. */
export function RichTextEditor({ blockId, doc, label, placeholder, ...handlers }: RichTextEditorProps) {
  const owner = useId();
  const latest = useRef(handlers);
  const editorRef = useRef<Editor | null>(null);
  /** The last document this editor produced, to tell its own edits from others'. */
  const emitted = useRef<RichText>(doc);
  useEffect(() => {
    latest.current = handlers;
  });

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ heading: false, codeBlock: false, blockquote: false, horizontalRule: false, link: false }),
      Placeholder.configure({ placeholder }),
      InlineMath,
    ],
    content: doc as JSONContent,
    onUpdate: ({ editor: e }) => {
      const next = e.getJSON() as RichText;
      emitted.current = next;
      latest.current.onChange(next);
    },
    onFocus: ({ editor: e }) => setTool({ kind: "text", owner, editor: e }),
    editorProps: {
      attributes: { class: "rich-text writing-surface", role: "textbox", "aria-multiline": "true", "aria-label": label },
      handleKeyDown: (view, event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing) return false;
        const e = editorRef.current;
        if (!e) return false;
        const { selection, doc: root } = view.state;
        if (event.key === "/" && e.isEmpty) {
          latest.current.onSlash(caretRect(e));
          return true;
        }
        if (event.key === "Backspace" && e.isEmpty && !e.isActive("listItem")) {
          latest.current.onRemove();
          return true;
        }
        if (!selection.empty) return false;
        const atStart = selection.from <= 1;
        const atEnd = selection.to >= root.content.size - 1;
        const firstLine = selection.$from.index(0) === 0;
        const lastLine = selection.$from.index(0) === root.childCount - 1;
        if (event.key === "ArrowUp" && firstLine && view.endOfTextblock("up")) return latest.current.onLeave("previous");
        if (event.key === "ArrowDown" && lastLine && view.endOfTextblock("down")) return latest.current.onLeave("next");
        if (event.key === "ArrowLeft" && atStart) return latest.current.onLeave("previous");
        if (event.key === "ArrowRight" && atEnd) return latest.current.onLeave("next");
        return false;
      },
    },
  });

  useEffect(() => {
    editorRef.current = editor;
    if (!editor) return;
    const unregister = registerFocus(blockId, (edge) => {
      // Not the `focus` command: it acts a frame later, by which time keys may
      // have been missed or the caret may have moved on to another block.
      editor.commands.setTextSelection(edge === "start" ? 0 : editor.state.doc.content.size);
      editor.view.focus();
      editor.commands.scrollIntoView();
    });
    return () => {
      unregister();
      releaseTool(owner);
    };
  }, [editor, blockId, owner]);

  // Take in edits made elsewhere without disturbing the caret for our own.
  useEffect(() => {
    if (!editor || doc === emitted.current) return;
    emitted.current = doc;
    if (JSON.stringify(doc) !== JSON.stringify(editor.getJSON())) {
      editor.commands.setContent(doc as JSONContent, { emitUpdate: false });
    }
  }, [editor, doc]);

  return <EditorContent editor={editor} data-tool="text" className="min-h-[29px]" />;
}

function caretRect(editor: Editor): DOMRect {
  const { left, top, bottom } = editor.view.coordsAtPos(editor.state.selection.from);
  return new DOMRect(left, top, 0, bottom - top);
}
