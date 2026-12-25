"use client";

import { useState, type KeyboardEvent } from "react";
import { insertAt, replaceWith } from "@/lib/block-actions";
import { Shapes, type LucideIcon } from "lucide-react";
import { blockDefinitions } from "@/lib/notebook/block-definitions";
import type { NewBlock } from "@/lib/notebook/factory";
import { figureDefinitions, newVisualisation } from "@/lib/notebook/figure-definitions";
import { FIGURE_KINDS } from "@/lib/notebook/figures";
import { INSERTABLE_TYPES } from "@/lib/notebook/model";
import { focusBlock, useUi, type InsertMenuState } from "@/lib/store/ui";
import { blockViews } from "@/components/blocks/registry";
import { MenuList, useDisclosure } from "@/components/ui/menu";
import { Popover } from "@/components/ui/popover";
import { figureIcons } from "@/components/visualisation/icons";

interface Insertable {
  id: string;
  label: string;
  hint: string;
  keywords: string[];
  icon: LucideIcon;
  spec(): NewBlock;
}
const BLOCKS: Insertable[] = INSERTABLE_TYPES.map((type) => ({ id: type, ...blockDefinitions[type], icon: blockViews[type].icon, spec: () => ({ type }) }));
const FIGURES: Insertable[] = FIGURE_KINDS.map((kind) => {
  const { label, hint, keywords } = figureDefinitions[kind];
  return { id: kind, label, hint, keywords, icon: figureIcons[kind], spec: () => ({ type: "visualisation", content: newVisualisation(kind) }) };
});

const matches = ({ label, keywords }: Insertable, query: string) => [label.toLowerCase(), ...keywords].some((word) => word.startsWith(query));

export function InsertMenu() {
  const state = useUi((s) => s.insertMenu);
  return state && <OpenInsertMenu state={state} />;
}

function OpenInsertMenu({ state }: { state: InsertMenuState }) {
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const options = [...BLOCKS, ...FIGURES].filter((option) => matches(option, query.trim().toLowerCase()));

  const close = () => useUi.setState({ insertMenu: null });
  const cancel = () => {
    close();
    if (state.replaces) focusBlock(state.replaces);
  };
  const choose = (option: Insertable | undefined) => {
    if (!option) return;
    close();
    if (state.replaces) replaceWith(state.replaces, option.spec());
    else insertAt(state.pageId, state.index, option.spec());
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && options.length) setHighlighted((highlighted + step + options.length) % options.length);
    else if (event.key === "Enter") choose(options[highlighted]);
    else if (event.key === "Backspace" && query === "" && state.replaces) cancel();
    else return;
    event.preventDefault();
  };

  return (
    <Popover anchor={state.anchor} onClose={cancel} className="w-96">
      <input
        data-autofocus
        role="combobox"
        aria-label="Insert a block"
        aria-expanded="true"
        aria-controls="insert-options"
        aria-activedescendant={options[highlighted] && `insert-${options[highlighted].id}`}
        placeholder="Insert a block"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setHighlighted(0);
        }}
        onKeyDown={onKeyDown}
        className="w-full border-b border-line bg-transparent px-3 py-2 focus-visible:outline-none"
      />
      <div role="listbox" id="insert-options" aria-label="Block types" className="max-h-[60vh] overflow-y-auto p-1">
        {options.map((option, i) => {
          const Icon = option.icon;
          return (
            <div
              key={option.id}
              id={`insert-${option.id}`}
              role="option"
              aria-selected={i === highlighted}
              // Only a pointer that moves chooses. The list may open under one at rest.
              onMouseMove={(e) => (e.movementX !== 0 || e.movementY !== 0) && setHighlighted(i)}
              onClick={() => choose(option)}
              className={`flex cursor-pointer items-center gap-3 rounded px-2 py-1.5 ${i === highlighted ? "bg-panel-strong" : ""}`}
            >
              <Icon size={16} className="shrink-0 text-muted" aria-hidden />
              <span className="w-32 shrink-0 font-medium">{option.label}</span>
              <span className="truncate text-[13px] text-muted">{option.hint}</span>
            </div>
          );
        })}
        {options.length === 0 && <p className="px-2 py-1.5 text-muted">No block matches “{query}”.</p>}
      </div>
    </Popover>
  );
}

/** One-press insertion at the end of the page. */
export function InsertBar({ pageId, index }: { pageId: string; index: number }) {
  const figures = useDisclosure();
  return (
    <div role="group" aria-label="Add a block" className="-ml-2 flex flex-wrap gap-x-1">
      {INSERTABLE_TYPES.map((type) => {
        const Icon = blockViews[type].icon;
        return (
          <button
            key={type}
            type="button"
            onClick={() => insertAt(pageId, index, { type })}
            className="flex items-center gap-1.5 rounded px-2 py-1.5 text-muted hover:bg-panel hover:text-ink"
          >
            <Icon size={15} aria-hidden />
            {blockDefinitions[type].label}
          </button>
        );
      })}
      <button
        type="button"
        aria-haspopup="menu"
        className="flex items-center gap-1.5 rounded px-2 py-1.5 text-muted hover:bg-panel hover:text-ink"
        {...figures.trigger}
      >
        <Shapes size={15} aria-hidden />
        Visualise
      </button>
      {figures.anchor && (
        <Popover anchor={figures.anchor} onClose={figures.close}>
          <MenuList
            label="Visualise"
            onClose={figures.close}
            items={FIGURES.map(({ label, icon: Icon, spec }) => ({ label, icon: <Icon size={14} />, run: () => void insertAt(pageId, index, spec()) }))}
          />
        </Popover>
      )}
    </div>
  );
}
