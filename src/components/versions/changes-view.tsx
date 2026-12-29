"use client";

import { useMemo, useState } from "react";
import { blockLabel } from "@/lib/notebook/block-definitions";
import type { Block } from "@/lib/notebook/model";
import { isUnchanged, type BlockChange, type Diff } from "@/lib/versions/diff";
import type { Contents } from "@/lib/versions/model";
import { UNTITLED_PAGE } from "@/lib/notebook/model";
import { Diagrams, StaticBlock } from "@/components/static/static-block";
import { WithMath } from "@/components/visualisation/controls";

const WORDS = { added: "Added", removed: "Removed", changed: "Changed", moved: "Moved" } as const;
const TONES = { added: "text-[#2a7a4b]", removed: "text-danger", changed: "text-accent", moved: "text-muted" } as const;

export function ChangesView({ diff }: { diff: Diff }) {
  if (isUnchanged(diff)) return <p className="py-6 text-muted">There are no differences.</p>;
  return (
    <div className="space-y-7">
      {diff.notebook.length > 0 && <Details details={diff.notebook} />}
      {diff.pages.map((page) => (
        <section key={page.id} aria-label={page.title}>
          <h4 className="border-b border-line pb-1.5 font-serif text-lg font-semibold">
            {page.title}
            {page.change !== "changed" && <span className={`ml-2.5 font-sans text-sm font-medium ${TONES[page.change]}`}>{WORDS[page.change]}</span>}
          </h4>
          <Details details={page.details} />
          <ul>
            {page.blocks.map((change) => (
              <Change key={change.id} change={change} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Details({ details }: { details: string[] }) {
  if (details.length === 0) return null;
  return (
    <ul className="mt-1.5 space-y-0.5 text-muted">
      {details.map((text, i) => (
        <li key={i}>
          <WithMath text={text} />
        </li>
      ))}
    </ul>
  );
}

function Change({ change: { change, before, after, details } }: { change: BlockChange }) {
  const block = (after ?? before)!;
  return (
    <li className="border-b border-line py-3 last:border-0">
      <p className="flex items-baseline gap-2.5">
        <span className="font-medium">{blockLabel(block)}</span>
        <span className={`text-sm font-medium ${TONES[change]}`}>{WORDS[change]}</span>
      </p>
      <Details details={details} />
      {change === "changed" ? (
        <div className="mt-1.5 flex flex-col gap-1">
          <Peek label="Show before" block={before!} />
          <Peek label="Show after" block={after!} />
        </div>
      ) : (
        change !== "moved" && (
          <div className={`mt-2 ${change === "removed" ? "opacity-60" : ""}`}>
            <StaticBlock block={block} />
          </div>
        )
      )}
    </li>
  );
}

/** Drawn only when asked for, since a notebook may hold many graphs. */
function Peek({ label, block }: { label: string; block: Block }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="w-fit cursor-pointer rounded text-muted hover:text-ink">{label}</summary>
      {open && (
        <div className="mt-2 mb-3">
          <StaticBlock block={block} />
        </div>
      )}
    </details>
  );
}

export function ContentsView({ contents: { notebook, pages } }: { contents: Contents }) {
  const diagrams = useMemo(() => new Map(pages.flatMap(({ blocks }) => blocks.flatMap((block) => (block.type === "diagram" ? [[block.id, block.content] as const] : [])))), [pages]);
  return (
    <Diagrams value={diagrams}>
      <div className="space-y-10">
        {notebook.description && <p className="text-muted">{notebook.description}</p>}
        {pages.map(({ page, blocks }) => (
          <section key={page.id} aria-label={page.title || UNTITLED_PAGE}>
            <h4 className="font-serif text-2xl font-semibold">{page.title || UNTITLED_PAGE}</h4>
            {page.description && <p className="mt-1 text-muted">{page.description}</p>}
            <div className="mt-4 space-y-4">
              {blocks.length === 0 ? <p className="text-muted">This page is empty.</p> : blocks.map((block) => <StaticBlock key={block.id} block={block} />)}
            </div>
          </section>
        ))}
      </div>
    </Diagrams>
  );
}
