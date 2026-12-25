import type { Block, Notebook, Page } from "@/lib/notebook/model";

/**
 * Repairs references between stored objects. The rule throughout: a dangling
 * reference is dropped, but an object nobody refers to is reattached rather
 * than hidden, so no work silently disappears.
 */

/** Keeps the listed order, drops missing and repeated ids, appends strays. */
export function reconcileOrder(listed: string[], existing: { id: string; createdAt: number }[]): string[] {
  const remaining = new Map(existing.map((item) => [item.id, item]));
  const order: string[] = [];
  for (const id of listed) if (remaining.delete(id)) order.push(id);
  const strays = [...remaining.values()].sort((a, b) => a.createdAt - b.createdAt);
  return [...order, ...strays.map((item) => item.id)];
}

const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

export const RECOVERED_NOTEBOOK_ID = "nb_recovered";

export interface ReconciledWorkspace {
  notebooks: Notebook[];
  pages: Page[];
  /** Ids whose stored form is out of date after the repair. */
  repaired: { notebooks: string[]; pages: string[] };
}

export function reconcileWorkspace(notebooks: Notebook[], pages: Page[]): ReconciledWorkspace {
  const byId = new Map(notebooks.map((n) => [n.id, n]));
  const repaired = { notebooks: new Set<string>(), pages: new Set<string>() };

  const homed = pages.map((page) => {
    if (byId.has(page.notebookId)) return page;
    if (!byId.has(RECOVERED_NOTEBOOK_ID)) {
      const now = Date.now();
      byId.set(RECOVERED_NOTEBOOK_ID, {
        id: RECOVERED_NOTEBOOK_ID,
        title: "Recovered pages",
        description: "Pages whose notebook was missing.",
        pageIds: [],
        metadata: {},
        createdAt: now,
        updatedAt: now,
      });
      repaired.notebooks.add(RECOVERED_NOTEBOOK_ID);
    }
    repaired.pages.add(page.id);
    return { ...page, notebookId: RECOVERED_NOTEBOOK_ID };
  });

  const fixed = [...byId.values()].map((notebook) => {
    const pageIds = reconcileOrder(
      notebook.pageIds,
      homed.filter((p) => p.notebookId === notebook.id),
    );
    if (sameOrder(pageIds, notebook.pageIds)) return notebook;
    repaired.notebooks.add(notebook.id);
    return { ...notebook, pageIds };
  });

  return {
    notebooks: fixed.sort((a, b) => a.createdAt - b.createdAt),
    pages: homed,
    repaired: { notebooks: [...repaired.notebooks], pages: [...repaired.pages] },
  };
}

export function reconcilePage(page: Page, blocks: Block[]): { page: Page; repaired: boolean } {
  const blockIds = reconcileOrder(page.blockIds, blocks);
  if (sameOrder(blockIds, page.blockIds)) return { page, repaired: false };
  return { page: { ...page, blockIds }, repaired: true };
}
