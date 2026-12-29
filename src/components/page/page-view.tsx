"use client";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Fragment, useEffect, useId, useRef, type FocusEvent, type KeyboardEvent, type RefObject } from "react";
import { useStage } from "@/lib/graph/stage";
import { useWorkspace, workspace } from "@/lib/store";
import { focusBlock, setTool, useUi } from "@/lib/store/ui";
import { BlockFrame } from "@/components/blocks/block-frame";
import { AutoTextarea } from "@/components/ui/auto-textarea";
import { InputLine } from "@/components/input/input-line";
import { ProposalsBelow, ProposalsOn } from "@/components/input/proposals";
import { Button } from "@/components/ui/button";
import { ErrorBoundary } from "@/components/ui/error-boundary";
import { InsertBar, InsertMenu } from "./insert-menu";

const NO_BLOCKS: string[] = [];

/** Clears the tool strip when focus lands somewhere it does not apply. */
function onCanvasFocus(event: FocusEvent<HTMLElement>) {
  const target = event.target as Element;
  if (useUi.getState().tool && !target.closest("[data-tool]")) setTool(null);
}

/** Whether a diagram covers the page. It can still be drawn on in words, so the line for that stays below it. */
function useIsDrawingLarge(): boolean {
  const id = useStage((s) => s.id);
  return useWorkspace((s) => id !== null && s.blocks[id]?.type === "diagram");
}
/** Leaves room below an enlarged diagram for the line it is instructed from, which grows with what is in it. */
function useRoomBelow(line: RefObject<HTMLDivElement | null>, isOver: boolean) {
  useEffect(() => {
    const node = line.current;
    if (!isOver || !node) return;
    const root = document.documentElement.style;
    const watcher = new ResizeObserver(() => root.setProperty("--below-stage", `${node.offsetHeight}px`));
    watcher.observe(node);
    return () => {
      watcher.disconnect();
      root.removeProperty("--below-stage");
    };
  }, [line, isOver]);
}

export function PageView({ notebookId, pageId, ready }: { notebookId: string; pageId: string; ready: boolean }) {
  const blockIds = useWorkspace((s) => s.pages[pageId]?.blockIds ?? NO_BLOCKS);
  const showInputLine = useWorkspace((s) => s.settings.showCommandBar);
  const isDrawingLarge = useIsDrawingLarge();
  const line = useRef<HTMLDivElement>(null);
  useRoomBelow(line, isDrawingLarge && showInputLine);

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto" onFocusCapture={onCanvasFocus} data-testid="canvas">
        <article className="mx-auto w-full max-w-[920px] py-10 pr-5 pl-14 md:pr-16 md:pl-20">
          <PageHeader notebookId={notebookId} pageId={pageId} firstBlockId={blockIds[0]} />
          {ready && (
            <div className="mt-6">
              {!isDrawingLarge && <ProposalsBelow pageId={pageId} blockId={null} />}
              <BlockList pageId={pageId} blockIds={blockIds} hasProposals={!isDrawingLarge} />
              {blockIds.length === 0 ? (
                <div className="mt-10">
                  <h2 className="font-serif text-xl font-semibold">This page is empty.</h2>
                  <p className="mt-1 mb-3 text-[15px] text-muted">Add an equation, write a note or create a graph. You can also write mathematics in words below.</p>
                  <InsertBar pageId={pageId} index={0} />
                </div>
              ) : (
                <div className="mt-5 border-t border-line pt-3">
                  <InsertBar pageId={pageId} index={blockIds.length} />
                </div>
              )}
            </div>
          )}
          <div className="h-24" />
        </article>
        <InsertMenu />
      </div>
      {showInputLine && (
        <div ref={line} data-over-stage={isDrawingLarge || undefined} className={isDrawingLarge ? "fixed inset-x-0 bottom-0 z-40 border-t border-line bg-canvas" : "shrink-0"}>
          <div className="mx-auto w-full max-w-[920px] px-5 pt-3 pb-4 md:px-16">
            {isDrawingLarge && <div className="max-h-[30vh] overflow-y-auto"><ProposalsOn pageId={pageId} /></div>}
            <ErrorBoundary
              fallback={(retry) => (
                <p className="flex items-center gap-3 text-muted">
                  This line stopped working. Your page is safe. <Button onClick={retry}>Try again</Button>
                </p>
              )}
            >
              <InputLine key={notebookId} notebookId={notebookId} pageId={pageId} ready={ready} />
            </ErrorBoundary>
          </div>
        </div>
      )}
    </>
  );
}

const oneLine = (value: string) => value.replace(/\n/g, " ");

/** Enter moves on to the next field instead of breaking the line. */
function onEnter(event: KeyboardEvent, next: () => void) {
  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
  event.preventDefault();
  next();
}

function PageHeader({
  notebookId,
  pageId,
  firstBlockId,
}: {
  notebookId: string;
  pageId: string;
  firstBlockId: string | undefined;
}) {
  const notebookTitle = useWorkspace((s) => s.notebooks[notebookId]?.title ?? "");
  const title = useWorkspace((s) => s.pages[pageId]?.title ?? "");
  const description = useWorkspace((s) => s.pages[pageId]?.description ?? "");
  const pageTitle = useRef<HTMLTextAreaElement>(null);
  const pageDescription = useRef<HTMLTextAreaElement>(null);


  return (
    <header>
      <AutoTextarea
        aria-label="Notebook title"
        placeholder="Untitled notebook"
        value={notebookTitle}
        onChange={(e) => workspace.updateNotebook(notebookId, { title: oneLine(e.target.value) })}
        onKeyDown={(e) => onEnter(e, () => pageTitle.current?.focus())}
        className="text-[15px] font-medium text-muted"
      />
      <h1>
        <AutoTextarea
          ref={pageTitle}
          aria-label="Page title"
          placeholder="Untitled page"
          value={title}
          onChange={(e) => workspace.updatePage(pageId, { title: oneLine(e.target.value) })}
          onKeyDown={(e) => onEnter(e, () => pageDescription.current?.focus())}
          className="mt-1 font-serif text-[36px] leading-[1.2] font-semibold tracking-[-0.01em]"
        />
      </h1>
      <AutoTextarea
        ref={pageDescription}
        aria-label="Page description"
        placeholder="Add a short description"
        value={description}
        onChange={(e) => workspace.updatePage(pageId, { description: oneLine(e.target.value) })}
        onKeyDown={(e) =>
          onEnter(e, () => {
            const target = firstBlockId ?? workspace.insertBlock(pageId, { type: "text" });
            if (target) focusBlock(target, "start");
          })
        }
        className="mt-1.5 text-[15px] leading-relaxed text-muted"
      />
    </header>
  );
}

function BlockList({ pageId, blockIds, hasProposals }: { pageId: string; blockIds: string[]; hasProposals: boolean }) {
  const id = useId();
  const sensors = useSensors(
    // A short press opens the block's menu; a drag has to travel first.
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    // Space lifts a block. Enter is left for opening the menu.
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
    }),
  );
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) workspace.moveBlock(String(active.id), blockIds.indexOf(String(over.id)));
  };
  const place = (blockId: string | number | undefined) =>
    `position ${blockIds.indexOf(String(blockId)) + 1} of ${blockIds.length}`;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up the block at ${place(active.id)}.`,
    onDragOver: ({ active, over }) => (over && over.id !== active.id ? `Moved to ${place(over.id)}.` : undefined),
    onDragEnd: ({ over }) => (over ? `Dropped at ${place(over.id)}.` : "Dropped."),
    onDragCancel: () => "Move cancelled.",
  };

  return (
    <DndContext
      id={id}
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={onDragEnd}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable: "Press Space to pick up the block, the arrow keys to move it, and Space again to drop it.",
        },
      }}
    >
      <SortableContext items={blockIds} strategy={verticalListSortingStrategy}>
        {blockIds.map((blockId, index) => (
          <Fragment key={blockId}>
            <BlockFrame id={blockId} pageId={pageId} index={index} isLast={index === blockIds.length - 1} />
            {hasProposals && <ProposalsBelow pageId={pageId} blockId={blockId} />}
          </Fragment>
        ))}
      </SortableContext>
    </DndContext>
  );
}
