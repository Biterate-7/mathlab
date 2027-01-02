import type { MathfieldElement } from "mathlive";
import { withTimesSigns } from "@/lib/math/times-sign";
import { fromPlain } from "@/lib/notation/plain";

/** What can begin a value that an x before it would multiply. */
const BEGINS = /^[\d.([a-zA-Z\\]$/;

/** What stands before the caret, beside it: inside a bracket or a fraction, only what is in there too. */
function besideCaret(mf: MathfieldElement, end: number): string {
  const depth = mf.getElementInfo(end)?.depth ?? 0;
  const parts: string[] = [];
  for (let at = end; at > 0; at -= 1) {
    const info = mf.getElementInfo(at);
    if (!info || info.depth === undefined || info.depth < depth) break;
    // The insides of a fraction or a power, which come with it.
    if (info.depth > depth) continue;
    // Where a numerator or a bracket begins.
    if (!info.latex) break;
    parts.unshift(info.latex);
  }
  return parts.join(" ");
}

/** Whether the caret is at the end of what is in a bracket. */
function isInBracket(mf: MathfieldElement): boolean {
  const depth = mf.getElementInfo(mf.position)?.depth ?? 0;
  const next = mf.getElementInfo(mf.position + 1);
  return next?.depth !== undefined && next.depth < depth && /^\\left\b/.test(next.latex ?? "");
}

/**
 * Makes the x of "5 x 4" a times sign as it is typed.
 *
 * A field of mathematics drops the spaces, so once the line is written nothing is
 * left to tell 5 x (2+3) from 5x(2+3). They are noted here as the keys go by, and
 * the rule everything else follows decides, when what comes after the x is begun.
 */
export class TypedTimes {
  private isSpaced = false;
  private letter: { x: string; at: number; isFollowed: boolean; minus: string } | null = null;

  /** Sees every key before the field does, and may change what has been typed already. */
  key(event: KeyboardEvent, mf: MathfieldElement, isNumeric: boolean): void {
    // Shift and its like, which are only on the way to another key.
    if (/^(?:Shift|CapsLock|Control|Alt|AltGraph|Meta)$/.test(event.key)) return;
    const at = mf.position;
    const { letter } = this;
    if (mf.mode !== "math" || !mf.selectionIsCollapsed || event.ctrlKey || event.metaKey || event.altKey) return this.forget();
    const isHere = letter !== null && at === letter.at + (letter.minus ? 1 : 0);
    if (event.key === " ") {
      if (isHere && !letter.minus) letter.isFollowed = true;
      else this.letter = null;
      this.isSpaced = true;
      // A space would leave the bracket, and 3(x + 2) would become 3(x) + 2.
      if (isInBracket(mf)) event.preventDefault();
    } else if (isHere && letter.isFollowed && !letter.minus && /^[-−]$/.test(event.key)) {
      // It is a minus four or a subtraction, which the next key tells.
      letter.minus = event.key;
    } else {
      if (isHere && letter.isFollowed && BEGINS.test(event.key)) {
        const before = besideCaret(mf, letter.at - 1);
        const typed = `${before}\\ ${letter.x}\\ ${letter.minus}${event.key}`;
        const signed = withTimesSigns(typed, { isNumeric });
        if (signed[before.length + 2] === "×") {
          for (let n = letter.minus ? 2 : 1; n > 0; n -= 1) mf.executeCommand("deleteBackward");
          mf.insert(`\\times${letter.minus && "-"}`, { focus: true, feedback: false, selectionMode: "after" });
        }
      }
      // Without a space before it, it is the letter of 5x.
      this.letter = /^x$/i.test(event.key) && this.isSpaced ? { x: event.key, at: mf.position + 1, isFollowed: false, minus: "" } : null;
      this.isSpaced = false;
    }
  }

  forget(): void {
    this.isSpaced = false;
    this.letter = null;
  }
}

/** Plain text that is pasted, with its times signs, or null if it has no x that is one. */
export function pastedTimes(data: DataTransfer | null, isNumeric: boolean): string | null {
  // What was copied out of a field has its signs already.
  if (!data || data.getData("application/x-latex") || data.getData("application/json")) return null;
  const text = data.getData("text/plain");
  const signed = withTimesSigns(text, { sign: "\\times ", isNumeric });
  // "∬ f(x, y) dx dy" comes from a page or a message. LaTeX says what it means already.
  const named = /[\\\n]/.test(text.trim()) ? null : fromPlain(signed);
  return named ?? (signed === text ? null : signed);
}
