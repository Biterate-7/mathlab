"use client";

import { ClipboardCopy, FileDown, FileJson, FolderOpen, Image as ImageIcon, Link2, NotebookPen, Printer, Share, Table2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type RefObject } from "react";
import type { Theme } from "@/lib/grapher/project/colors";
import { diagramFrom } from "@/lib/grapher/project/diagrams";
import type { TableItem } from "@/lib/grapher/project/model";
import { heightFor, notebookGraphOf } from "@/lib/grapher/project/notebook";
import { fileOf, fromFile, listText, LONGEST_LINK, packed } from "@/lib/grapher/project/share";
import { tableCsv } from "@/lib/grapher/project/tables";
import type { Session } from "@/lib/grapher/runtime/session";
import { UNTITLED_NOTEBOOK, UNTITLED_PAGE } from "@/lib/notebook/model";
import { useWorkspace, workspace } from "@/lib/store";
import { graphs } from "@/lib/store/graphs";
import { showToast } from "@/lib/store/ui";
import { loadMathLive } from "@/components/math/mathlive";
import { pagePath } from "@/components/shell/home-route";
import { Button, IconButton } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { MenuList, useDisclosure, type MenuItem } from "@/components/ui/menu";
import { Popover } from "@/components/ui/popover";
import { useGraph, useSession } from "./context";
import { Choice, Segments } from "./controls";
import { download } from "./download";
import { fileName, pngOf, print, svgOf, type PainterRef } from "./export";
import { graphPath } from "./paths";

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function ShareMenu({ painter }: { painter: RefObject<PainterRef> }) {
  const session = useSession();
  const { store } = session;
  const router = useRouter();
  const menu = useDisclosure();
  const file = useRef<HTMLInputElement>(null);
  const [dialog, setDialog] = useState<"image" | "notebook" | null>(null);
  const hasTables = useGraph((s) => s.graph.items.some((item) => item.type === "table"));

  const copyLink = async () => {
    const { text, dropped } = await packed(store.graph);
    if (text.length > LONGEST_LINK) return showToast("This graph is too large for a link. Save it as a file instead.");
    const link = `${location.origin}/g/shared#${text}`;
    try {
      await navigator.clipboard.writeText(link);
      showToast(dropped > 0 ? `Link copied, without ${count(dropped, "image")}.` : "Link copied. It holds a copy of the graph as it is now.");
    } catch {
      window.prompt("Copy this link", link);
    }
  };
  const copyLines = async () => {
    try {
      await navigator.clipboard.writeText(listText(session));
      showToast("Expressions copied as LaTeX.");
    } catch {
      download(fileName(store.graph, "txt"), new Blob([listText(session)], { type: "text/plain" }));
    }
  };
  const saveTables = () => {
    const tables = store.items.filter((item): item is TableItem => item.type === "table");
    tables.forEach((table, i) => download(fileName({ title: `${store.graph.title || "Graph"} table${tables.length > 1 ? ` ${i + 1}` : ""}` }, "csv"), new Blob(["\ufeff", tableCsv(session, table)], { type: "text/csv" })));
  };
  const open = async (chosen: File | undefined) => {
    if (!chosen) return;
    const read = chosen.size < 40_000_000 ? fromFile(await chosen.text()) : null;
    if (!read) return showToast("That isn’t a graph saved from MathLab.");
    const id = graphs.create(read.graph);
    if (read.skipped > 0) showToast(`${count(read.skipped, "line")} couldn’t be read and ${read.skipped === 1 ? "was" : "were"} left out.`);
    router.push(graphPath(id));
  };
  const printIt = async () => {
    const mathlive = await loadMathLive();
    // MathLive escapes what it is given, so nothing in a line can become part of the page.
    const lines = store.items.flatMap((item) => (item.type === "expression" && item.latex.trim() && !item.isHidden ? [`<p>${mathlive.convertLatexToMarkup(session.latexOf(item.id), { defaultMode: "inline-math" })}</p>`] : [])).join("");
    await print(session, painter.current, lines);
  };
  const tell = (action: () => Promise<void>) => () => void action().catch((error: unknown) => showToast(error instanceof Error ? error.message : "That didn’t work."));
  const items: MenuItem[] = [
    { label: "Copy link", icon: <Link2 size={14} />, run: tell(copyLink) },
    { label: "Save as an image…", icon: <ImageIcon size={14} />, run: () => setDialog("image") },
    { label: "Add to a notebook…", icon: <NotebookPen size={14} />, run: () => setDialog("notebook") },
    { label: "Copy the expressions", icon: <ClipboardCopy size={14} />, run: tell(copyLines) },
    ...(hasTables ? [{ label: "Save the tables as CSV", icon: <Table2 size={14} />, run: saveTables }] : []),
    { label: "Print", icon: <Printer size={14} />, run: tell(printIt) },
    { label: "Save as a file", icon: <FileJson size={14} />, run: () => download(fileName(store.graph, "mathlab.json"), new Blob([fileOf(store.graph)], { type: "application/json" })) },
    { label: "Open a file…", icon: <FolderOpen size={14} />, run: () => file.current?.click() },
  ];
  return (
    <>
      <IconButton label="Share and export" aria-haspopup="menu" {...menu.trigger}><Share size={15} /></IconButton>
      <input ref={file} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-label="Choose a graph file" onChange={(event) => {
        void open(event.target.files?.[0]);
        event.target.value = "";
      }} />
      {menu.anchor && <Popover anchor={menu.anchor} align="end" onClose={menu.close}><MenuList items={items} label="Share and export" onClose={menu.close} /></Popover>}
      {dialog === "image" && <ImageDialog session={session} painter={painter} onClose={() => setDialog(null)} />}
      {dialog === "notebook" && <NotebookDialog session={session} onClose={() => setDialog(null)} />}
    </>
  );
}

function ImageDialog({ session, painter, onClose }: { session: Session; painter: RefObject<PainterRef>; onClose(): void }) {
  const { settings } = session.store.graph;
  const is3d = settings.dimension === 3;
  const [kind, setKind] = useState<"png" | "svg">("png");
  const [theme, setTheme] = useState<Theme>(settings.theme);
  const [scale, setScale] = useState("2");
  const save = async () => {
    try {
      const { graph } = session.store;
      if (kind === "svg") download(fileName(graph, "svg"), new Blob([svgOf(session, theme)], { type: "image/svg+xml" }));
      else download(fileName(graph, "png"), await pngOf(session, theme, Number(scale), painter.current));
      onClose();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "The picture couldn’t be made.");
    }
  };
  const { width, height } = session.size;
  return (
    <Dialog title="Save as an image" onClose={onClose}>
      <div className="mt-4 space-y-4">
        {is3d ? <p className="text-muted">Saves the 3D view as it is now, as a PNG.</p> : (
          <>
            <Segments<"png" | "svg"> label="Kind of image" value={kind} options={[{ value: "png", label: "PNG" }, { value: "svg", label: "SVG, sharp at any size" }]} onChange={setKind} />
            <Segments<Theme> label="Colours" value={theme} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "contrast", label: "High contrast" }]} onChange={setTheme} />
            {kind === "png" && (
              <label className="flex items-center justify-between gap-4">
                Size
                <Choice label="Size" value={scale} options={[1, 2, 3, 4].map((k) => ({ value: String(k), label: `${Math.round(width * k)} × ${Math.round(height * k)}` }))} onChange={setScale} />
              </label>
            )}
          </>
        )}
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={() => void save()}><FileDown size={15} aria-hidden />Save</Button>
      </div>
    </Dialog>
  );
}

/** Puts the graph on a page, as a graph or, for points and shapes, as a drawing. */
function NotebookDialog({ session, onClose }: { session: Session; onClose(): void }) {
  const router = useRouter();
  const order = useWorkspace((s) => s.notebookOrder);
  const notebooks = useWorkspace((s) => s.notebooks);
  const pages = useWorkspace((s) => s.pages);
  const options = order.flatMap((id) => {
    const notebook = notebooks[id];
    return notebook ? notebook.pageIds.map((pageId) => ({ value: pageId, label: `${notebook.title || UNTITLED_NOTEBOOK}, ${pages[pageId]?.title || UNTITLED_PAGE}` })) : [];
  });
  const [page, setPage] = useState(options[0]?.value ?? "new");
  const [graph] = useState(() => notebookGraphOf(session));
  const [drawing] = useState(() => diagramFrom(session));
  const [kind, setKind] = useState<"graph" | "diagram">(graph.content.expressions.length === 0 && drawing.diagram.objects.length > 0 ? "diagram" : "graph");
  const chosen = kind === "graph" ? { left: graph.left, isEmpty: graph.content.expressions.length === 0 } : { left: drawing.left, isEmpty: drawing.diagram.objects.length === 0 };
  const add = () => {
    let [notebookId, pageId] = [pages[page]?.notebookId, page];
    if (!notebookId) ({ notebookId, pageId } = workspace.createNotebook());
    const content = { ...graph.content, settings: { ...graph.content.settings, height: heightFor(session, 480) } };
    const id = kind === "graph" ? workspace.insertBlock(pageId, { type: "graph", content }) : workspace.insertBlock(pageId, { type: "diagram", content: drawing.diagram });
    onClose();
    const target = pagePath(notebookId, pageId);
    if (id) showToast("Added to the notebook.", { label: "Open it", run: () => router.push(target) });
    else showToast("That page couldn’t be changed.");
  };
  return (
    <Dialog title="Add to a notebook" onClose={onClose}>
      <div className="mt-4 space-y-4">
        <Segments<"graph" | "diagram"> label="Add as" value={kind} options={[{ value: "graph", label: "As a graph" }, { value: "diagram", label: "As a drawing" }]} onChange={setKind} />
        <label className="flex items-center justify-between gap-4">
          Page
          <Choice label="Page" value={page} options={[...options, { value: "new", label: "A new notebook" }]} onChange={setPage} className="max-w-64" />
        </label>
        <p className="text-muted">
          {chosen.isEmpty
            ? kind === "graph" ? "There are no curves here that a notebook’s graph can draw." : "There are no points or shapes here to draw."
            : kind === "graph" ? "Letters go in with the values they have now." : "Points and shapes can be moved and measured there."}
          {!chosen.isEmpty && chosen.left > 0 && ` ${count(chosen.left, "thing")} on this graph can’t be shown there and will be left out.`}
        </p>
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={chosen.isEmpty} onClick={add}>Add</Button>
      </div>
    </Dialog>
  );
}
