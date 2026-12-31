"use client";

import { ArrowDownAZ, ArrowUpAZ, ChartSpline, Ellipsis, FileDown, Plus, Sigma, Spline, Trash2 } from "lucide-react";
import { Fragment, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { plainNumber } from "@/lib/grapher/engine/write";
import { isTyped } from "@/lib/grapher/project/lines";
import { newColumn, nextColor, type Column, type TableItem } from "@/lib/grapher/project/model";
import { correlationOf, fitLatex, MODELS, rowsOf, sortedBy, summaryOf, tableCsv, withBlock, withCell, withoutRow, type ModelId } from "@/lib/grapher/project/tables";
import { columnValues } from "@/lib/grapher/runtime/layers";
import { shadeOf } from "@/lib/grapher/project/colors";
import { MathStatic } from "@/components/math/math-static";
import { MenuButton, useDisclosure, type MenuItem } from "@/components/ui/menu";
import { Popover } from "@/components/ui/popover";
import { useGraph, useSession, useSessionVersion } from "./context";
import { SIZED, SmallField, Switch } from "./controls";
import { addExpression, columnNames, pasteMany, readCells } from "./commands";
import { download } from "./download";
import { GraphField } from "./field";
import { Row, nameOfRow } from "./row";
import { ColorPicker, StyleControls } from "./style-controls";

const ROW = 28;
const TALLEST = 11;

export function TableRow({ item, index, depth }: { item: TableItem; index: number; depth: number }) {
  const session = useSession();
  const { store } = session;
  useSessionVersion();
  const [scroll, setScroll] = useState(0);
  const [active, setActive] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const isSelected = useGraph((s) => s.selected === item.id);
  const precision = useGraph((s) => s.graph.settings.precision);
  const rowHeight = useGraph((s) => Math.round(ROW * s.graph.settings.textSize));
  const name = nameOfRow(item, index);
  const values = item.columns.map((column) => columnValues(session, column.id));
  // One empty row at the end, to type into.
  const height = rowsOf(item) + 1;
  const first = Math.max(0, Math.floor(scroll / rowHeight) - 3);
  const last = Math.min(height, first + TALLEST + 6);
  const update = (change: Partial<TableItem>, tag?: string) => store.update<TableItem>(item.id, change, { tag: tag && `${item.id}/${tag}` });

  const focusCell = (column: number, row: number, edge: "start" | "end" = "end") => {
    if (row < 0 || row >= height) return;
    const box = grid.current;
    if (box) {
      const top = row * rowHeight;
      if (top < box.scrollTop) box.scrollTop = top;
      if (top + rowHeight * 2 > box.scrollTop + box.clientHeight) box.scrollTop = top + rowHeight * 2 - box.clientHeight;
    }
    requestAnimationFrame(() => {
      const cell = grid.current?.querySelector<HTMLInputElement>(`[data-cell="${column}/${row}"]`);
      cell?.focus();
      const at = edge === "end" ? (cell?.value.length ?? 0) : 0;
      cell?.setSelectionRange(at, at);
    });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>, column: number, row: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const { selectionStart, selectionEnd, value } = event.currentTarget;
    const isAtStart = selectionStart === 0 && selectionEnd === 0;
    const isAtEnd = selectionStart === value.length && selectionEnd === value.length;
    const go = (c: number, r: number, edge?: "start" | "end") => {
      event.preventDefault();
      focusCell(c, r, edge);
    };
    if (event.key === "Enter" || event.key === "ArrowDown") go(column, row + 1);
    else if (event.key === "ArrowUp") go(column, row - 1);
    else if (event.key === "ArrowLeft" && isAtStart && column > 0) go(column - 1, row);
    else if (event.key === "ArrowRight" && isAtEnd && column < item.columns.length - 1) go(column + 1, row, "start");
    else if (event.key === "Backspace" && value === "" && item.columns.every((c) => (c.cells[row] ?? "") === "") && height > 2 && row < height - 1) {
      event.preventDefault();
      update(withoutRow(item, row));
      focusCell(column, Math.max(0, row - 1));
    }
  };
  const onPaste = (event: ClipboardEvent, column: number, row: number) => {
    const text = event.clipboardData.getData("text/plain");
    if (!/[\n\t]/.test(text.trim())) return;
    const cells = readCells(text);
    if (!cells) return;
    event.preventDefault();
    const missing = Math.max(...cells.rows.map((r) => r.length)) - (item.columns.length - column);
    const wide: TableItem = missing > 0 ? { ...item, columns: [...item.columns, ...Array.from({ length: missing }, () => newColumn({ color: nextColor(store.items) }))] } : item;
    update({ ...wide, ...withBlock(wide, column, row, cells.rows) });
  };
  const addColumn = () => {
    const [, y] = columnNames(session);
    const column = newColumn({ header: y, color: nextColor(store.items) });
    update({ columns: [...item.columns, column] });
  };
  const columnMenu = (column: Column, i: number): MenuItem[] => [
    ...(i > 0 ? [
      { label: column.hasPoints ? "Hide points" : "Show points", icon: <span className="size-2 rounded-full bg-current" />, run: () => setColumn(i, { hasPoints: !column.hasPoints }) },
      { label: column.hasLine ? "Don’t join points" : "Join points", icon: <Spline size={14} />, run: () => setColumn(i, { hasLine: !column.hasLine }) },
    ] : []),
    { label: "Sort upwards", icon: <ArrowDownAZ size={14} />, disabled: !values[i], run: () => update(sortedBy(item, values[i]!, false)) },
    { label: "Sort downwards", icon: <ArrowUpAZ size={14} />, disabled: !values[i], run: () => update(sortedBy(item, values[i]!, true)) },
    { label: "Delete column", icon: <Trash2 size={14} />, danger: true, disabled: item.columns.length < 2, run: () => update({ columns: item.columns.filter((_, k) => k !== i) }) },
  ];
  const setColumn = (i: number, change: Partial<Column>, tag?: string) => update({ columns: item.columns.map((c, k) => (k === i ? { ...c, ...change } : c)) }, tag);
  const problems = item.columns.flatMap((column) => {
    const message = session.statement(column.id)?.problem?.message ?? session.failure(column.id);
    return message ? [{ id: column.id, message }] : [];
  });
  const lead = item.columns[1] ?? item.columns[0]!;

  return (
    <Row
      item={item}
      index={index}
      depth={depth}
      color={lead.color}
      isHidden={item.isHidden}
      onHide={() => update({ isHidden: !item.isHidden })}
      menu={[
        { label: "Fit a curve", icon: <ChartSpline size={14} />, disabled: item.columns.length < 2, run: () => {
          const id = addFit(session, item, "linear", 1);
          store.select(id);
        } },
        { label: item.hasStatistics ? "Hide statistics" : "Show statistics", icon: <Sigma size={14} />, run: () => update({ hasStatistics: !item.hasStatistics }) },
        { label: "Save as CSV", icon: <FileDown size={14} />, run: () => download(`${name}.csv`, new Blob(["\uFEFF", tableCsv(session, item)], { type: "text/csv" })) },
      ]}
      looks={
        <div className="space-y-4">
          {item.columns.slice(1).map((column, k) => (
            <section key={column.id} className="space-y-2.5">
              <h3 className="text-muted"><MathStatic latex={column.header || "\\text{Column}"} /></h3>
              <ColorPicker value={column.color} onChange={(color) => setColumn(k + 1, { color }, `color${k}`)} />
              <Switch label="Points" isOn={column.hasPoints} onChange={(hasPoints) => setColumn(k + 1, { hasPoints })} />
              <Switch label="Joined by lines" isOn={column.hasLine} onChange={(hasLine) => setColumn(k + 1, { hasLine })} />
              <StyleControls style={column.style} has={{ line: column.hasLine, point: column.hasPoints, fill: false }} onChange={(style, key) => setColumn(k + 1, { style }, `style${k}${key}`)} />
            </section>
          ))}
        </div>
      }
    >
      <div ref={grid} className="mb-2 max-w-full overflow-auto [scrollbar-width:thin]" style={{ maxHeight: TALLEST * rowHeight + 38 }} onScroll={(event) => setScroll(Math.max(0, event.currentTarget.scrollTop))}>
        <table aria-label={name} aria-rowcount={height + 1} className="border-separate border-spacing-0">
          <thead className="sticky top-0 z-1 bg-canvas">
            <tr>
              {item.columns.map((column, i) => (
                <th key={column.id} scope="col" className="min-w-22 border-b border-line-strong p-0 text-left font-normal" onFocus={() => setActive(column.id)}>
                  <div className="flex items-center">
                    <GraphField value={column.header} label={`Heading of column ${i + 1}`} placeholder="name" isActive={isSelected && active === column.id} className="min-w-0 flex-1 px-1.5" onChange={(header) => setColumn(i, { header }, `header${column.id}`)} onEnter={() => focusCell(i, 0)} onPasteMany={(text) => pasteMany(session, item.id, text)} />
                    <MenuButton label={`Actions for column ${i + 1}`} items={columnMenu(column, i)} className="opacity-60 hover:opacity-100">
                      <Ellipsis size={13} />
                    </MenuButton>
                  </div>
                </th>
              ))}
              <th className="border-b border-line-strong p-0 font-normal">
                <button type="button" aria-label="Add a column" title="Add a column" className="flex size-7 items-center justify-center rounded text-muted hover:bg-panel-strong hover:text-ink" onClick={addColumn}>
                  <Plus size={14} />
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {first > 0 && <tr aria-hidden><td style={{ height: first * rowHeight }} /></tr>}
            {Array.from({ length: last - first }, (_, k) => first + k).map((row) => (
              <tr key={row} aria-rowindex={row + 2}>
                {item.columns.map((column, i) => {
                  const value = values[i]?.[row];
                  const text = column.cells[row] ?? "";
                  return (
                    <td key={column.id} className="border-r border-b border-line p-0" style={{ height: rowHeight }}>
                      {isTyped(column) ? (
                        <input
                          data-cell={`${i}/${row}`}
                          aria-label={`Row ${row + 1}, column ${i + 1}`}
                          aria-invalid={text.trim() !== "" && !Number.isFinite(value) ? true : undefined}
                          value={text}
                          inputMode="decimal"
                          autoComplete="off"
                          onChange={(event) => update(withCell(item, i, row, event.target.value), `cell${i}/${row}`)}
                          onKeyDown={(event) => onKeyDown(event, i, row)}
                          onPaste={(event) => onPaste(event, i, row)}
                          className={`${SIZED} h-6.75 w-full min-w-20 bg-transparent px-1.5 tabular-nums focus:bg-panel-strong focus:outline-none aria-invalid:text-danger`}
                        />
                      ) : (
                        <span className="block px-1.5 text-muted tabular-nums">{value === undefined || Number.isNaN(value) ? "" : plainNumber(value, precision)}</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            {last < height && <tr aria-hidden><td style={{ height: (height - last) * rowHeight }} /></tr>}
          </tbody>
        </table>
      </div>
      {problems.map(({ id, message }) => <p key={id} className="pb-1.5 text-xs text-danger">{message}</p>)}
      <div className="flex flex-wrap gap-1.5 pb-2">
        {item.columns.length > 1 && <FitButton item={item} />}
        <button type="button" className="chip" aria-pressed={item.hasStatistics} onClick={() => update({ hasStatistics: !item.hasStatistics })}>
          <Sigma size={13} aria-hidden /> Statistics
        </button>
      </div>
      {item.hasStatistics && <Statistics item={item} values={values} />}
    </Row>
  );
}

function addFit(session: ReturnType<typeof useSession>, item: TableItem, model: ModelId, column: number, degree?: number): string {
  const latex = fitLatex(session, model, item.columns[0]!, item.columns[column]!, degree);
  return addExpression(session, item.id, latex, item.columns[column]!.color === "graphite" ? undefined : nextColor(session.store.items));
}
function FitButton({ item }: { item: TableItem }) {
  const session = useSession();
  const menu = useDisclosure();
  const [degree, setDegree] = useState("5");
  const [column, setColumn] = useState(1);
  const theme = useGraph((s) => s.graph.settings.theme);
  const fit = (model: ModelId) => {
    menu.close();
    addFit(session, item, model, Math.min(column, item.columns.length - 1), Math.min(9, Math.max(1, Math.round(Number(degree)) || 5)));
  };
  return (
    <>
      <button type="button" className="chip" aria-haspopup="dialog" {...menu.trigger}>
        <ChartSpline size={13} aria-hidden /> Fit a curve
      </button>
      {menu.anchor && (
        <Popover anchor={menu.anchor} onClose={menu.close} className="w-72 p-1.5">
          {item.columns.length > 2 && (
            <div role="radiogroup" aria-label="Column to fit" className="flex flex-wrap gap-1 px-1 pb-2">
              {item.columns.slice(1).map((c, i) => (
                <button key={c.id} type="button" role="radio" aria-checked={column === i + 1} className={`chip ${column === i + 1 ? "border-ink" : ""}`} onClick={() => setColumn(i + 1)}>
                  <span aria-hidden className="size-2 rounded-full" style={{ background: shadeOf(c.color, theme) }} />
                  <MathStatic latex={c.header || "\\text{column}"} />
                </button>
              ))}
            </div>
          )}
          {MODELS.map((model) => (
            <button key={model.id} type="button" className="flex w-full items-center justify-between gap-3 rounded px-2 py-1.5 text-left hover:bg-panel-strong" onClick={() => fit(model.id)}>
              {model.label}
              <MathStatic latex={model.shape} className="text-muted" />
            </button>
          ))}
          <div className="flex items-center rounded pr-1.5 hover:bg-panel-strong">
            <button type="button" className="flex-1 px-2 py-1.5 text-left" onClick={() => fit("polynomial")}>Polynomial of degree</button>
            <SmallField label="Degree" value={degree} className="w-10" onChange={setDegree} />
          </div>
          <button type="button" className="w-full rounded px-2 py-1.5 text-left hover:bg-panel-strong" onClick={() => fit("custom")}>Your own model</button>
        </Popover>
      )}
    </>
  );
}

function Statistics({ item, values }: { item: TableItem; values: (readonly number[] | null)[] }) {
  const precision = useGraph((s) => s.graph.settings.precision);
  const columns = item.columns.map((column, i) => ({ column, rows: summaryOf(values[i] ?? []) })).filter(({ rows }) => rows.length > 0);
  if (columns.length === 0) return <p className="pb-2 text-xs text-muted">There are no numbers to describe yet.</p>;
  const write = (v: number | string | undefined) => (typeof v === "number" ? plainNumber(v, Math.min(precision, 7)) : (v ?? ""));
  return (
    <div className="mb-2 overflow-x-auto pr-1 [scrollbar-width:thin]">
      <table className="w-full text-[length:calc(13px*var(--size,1))]">
        <thead>
          <tr className="text-muted">
            <td />
            {columns.map(({ column }) => <th key={column.id} scope="col" className="pb-1 pl-3 text-right font-normal"><MathStatic latex={column.header || "\\text{column}"} /></th>)}
          </tr>
        </thead>
        <tbody>
          {columns[0]!.rows.map(({ label }, i) => (
            <Fragment key={label}>
              <tr>
                <th scope="row" className="py-0.5 text-left font-normal text-muted">{label}</th>
                {columns.map(({ column, rows }) => <td key={column.id} className="py-0.5 pl-3 text-right tabular-nums">{write(rows[i]?.value)}</td>)}
              </tr>
            </Fragment>
          ))}
          {values[0] && columns.length > 1 && (
            <tr>
              <th scope="row" className="py-0.5 text-left font-normal text-muted">Correlation r</th>
              {columns.map(({ column }, i) => <td key={column.id} className="py-0.5 pl-3 text-right tabular-nums">{i === 0 ? "" : write(correlationOf(values[0]!, values[item.columns.indexOf(column)] ?? []))}</td>)}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
