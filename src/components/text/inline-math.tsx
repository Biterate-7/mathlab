"use client";

import { InputRule, Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MathField } from "@/components/math/math-field";
import { MathStatic } from "@/components/math/math-static";
import { Popover } from "@/components/ui/popover";
import { withTimesSigns } from "@/lib/math/times-sign";
import { fromPlain } from "@/lib/notation/plain";
import { notationForCommand } from "@/lib/notation/registry";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    inlineMath: {
      /** Turns the selected text into maths, or starts an empty expression. */
      insertInlineMath(): ReturnType;
    };
  }
}

export const InlineMath = Node.create({
  name: "inlineMath",
  group: "inline",
  inline: true,
  atom: true,

  addAttributes() {
    return { latex: { default: "", parseHTML: (el) => el.getAttribute("data-latex") ?? "" } };
  },
  parseHTML() {
    return [{ tag: "span[data-latex]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-latex": node.attrs.latex as string })];
  },
  renderText({ node }) {
    return `$${node.attrs.latex as string}$`;
  },
  addCommands() {
    return {
      insertInlineMath:
        () =>
        ({ state, commands }) => {
          const { from, to } = state.selection;
          const latex = state.doc.textBetween(from, to, " ");
          return commands.insertContentAt({ from, to }, { type: this.name, attrs: { latex } }) && commands.setNodeSelection(from);
        },
    };
  },
  addKeyboardShortcuts() {
    return { "Mod-m": () => this.editor.commands.insertInlineMath() };
  },
  addInputRules() {
    return [
      new InputRule({
        find: /\$([^$\s](?:[^$]*[^$\s])?)\$$/,
        handler: ({ state, range, match }) => {
          const written = match[1]!;
          state.tr.replaceWith(range.from, range.to, this.type.create({ latex: fromPlain(written) ?? withTimesSigns(written, { sign: "\\times " }) }));
        },
      }),
      // \iint and a space. The bare word stays a word, since this is a sentence.
      new InputRule({
        find: /(?:^|[\s(])\\([a-zA-Z]+)\s$/,
        handler: ({ state, range, match }) => {
          const known = notationForCommand(match[1]!);
          // One with slots to fill opens for filling them, and the others are complete.
          if (!known || known.typed.includes("#@")) return null;
          // After whatever was before the backslash. The space isn't in the text yet.
          const from = range.from + match[0].length - match[1]!.length - 2;
          const isOpen = known.typed.includes("#");
          const { tr } = state;
          tr.replaceWith(from, range.to, this.type.create({ latex: known.typed.replace(/#[?0]/g, "\\placeholder{}") }));
          if (isOpen) tr.setSelection(NodeSelection.create(tr.doc, from));
          else tr.insertText(" ");
        },
      }),
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(InlineMathView, {
      as: "span",
      // A press is left to the view's own click handler. ProseMirror would
      // select on mousedown, then take focus back from the field on mouseup.
      stopEvent: ({ event }) => event.type === "mousedown",
    });
  },
});

function InlineMathView({ node, selected, editor, getPos }: NodeViewProps) {
  const latex = String(node.attrs.latex ?? "");
  const [anchor, setAnchor] = useState<Element | null>(null);
  const wrapper = useRef<HTMLSpanElement>(null);
  // Selecting the node opens it, whether by click, arrow key or insertion.
  const [dismissed, setDismissed] = useState(false);
  if (!selected && dismissed) setDismissed(false);
  const open = selected && !dismissed && anchor !== null && editor.isEditable;

  const select = () => {
    const pos = getPos();
    if (pos === undefined) return;
    setDismissed(false);
    editor.commands.setNodeSelection(pos);
  };

  const change = (next: string) => {
    const pos = getPos();
    if (pos === undefined) return;
    // TipTap's `updateAttributes` replaces the node, which would drop the
    // selection that keeps this open. Changing one attribute does not.
    editor.commands.command(({ tr }) => {
      tr.setNodeAttribute(pos, "latex", next);
      return true;
    });
  };

  const finish = (side: "before" | "after", refocus: boolean) => {
    setDismissed(true);
    const pos = getPos();
    if (pos === undefined) return;
    const current = editor.state.doc.nodeAt(pos);
    const chain = editor.chain();
    if (current && !String(current.attrs.latex).trim()) chain.deleteRange({ from: pos, to: pos + 1 }).setTextSelection(pos);
    else chain.setTextSelection(side === "after" ? pos + 1 : pos);
    chain.run();
    // Straight away rather than with the `focus` command, which waits a frame.
    if (refocus) editor.view.focus();
  };

  return (
    <NodeViewWrapper as="span" ref={wrapper}>
      <span ref={setAnchor} className={`inline-math ${selected ? "is-selected" : ""}`} onClick={select}>
        {latex.trim() ? <MathStatic latex={latex} /> : <span className="text-faint">maths</span>}
      </span>
      {/* Outside the editor's DOM: an editable field within another editable
          region loses its keys and its caret to the outer one. */}
      {open && createPortal(
        <Popover anchor={anchor} mode="manual" onClose={() => setDismissed(true)} className="w-80 px-3 py-1.5">
          <span
            className="block text-xl"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) finish("after", false);
            }}
          >
            <MathField
              label="Maths in text"
              placeholder="Type an expression"
              value={latex}
              onChange={change}
              onReady={(handle) => queueMicrotask(() => (latex.includes("\\placeholder") ? handle.fill() : handle.focus("end")))}
              onEnter={() => finish("after", true)}
              onEscape={() => finish("after", true)}
              onRemove={() => finish("after", true)}
              onLeave={(direction) => {
                finish(direction === "previous" ? "before" : "after", true);
                return true;
              }}
            />
          </span>
        </Popover>,
        document.body,
      )}
    </NodeViewWrapper>
  );
}
