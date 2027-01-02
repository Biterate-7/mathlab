"use client";

import { Popover } from "@/components/ui/popover";
import { notation } from "@/lib/notation/registry";
import type { Suggested } from "@/lib/notation/search";
import type { Notation } from "@/lib/notation/types";

export interface Hints extends Suggested {
  /** Where the caret is. */
  anchor: DOMRect;
  /** The one that Enter takes, or −1 while Enter still ends the line. */
  at: number;
  /** Chosen with the arrow keys. */
  isPicked: boolean;
  /** After a backslash, when the names shown are commands. */
  isCommand: boolean;
}

/** A name that isn't in the library, such as a function of the graph, which needs more explaining. */
const isOwn = (n: Notation) => notation(n.id) === null;

/** What the word being typed could become, beside the caret. Typing on is always possible without taking any notice of it. */
export function Suggestions({ hints, onPoint, onTake, onClose }: { hints: Hints; onPoint(at: number): void; onTake(chosen: Notation): void; onClose(): void }) {
  return (
    <Popover anchor={hints.anchor} mode="manual" onClose={onClose} className="w-64 p-1">
      <ul role="listbox" aria-label="Suggestions">
        {hints.found.map((n, i) => (
          <li
            key={n.id}
            role="option"
            aria-selected={i === hints.at}
            className={`flex cursor-pointer items-baseline gap-2 rounded px-2 py-1 ${i === hints.at ? "bg-panel-strong" : ""}`}
            onPointerEnter={() => onPoint(i)}
            onPointerDown={(event) => {
              // The field keeps the caret.
              event.preventDefault();
              onTake(n);
            }}
          >
            {!isOwn(n) && <span aria-hidden className={`w-7 shrink-0 overflow-hidden text-center font-serif leading-none whitespace-nowrap ${[...n.char].length > 3 ? "text-[11px]" : "text-[17px]"}`}>{n.char}</span>}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px]">{n.name}</span>
              {isOwn(n) && <span className="block text-xs text-muted">{n.means}</span>}
            </span>
            <kbd className="shrink-0 font-sans text-[11px] text-faint">{i === hints.at && (hints.isPicked || hints.isExact || i > 0) ? "Enter" : i === Math.max(0, hints.at) ? "Tab" : hints.isCommand ? `\\${n.commands[0]}` : ""}</kbd>
          </li>
        ))}
      </ul>
    </Popover>
  );
}
