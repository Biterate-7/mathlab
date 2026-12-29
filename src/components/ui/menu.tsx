"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Popover } from "./popover";

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  run(): void;
}

const itemsIn = (menu: HTMLElement) => [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)')];

/** The arrow keys, Home and End in any menu. */
export function stepThroughMenu(event: KeyboardEvent<HTMLElement>): void {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  const options = itemsIn(event.currentTarget);
  const current = options.indexOf(document.activeElement as HTMLElement);
  let next = -1;
  if (step) next = (current + step + options.length) % options.length;
  else if (event.key === "Home") next = 0;
  else if (event.key === "End") next = options.length - 1;
  else return;
  event.preventDefault();
  options[next]?.focus();
}

export function MenuList({ items, label, onClose }: { items: MenuItem[]; label: string; onClose(): void }) {
  return (
    <div role="menu" aria-label={label} className="min-w-48 p-1" onKeyDown={stepThroughMenu}>
      {items.map((item, i) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          data-autofocus={i === 0 ? "" : undefined}
          disabled={item.disabled}
          onClick={() => {
            onClose();
            item.run();
          }}
          className={`flex w-full items-center gap-2.5 rounded px-2 py-1.5 text-left hover:bg-panel focus-visible:bg-panel focus-visible:outline-none disabled:opacity-40 ${item.danger ? "text-danger" : ""}`}
        >
          <span className="flex w-4 justify-center text-muted" aria-hidden>
            {item.icon}
          </span>
          <span className="flex-1">{item.label}</span>
          {item.shortcut && <kbd className="pl-4 font-sans text-xs text-faint">{item.shortcut}</kbd>}
        </button>
      ))}
    </div>
  );
}

/** Tracks a popover opened from a button, so pressing the button again closes it. */
export function useDisclosure<T extends Element = HTMLButtonElement>() {
  const [anchor, setAnchor] = useState<T | null>(null);
  const wasOpen = useRef(false);
  return {
    anchor,
    close: () => setAnchor(null),
    open: setAnchor,
    trigger: {
      "aria-expanded": anchor !== null,
      // The browser closes the popover on pointer down, before the click lands.
      onPointerDown: () => {
        wasOpen.current = anchor !== null;
      },
      onClick: (event: { currentTarget: T }) => {
        if (!wasOpen.current) setAnchor(event.currentTarget);
        wasOpen.current = false;
      },
    },
  };
}

export function MenuButton({
  label,
  items,
  children,
  className = "",
}: {
  label: string;
  items: MenuItem[];
  children: ReactNode;
  className?: string;
}) {
  const menu = useDisclosure();
  return (
    <>
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        className={`inline-flex size-6 shrink-0 items-center justify-center rounded text-muted hover:bg-panel-strong hover:text-ink ${className}`}
        {...menu.trigger}
      >
        {children}
      </button>
      {menu.anchor && (
        <Popover anchor={menu.anchor} onClose={menu.close}>
          <MenuList items={items} label={label} onClose={menu.close} />
        </Popover>
      )}
    </>
  );
}
