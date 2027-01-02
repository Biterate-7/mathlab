"use client";

import { useEditorState } from "@tiptap/react";
import type { Editor } from "@tiptap/core";
import { Bold, Code, Italic, List, ListOrdered, Sigma, Strikethrough } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { notation } from "@/lib/notation/registry";
import type { Notation } from "@/lib/notation/types";
import { keys } from "@/lib/shortcuts";
import { useUi } from "@/lib/store/ui";
import { useDisclosure } from "@/components/ui/menu";
import { MathStatic } from "@/components/math/math-static";
import { SymbolPicker } from "@/components/math/symbol-picker";

/** What is used most, under the shortest name that says what it is. */
const STRUCTURES = [
  ["fraction", "Fraction"], ["power", "Power"], ["subscript", "Subscript"], ["square-root", "Square root"], ["nth-root", "Root of any order"],
  ["sum-limits", "Sum", "\\sum"], ["definite-integral", "Integral", "\\int"], ["limit-at", "Limit", "\\lim"],
].map(([id, label, show]) => {
  const { insert, shows } = notation(id!)!;
  return { label: label!, show: show ?? shows, insert };
});

/** Tools for the editor in use. Empty the rest of the time. */
export function ToolStrip() {
  const tool = useUi((s) => s.tool);
  if (!tool) return null;
  return (
    <div
      role="toolbar"
      aria-label={tool.kind === "math" ? "Mathematical notation" : "Text formatting"}
      data-tool="strip"
      // Relative, so that the hidden names of tools that are scrolled out of it don't widen the page.
      className="relative flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]"
      // Keep the caret where it is while a tool is pressed.
      onMouseDown={(event) => event.preventDefault()}
    >
      {tool.kind === "math" ? <MathTools insert={tool.insert} isOffered={tool.isOffered} /> : <TextTools editor={tool.editor} />}
    </div>
  );
}

function Tool({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string;
  pressed?: boolean;
  onClick(): void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={`flex h-8 min-w-8 shrink-0 items-center justify-center rounded px-1.5 ${pressed ? "bg-accent-soft text-accent" : "text-ink hover:bg-hover"}`}
    >
      {children}
    </button>
  );
}

function MathTools({ insert, isOffered }: { insert(latex: string): void; isOffered?(notation: Notation): boolean }) {
  const symbols = useDisclosure();
  const button = useRef<HTMLButtonElement>(null);
  const { open } = symbols;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "." || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      event.preventDefault();
      open(button.current);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <>
      {STRUCTURES.map((item) => (
        <Tool key={item.label} label={item.label} onClick={() => insert(item.insert)}>
          <MathStatic latex={item.show} className="text-[13px]" />
        </Tool>
      ))}
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        title={`Every symbol (${keys.symbols})`}
        // On a narrow screen the strip is cut off, and this is the way to all the rest.
        className="ml-1 h-8 shrink-0 rounded px-2 text-muted hover:bg-hover hover:text-ink max-sm:order-first max-sm:ml-0"
        {...symbols.trigger}
      >
        Symbols
      </button>
      {symbols.anchor && <SymbolPicker anchor={symbols.anchor} isOffered={isOffered} onClose={symbols.close} onPick={insert} />}
    </>
  );
}

function TextTools({ editor }: { editor: Editor }) {
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      bulletList: e.isActive("bulletList"),
      orderedList: e.isActive("orderedList"),
    }),
  });
  const run = () => editor.chain().focus();
  return (
    <>
      <Tool label="Bold" pressed={active.bold} onClick={() => run().toggleBold().run()}>
        <Bold size={15} />
      </Tool>
      <Tool label="Italic" pressed={active.italic} onClick={() => run().toggleItalic().run()}>
        <Italic size={15} />
      </Tool>
      <Tool label="Strikethrough" pressed={active.strike} onClick={() => run().toggleStrike().run()}>
        <Strikethrough size={15} />
      </Tool>
      <Tool label="Code" pressed={active.code} onClick={() => run().toggleCode().run()}>
        <Code size={15} />
      </Tool>
      <Tool label="Bulleted list" pressed={active.bulletList} onClick={() => run().toggleBulletList().run()}>
        <List size={16} />
      </Tool>
      <Tool label="Numbered list" pressed={active.orderedList} onClick={() => run().toggleOrderedList().run()}>
        <ListOrdered size={16} />
      </Tool>
      <Tool label={`Maths in text (${keys.inlineMath})`} onClick={() => run().insertInlineMath().run()}>
        <Sigma size={15} />
        <span className="ml-1 text-[13px]">Maths</span>
      </Tool>
    </>
  );
}
