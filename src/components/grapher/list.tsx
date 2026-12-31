"use client";

import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type Announcements, type DragEndEvent } from "@dnd-kit/core";
import { restrictToVerticalAxis } from "./restrict";
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { ChartSpline, FlaskConical, FolderPlus, ImagePlus, NotebookPen, Plus, Table2 } from "lucide-react";
import { memo, useId, useMemo, useRef } from "react";
import { depthOf, isFolded, type Item } from "@/lib/grapher/project/model";
import { studiesFor } from "@/lib/grapher/project/studies";
import { TESTS } from "@/lib/grapher/project/tests";
import { showToast } from "@/lib/store/ui";
import { MenuList, useDisclosure, type MenuItem } from "@/components/ui/menu";
import { Popover } from "@/components/ui/popover";
import { useGraph, useSession, useSessionVersion } from "./context";
import { addExpression, addFolder, addNote, addTable } from "./commands";
import { ExpressionRow } from "./expression-row";
import { readPicture } from "./pictures";
import { FolderRow, ImageRow, NoteRow } from "./other-rows";
import { StudyRow, addStudy } from "./study-row";
import { TableRow } from "./table-row";
import { TestRow, addTest } from "./test-row";
import { createId } from "@/lib/id";

const ItemRow = memo(function ItemRow({ item, index, depth }: { item: Item; index: number; depth: number }) {
  switch (item.type) {
    case "expression": return <ExpressionRow item={item} index={index} depth={depth} />;
    case "table": return <TableRow item={item} index={index} depth={depth} />;
    case "note": return <NoteRow item={item} index={index} depth={depth} />;
    case "folder": return <FolderRow item={item} index={index} depth={depth} />;
    case "image": return <ImageRow item={item} index={index} depth={depth} />;
    case "study": return <StudyRow item={item} index={index} depth={depth} />;
    case "test": return <TestRow item={item} index={index} depth={depth} />;
  }
});

/** Every line of the graph, in an order that can be changed by dragging. */
export function LineList() {
  const session = useSession();
  const { store } = session;
  const id = useId();
  const items = useGraph((s) => s.graph.items);
  const rows = useMemo(() => items.map((item, index) => ({ item, index, depth: depthOf(items, item) })).filter(({ item }) => !isFolded(items, item)), [items]);
  const ids = rows.map(({ item }) => item.id);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const [from, to] = [ids.indexOf(String(active.id)), ids.indexOf(String(over.id))];
    const target = rows[to]?.item;
    if (!target) return;
    const isDown = to > from;
    // Dropped just under an open folder's name, it goes into the folder.
    if (isDown && target.type === "folder" && target.isOpen && rows[from]!.item.type !== "folder") {
      const inside = items.find((item) => item.folder === target.id && item.id !== active.id);
      return store.move(String(active.id), inside?.id ?? null, target.id);
    }
    if (!isDown) return store.move(String(active.id), target.id, target.folder);
    const next = items.slice(items.indexOf(target) + 1).find((item) => item.folder === target.folder && item.id !== active.id);
    store.move(String(active.id), next?.id ?? null, target.folder);
  };
  const place = (at: string | number | undefined) => `position ${ids.indexOf(String(at)) + 1} of ${ids.length}`;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up the line at ${place(active.id)}.`,
    onDragOver: ({ active, over }) => (over && over.id !== active.id ? `Moved to ${place(over.id)}.` : undefined),
    onDragEnd: ({ over }) => (over ? `Dropped at ${place(over.id)}.` : "Dropped."),
    onDragCancel: () => "Move cancelled.",
  };

  return (
    <DndContext
      id={id}
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis]}
      onDragEnd={onDragEnd}
      accessibility={{ announcements, screenReaderInstructions: { draggable: "Press Space to pick up the line, the arrow keys to move it, and Space again to drop it." } }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ol aria-label="Lines of the graph">
          {rows.map(({ item, index, depth }) => <ItemRow key={item.id} item={item} index={index} depth={depth} />)}
        </ol>
      </SortableContext>
      {/* The empty space below is the next line. */}
      <button type="button" aria-label="Add a line" className="flex h-11 w-full items-center gap-3 pl-3.5 text-left text-faint hover:text-ink" onClick={() => addExpression(session, null)}>
        <Plus size={15} aria-hidden />
      </button>
    </DndContext>
  );
}

/** Everything that can be added to a graph. */
export function AddButton() {
  const session = useSession();
  const menu = useDisclosure();
  const tests = useDisclosure<Element>();
  const file = useRef<HTMLInputElement>(null);
  useSessionVersion();
  const after = () => session.selected ?? session.store.items.at(-1)?.id ?? null;
  const studies = session.selected ? studiesFor(session, session.selected) : [];
  const items: MenuItem[] = [
    { label: "Expression", icon: <span className="font-serif text-[15px] italic">f</span>, run: () => addExpression(session, after()) },
    { label: "Table", icon: <Table2 size={14} />, run: () => addTable(session, after()) },
    { label: "Note", icon: <NotebookPen size={14} />, run: () => addNote(session, after()) },
    { label: "Folder", icon: <FolderPlus size={14} />, run: () => addFolder(session, after()) },
    { label: "Image", icon: <ImagePlus size={14} />, run: () => file.current?.click() },
    { label: "Statistical test", icon: <FlaskConical size={14} />, run: () => tests.open(menu.anchor!) },
  ];
  const takePicture = (chosen: File | undefined) => {
    if (!chosen) return;
    readPicture(chosen).then(({ source, width, height }) => {
      const { x, y } = session.view;
      const wide = (x[1] - x[0]) / 3;
      session.store.add([{ type: "image", id: createId("gi"), folder: null, title: chosen.name.replace(/\.\w+$/, ""), isHidden: false, source, opacity: 1, isBehind: true, fields: {
        x: String(Number(((x[0] + x[1]) / 2).toPrecision(3))), y: String(Number(((y[0] + y[1]) / 2).toPrecision(3))), width: String(Number(wide.toPrecision(3))), height: String(Number(((wide * height) / width).toPrecision(3))),
      } }], after());
    }, (error: Error) => showToast(error.message));
  };
  return (
    <>
      <button type="button" aria-label="Add to the graph" title="Add" aria-haspopup="menu" className="inline-flex h-7 items-center gap-1 rounded px-1.5 text-muted hover:bg-panel-strong hover:text-ink" {...menu.trigger}>
        <Plus size={16} /> Add
      </button>
      <input ref={file} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label="Choose an image" onChange={(event) => {
        takePicture(event.target.files?.[0]);
        event.target.value = "";
      }} />
      {menu.anchor && (
        <Popover anchor={menu.anchor} onClose={menu.close} className="max-h-[80vh] overflow-y-auto">
          <MenuList items={[...items, ...studies.map((info): MenuItem => ({ label: info.label, icon: <ChartSpline size={14} />, run: () => session.store.select(addStudy(session, session.selected!, info)) }))]} label="Add to the graph" onClose={menu.close} />
        </Popover>
      )}
      {tests.anchor && (
        <Popover anchor={tests.anchor} onClose={tests.close}>
          <MenuList items={TESTS.map((test) => ({ label: test.label, run: () => void addTest(session, test.kind, after()) }))} label="Statistical tests" onClose={tests.close} />
        </Popover>
      )}
    </>
  );
}
