import type { NotebookRepository } from "@/lib/persistence/repository";
import type { Workspace } from "@/lib/store/workspace";
import { VersionError, readContents, type Commit, type Contents } from "./model";

export interface HistoryOptions {
  repository: Pick<NotebookRepository, "listCommits" | "loadSnapshot" | "currentRecords" | "commit" | "restore">;
  workspace: Workspace;
  /** Tells other tabs that the notebook is different. */
  announce?(): void;
}

/** The history of notebooks. Everything outstanding is saved before a commit is made or a version restored. */
export class History {
  constructor(private readonly options: HistoryOptions) {}

  list = (notebookId: string) => this.options.repository.listCommits(notebookId);

  async contentsOf(commitId: string): Promise<Contents> {
    return readContents(await this.options.repository.loadSnapshot(commitId));
  }
  /** The notebook as it is now, read from the same place commits are. */
  async current(notebookId: string): Promise<Contents> {
    await this.save();
    return readContents(await this.options.repository.currentRecords(notebookId));
  }

  async commit(notebookId: string, name: string, description = ""): Promise<Commit> {
    if (!name.trim()) throw new VersionError("Give the commit a name.");
    await this.save();
    return this.options.repository.commit(notebookId, name.trim(), description.trim());
  }

  /** Puts a notebook back as it was. What it held until then is committed first, so nothing is lost. */
  async restore(commitId: string): Promise<{ commit: Commit; safety: Commit | null }> {
    await this.save();
    const result = await this.options.repository.restore(commitId);
    this.options.announce?.();
    await this.options.workspace.refresh();
    return result;
  }

  private async save(): Promise<void> {
    const { autosaver } = this.options.workspace;
    // An edit made while a save was running needs another.
    for (let i = 0; i < 3 && autosaver.hasUnsaved; i += 1) await autosaver.flush();
    if (autosaver.hasUnsaved) throw new VersionError("Your latest changes haven’t been saved yet, so this was stopped. Try again once they are.");
  }
}
