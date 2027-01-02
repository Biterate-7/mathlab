"use client";

import type { MathfieldElement } from "mathlive";
import { ArrowLeft, ArrowRight, CornerDownLeft, Delete } from "lucide-react";
import { useState, type ReactNode } from "react";
import { FUNCTIONS, type FunctionGroup } from "@/lib/grapher/language/names";
import { functionLatex, isGraphed } from "@/lib/grapher/project/suggest";
import type { Session } from "@/lib/grapher/runtime/session";
import { notation } from "@/lib/notation/registry";
import { useUi } from "@/lib/store/ui";
import { MathStatic } from "@/components/math/math-static";
import { SymbolPicker } from "@/components/math/symbol-picker";
import { useDisclosure } from "@/components/ui/menu";
import { Popover } from "@/components/ui/popover";
import { addExpression } from "./commands";
import { lineFocus, useSession } from "./context";

interface Key {
  shows: string;
  insert: string;
  name: string;
}
const key = (shows: string, insert: string, name: string): Key => ({ shows, insert, name });
/** One of the library's, filled in the way a graph is most likely to want it if it isn't as it stands. */
const from = (id: string, insert?: string): Key => {
  const n = notation(id)!;
  return key(n.shows, insert ?? n.insert, n.name);
};
const same = (text: string) => key(text, text, text);
const LEFT: Key[][] = [
  [same("x"), same("y"), key("a^2", "#@^2", "Squared"), key("a^b", "#@^{#?}", "Power")],
  [key("(", "(", "Open bracket"), key(")", ")", "Close bracket"), key("<", "<", "Less than"), key(">", ">", "Greater than")],
  [key("|a|", "\\left|#0\\right|", "Absolute value"), key(",", ",", "Comma"), key("\\le", "\\le ", "Less than or equal to"), key("\\ge", "\\ge ", "Greater than or equal to")],
  [key("\\sqrt{\\phantom{x}}", "\\sqrt{#0}", "Square root"), key("\\pi", "\\pi ", "Pi"), key("\\theta", "\\theta ", "Theta"), key("e", "e", "e")],
];
const RIGHT: Key[][] = [
  [same("7"), same("8"), same("9"), key("\\div", "\\frac{#@}{#?}", "Fraction")],
  [same("4"), same("5"), same("6"), key("\\times", "\\cdot ", "Times")],
  [same("1"), same("2"), same("3"), key("-", "-", "Minus")],
  [same("0"), key(".", ".", "Decimal point"), key("=", "=", "Equals"), key("+", "+", "Plus")],
];
const WRITTEN: Key[] = [
  from("derivative", "\\frac{d}{dx}#?"), from("definite-integral"), from("limit-at"), from("sum-limits", "\\sum_{n=#?}^{#?}#?"), from("product-limits", "\\prod_{n=#?}^{#?}#?"),
  key("\\{", "\\left\\{#?:#?,#?:#?\\right\\}", "Piecewise function"), from("matrix-2"), key("[\\ldots]", "\\left[#?...#?\\right]", "List of numbers"),
  from("factorial"), from("subscript"), from("nth-root"), key("\\to", "\\to ", "Action arrow"), key("\\sim", "\\sim ", "Line of best fit"), from("infty"),
];

/** Puts something in the field being typed in, or in a new line if there is none. */
export function insertInto(session: Session, latex: string): void {
  const { tool } = useUi.getState();
  if (tool?.kind === "math") return tool.insert(latex);
  const id = addExpression(session, session.selected);
  // The new line has to be on the page before it can be typed into.
  setTimeout(() => {
    lineFocus.focus(id);
    setTimeout(() => {
      const now = useUi.getState().tool;
      if (now?.kind === "math") now.insert(latex);
    }, 60);
  }, 60);
}
const fieldInUse = (): MathfieldElement | null => (document.activeElement?.tagName === "MATH-FIELD" ? (document.activeElement as MathfieldElement) : null);

export function Keypad() {
  const session = useSession();
  const functions = useDisclosure();
  const symbols = useDisclosure();
  const button = (k: Key, className = "") => (
    <KeyButton key={k.name} label={k.name} className={className} onPress={() => insertInto(session, k.insert)}>
      <MathStatic latex={k.shows} />
    </KeyButton>
  );
  const act = (command: "deleteBackward" | "moveToPreviousChar" | "moveToNextChar") => () => fieldInUse()?.executeCommand(command);
  return (
    <div role="group" aria-label="Maths keypad" className="border-t border-line bg-panel p-2 [container-type:inline-size]">
      <div className="mx-auto grid max-w-3xl grid-cols-1 gap-2 @lg:grid-cols-[1fr_1fr_auto]">
        <div className="grid grid-cols-4 gap-1">{LEFT.flat().map((k) => button(k))}</div>
        <div className="grid grid-cols-4 gap-1">{RIGHT.flat().map((k) => button(k, /^\d$/.test(k.shows) ? "bg-panel-strong" : ""))}</div>
        <div className="grid grid-cols-4 gap-1 @lg:w-28 @lg:grid-cols-2">
          <button type="button" className="keypad-key col-span-2" onPointerDown={(event) => {
            event.preventDefault();
            functions.trigger.onPointerDown();
          }} aria-haspopup="dialog" aria-expanded={functions.trigger["aria-expanded"]} onClick={functions.trigger.onClick}>Functions</button>
          <button type="button" className="keypad-key col-span-2" onPointerDown={(event) => {
            event.preventDefault();
            symbols.trigger.onPointerDown();
          }} aria-haspopup="dialog" aria-expanded={symbols.trigger["aria-expanded"]} onClick={symbols.trigger.onClick}>Symbols</button>
          <KeyButton label="Move left" onPress={act("moveToPreviousChar")}><ArrowLeft size={16} /></KeyButton>
          <KeyButton label="Move right" onPress={act("moveToNextChar")}><ArrowRight size={16} /></KeyButton>
          <KeyButton label="Delete" className="col-span-2" onPress={act("deleteBackward")}><Delete size={17} /></KeyButton>
          <KeyButton label="New line" className="col-span-2" onPress={() => addExpression(session, session.selected)}><CornerDownLeft size={16} /></KeyButton>
        </div>
      </div>
      {symbols.anchor && <SymbolPicker anchor={symbols.anchor} isOffered={isGraphed} onClose={symbols.close} onPick={(latex) => insertInto(session, latex)} />}
      {functions.anchor && (
        <Popover anchor={functions.anchor} align="end" onClose={functions.close} className="w-88 max-w-[95vw]">
          <Functions onPick={(latex) => {
            functions.close();
            insertInto(session, latex);
          }} />
        </Popover>
      )}
    </div>
  );
}
function KeyButton({ label, onPress, className = "", children }: { label: string; onPress(): void; className?: string; children: ReactNode }) {
  return (
    // The field keeps the caret while its keys are pressed.
    <button type="button" aria-label={label} title={label} className={`keypad-key ${className}`} onPointerDown={(event) => event.preventDefault()} onClick={onPress}>
      {children}
    </button>
  );
}

const GROUPS = [...new Set(FUNCTIONS.map((f) => f.group))];
/** Every function there is, to look through or search. */
export function Functions({ onPick }: { onPick(latex: string): void }) {
  const [text, setText] = useState("");
  const wanted = text.trim().toLowerCase();
  const matches = (words: string) => words.toLowerCase().includes(wanted);
  const written = WRITTEN.filter((k) => matches(k.name));
  const groups = GROUPS.map((group): [FunctionGroup, typeof FUNCTIONS] => [group, FUNCTIONS.filter((f) => f.group === group && matches(`${f.name} ${f.does} ${group}`))]).filter(([, found]) => found.length > 0);
  return (
    <div className="flex max-h-[min(26rem,70vh)] flex-col">
      <input data-autofocus type="search" aria-label="Search functions" placeholder="Search functions" value={text} onChange={(event) => setText(event.target.value)} className="m-2 h-8 rounded border border-line bg-canvas px-2 focus:border-accent focus:outline-none" />
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-2 pb-2">
        {written.length > 0 && (
          <section>
            <h3 className="px-1 pb-1 text-xs text-muted">Notation</h3>
            <div className="grid grid-cols-5 gap-1">
              {written.map((k) => <button key={k.name} type="button" aria-label={k.name} title={k.name} className="keypad-key h-10 overflow-hidden" onClick={() => onPick(k.insert)}><MathStatic latex={k.shows} /></button>)}
            </div>
          </section>
        )}
        {groups.map(([group, found]) => (
          <section key={group}>
            <h3 className="px-1 pb-1 text-xs text-muted">{group}</h3>
            <ul>
              {found.map(({ name, takes, does }) => (
                <li key={name}>
                  <button type="button" className="flex w-full items-baseline justify-between gap-3 rounded px-2 py-1 text-left hover:bg-panel-strong" onClick={() => onPick(functionLatex(name, takes))}>
                    <span className="shrink-0">{name}<span className="text-muted">({takes})</span></span>
                    <span className="truncate text-xs text-muted">{does}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {written.length === 0 && groups.length === 0 && <p className="px-1 text-muted">Nothing is called that.</p>}
      </div>
    </div>
  );
}
