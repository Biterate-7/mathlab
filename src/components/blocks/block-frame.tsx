"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, ChartSpline, Copy, Shapes, GripVertical, Plus, Trash2 } from "lucide-react";
import { memo, type KeyboardEvent } from "react";
import { duplicate, insertAfter, moveBy, openInsertMenuBelow, removeBlock } from "@/lib/block-actions";
import { looksComplex, looksGraphable } from "@/lib/math/plot";
import { blockDefinitions, blockLabel, createGraphExpression } from "@/lib/notebook/block-definitions";
import { createVisualisation } from "@/lib/notebook/figure-definitions";
import { figuresFor } from "@/lib/visualisation/from-block";
import { originOf } from "@/lib/notebook/origin";
import type { NewBlock } from "@/lib/notebook/factory";
import { useWorkspace, workspace } from "@/lib/store";
import { keys } from "@/lib/shortcuts";
import { useUi } from "@/lib/store/ui";
import { ErrorBoundary } from "@/components/ui/error-boundary";
import { MenuList, useDisclosure, type MenuItem } from "@/components/ui/menu";
import { Popover } from "@/components/ui/popover";
import { BlockContentView } from "./registry";

function graphOf(blockId: string, latex: string): NewBlock {
  return {
    type: "graph",
    content: {
      ...blockDefinitions.graph.createContent(workspace.state.settings),
      expressions: [createGraphExpression(latex)],
    },
    links: [{ relation: "graphs", blockId }],
  };
}

export const BlockFrame = memo(function BlockFrame({
  id,
  pageId,
  index,
  isLast,
}: {
  id: string;
  pageId: string;
  index: number;
  isLast: boolean;
}) {
  const block = useWorkspace((s) => s.blocks[id]);
  const insertingHere = useUi(
    (s) => s.insertMenu?.pageId === pageId && s.insertMenu.index === index && !s.insertMenu.replaces,
  );
  const isSelected = useUi((s) => s.activeBlockId === id);
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id });
  const menu = useDisclosure();
  if (!block) return null;

  const label = blockLabel(block);
  const origin = originOf(block);
  // An answer such as d/dx(x²) = 2x is graphed as what it says, 2x.
  const equation = block.type === "equation" ? (origin?.operand ?? block.content.latex) : "";

  const items: MenuItem[] = [
    ...(looksGraphable(equation) || looksComplex(equation)
      ? [{ label: "Graph this", icon: <ChartSpline size={14} />, run: () => void insertAfter(id, graphOf(id, equation)) }]
      : []),
    // Worked out only once the menu is open.
    ...(menu.anchor ? figuresFor(block) : []).map(({ label: name, figure }) => ({
      label: name,
      icon: <Shapes size={14} />,
      run: () => void insertAfter(id, { type: "visualisation", content: createVisualisation(figure), links: [{ relation: "visualises", blockId: id }] }),
    })),
    ...(block.type === "unreadable"
      ? []
      : [{ label: "Duplicate", icon: <Copy size={14} />, shortcut: keys.duplicate, run: () => duplicate(id) }]),
    { label: "Move up", icon: <ArrowUp size={14} />, shortcut: keys.moveUp, disabled: index === 0, run: () => moveBy(id, -1) },
    { label: "Move down", icon: <ArrowDown size={14} />, shortcut: keys.moveDown, disabled: isLast, run: () => moveBy(id, 1) },
    { label: "Delete", icon: <Trash2 size={14} />, shortcut: keys.remove, danger: true, run: () => removeBlock(id) },
  ];

  const onKeyDownCapture = (event: KeyboardEvent<HTMLElement>) => {
    const mod = event.ctrlKey || event.metaKey;
    let handled = true;
    if (mod && event.key === "Enter") openInsertMenuBelow(id, event.currentTarget);
    else if (mod && event.shiftKey && event.key.toLowerCase() === "d") duplicate(id);
    else if (mod && event.shiftKey && event.key === "Backspace") removeBlock(id);
    else if (event.altKey && event.shiftKey && event.key === "ArrowUp") moveBy(id, -1);
    else if (event.altKey && event.shiftKey && event.key === "ArrowDown") moveBy(id, 1);
    else handled = false;
    if (handled) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  return (
    <section
      ref={setNodeRef}
      aria-label={`${label} block`}
      data-block-id={id}
      data-block-type={block.type}
      data-selected={isSelected}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`block-frame relative py-1.5 ${isDragging ? "z-10 rounded bg-canvas opacity-90 shadow-pop" : ""}`}
      onKeyDownCapture={onKeyDownCapture}
      onFocusCapture={() => useUi.setState({ activeBlockId: id })}
      // A maths field takes focus a moment after the press, and a plot not at all.
      onPointerDownCapture={() => useUi.setState({ activeBlockId: id })}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Insert a block here"
        data-open={insertingHere}
        className="insert-line absolute inset-x-0 -top-1.5 z-10 flex h-3 items-center"
        onClick={(e) => useUi.setState({ insertMenu: { pageId, index, anchor: e.currentTarget } })}
      >
        <span className="h-0.5 w-full rounded bg-accent/50" />
        <span className="absolute left-1/2 flex size-4.5 -translate-x-1/2 items-center justify-center rounded-full bg-accent-fill text-white">
          <Plus size={12} />
        </span>
      </button>

      <div className="block-tools absolute top-2.5 right-full mr-1.5 flex" data-dragging={isDragging}>
        <button
          type="button"
          aria-label="Insert a block below"
          title={`Insert below (${keys.insert})`}
          className="flex h-7 w-6 items-center justify-center rounded text-faint hover:bg-panel-strong hover:text-ink"
          onClick={(e) => openInsertMenuBelow(id, e.currentTarget)}
        >
          <Plus size={16} />
        </button>
        <button
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          type="button"
          aria-label={`Move or change ${label.toLowerCase()} block`}
          title="Drag to move, click for actions"
          aria-haspopup="menu"
          aria-expanded={menu.trigger["aria-expanded"]}
          onPointerDown={(e) => {
            menu.trigger.onPointerDown();
            listeners?.onPointerDown?.(e);
          }}
          onClick={menu.trigger.onClick}
          className="flex h-7 w-5 cursor-grab touch-none items-center justify-center rounded text-faint hover:bg-panel-strong hover:text-ink"
        >
          <GripVertical size={15} />
        </button>
        {menu.anchor && (
          <Popover anchor={menu.anchor} onClose={menu.close} className="w-60">
            <MenuList items={items} label={`${label} actions`} onClose={menu.close} />
          </Popover>
        )}
      </div>

      <ErrorBoundary
        fallback={(retry) => (
          <div role="alert" className="my-1 rounded-md border border-line bg-danger-soft px-4 py-3 text-danger">
            This block stopped working. Its contents are saved.{" "}
            <button type="button" className="font-medium underline underline-offset-2" onClick={retry}>
              Show it again
            </button>
          </div>
        )}
      >
        <BlockContentView block={block} />
      </ErrorBoundary>
      {origin?.author === "unchecked" && (
        <p className="mt-0.5 text-[12px] text-faint">Not checked by the maths engine.</p>
      )}
    </section>
  );
});
