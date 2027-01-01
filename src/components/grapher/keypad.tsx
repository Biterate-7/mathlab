"use client";

import type { MathfieldElement } from "mathlive";
import { ArrowLeft, ArrowRight, CornerDownLeft, Delete } from "lucide-react";
import { useState, type ReactNode } from "react";
import { FUNCTIONS, type FunctionGroup } from "@/lib/grapher/language/names";
import { functionLatex } from "@/lib/grapher/project/suggest";
import type { Session } from "@/lib/grapher/runtime/session";
import { useUi } from "@/lib/store/ui";
import { MathStatic } from "@/components/math/math-static";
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
  key("\\frac{d}{dx}", "\\frac{d}{dx}#?", "Derivative"), key("\\int_a^b", "\\int_{#?}^{#?}#?\\,dx", "Definite integral"), key("\\lim", "\\lim_{x\\to #?}#?", "Limit"), key("\\sum", "\\sum_{n=#?}^{#?}#?", "Sum"), key("\\prod", "\\prod_{n=#?}^{#?}#?", "Product"),
  key("\\{", "\\left\\{#?:#?,#?:#?\\right\\}", "Piecewise function"), key("\\begin{pmatrix}\\cdot&\\cdot\\\\\\cdot&\\cdot\\end{pmatrix}", "\\begin{pmatrix}#? & #?\\\\ #? & #?\\end{pmatrix}", "Matrix"), key("[\\ldots]", "\\left[#?...#?\\right]", "List of numbers"),
  key("n!", "#@!", "Factorial"), key("a_n", "#@_{#?}", "Subscript"), key("\\sqrt[n]{\\phantom{x}}", "\\sqrt[#?]{#?}", "nth root"), key("\\to", "\\to ", "Action arrow"), key("\\sim", "\\sim ", "Line of best fit"), key("\\infty", "\\infty ", "Infinity"),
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
          <KeyButton label="Move left" onPress={act("moveToPreviousChar")}><ArrowLeft size={16} /></KeyButton>
          <KeyButton label="Move right" onPress={act("moveToNextChar")}><ArrowRight size={16} /></KeyButton>
          <KeyButton label="Delete" className="col-span-2" onPress={act("deleteBackward")}><Delete size={17} /></KeyButton>
          <KeyButton label="New line" className="col-span-2" onPress={() => addExpression(session, session.selected)}><CornerDownLeft size={16} /></KeyButton>
        </div>
      </div>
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
