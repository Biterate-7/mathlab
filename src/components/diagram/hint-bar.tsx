"use client";

import { useId, useState, type ReactNode } from "react";
import type { Editor, EditorState } from "@/lib/diagram/editor";
import { readGraph } from "@/lib/diagram/graph";
import type { Diagram, Style } from "@/lib/diagram/model";
import { valueIn } from "@/lib/diagram/terms";
import { TOOLS, type ToolId } from "@/lib/diagram/tools";
import { mathClient } from "@/lib/math/client";
import { MathField } from "@/components/math/math-field";
import { Button } from "@/components/ui/button";
import { NumberBox, Select, Toggle } from "@/components/visualisation/controls";
import { Swatches, WidthChoice } from "./style-controls";
import { useEditorState } from "./use-editor";

const IDLE: Record<string, string> = {
  select: "Drag shapes and points to move them. Double-click to write.",
  pan: "Drag to move the view. Scroll to zoom.",
  pen: "Draw a line or a shape in one stroke.",
  eraser: "Rub over what should go.",
  text: "Choose where the text goes.",
};

/** One line under the tools: what the one in use is waiting for, and what can be set for it. */
export function HintBar({ editor, diagram, isGraphing, onDone }: { editor: Editor; diagram: Diagram; isGraphing: boolean; onDone(): void }) {
  const { mode, problem, note, picks, chip } = useEditorState(editor, (s) => ({ mode: s.mode, problem: s.problem, note: s.note, picks: s.picks, options: s.options, chip: s.chip }));
  if (isGraphing) return <Bar><GraphEntry editor={editor} onDone={onDone} /></Bar>;
  const tool = mode in TOOLS ? TOOLS[mode as ToolId] : null;
  const { ask, isReady } = editor;
  // The button is gone once it has been pressed, so the keyboard goes back to the drawing.
  const finish = (act: () => void) => () => {
    act();
    onDone();
  };
  const isEmpty = diagram.objects.length === 0;
  const idle = mode === "select" && isEmpty ? "Draw a shape, or choose a tool. You can also write what to draw in the box below." : IDLE[mode];
  const says = problem ?? note ?? (isReady ? "Set it as you want it." : ask?.ask) ?? idle ?? "";
  return (
    <Bar>
      {chip && !problem ? (
        <Correction editor={editor} chip={chip} />
      ) : (
        <p role="status" className={`min-w-0 flex-1 basis-52 ${problem ? "text-danger" : note ? "text-ink" : "text-muted"}`}>
          {tool && !problem && !note && <span className="font-medium text-ink">{tool.name}. </span>}
          {says}
        </p>
      )}
      {mode === "pen" && <PenOptions editor={editor} diagram={diagram} />}
      {mode === "eraser" && <Select label="Rubs out" value={String(editor.option().what)} options={[{ value: "everything", label: "Everything" }, { value: "drawing", label: "Only freehand lines" }]} onChange={(what) => editor.setOption("what", what)} />}
      {tool?.options?.map((option) => {
        const value = editor.option()[option.key]!;
        const set = (next: number | string | boolean) => editor.setOption(option.key, next);
        if (option.kind === "toggle") return <Toggle key={option.key} label={option.label} checked={value === true} onChange={set} />;
        return (
          <label key={option.key} className="flex items-center gap-1.5 text-muted">
            {option.label}
            {option.kind === "choice" ? <Select label={option.label} value={String(value)} options={option.choices.map(([v, label]) => ({ value: v, label }))} onChange={set} /> : <NumberBox label={option.label} value={Number(value)} min={option.min ?? -1e6} max={option.max ?? 1e6} whole={option.isWhole} onChange={set} />}
            {option.kind === "number" && option.suffix}
          </label>
        );
      })}
      {(ask?.want === "place" || ask?.want === "point-or-line") && mode !== "shade" && <Coordinates editor={editor} onDone={onDone} />}
      {isReady && <Button variant="primary" className="!h-7 px-3" onClick={finish(() => editor.confirm())}>Apply</Button>}
      {tool?.isOpen && picks.length >= 3 && <Button className="!h-7 px-3" onClick={finish(() => editor.close())}>Finish</Button>}
    </Bar>
  );
}

const Bar = ({ children }: { children: ReactNode }) => <div className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-3 py-1 text-[13px]">{children}</div>;

/** Says what a drawing was taken for. It can be taken for something else, or left as it was drawn. */
function Correction({ editor, chip }: { editor: Editor; chip: NonNullable<EditorState["chip"]> }) {
  const options = [...chip.options.map(({ name }, i) => ({ name, choice: i as number | null })), { name: "Keep as drawn", choice: null }];
  return (
    <div role="group" aria-label="What was drawn" className="flex min-w-0 flex-1 basis-52 flex-wrap items-center gap-1">
      {options.map(({ name, choice }) => (
        <button key={name} type="button" aria-pressed={chip.chosen === choice} onClick={() => editor.correct(choice)} className="h-6.5 rounded border border-line-strong px-2 whitespace-nowrap text-muted hover:bg-hover hover:text-ink aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent">
          {name}
        </button>
      ))}
    </div>
  );
}

function PenOptions({ editor, diagram }: { editor: Editor; diagram: Diagram }) {
  const { color = "ink", width = 2.4 } = editor.option("pen");
  return (
    <>
      <Swatches label="Pen colour" value={color as NonNullable<Style["color"]> | "ink"} hasInk onChange={(next) => editor.setOption("color", next)} />
      <WidthChoice value={Number(width)} onChange={(next) => editor.setOption("width", next)} />
      <Toggle label="Correct shapes" checked={diagram.settings.isCorrecting} onChange={(isCorrecting) => editor.setSettings({ isCorrecting })} />
    </>
  );
}

/** Two numbers as somebody writes a point: 3, 4 or (3, −1/2). */
function pairIn(text: string): [number, number] | null {
  const parts = text.trim().replace(/^\(|\)$/g, "").split(text.includes(";") ? ";" : /,\s*|\s+/).filter(Boolean);
  const [x, y] = parts.map((part) => valueIn(part));
  return parts.length === 2 && x != null && y != null ? [x, y] : null;
}

/** Chooses a point by its coordinates. */
function Coordinates({ editor, onDone }: { editor: Editor; onDone(): void }) {
  const [text, setText] = useState("");
  return (
    <input
      aria-label="Coordinates of the point"
      placeholder="or type x, y"
      value={text}
      onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setText("");
          onDone();
          return;
        }
        if (event.key !== "Enter" || text.trim() === "") return;
        event.preventDefault();
        const at = pairIn(text);
        if (at) {
          editor.placeAt(at);
          setText("");
        } else editor.say("Write two numbers with a comma between them, such as 3, 4.");
      }}
      className="h-7 w-26 rounded border border-line-strong bg-canvas px-2 tabular-nums"
    />
  );
}

/** Where a function to draw is typed. The maths engine reads it, as it does on a graph. */
function GraphEntry({ editor, onDone }: { editor: Editor; onDone(): void }) {
  const [latex, setLatex] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const owner = useId();
  const draw = async () => {
    const found = await readGraph(latex, (operation, input) => mathClient.request(owner, operation, input));
    if ("problem" in found) setProblem(found.problem);
    else {
      editor.addGraph(latex, found.json);
      onDone();
    }
  };
  return (
    <>
      <span className="text-muted">Graph of y =</span>
      <div className="-my-1 min-w-40 flex-1 text-[17px]">
        <MathField label="Function to draw" placeholder="x^2 - 3" value={latex} onChange={setLatex} onEnter={() => void draw()} onReady={(handle) => handle.focus("end")} />
      </div>
      {problem && <p role="alert" className="text-danger">{problem}</p>}
      <Button variant="primary" className="!h-7 px-3" disabled={latex.trim() === ""} onClick={() => void draw()}>Draw</Button>
      <Button className="!h-7 px-3" onClick={onDone}>Cancel</Button>
    </>
  );
}
