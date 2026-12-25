"use client";

import { useEditorState } from "@tiptap/react";
import type { Editor } from "@tiptap/core";
import { Bold, Code, Italic, List, ListOrdered, Sigma, Strikethrough } from "lucide-react";
import type { ReactNode } from "react";
import { keys } from "@/lib/shortcuts";
import { useUi } from "@/lib/store/ui";
import { useDisclosure } from "@/components/ui/menu";
import { Popover } from "@/components/ui/popover";
import { MathStatic } from "@/components/math/math-static";

/** `#@` takes in what is before the caret or selected; `#?` is a slot to fill. */
const STRUCTURES = [
  { label: "Fraction", show: "\\frac{a}{b}", insert: "\\frac{#@}{#?}" },
  { label: "Power", show: "x^{n}", insert: "#@^{#?}" },
  { label: "Subscript", show: "x_{n}", insert: "#@_{#?}" },
  { label: "Square root", show: "\\sqrt{x}", insert: "\\sqrt{#0}" },
  { label: "Root of any order", show: "\\sqrt[n]{x}", insert: "\\sqrt[#?]{#0}" },
  { label: "Sum", show: "\\sum", insert: "\\sum_{#?}^{#?}#0" },
  { label: "Integral", show: "\\int", insert: "\\int_{#?}^{#?}#0\\,\\mathrm{d}x" },
  { label: "Limit", show: "\\lim", insert: "\\lim_{x\\to#?}#0" },
];

const MORE = [
  {
    title: "Structures",
    items: [
      { label: "Derivative", show: "\\frac{d}{dx}", insert: "\\frac{d}{dx}\\left(#0\\right)" },
      { label: "Product", show: "\\prod", insert: "\\prod_{#?}^{#?}#0" },
      { label: "Absolute value", show: "|x|", insert: "\\left|#0\\right|" },
      { label: "Binomial coefficient", show: "\\binom{n}{k}", insert: "\\binom{#?}{#?}" },
      { label: "2 by 2 matrix", show: "\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}", insert: "\\begin{pmatrix}#?&#?\\\\#?&#?\\end{pmatrix}" },
      {
        label: "3 by 3 matrix",
        show: "\\begin{pmatrix}\\cdot&\\cdot&\\cdot\\\\\\cdot&\\cdot&\\cdot\\\\\\cdot&\\cdot&\\cdot\\end{pmatrix}",
        insert: "\\begin{pmatrix}#?&#?&#?\\\\#?&#?&#?\\\\#?&#?&#?\\end{pmatrix}",
      },
    ],
  },
  {
    title: "Greek",
    items: symbols(
      "alpha beta gamma delta epsilon zeta eta theta kappa lambda mu nu xi pi rho sigma tau phi chi psi omega Gamma Delta Theta Lambda Pi Sigma Phi Psi Omega",
    ),
  },
  {
    title: "Symbols",
    items: symbols("infty pm times cdot div ne le ge approx equiv to Rightarrow Leftrightarrow in notin subset cup cap forall exists partial nabla therefore"),
  },
];

function symbols(names: string) {
  return names.split(" ").map((name) => ({ label: name, show: `\\${name}`, insert: `\\${name}` }));
}

/** Tools for the editor in use. Empty the rest of the time. */
export function ToolStrip() {
  const tool = useUi((s) => s.tool);
  if (!tool) return null;
  return (
    <div
      role="toolbar"
      aria-label={tool.kind === "math" ? "Mathematical notation" : "Text formatting"}
      data-tool="strip"
      className="flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]"
      // Keep the caret where it is while a tool is pressed.
      onMouseDown={(event) => event.preventDefault()}
    >
      {tool.kind === "math" ? <MathTools insert={tool.insert} /> : <TextTools editor={tool.editor} />}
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
      className={`flex h-8 min-w-8 shrink-0 items-center justify-center rounded px-1.5 ${pressed ? "bg-accent-soft text-accent" : "text-ink hover:bg-panel"}`}
    >
      {children}
    </button>
  );
}

function MathTools({ insert }: { insert(latex: string): void }) {
  const more = useDisclosure();
  return (
    <>
      {STRUCTURES.map((item) => (
        <Tool key={item.label} label={item.label} onClick={() => insert(item.insert)}>
          <MathStatic latex={item.show} className="text-[13px]" />
        </Tool>
      ))}
      <button
        type="button"
        aria-haspopup="dialog"
        className="ml-1 h-8 shrink-0 rounded px-2 text-muted hover:bg-panel hover:text-ink"
        {...more.trigger}
      >
        More
      </button>
      {more.anchor && (
        <Popover anchor={more.anchor} onClose={more.close} align="end" className="w-80 p-3">
          <div data-tool="strip" onMouseDown={(event) => event.preventDefault()}>
            {MORE.map((group) => (
              <section key={group.title} className="mb-3 last:mb-0">
                <h3 className="mb-1 text-xs text-muted">{group.title}</h3>
                <div className="flex flex-wrap gap-0.5">
                  {group.items.map((item) => (
                    <Tool
                      key={item.label}
                      label={item.label}
                      onClick={() => {
                        more.close();
                        insert(item.insert);
                      }}
                    >
                      <MathStatic latex={item.show} className={group.title === "Structures" ? "text-xs" : "text-[15px]"} />
                    </Tool>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </Popover>
      )}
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
