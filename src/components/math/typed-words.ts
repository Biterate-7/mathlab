import type { MathfieldElement } from "mathlive";
import { isMatrixWord, sizedMatrix } from "@/lib/notation/matrices";
import { notation, notationForCommand, takesLimits } from "@/lib/notation/registry";
import { commandsFrom, suggestionsFor, type Suggested } from "@/lib/notation/search";
import { completed, type Ending, type Place, type Vocabulary } from "@/lib/notation/typing";
import type { Notation } from "@/lib/notation/types";

interface Word {
  text: string;
  /** Where it begins and ends, as positions of the caret. */
  start: number;
  end: number;
}
const LETTER = /^[a-zA-Z]$/;
const SLOT = /^\\placeholder(?:\{\}|\[[^\]]*\]\{\})?$/;
const PLACE = { focus: true, feedback: false, insertionMode: "replaceSelection", selectionMode: "placeholder" } as const;

/** Which ending a typed character is, or null if it goes on with the word. */
function endingOf(key: string): Ending | null {
  if (key === " ") return "space";
  if (key === "(") return "open";
  if (key === "_" || key === "^") return "script";
  return key.length === 1 && !LETTER.test(key) && key !== "\\" ? "sign" : null;
}

const infoAt = (mf: MathfieldElement, at: number) => mf.getElementInfo(at);
const depthAt = (mf: MathfieldElement, at: number) => infoAt(mf, at)?.depth ?? 0;
const latexAt = (mf: MathfieldElement, at: number) => infoAt(mf, at)?.latex ?? "";

/** What the caret is inside, from the nearest outwards, with where each comes after its contents. */
function around(mf: MathfieldElement): { at: number; depth: number; latex: string }[] {
  const found: { at: number; depth: number; latex: string }[] = [];
  let depth = depthAt(mf, mf.position);
  for (let at = mf.position + 1; at <= mf.lastOffset && depth > 0; at += 1) {
    const here = depthAt(mf, at);
    if (here >= depth) continue;
    depth = here;
    found.push({ at, depth, latex: latexAt(mf, at) });
  }
  return found;
}
/** The group the caret is in, such as a lower limit or a power. Groups of the same thing stand side by side, each after a place of its own. */
function group(mf: MathfieldElement): { start: number; end: number } {
  const depth = depthAt(mf, mf.position);
  let [start, end] = [mf.position, mf.position];
  while (start > 0 && latexAt(mf, start) !== "") start -= 1;
  while (end < mf.lastOffset && depthAt(mf, end + 1) >= depth && (depthAt(mf, end + 1) > depth || latexAt(mf, end + 1) !== "")) end += 1;
  return { start, end };
}
const isSlot = (mf: MathfieldElement) => SLOT.test(mf.getValue(mf.selection, "latex"));

/**
 * Turns the names of symbols into the symbols as they are completed, and keeps the
 * suggestions for the name being typed.
 *
 * The rules are in `lib/notation/typing`. This finds the word at the caret, knows
 * where spaces were typed, since a field of mathematics drops them, and puts what a
 * word becomes in its place, as one step that undo takes back.
 */
export class TypedWords {
  /** Where the caret was when a space was last typed. */
  private spacedAt: number | null = null;
  /** The last word that was changed, and where what it became ends. */
  private changed: (Word & { after: number }) | null = null;
  /** It was changed by the key being dealt with. */
  private isFresh = false;
  /** A word that someone wants left as it is. */
  private kept: { start: number; text: string } | null = null;
  /** A space was typed after the x of a limit, where either “-> 0” or the expression itself can follow. */
  private isLimitOpen = false;
  private lastKey = "";
  /** The depths of slots whose opening bracket was typed but not written, as in sqrt(x). */
  private brackets: number[] = [];

  constructor(private readonly mf: MathfieldElement, private readonly extra: () => readonly Notation[]) {}

  private vocabulary(): Vocabulary {
    return new Map(this.extra().flatMap((n) => n.words.map((word) => [word, n] as const)));
  }

  /** The letters just before the caret. */
  word(): Word | null {
    const { mf } = this;
    if (mf.mode !== "math" || !mf.selectionIsCollapsed) return null;
    const end = mf.position;
    const depth = depthAt(mf, end);
    let start = end;
    let text = "";
    while (start > 0 && start !== this.spacedAt) {
      const info = infoAt(mf, start);
      if (!info || info.depth !== depth || !LETTER.test(info.latex ?? "")) break;
      text = info.latex + text;
      start -= 1;
    }
    return text ? { text, start, end } : null;
  }

  /** A matrix whose size was typed after its name, as in matrix3x4. */
  private sized(): { word: Word; last: Notation; latex: string } | null {
    const { mf } = this;
    if (mf.mode !== "math" || !mf.selectionIsCollapsed) return null;
    const end = mf.position;
    const depth = depthAt(mf, end);
    let start = end;
    let text = "";
    while (start > 0 && depthAt(mf, start) === depth && /^(?:[a-zA-Z\d]|\\times)$/.test(latexAt(mf, start))) text = latexAt(mf, start--) + text;
    const found = /\d$/.test(text) ? sizedMatrix(text) : null;
    return found && { word: { text, start, end }, latex: found.latex, last: { ...notation("matrix-2")!, name: found.name, means: "", insert: found.latex, typed: found.latex, shows: found.latex, limits: null } };
  }

  private place(word: Word, ending: Ending): Place {
    const { mf } = this;
    const depth = depthAt(mf, word.end);
    const info = infoAt(mf, word.start);
    const before = info?.depth === depth ? (info.latex ?? "") : "";
    const isSpaced = this.spacedAt === word.start && word.start > 0;
    let letters = 0;
    while (isSpaced && LETTER.test(infoAt(mf, word.start - letters)?.latex ?? "")) letters += 1;
    const value = /^(?:[a-zA-Z]|[)\]!'′]|\\(?:frac|left|sqrt|begin|infty|pi|mathbb|mathbf|mathcal|varnothing|emptyset|operatorname).*|.*[_^].*|\\[a-zA-Z]+(?:\{.*\})?)$/s;
    const sign = /^(?:[-+=<>*/|,:;([]|\\(?:times|cdot|div|pm|mp|in|le|ge|leq|geq|ne|neq|to|cup|cap|land|lor|neg|lnot|Rightarrow|Leftrightarrow|implies|iff|forall|exists|approx|equiv|subset|subseteq|sum|int|prod|sin|cos|tan|ln|log)(?![a-zA-Z]))/;
    return {
      // Several small letters are a word, and the in after it is one as well.
      before: before === "" ? "nothing" : /^[\d.]$/.test(before) ? "number" : sign.test(before) || letters > 1 ? "sign" : value.test(before) ? "value" : "sign",
      isSpaced,
      ending,
    };
  }

  /** What the word at the caret becomes if it is complete. */
  private meaning(ending: Ending) {
    const sized = ending === "end" ? null : this.sized();
    if (sized) return sized;
    const word = this.withNot(this.word());
    if (!word || (this.kept && this.kept.start === word.start && this.kept.text === word.text)) return null;
    const becomes = completed(word.text, this.place(word, ending), this.vocabulary());
    return becomes && becomes.latex !== word.text ? { word, ...becomes } : null;
  }

  /** “x not in A” is two words for one sign. */
  private withNot(word: Word | null): Word | null {
    const before = word?.text === "in" && this.spacedAt === word.start ? [2, 1, 0].map((back) => latexAt(this.mf, word.start - back)).join("") : "";
    return word && before === "not" ? { text: "notin", start: word.start - 3, end: word.end } : word;
  }

  private replace(word: Word, latex: string, focus = true): void {
    const { mf } = this;
    // Moving ends the step that typing the letters was, so that undoing gives them back.
    mf.executeCommand("moveToPreviousChar");
    mf.executeCommand("moveToNextChar");
    mf.selection = { ranges: [[word.start, word.end]], direction: "forward" };
    // What the template takes in is what stands before the word, and never the word itself.
    if (latex.includes("#@")) mf.executeCommand("deleteBackward");
    mf.insert(latex.replaceAll("#0", "#?"), { ...PLACE, focus });
    this.changed = { ...word, after: mf.position };
    this.isFresh = true;
    this.kept = null;
    this.spacedAt = null;
  }

  /**
   * Sees a character before the field does. Returns true if the field shouldn't
   * have it, as when it is the space that ended a name.
   */
  type(key: string): boolean {
    const { mf } = this;
    if (mf.mode !== "math") return false;
    if (this.isLimitOpen) {
      this.isLimitOpen = false;
      if (!/^[-t]$/.test(key)) mf.executeCommand("moveAfterParent");
    }
    let depth = depthAt(mf, mf.position);
    while (this.brackets.length > 0 && depth < this.brackets.at(-1)!) this.brackets.pop();
    // The size of a matrix belongs to its name.
    if (/^[1-9]$/.test(key) && isMatrixWord(this.word()?.text ?? "")) return false;
    const ending = endingOf(key);
    const found = ending && this.meaning(ending);
    if (found) {
      const { last, word } = found;
      if (ending === "script" && last?.limits && last.typed === found.latex) {
        this.replace(word, last.limits);
        if (key === "^") mf.executeCommand("moveToNextPlaceholder");
        return true;
      }
      this.replace(word, found.latex);
      const isInSlot = found.latex.includes("#") && isSlot(mf);
      if (key === "(" && isInSlot) {
        this.brackets.push(depthAt(mf, mf.position));
        return true;
      }
      if (key === " ") {
        // A slot that is selected goes when something is typed in it.
        this.spacedAt = Math.min(...mf.selection.ranges.flat());
        // After a value a space means what it always does, which is to leave a power or a fraction.
        return isInSlot || this.brackets.at(-1) === depth || !(last?.isValue ?? true) || this.isInCell();
      }
      depth = depthAt(mf, mf.position);
    }
    if (key === "(" && isSlot(mf) && this.limits()) {
      this.brackets.push(depth);
      return true;
    }
    if (key === ")" && this.closes(depth)) return true;
    if ((key === "^" || key === "_") && this.changeLimit(key)) return true;
    if (/^[a-zA-Z(]$/.test(key)) this.leavePower();
    if (key === " ") {
      // Between two words typed with a space, the field has nothing to leave yet.
      const isWithin = this.brackets.at(-1) === depth || this.isInCell();
      const isLeft = !isWithin && this.dropUpperLimit();
      this.spacedAt = mf.position;
      return isWithin || isLeft || this.staysInLimit();
    }
    if (key.length === 1 && !LETTER.test(key)) this.kept = null;
    return false;
  }

  /** In a cell of a matrix a space only stands between words, where elsewhere it leaves what the caret is in. */
  private isInCell(): boolean {
    return /^\\begin\{/.test(around(this.mf)[0]?.latex ?? "");
  }

  /** In “lim x -> 0” the spaces don't end the limit, until there is something for x to go to. */
  private staysInLimit(): boolean {
    const latex = around(this.mf)[0]?.latex ?? "";
    if (!/^\\lim\s*_/.test(latex) || /\\to\s*[^\s}]/.test(latex)) return false;
    this.isLimitOpen = !latex.includes("\\to");
    return true;
  }

  /** Whether a closing bracket belongs to one that was typed but not written, which ends the slot it opened. */
  private closes(depth: number): boolean {
    const { mf } = this;
    const open = this.brackets.at(-1);
    if (open === undefined || !mf.selectionIsCollapsed) return false;
    const inside = around(mf).filter((part) => part.depth >= open);
    if (inside.some(({ latex }) => /^\\m?left\(/.test(latex))) return false;
    this.brackets.pop();
    for (let level = depth; level >= open; level = depthAt(mf, mf.position)) mf.executeCommand("moveAfterParent");
    return true;
  }

  /** The sum or integral whose limit the caret is in, at the end of the limit. */
  private limits(): { command: string; isLower: boolean; isOnly: boolean; at: number; latex: string } | null {
    const { mf } = this;
    const [parent] = around(mf);
    const command = /^\\([a-zA-Z]+)/.exec(parent?.latex ?? "")?.[1];
    if (!parent || !command || !takesLimits(command)) return null;
    const { end } = group(mf);
    if (end !== Math.max(mf.position, ...mf.selection.ranges.flat())) return null;
    // The lower limit comes before the upper one.
    const isOnly = !/_/.test(parent.latex) || !/\^/.test(parent.latex);
    return { command, isLower: end + 1 < parent.at || (isOnly && !/^\\[a-zA-Z]+\s*\^/.test(parent.latex)), isOnly, at: parent.at, latex: parent.latex };
  }

  /** In sum_k=1^n the power is the upper limit, and not k = 1ⁿ. In x_1^2 it is the power of x₁. */
  private changeLimit(key: "_" | "^"): boolean {
    const { mf } = this;
    const at = this.limits();
    if (at) {
      // The slot is there already, so the sign for it adds nothing.
      if (isSlot(mf)) return at.isLower === (key === "_");
      if (at.command === "lim" || at.isLower !== (key === "^")) return false;
      const other = at.isLower ? /\^\{?\\placeholder\{\}\}?$/ : /_\{?\\placeholder\{\}\}?/;
      if (other.test(at.latex)) mf.executeCommand(at.isLower ? "moveToNextPlaceholder" : "moveToPreviousPlaceholder");
      else mf.executeCommand("moveAfterParent");
      return other.test(at.latex);
    }
    const [parent] = around(mf);
    if (key === "^" && mf.selectionIsCollapsed && parent && /^_[^^]*$/.test(parent.latex) && group(mf).end === mf.position && latexAt(mf, mf.position) !== "") mf.executeCommand("moveAfterParent");
    return false;
  }

  /** In sin^2x the x isn't part of the power, just as in y^2x, nor is the (x) of log_2(x) part of the base. */
  private leavePower(): void {
    const { mf } = this;
    const [parent] = around(mf);
    if (parent && mf.selectionIsCollapsed && /^\\(?:(?:arc)?(?:sin|cos|tan|sec|csc|cot|ln|log)h?\s*\^\{?(?:\d|-1)\}?|log\s*_\{?\d+\}?)$/.test(parent.latex)) mf.executeCommand("moveAfterParent");
  }

  /** A space after the lower limit says that there is no upper one, and leaves it. */
  private dropUpperLimit(): boolean {
    const { mf } = this;
    const at = this.limits();
    const without = at?.isLower && !isSlot(mf) ? at.latex.replace(/\^\{?\\placeholder\{\}\}?$/, "") : null;
    if (!at || without === null || without === at.latex) return false;
    mf.selection = { ranges: [[group(mf).start - 1, at.at]], direction: "forward" };
    mf.insert(without, { ...PLACE, selectionMode: "after" });
    return true;
  }

  /** Tab and the arrows leave a slot, and with it a name that was just typed there. */
  moveOn(): void {
    if (LETTER.test(this.lastKey)) this.finish(true);
    this.forget();
  }

  /** Finishes the word at the caret when the line is left, if it is one that can end an expression. */
  finish(focus: boolean): void {
    const found = this.meaning("end");
    if (found && (found.last?.isValue ?? true) && !found.latex.includes("#")) this.replace(found.word, found.latex, focus);
  }

  /** Backspace straight after a change gives back the letters, and then leaves them alone. */
  takeBack(): boolean {
    const { mf, changed } = this;
    if (!changed || !mf.selectionIsCollapsed || mf.position !== changed.after) return false;
    mf.executeCommand("undo");
    this.keep(changed);
    return true;
  }
  /** Leaves the word as it is, because its suggestions were sent away or its change undone. */
  keep(word: Pick<Word, "start" | "text"> | null = this.changed ?? this.word()): void {
    this.kept = word && { start: word.start, text: word.text };
    this.changed = null;
  }

  suggestions(isOffered?: (n: Notation) => boolean): Suggested | null {
    const { mf } = this;
    if (mf.mode === "latex") {
      const command = this.command();
      const found = command ? commandsFrom(command) : [];
      return found.length > 0 ? { typed: 0, found, isExact: found[0]!.commands.includes(command!) } : null;
    }
    const sized = this.sized();
    if (sized) return { typed: sized.word.end - sized.word.start, found: [sized.last], isExact: true };
    const word = this.word();
    if (!word || (this.kept?.start === word.start && word.text.startsWith(this.kept.text))) return null;
    const found = suggestionsFor(word.text, this.extra(), isOffered);
    return found.found.length > 0 ? found : null;
  }
  /** Puts a suggestion in the place of the last `typed` letters. */
  take(notation: Notation, typed: number): void {
    if (this.mf.mode === "latex") return this.writeCommand(notation);
    const end = this.mf.position;
    const word = this.word();
    this.replace({ text: word?.text.slice(-typed) ?? "", start: end - typed, end }, notation.typed === notation.insert || !/#[@0]/.test(notation.insert) ? notation.insert : notation.typed);
  }

  /** The LaTeX command being typed, without its backslash, when that is all there is. */
  command(): string | null {
    const { mf } = this;
    return mf.mode === "latex" ? (/\\([a-zA-Z]*)$/.exec(mf.getValue(0, mf.position, "latex"))?.[1] ?? null) : null;
  }
  /** Ends a command with what it stands for, with slots to fill. Returns false if the field should end it itself. */
  endCommand(): boolean {
    const known = notationForCommand(this.command() ?? "");
    // A style goes on what is typed after it, in curly brackets.
    if (!known || known.typed.includes("#@")) return false;
    this.writeCommand(known);
    return true;
  }
  private writeCommand({ typed, insert }: Notation): void {
    const { mf } = this;
    mf.executeCommand(["complete", "reject"]);
    mf.insert((typed.includes("#@") ? insert : typed).replace(/#[@0]/g, "#?"), PLACE);
  }

  /** The caret was put somewhere else. */
  forget(): void {
    this.spacedAt = null;
    this.changed = null;
    this.brackets = [];
    this.isLimitOpen = false;
  }
  /** Told of each key once it has been dealt with. Only a key that ended a word can have its change taken back by the next. */
  settle(key: string): void {
    this.lastKey = key;
    if (this.isFresh) this.isFresh = false;
    else if (!/^(?:Shift|CapsLock|Control|Alt|AltGraph|Meta)$/.test(key)) this.changed = null;
  }
}
