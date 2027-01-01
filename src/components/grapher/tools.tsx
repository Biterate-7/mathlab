"use client";

import { Shapes } from "lucide-react";
import { TOOLS, type ToolId } from "@/lib/grapher/project/construct";
import { chooseActivity } from "@/lib/editing";
import { useDisclosure } from "@/components/ui/menu";
import { Popover } from "@/components/ui/popover";
import { takeTool, useBoard, useBoardApi } from "./board";

const GROUPS = ["Draw", "Construct", "Transform", "Measure"] as const;

/** Points, lines and shapes that are put on the graph by pressing on it. */
export function ToolMenu() {
  const board = useBoardApi();
  const tool = useBoard((s) => s.tool);
  const menu = useDisclosure();
  const take = (id: ToolId) => {
    const editor = menu.anchor?.closest("[data-graph-editor]");
    menu.close();
    // Only one thing at a time can be done with the pointer.
    chooseActivity("navigate");
    takeTool(board, id === tool ? null : id);
    editor?.querySelector<HTMLElement>("[data-graph]")?.focus({ preventScroll: true });
  };
  return (
    <>
      <button type="button" aria-haspopup="dialog" title="Geometry tools" className={`inline-flex h-7 items-center gap-1.5 rounded px-2 hover:bg-panel-strong hover:text-ink ${tool ? "bg-panel-strong text-ink" : "text-muted"}`} {...menu.trigger}>
        <Shapes size={15} aria-hidden /><span className="@max-4xl/graph:sr-only">Geometry</span>
      </button>
      {menu.anchor && (
        <Popover anchor={menu.anchor} onClose={menu.close} className="max-h-[80vh] w-80 max-w-[95vw] overflow-y-auto p-3">
          <div className="space-y-3">
            {GROUPS.map((group) => (
              <section key={group}>
                <h3 className="pb-1.5 text-xs text-muted">{group}</h3>
                <div className="flex flex-wrap gap-1.5">
                  {TOOLS.filter((t) => t.group === group).map(({ id, label }) => <button key={id} type="button" aria-pressed={id === tool} className="chip" onClick={() => take(id)}>{label}</button>)}
                </div>
              </section>
            ))}
          </div>
        </Popover>
      )}
    </>
  );
}
