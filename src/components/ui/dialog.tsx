"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button, IconButton } from "./button";

/** `wide` fills most of the window, with contents that lay themselves out. */
export function Dialog({ title, onClose, wide = false, children }: { title: string; onClose(): void; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      className={`${wide ? "h-[min(48rem,calc(100dvh-2rem))] w-[min(68rem,calc(100vw-2rem))]" : "w-[min(27rem,calc(100vw-2rem))]"} elevated rounded-lg border border-line bg-canvas p-0 shadow-pop backdrop:bg-scrim`}
    >
      <div className={wide ? "flex h-full flex-col" : "p-5"}>
        {wide ? (
          <header className="flex h-12 shrink-0 items-center justify-between border-b border-line pr-2.5 pl-5">
            <h2 id={titleId} className="text-base font-semibold">
              {title}
            </h2>
            <IconButton label="Close" onClick={() => ref.current?.close()}>
              <X size={16} />
            </IconButton>
          </header>
        ) : (
          <h2 id={titleId} className="text-base font-semibold">
            {title}
          </h2>
        )}
        {children}
      </div>
    </dialog>
  );
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  variant = "danger",
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  variant?: "danger" | "primary";
  onConfirm(): void;
  onClose(): void;
}) {
  return (
    <Dialog title={title} onClose={onClose}>
      <p className="mt-2 text-muted">{message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button autoFocus onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant={variant}
          onClick={() => {
            onClose();
            onConfirm();
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
