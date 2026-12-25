import fontkit from "@pdf-lib/fontkit";

/** The text fonts of a document, measured the same way they are drawn. */
export type Face = "regular" | "italic" | "bold" | "bold-italic";
const FILES: Record<Face, string> = { regular: "400-normal", italic: "400-italic", bold: "700-normal", "bold-italic": "700-italic" };
/** Each file covers some scripts. The first is always loaded and the rest only if they are needed. */
const SUBSETS = [
  { name: "latin", has: () => true },
  { name: "latin-ext", has: (c: number) => (c >= 0x100 && c <= 0x2ff) || (c >= 0x1e00 && c <= 0x1eff) || (c >= 0x20a0 && c <= 0x20cf) || (c >= 0x2c60 && c <= 0x2c7f) },
  { name: "greek", has: (c: number) => c >= 0x370 && c <= 0x3ff },
  { name: "cyrillic", has: (c: number) => c >= 0x400 && c <= 0x4ff },
  { name: "vietnamese", has: (c: number) => (c >= 0x1ea0 && c <= 0x1ef9) || c === 0x20ab || (c >= 0x300 && c <= 0x323) },
];

interface Kit {
  unitsPerEm: number;
  hasGlyphForCodePoint(code: number): boolean;
  layout(text: string): { glyphs: { advanceWidth: number }[] };
}
export interface FontFile {
  bytes: Uint8Array;
  kit: Kit;
}
export type ReadFont = (file: string) => Promise<Uint8Array>;
/** A stretch of text that one font can draw, or characters that none can. */
export type Stretch = { text: string; font: string; width: number } | { text: string; font: null };

export class Fonts {
  readonly files = new Map<string, FontFile>();
  private readonly widths = new Map<string, number>();

  constructor(private readonly read: ReadFont) {}

  /** Loads what is needed to write `text`. */
  async load(text: string): Promise<void> {
    const codes = new Set([...text].map((c) => c.codePointAt(0)!));
    const wanted = SUBSETS.filter(({ name, has }) => name === "latin" || [...codes].some((c) => has(c)));
    await Promise.all(wanted.flatMap(({ name }) => Object.values(FILES).map(async (file) => {
      const key = `stix-two-text-${name}-${file}`;
      if (this.files.has(key)) return;
      const bytes = await this.read(`${key}.woff`);
      this.files.set(key, { bytes, kit: fontkit.create(bytes) as unknown as Kit });
    })));
  }

  private fontFor(code: number, face: Face): string | null {
    for (const { name } of SUBSETS) {
      const key = `stix-two-text-${name}-${FILES[face]}`;
      if (this.files.get(key)?.kit.hasGlyphForCodePoint(code)) return key;
    }
    return null;
  }

  private widthOf(text: string, font: string): number {
    const key = `${font}|${text}`;
    let width = this.widths.get(key);
    if (width === undefined) {
      const { kit } = this.files.get(font)!;
      // Without kerning, which the PDF doesn't apply either.
      width = kit.layout(text).glyphs.reduce((sum, g) => sum + g.advanceWidth, 0) / kit.unitsPerEm;
      this.widths.set(key, width);
    }
    return width;
  }

  /** Splits text by the font each part needs. Widths are for the size given. */
  stretches(text: string, face: Face, size: number): Stretch[] {
    const parts: { text: string; font: string | null }[] = [];
    for (const char of text.normalize("NFC")) {
      const font = this.fontFor(char.codePointAt(0)!, face);
      const last = parts.at(-1);
      if (last && last.font === font) last.text += char;
      else parts.push({ text: char, font });
    }
    return parts.map(({ text: t, font }) => (font ? { text: t, font, width: this.widthOf(t, font) * size } : { text: t, font: null }));
  }
}
