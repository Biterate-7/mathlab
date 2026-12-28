import type { Calculate } from "@/lib/visualisation/worked";
import type { Contents } from "@/lib/versions/model";
import { compose, type ComposeOptions } from "./compose";
import { Fonts } from "./fonts";
import type { LaidOutDocument } from "./ops";
import { writePdf } from "./pdf";
import { createSnapshots } from "./snapshots";

/** Everything needed to make PDFs. Loaded only when someone asks for one. */
const fonts = new Fonts(async (file) => {
  const response = await fetch(`/fonts/stix-two-text/${file}`);
  if (!response.ok) throw new Error(`The font ${file} could not be loaded (${response.status}).`);
  return new Uint8Array(await response.arrayBuffer());
});

/** The preview draws with the same files, under names of its own. */
const shown = new Set<string>();
async function showFonts(): Promise<void> {
  await Promise.all([...fonts.files].filter(([name]) => !shown.has(name)).map(async ([name, { bytes }]) => {
    shown.add(name);
    document.fonts.add(await new FontFace(name, bytes.slice().buffer).load());
  }));
}

export async function layOut(contents: Contents, options: ComposeOptions, tools: { calculate: Calculate; signal: AbortSignal; onProgress?(done: number, total: number): void }): Promise<LaidOutDocument> {
  const has3d = contents.pages.some((p) => p.blocks.some((b) => b.type === "visualisation" && ["solid", "revolution", "surface", "form"].includes(b.content.figure.kind)));
  const snapshots = has3d ? await createSnapshots() : null;
  try {
    const laidOut = await compose(contents, options, { ...tools, fonts, ...(snapshots ? { drawSpace: snapshots.draw } : {}) });
    await showFonts();
    return laidOut;
  } finally {
    snapshots?.destroy();
  }
}

export const toPdf = (document: LaidOutDocument, signal: AbortSignal, onProgress?: (done: number, total: number) => void) => writePdf(document, fonts, signal, onProgress);
