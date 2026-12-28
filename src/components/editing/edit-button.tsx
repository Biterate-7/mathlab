"use client";

import { PencilRuler } from "lucide-react";
import { closeEditing, openEditing, useEditing } from "@/lib/editing";
import { IconButton } from "@/components/ui/button";

/** Opens and closes the tools that change a graph on the graph itself. */
export function EditButton({ id }: { id: string }) {
  const isActive = useEditing((s) => s.activeId === id);
  return (
    <IconButton label="Editing tools" aria-pressed={isActive} className="aria-pressed:bg-accent-soft aria-pressed:text-accent" onClick={() => (isActive ? closeEditing() : openEditing(id))}>
      <PencilRuler size={14} />
    </IconButton>
  );
}
