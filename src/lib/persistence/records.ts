import {
  RECORD_VERSION,
  blockBaseSchema,
  blockContentSchemas,
  isBlockType,
  notebookSchema,
  pageSchema,
  type Block,
  type Notebook,
  type Page,
} from "@/lib/notebook/model";

import { graphFromVersion3 } from "./graphs";

/** Conversion between stored records and the in-memory model. */
export type StoredRecord = Record<string, unknown>;
export type RecordKind = "notebook" | "page" | "block";

/**
 * Upgrades keyed by the version they start from: `MIGRATIONS[1]` turns a
 * version-1 record into a version-2 one. Records are upgraded as they are read
 * and written back in the new form on their next save.
 */
export type Migration = (record: StoredRecord, kind: RecordKind) => StoredRecord;
export const MIGRATIONS: Record<number, Migration> = {
  // Nothing in an older record changes meaning. The new number stops an older
  // copy of MathLab from opening, and then losing, links it doesn't know.
  1: (record) => ({ ...record, v: 2 }),
  2: (record) => ({ ...record, v: 3 }),
  3: (record, kind) => ({ ...record, v: 4, ...(kind === "block" && record.type === "graph" ? { content: graphFromVersion3(record.content) } : {}) }),
};

export class NewerVersionError extends Error {
  constructor(version: number) {
    super(`This was saved by a newer version of MathLab (format ${version}).`);
    this.name = "NewerVersionError";
  }
}

export function migrateRecord(
  record: StoredRecord,
  kind: RecordKind,
  migrations = MIGRATIONS,
  target = RECORD_VERSION,
): StoredRecord {
  let version = typeof record.v === "number" ? record.v : 1;
  if (version > target) throw new NewerVersionError(version);
  let current = record;
  while (version < target) {
    const migrate = migrations[version];
    if (!migrate) throw new Error(`No migration from format ${version}`);
    current = migrate(current, kind);
    version += 1;
  }
  return current;
}

export const isRecord = (value: unknown): value is StoredRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const toStoredNotebook = (n: Notebook): StoredRecord => ({ ...n, v: RECORD_VERSION });
export const toStoredPage = (p: Page): StoredRecord => ({ ...p, v: RECORD_VERSION });

export function toStoredBlock(block: Block): StoredRecord {
  // A block we could not read goes back exactly as it was found.
  if (block.type === "unreadable") return block.content.record;
  return { ...block, v: RECORD_VERSION };
}

/** Returns null when a row lacks even the identity needed to repair it. */
export function readNotebook(raw: unknown): Notebook | null {
  if (!isRecord(raw)) return null;
  return notebookSchema.safeParse(migrateRecord(raw, "notebook")).data ?? null;
}

export function readPage(raw: unknown): Page | null {
  if (!isRecord(raw)) return null;
  return pageSchema.safeParse(migrateRecord(raw, "page")).data ?? null;
}

export function readBlock(raw: unknown): Block | null {
  if (!isRecord(raw)) return null;
  const unreadable = (reason: string): Block | null => {
    const base = blockBaseSchema.safeParse(raw);
    if (!base.success) return null;
    return { ...base.data, type: "unreadable", content: { reason, record: raw } };
  };

  let record: StoredRecord;
  try {
    record = migrateRecord(raw, "block");
  } catch (error) {
    return unreadable(error instanceof Error ? error.message : "Unknown format.");
  }
  const base = blockBaseSchema.safeParse(record);
  if (!base.success) return null;
  if (!isBlockType(record.type)) {
    return unreadable("This version of MathLab doesn’t know this kind of block.");
  }
  const content = blockContentSchemas[record.type].safeParse(record.content);
  if (!content.success) return unreadable("The stored contents are damaged.");
  return { ...base.data, type: record.type, content: content.data } as Block;
}
