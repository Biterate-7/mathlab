"use client";

import { ArrowDown, ArrowUp, Copy, Ellipsis, PanelLeft, Pencil, Plus, Settings2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { UNTITLED_NOTEBOOK, UNTITLED_PAGE } from "@/lib/notebook/model";
import { useWorkspace, workspace } from "@/lib/store";
import { graphs, useGraphs } from "@/lib/store/graphs";
import { showToast, useUi } from "@/lib/store/ui";
import { UNTITLED_GRAPH, type GraphSummary } from "@/lib/grapher/project/model";
import { graphPath } from "@/components/grapher/paths";
import { IconButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { MenuButton, type MenuItem } from "@/components/ui/menu";
import { openingPage, pagePath } from "./home-route";
import { SettingsDialog } from "./settings-dialog";

const closeDrawer = () => useUi.setState({ drawerOpen: false });

export function Sidebar() {
  const collapsed = useWorkspace((s) => s.settings.sidebarCollapsed);
  const drawerOpen = useUi((s) => s.drawerOpen);
  const order = useWorkspace((s) => s.notebookOrder);
  const router = useRouter();
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && closeDrawer();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  const createNotebook = () => {
    const { notebookId, pageId } = workspace.createNotebook();
    closeDrawer();
    router.push(pagePath(notebookId, pageId));
  };

  return (
    <>
      {drawerOpen && <div className="fixed inset-0 z-20 bg-ink/25 md:hidden" onClick={closeDrawer} />}
      <aside
        aria-label="Notebooks"
        className={`w-60 shrink-0 flex-col border-r border-line bg-panel ${
          drawerOpen ? "fixed inset-y-0 left-0 z-30 flex shadow-pop md:static md:shadow-none" : "hidden"
        } ${collapsed ? "md:hidden" : "md:flex"}`}
      >
        <div className="flex h-12 items-center justify-between pr-2 pl-4">
          <Link href="/" className="rounded font-serif text-[19px] font-semibold tracking-tight">
            MathLab
          </Link>
          <IconButton
            label="Hide sidebar"
            onClick={() => {
              if (drawerOpen) closeDrawer();
              else workspace.updateSettings({ sidebarCollapsed: true });
            }}
          >
            <PanelLeft size={16} />
          </IconButton>
        </div>

        <nav aria-label="Notebooks, pages and graphs" className="min-h-0 flex-1 overflow-y-auto px-2 pt-2 pb-4">
          <div className="flex items-center justify-between pr-0.5 pb-1 pl-2">
            <h2 className="font-medium text-muted">Notebooks</h2>
            <IconButton label="New notebook" className="size-6" onClick={createNotebook}>
              <Plus size={15} />
            </IconButton>
          </div>
          {order.length === 0 ? (
            <p className="px-2 py-1 text-muted">No notebooks yet.</p>
          ) : (
            <ul className="space-y-px">
              {order.map((id) => (
                <NotebookItem key={id} id={id} />
              ))}
            </ul>
          )}
          <GraphSection />
        </nav>

        <div className="border-t border-line p-2">
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-muted hover:bg-panel-strong hover:text-ink"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings2 size={15} aria-hidden />
            Settings
          </button>
        </div>
      </aside>
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </>
  );
}

function GraphSection() {
  const router = useRouter();
  const list = useGraphs((s) => s.list);
  const status = useGraphs((s) => s.status);
  const damaged = useGraphs((s) => s.damaged);
  const createGraph = () => {
    const id = graphs.create();
    closeDrawer();
    router.push(graphPath(id));
  };
  return (
    <section aria-label="Graphs" className="mt-5">
      <div className="flex items-center justify-between pr-0.5 pb-1 pl-2">
        <h2 className="font-medium text-muted">Graphs</h2>
        <IconButton label="New graph" className="size-6" onClick={createGraph}>
          <Plus size={15} />
        </IconButton>
      </div>
      {status === "error" && <p className="px-2 py-1 text-danger">Your graphs couldn’t be opened.</p>}
      {status === "ready" && list.length === 0 && <p className="px-2 py-1 text-muted">No graphs yet.</p>}
      <ul className="space-y-px">
        {list.map((graph) => (
          <GraphItem key={graph.id} graph={graph} />
        ))}
      </ul>
      {damaged > 0 && <p className="px-2 py-1 text-xs text-muted">{damaged === 1 ? "One stored graph is" : `${damaged} stored graphs are`} damaged and can’t be opened.</p>}
    </section>
  );
}

function GraphItem({ graph: { id, title: stored } }: { graph: GraphSummary }) {
  const params = useParams<{ graphId?: string }>();
  const router = useRouter();
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const title = stored || UNTITLED_GRAPH;
  const active = params.graphId === id;
  const failed = (error: unknown) => {
    console.error("Could not change a graph", error);
    showToast("That graph couldn’t be changed. Try again.");
  };
  return (
    <li>
      <Row
        href={graphPath(id)}
        title={title}
        current={active}
        renaming={renaming}
        value={stored}
        renameLabel="Name of the graph"
        onRename={(value) => void graphs.rename(id, value).catch(failed)}
        setRenaming={setRenaming}
        menuLabel={`Actions for ${title}`}
        menu={[
          { label: "Rename", icon: <Pencil size={14} />, run: () => setRenaming(true) },
          { label: "Duplicate", icon: <Copy size={14} />, run: () => void graphs.duplicate(id).then((copy) => copy && router.push(graphPath(copy)), failed) },
          { label: "Delete", icon: <Trash2 size={14} />, danger: true, run: () => setConfirming(true) },
        ]}
      />
      {confirming && (
        <ConfirmDialog
          title={`Delete “${title}”?`}
          message="This deletes the graph and everything in it. It can’t be undone."
          confirmLabel="Delete graph"
          onConfirm={() => {
            if (active) router.replace("/");
            void graphs.remove(id).catch(failed);
          }}
          onClose={() => setConfirming(false)}
        />
      )}
    </li>
  );
}

function NotebookItem({ id }: { id: string }) {
  const params = useParams<{ notebookId?: string; pageId?: string }>();
  const router = useRouter();
  const notebook = useWorkspace(
    useShallow((s) => {
      const n = s.notebooks[id];
      return n && { title: n.title, pageIds: n.pageIds };
    }),
  );
  const href = useWorkspace((s) => openingPage(s, id));
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  if (!notebook) return null;

  const active = params.notebookId === id;
  const title = notebook.title || UNTITLED_NOTEBOOK;
  const pageCount = notebook.pageIds.length;

  const addPage = () => {
    const pageId = workspace.createPage(id);
    if (!pageId) return;
    closeDrawer();
    router.push(pagePath(id, pageId));
  };

  return (
    <li>
      <Row
        href={href ?? `/n/${id}`}
        title={title}
        current={active && !params.pageId}
        strong={active}
        renaming={renaming}
        value={notebook.title}
        renameLabel="Notebook title"
        onRename={(value) => workspace.updateNotebook(id, { title: value })}
        setRenaming={setRenaming}
        menuLabel={`Actions for ${title}`}
        menu={[
          { label: "New page", icon: <Plus size={14} />, run: addPage },
          { label: "Rename", icon: <Pencil size={14} />, run: () => setRenaming(true) },
          { label: "Delete", icon: <Trash2 size={14} />, danger: true, run: () => setConfirming(true) },
        ]}
      />
      {active && (
        <ul className="mt-px mb-1.5 ml-3 space-y-px border-l border-line-strong pl-1.5" aria-label={`Pages in ${title}`}>
          {notebook.pageIds.map((pageId, index) => (
            <PageItem key={pageId} id={pageId} notebookId={id} index={index} count={pageCount} />
          ))}
          <li>
            <button
              type="button"
              onClick={addPage}
              className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-muted hover:bg-panel-strong hover:text-ink"
            >
              <Plus size={13} aria-hidden />
              New page
            </button>
          </li>
        </ul>
      )}
      {confirming && (
        <ConfirmDialog
          title={`Delete “${title}”?`}
          message={`This deletes the notebook and ${pageCount === 1 ? "its page" : `all ${pageCount} of its pages`}, together with its version history. It can’t be undone.`}
          confirmLabel="Delete notebook"
          onConfirm={() => {
            workspace.deleteNotebook(id);
            if (active) router.replace("/");
          }}
          onClose={() => setConfirming(false)}
        />
      )}
    </li>
  );
}

function PageItem({ id, notebookId, index, count }: { id: string; notebookId: string; index: number; count: number }) {
  const params = useParams<{ pageId?: string }>();
  const router = useRouter();
  const storedTitle = useWorkspace((s) => s.pages[id]?.title);
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  if (storedTitle === undefined) return null;
  const title = storedTitle || UNTITLED_PAGE;
  const active = params.pageId === id;

  return (
    <li>
      <Row
        href={pagePath(notebookId, id)}
        title={title}
        current={active}
        renaming={renaming}
        value={storedTitle}
        renameLabel="Page title"
        onRename={(value) => workspace.updatePage(id, { title: value })}
        setRenaming={setRenaming}
        menuLabel={`Actions for ${title}`}
        menu={[
          { label: "Rename", icon: <Pencil size={14} />, run: () => setRenaming(true) },
          {
            label: "Move up",
            icon: <ArrowUp size={14} />,
            disabled: index === 0,
            run: () => workspace.movePage(id, index - 1),
          },
          {
            label: "Move down",
            icon: <ArrowDown size={14} />,
            disabled: index === count - 1,
            run: () => workspace.movePage(id, index + 1),
          },
          { label: "Delete", icon: <Trash2 size={14} />, danger: true, run: () => setConfirming(true) },
        ]}
      />
      {confirming && (
        <ConfirmDialog
          title={`Delete “${title}”?`}
          message="This deletes the page and everything on it. It can’t be undone."
          confirmLabel="Delete page"
          onConfirm={() => {
            const next = workspace.deletePage(id);
            if (active && next) router.replace(pagePath(notebookId, next));
          }}
          onClose={() => setConfirming(false)}
        />
      )}
    </li>
  );
}

function Row(props: {
  href: string;
  title: string;
  current: boolean;
  strong?: boolean;
  renaming: boolean;
  value: string;
  renameLabel: string;
  onRename(value: string): void;
  setRenaming(value: boolean): void;
  menuLabel: string;
  menu: MenuItem[];
}) {
  if (props.renaming) {
    const finish = (value: string) => {
      if (value.trim() !== props.value) props.onRename(value.trim());
      props.setRenaming(false);
    };
    return (
      <input
        autoFocus
        aria-label={props.renameLabel}
        defaultValue={props.value}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={(e) => finish(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") finish(e.currentTarget.value);
          if (e.key === "Escape") props.setRenaming(false);
        }}
        className="w-full rounded border border-accent bg-canvas px-2 py-1 focus-visible:outline-none"
      />
    );
  }
  return (
    <div
      className={`group flex items-center rounded pr-1 ${props.current ? "bg-panel-strong" : "hover:bg-panel-strong"}`}
    >
      <Link
        href={props.href}
        onClick={closeDrawer}
        onDoubleClick={() => props.setRenaming(true)}
        aria-current={props.current ? "page" : undefined}
        className={`min-w-0 flex-1 truncate rounded px-2 py-1 ${props.strong || props.current ? "font-medium" : ""}`}
        title={props.title}
      >
        {props.title}
      </Link>
      <MenuButton
        label={props.menuLabel}
        items={props.menu}
        className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100 [@media(hover:none)]:opacity-100"
      >
        <Ellipsis size={15} />
      </MenuButton>
    </div>
  );
}
