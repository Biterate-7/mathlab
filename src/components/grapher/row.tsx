"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, Copy, Ellipsis, FolderInput, FolderOutput, Palette, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { createId } from "@/lib/id";
import { shadeOf, type CurveColor } from "@/lib/grapher/project/colors";
import type { Item } from "@/lib/grapher/project/model";
import { MenuButton, useDisclosure, type MenuItem } from "@/components/ui/menu";
import { Popover } from "@/components/ui/popover";
import { useGraph, useSession } from "./context";
import { duplicateItem, removeLine } from "./commands";

const KINDS: Record<Item["type"], string> = { expression: "Line", table: "Table", note: "Note", folder: "Folder", image: "Image", study: "Study", test: "Test" };
export const nameOfRow = (item: Item, index: number): string => `${KINDS[item.type]} ${index + 1}`;

/** What every line of the list has around it: its number, its colour, and its menu. */
export function Row({ item, index, depth, color, isHidden = false, onHide, looks, menu = [], children, className = "" }: {
  item: Item;
  index: number;
  depth: number;
  /** Null for lines that draw nothing. */
  color: CurveColor | null;
  isHidden?: boolean;
  onHide?(): void;
  /** What can be changed about how it is drawn. */
  looks?: ReactNode;
  menu?: MenuItem[];
  children: ReactNode;
  className?: string;
}) {
  const session = useSession();
  const { store } = session;
  const isSelected = useGraph((s) => s.selected === item.id);
  const theme = useGraph((s) => s.graph.settings.theme);
  const { setNodeRef, attributes, listeners, transform, transition, isDragging, setActivatorNodeRef } = useSortable({ id: item.id });
  const style = useDisclosure<Element>();
  const name = nameOfRow(item, index);

  const items: MenuItem[] = [
    ...menu,
    { label: "Duplicate", icon: <Copy size={14} />, run: () => duplicateItem(session, item.id) },
    { label: "Move up", icon: <ArrowUp size={14} />, shortcut: "Alt ↑", run: () => store.shift(item.id, -1) },
    { label: "Move down", icon: <ArrowDown size={14} />, shortcut: "Alt ↓", run: () => store.shift(item.id, 1) },
    ...(item.folder !== null ? [{ label: "Take out of folder", icon: <FolderOutput size={14} />, run: () => store.move(item.id, null, null) }] : []),
    ...(item.type !== "folder" && item.folder === null
      ? [{ label: "Put in a new folder", icon: <FolderInput size={14} />, run: () => {
          const folder = createId("gi");
          store.add([{ type: "folder", id: folder, folder: item.folder, title: "", isOpen: true, isHidden: false }], item.id);
          store.move(item.id, null, folder);
        } }]
      : []),
    { label: "Delete", icon: <Trash2 size={14} />, danger: true, run: () => removeLine(session, item.id) },
  ];

  return (
    <li
      ref={setNodeRef}
      data-line={item.id}
      aria-label={name}
      style={{ transform: CSS.Translate.toString(transform && { ...transform, x: 0 }), transition, paddingLeft: depth * 14 }}
      className={`group relative flex border-b border-line ${isSelected ? "bg-panel" : ""} ${isDragging ? "z-10 bg-panel shadow-pop" : ""} ${className}`}
      onFocusCapture={() => store.select(item.id)}
      onPointerDown={() => store.select(item.id)}
      onKeyDown={(event) => {
        const way = { ArrowUp: -1, ArrowDown: 1 }[event.key] as -1 | 1 | undefined;
        if (!event.altKey || !way || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        store.shift(item.id, way);
      }}
    >
      {isSelected && <span aria-hidden className="absolute inset-y-0 left-0 w-0.5" style={{ background: color ? shadeOf(color, theme) : "var(--color-muted)" }} />}
      <div className="flex w-11 shrink-0 flex-col items-center gap-1 pt-1.5">
        <button
          ref={setActivatorNodeRef}
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Move ${name.toLowerCase()}`}
          title="Drag to move"
          className="w-7 cursor-grab touch-none rounded text-center text-[length:calc(11px*var(--size,1))] leading-4 text-faint tabular-nums hover:bg-panel-strong hover:text-ink active:cursor-grabbing"
        >
          {index + 1}
        </button>
        {color && onHide && (
          <button
            type="button"
            aria-pressed={!isHidden}
            aria-label={`${isHidden ? "Show" : "Hide"} ${name.toLowerCase()}`}
            title={isHidden ? "Show" : "Hide"}
            onClick={onHide}
            onContextMenu={(event) => {
              if (!looks) return;
              event.preventDefault();
              style.open(event.currentTarget);
            }}
            className="flex size-6 items-center justify-center rounded-full hover:bg-panel-strong"
          >
            <span className="size-3.5 rounded-full border-2" style={{ borderColor: shadeOf(color, theme), background: isHidden ? "transparent" : shadeOf(color, theme), opacity: isHidden ? 0.6 : 1 }} />
          </button>
        )}
      </div>
      <div className="min-w-0 flex-1 pt-1">{children}</div>
      <div className={`flex w-8 shrink-0 flex-col items-center gap-0.5 pt-1.5 ${isSelected ? "" : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 has-aria-expanded:opacity-100 [@media(hover:none)]:opacity-100"}`}>
        <MenuButton label={`Actions for ${name.toLowerCase()}`} items={items}>
          <Ellipsis size={15} />
        </MenuButton>
        {looks && (
          <button type="button" aria-label={`Style of ${name.toLowerCase()}`} title="Style" aria-haspopup="dialog" className="inline-flex size-6 items-center justify-center rounded text-muted hover:bg-panel-strong hover:text-ink" {...style.trigger}>
            <Palette size={14} />
          </button>
        )}
      </div>
      {looks && style.anchor && (
        <Popover anchor={style.anchor} onClose={style.close} className="w-72 p-3">{looks}</Popover>
      )}
    </li>
  );
}
