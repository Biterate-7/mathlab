"use client";

import { ChevronDown, Eraser, Hand, MousePointer2, Pencil, Redo2, Type, Undo2, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useStore } from "zustand";
import { keyFor, type Editor, type Mode } from "@/lib/diagram/editor";
import type { ModelName } from "@/lib/diagram/models";
import { TOOLS, type ToolId } from "@/lib/diagram/tools";
import { steps } from "@/lib/store";
import { lastOf } from "@/lib/store/undo";
import { stepThroughMenu, useDisclosure } from "@/components/ui/menu";
import { Popover } from "@/components/ui/popover";
import { ModelIcon } from "./model-icons";
import { ToolIcon } from "./tool-icons";
import { useEditorState } from "./use-editor";

const PLAIN: { mode: Mode; name: string; icon: LucideIcon }[] = [
  { mode: "select", name: "Select and move", icon: MousePointer2 },
  { mode: "pan", name: "Move the view", icon: Hand },
  { mode: "pen", name: "Draw freehand", icon: Pencil },
  { mode: "eraser", name: "Eraser", icon: Eraser },
  { mode: "text", name: "Text", icon: Type },
];

/** The tools, by what they are for. A gap in a list separates kinds of the same thing. */
const GROUPS: { name: string; tools: ToolId[][] }[] = [
  { name: "Points", tools: [["point", "midpoint", "intersection", "centre"]] },
  { name: "Lines", tools: [["segment", "line", "ray", "vector", "fixed-segment"], ["parallel", "perpendicular", "perpendicular-bisector", "bisector", "tangent", "secant"]] },
  { name: "Shapes", tools: [["triangle", "right-triangle", "equilateral"], ["rectangle", "square", "parallelogram", "polygon", "regular-polygon"], ["circle", "circle-radius", "ellipse", "arc", "sector"], ["circumcircle", "incircle"]] },
  { name: "Angles", tools: [["angle", "reflex-angle"], ["angle-size", "right-angle", "fix-angle"]] },
  { name: "Measure", tools: [["length", "area", "perimeter"], ["gradient", "coordinates", "compare"]] },
  { name: "Relations", tools: [["equal", "make-parallel", "make-perpendicular"], ["horizontal", "vertical", "fix-length"]] },
  { name: "Transform", tools: [["translate", "rotate", "reflect", "enlarge"], ["symmetry"]] },
  { name: "Shade and divide", tools: [["shade"], ["divide", "cut"]] },
];

const MODEL_NAMES: [ModelName, string][][] = [
  [["comparison-bars", "Comparison bars"], ["part-whole-bars", "Part–whole bars"], ["ratio-bars", "Ratio bars"], ["fraction-bar", "Fraction bar"], ["percentage-bar", "Percentage bar"]],
  [["area-model", "Area model"], ["fraction-product", "Fractions multiplied"]],
  [["number-line", "Number line"], ["venn", "Venn diagram"], ["two-way-table", "Two-way table"], ["tree", "Probability tree"]],
];

const BUTTON = "flex h-8 items-center justify-center text-muted hover:bg-panel-strong hover:text-ink aria-pressed:bg-accent-soft aria-pressed:text-accent disabled:pointer-events-none disabled:opacity-35";

export function Toolbar({ blockId, editor, onUse, onGraph }: { blockId: string; editor: Editor; onUse(): void; onGraph(): void }) {
  const mode = useEditorState(editor, (s) => s.mode);
  const use = (next: Mode) => {
    editor.use(next);
    onUse();
  };
  return (
    <div role="toolbar" aria-label="Drawing tools" className="flex flex-wrap items-center gap-x-0.5 gap-y-1 border-b border-line bg-panel px-2 py-1">
      {PLAIN.map(({ mode: id, name, icon: Icon }) => (
        <button key={id} type="button" aria-label={name} title={`${name} (${keyFor(id)})`} aria-pressed={mode === id} className={`${BUTTON} w-8 rounded`} onClick={() => use(id)}>
          <Icon size={16} />
        </button>
      ))}
      <span className="mx-1 h-5 w-px bg-line-strong" aria-hidden />
      {GROUPS.map((group) => (
        <Group key={group.name} {...group} mode={mode} onUse={use} />
      ))}
      <Models
        onAdd={(name) => {
          editor.addModel(name);
          onUse();
        }}
        onGraph={onGraph}
      />
      <UndoButtons blockId={blockId} editor={editor} />
    </div>
  );
}

function UndoButtons({ blockId, editor }: { blockId: string; editor: Editor }) {
  const undo = useStore(steps.store, (s) => lastOf(s.done, blockId)?.label);
  const redo = useStore(steps.store, (s) => lastOf(s.undone, blockId)?.label);
  return (
    <span className="ml-auto flex">
      <button type="button" aria-label="Undo" title={undo ? `Undo: ${undo.toLowerCase()}` : "Undo"} disabled={!undo} className={`${BUTTON} w-8 rounded`} onClick={() => editor.undo()}>
        <Undo2 size={16} />
      </button>
      <button type="button" aria-label="Redo" title={redo ? `Redo: ${redo.toLowerCase()}` : "Redo"} disabled={!redo} className={`${BUTTON} w-8 rounded`} onClick={() => editor.redo()}>
        <Redo2 size={16} />
      </button>
    </span>
  );
}

/** One button for a kind of tool. It takes up the one that was used last, and the arrow beside it shows them all. */
function Group({ name, tools, mode, onUse }: { name: string; tools: ToolId[][]; mode: Mode; onUse(id: ToolId): void }) {
  const all = tools.flat();
  const [last, setLast] = useState(all[0]!);
  const inUse = all.find((id) => id === mode);
  const shown = inUse ?? last;
  const menu = useDisclosure();
  const take = (id: ToolId) => {
    setLast(id);
    onUse(id);
  };
  const key = keyFor(shown);
  return (
    <span role="group" aria-label={name} className="flex rounded">
      <button type="button" aria-label={TOOLS[shown].name} title={`${TOOLS[shown].name}${key ? ` (${key})` : ""}`} aria-pressed={inUse !== undefined} className={`${BUTTON} w-7.5 rounded-l`} onClick={() => take(shown)}>
        <ToolIcon id={shown} />
      </button>
      <button type="button" aria-label={`${name}: all tools`} title={name} aria-haspopup="menu" className={`${BUTTON} w-4 rounded-r`} {...menu.trigger}>
        <ChevronDown size={11} strokeWidth={2.4} />
      </button>
      {menu.anchor && (
        <Popover anchor={menu.anchor.parentElement!} onClose={menu.close}>
          <List
            label={name}
            onClose={menu.close}
            rows={tools.map((section) => section.map((id) => ({ id, name: TOOLS[id].name, icon: <ToolIcon id={id} />, shortcut: keyFor(id), isInUse: id === mode, run: () => take(id) })))}
          />
        </Popover>
      )}
    </span>
  );
}

function Models({ onAdd, onGraph }: { onAdd(name: ModelName): void; onGraph(): void }) {
  const menu = useDisclosure();
  return (
    <>
      <button type="button" aria-haspopup="menu" title="Bar models, number lines, Venn diagrams and more" className={`${BUTTON} gap-1 rounded pr-1 pl-1.5 text-[13px]`} {...menu.trigger}>
        <ModelIcon name="comparison-bars" />
        Models
        <ChevronDown size={11} strokeWidth={2.4} />
      </button>
      {menu.anchor && (
        <Popover anchor={menu.anchor} onClose={menu.close}>
          <List
            label="Models"
            onClose={menu.close}
            rows={[
              ...MODEL_NAMES.map((section) => section.map(([id, name]) => ({ id, name, icon: <ModelIcon name={id} />, run: () => onAdd(id) }))),
              [{ id: "graph", name: "Graph of a function", icon: <ModelIcon name="graph" />, run: onGraph }],
            ]}
          />
        </Popover>
      )}
    </>
  );
}

interface Row {
  id: string;
  name: string;
  icon: ReactNode;
  shortcut?: string;
  isInUse?: boolean;
  run(): void;
}
function List({ label, rows, onClose }: { label: string; rows: Row[][]; onClose(): void }) {
  return (
    <div role="menu" aria-label={label} className="min-w-52 p-1" onKeyDown={stepThroughMenu}>
      {rows.map((section, i) => (
        <div key={i} className={i > 0 ? "mt-1 border-t border-line pt-1" : ""}>
          {section.map(({ id, name, icon, shortcut, isInUse, run }, j) => (
            <button
              key={id}
              type="button"
              role="menuitem"
              data-autofocus={i === 0 && j === 0 ? "" : undefined}
              onClick={() => {
                onClose();
                run();
              }}
              className={`flex w-full items-center gap-2.5 rounded px-2 py-1.5 text-left hover:bg-panel focus-visible:bg-panel focus-visible:outline-none ${isInUse ? "text-accent" : ""}`}
            >
              <span className={isInUse ? "" : "text-muted"}>{icon}</span>
              <span className="flex-1">{name}</span>
              {shortcut && <kbd className="pl-4 font-sans text-xs text-faint">{shortcut}</kbd>}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
