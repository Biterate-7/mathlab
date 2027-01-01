"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { Diagram } from "@/lib/diagram/model";
import { diagramScene } from "@/lib/diagram/scene";
import { answerTo, filledIn, measuredBy } from "@/lib/diagram/values";
import { createId } from "@/lib/id";
import { mathClient } from "@/lib/math/client";
import { figureLabel } from "@/lib/notebook/figure-definitions";
import type { Block, BlockOf } from "@/lib/notebook/model";
import { named, nameOf } from "@/lib/notebook/names";
import { useTheme } from "@/lib/theme/store";
import type { Theme } from "@/lib/theme/theme";
import { workOutGraph, type WorkedGraph } from "@/lib/visualisation/graph-scene";
import { workOut, type Calculate, type WorkedFigure } from "@/lib/visualisation/worked";
import { Result } from "@/components/blocks/calculation-block";
import { LEVELS } from "@/components/blocks/heading-block";
import { NOTE_KINDS } from "@/components/blocks/text-block";
import { UnreadableBlock } from "@/components/blocks/unreadable-block";
import { MathStatic } from "@/components/math/math-static";
import { useMath } from "@/components/math/use-math";
import { RichTextView } from "@/components/text/rich-text-view";
import { SceneSvg } from "@/components/visualisation/scene-svg";
import { Fact, WithMath } from "@/components/visualisation/controls";
import { ValuesTable } from "./values-table";

/** Blocks for reading only: the same mathematics as on the page, with nothing to edit. */
export function StaticBlock({ block }: { block: Block }) {
  switch (block.type) {
    case "text":
      return <RichTextView doc={block.content.doc} />;
    case "heading":
      return <p className={`pt-2 font-serif ${LEVELS[block.content.level].className}`}>{block.content.text}</p>;
    case "note":
      return (
        <div className="border-l-2 border-accent/60 pl-4">
          <p className="font-medium text-accent">{NOTE_KINDS[block.content.kind].label}</p>
          <RichTextView doc={block.content.doc} />
        </div>
      );
    case "equation":
      return block.content.latex.trim() ? <MathStatic latex={named(block.content.latex, nameOf(block))} display className="block overflow-x-auto text-[21px]" /> : <Empty />;
    case "calculation":
      return <Calculation block={block} />;
    case "table":
      return (
        <div className="overflow-x-auto">
          <ValuesTable {...block.content} />
        </div>
      );
    case "graph":
      return <Graph block={block} />;
    case "visualisation":
      return <Visualisation block={block} />;
    case "diagram":
      return <DiagramFigure block={block} />;
    case "unreadable":
      return <UnreadableBlock block={block} />;
  }
}

const Empty = () => <p className="text-muted">Empty</p>;
const Working = () => <p role="status" className="py-6 text-center text-muted">Drawing…</p>;
const calculate: Calculate = (operation, input) => mathClient.request(createId("job"), operation, input);

/** Null until the work is done. The block shown never changes, so it is done once. */
function useWorked<T>(work: () => Promise<T>): T | "failed" | null {
  const [run] = useState(() => work);
  const [worked, setWorked] = useState<T | "failed" | null>(null);
  useEffect(() => {
    let current = true;
    run().then(
      (value) => current && setWorked(value),
      (error: unknown) => {
        console.error("A figure could not be drawn", error);
        if (current) setWorked("failed");
      },
    );
    return () => {
      current = false;
    };
  }, [run]);
  return worked;
}

/** The diagrams of the version being shown, for the calculations that read them. */
export const Diagrams = createContext<ReadonlyMap<string, Diagram>>(new Map());

function Calculation({ block }: { block: BlockOf<"calculation"> }) {
  const [owner] = useState(() => createId("job"));
  const diagrams = useContext(Diagrams);
  const measured = measuredBy(block);
  const diagram = measured && diagrams.get(measured.blockId);
  const filled = diagram ? filledIn(block.content.latex, diagram, measured.names) : null;
  const { result, pending } = useMath(owner, "evaluate", { ...block.content, latex: filled?.latex ?? block.content.latex });
  if (!block.content.latex.trim()) return <Empty />;
  if (measured && !diagram) {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[21px]">
        <MathStatic latex={block.content.latex} display />
        <p className="text-base text-muted">Worked out from a diagram.</p>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[21px]">
      <MathStatic latex={block.content.latex} display />
      <div className="text-base">
        <Result result={answerTo(result, filled?.isRounded ?? false)} pending={pending} />
      </div>
    </div>
  );
}

const WIDTH = 640;
const Undrawn = () => <p className="text-danger">This couldn’t be drawn.</p>;

function Graph({ block }: { block: BlockOf<"graph"> }) {
  const theme = useTheme((s) => s.theme);
  return <GraphPicture key={theme} block={block} theme={theme} />;
}
function GraphPicture({ block, theme }: { block: BlockOf<"graph">; theme: Theme }) {
  const worked = useWorked<WorkedGraph>(() => workOutGraph(block.content, WIDTH, block.content.height, theme));
  if (worked === "failed") return <Undrawn />;
  if (!worked) return <Working />;
  return (
    <figure>
      {block.content.title && <figcaption className="mb-1.5 font-medium">{block.content.title}</figcaption>}
      {worked.scene ? <SceneSvg scene={worked.scene} className="rounded border border-line" /> : <Undrawn />}
      <ul aria-label="On the graph" className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1">
        {worked.key.map(({ latex, color, problem }, i) => (
          <li key={i} className="flex items-center gap-2">
            {color && <span aria-hidden className="h-0.5 w-4 rounded" style={{ background: color }} />}
            <MathStatic latex={latex} />
            {problem && <span className="text-danger">{problem}</span>}
          </li>
        ))}
      </ul>
    </figure>
  );
}

function DiagramFigure({ block: { content } }: { block: BlockOf<"diagram"> }) {
  return (
    <figure>
      {content.title && <figcaption className="mb-1.5 font-medium">{content.title}</figcaption>}
      <SceneSvg scene={diagramScene(content, WIDTH, content.height)} className="rounded border border-line" />
    </figure>
  );
}

function Visualisation({ block }: { block: BlockOf<"visualisation"> }) {
  const { figure, title, height } = block.content;
  const worked = useWorked<WorkedFigure>(() => workOut(figure, calculate));
  return (
    <figure>
      <figcaption className="mb-1.5 font-medium">{title || figureLabel(figure.kind)}</figcaption>
      {worked === "failed" ? <Undrawn /> : !worked ? <Working /> : (
        <>
          {worked.draw && (
            <div className="flex overflow-hidden rounded border border-line">
              {worked.draw(WIDTH, height).map((scene, i) => (
                <div key={i} style={{ width: `${(scene.width / WIDTH) * 100}%` }}>
                  <SceneSvg scene={scene} />
                </div>
              ))}
            </div>
          )}
          {worked.issue && (
            <p className="mt-1.5 text-danger">
              <WithMath text={worked.issue.message} />
            </p>
          )}
          {worked.facts.length > 0 && (
            <dl className="mt-2 flex flex-wrap gap-x-8 gap-y-2">
              {worked.facts.map(({ name, latex }) => (
                <Fact key={name} name={name}>
                  <MathStatic latex={latex} />
                </Fact>
              ))}
            </dl>
          )}
        </>
      )}
    </figure>
  );
}
