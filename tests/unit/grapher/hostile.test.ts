import { afterEach, describe, expect, it, vi } from "vitest";
import * as D from "@/lib/grapher/analysis/distributions";
import { DEFAULT_OPTIONS, Engine } from "@/lib/grapher/engine/engine";
import { TooSlow, tick, unlessSlow, withLimit } from "@/lib/grapher/engine/guard";
import { newExpression, newGraph, readGraph, type Graph, type Item } from "@/lib/grapher/project/model";
import { notebookGraphOf } from "@/lib/grapher/project/notebook";
import { asNew, fileOf, fromFile, packed, unpacked } from "@/lib/grapher/project/share";
import { GraphStore } from "@/lib/grapher/project/store";
import { tableCsv } from "@/lib/grapher/project/tables";
import { resultOf } from "@/lib/grapher/project/tests";
import { labelText, layersOf } from "@/lib/grapher/runtime/layers";
import { Session } from "@/lib/grapher/runtime/session";

/** A link or a file may come from anyone, so nothing in one may freeze the page, reach another site, or act as a formula. */

const ENDLESS = "\\sum_{n=1}^{999999999999}n";
const TOO_LONG = "This takes too long to work out, so it was stopped.";
const open: Session[] = [];
function start(items: Item[]): Session {
  const session = new Session(new GraphStore(newGraph({ items })), () => ({ postMessage() {}, terminate() {}, onmessage: null, onerror: null }));
  open.push(session);
  return session;
}
afterEach(() => open.splice(0).forEach((session) => session.dispose()));
function timed<T>(run: () => T): { took: number; result: T } {
  const from = performance.now();
  const result = run();
  return { took: performance.now() - from, result };
}
function valueOf(latex: string) {
  const engine = new Engine();
  engine.update([{ id: "0", kind: "line", latex }], DEFAULT_OPTIONS);
  return engine.statement("0")!;
}

describe("the time limit", () => {
  // Generous, as the computer may be busy. Without a limit each of these goes on for minutes or for ever.
  const SOON = 2000;
  it.each([
    "\\operatorname{nCr}(10^{12},5\\cdot 10^{11})", "\\operatorname{nPr}(10^{12},10^{12})", "\\operatorname{repeat}([],10^{9})", "\\operatorname{unique}([1...100000])", "\\operatorname{mad}([1...100000])", "\\operatorname{mode}([1...100000])",
  ])("answers %s at once", (latex) => {
    const { took, result } = timed(() => valueOf(latex));
    expect(result.problem).toBeNull();
    expect(took).toBeLessThan(SOON);
  });
  it.each([
    ENDLESS, "\\sum_{n=1}^{4000}\\operatorname{total}([n...100000])", "\\sum_{n=1}^{4000}\\operatorname{total}(\\operatorname{sort}([n...100000]))", "\\sum_{n=1}^{4000}\\operatorname{total}(\\operatorname{repeat}([n],100000))", "\\sum_{n=1}^{4000}\\operatorname{quantile}([1...100000],\\frac{n}{4000})",
    "\\sum_{n=1}^{40000}\\operatorname{total}(\\operatorname{random}(10000))", "\\sum_{n=1}^{4000}\\operatorname{spearman}([n...100000],[n...100000])",
  ])("stops %s", (latex) => {
    const { took, result } = timed(() => valueOf(latex));
    expect(result.problem?.message).toBe(TOO_LONG);
    expect(took).toBeLessThan(SOON);
  });
  it("holds for many slow lines together, and leaves quick ones their answers", () => {
    const engine = new Engine();
    const slow = Array.from({ length: 60 }, (_, i) => ({ id: `s${i}`, kind: "line" as const, latex: `${ENDLESS}+${i}` }));
    const { took } = timed(() => engine.update([...slow, { id: "quick", kind: "line", latex: "2+3" }], DEFAULT_OPTIONS));
    expect(took).toBeLessThan(6000);
    expect(engine.statement("s59")!.problem?.message).toBe(TOO_LONG);
    expect(engine.statement("quick")!.value).toBe(5);
  });
  it("holds while something is worked out on the spot, which isn’t tried again until a line changes", () => {
    const engine = new Engine();
    engine.update([], DEFAULT_OPTIONS);
    const program = engine.calculate(ENDLESS);
    expect(() => program.run()).toThrow(TooSlow);
    const { took } = timed(() => expect(() => engine.calculate(ENDLESS)).toThrow(TooSlow));
    expect(took).toBeLessThan(50);
    expect(engine.calculate("\\frac{\\pi}{2}").run()).toBeCloseTo(Math.PI / 2, 12);
  });
  it("holds for labels, all of them together", () => {
    const session = start(Array.from({ length: 40 }, (_, i) => newExpression({ id: `p${i}`, latex: `(1,${i})`, hasLabel: true, label: `\${${ENDLESS}+${i}}` })));
    const { took, result } = timed(() => layersOf(session));
    expect(result).toHaveLength(40);
    expect(took).toBeLessThan(SOON);
    expect(labelText(session, "a is ${2+1}")).toBe("a is 3");
  });
  it("holds for the values of a test, and for a line taken to a notebook", () => {
    const rows = Array.from({ length: 6 }, (_, i) => Array.from({ length: 6 }, (__, j) => `${ENDLESS}+${6 * i + j}`));
    const session = start([{ type: "test", id: "t", folder: null, test: "independence", title: "", source: "data", tail: "two", fields: {}, rows, isOpen: true }, newExpression({ latex: `y=${ENDLESS}` })]);
    const test = session.store.items[0] as Extract<Item, { type: "test" }>;
    const { took, result } = timed(() => [resultOf(session, test), notebookGraphOf(session).content.expressions] as const);
    expect(result).toEqual([{ problem: TOO_LONG, isUnfinished: false }, []]);
    expect(took).toBeLessThan(2 * SOON);
  });
  it("catches work nobody gave a limit, but not many short pieces of it", async () => {
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    try {
      expect(() => { for (;;) { now += 100; tick(4096); } }).toThrow(TooSlow);
      for (let i = 0; i < 100; i += 1) {
        await Promise.resolve();
        now += 100;
        tick(4096);
      }
      expect(unlessSlow(50, () => { for (;;) { now += 100; tick(4096); } }, "otherwise")).toBe("otherwise");
      expect(() => withLimit(50, () => withLimit(9000, () => { now += 60; tick(4096); }))).toThrow(TooSlow);
    } finally {
      clock.mockRestore();
    }
  });
});

describe("pictures in a graph from someone else", () => {
  const picture = (source: string): Item => ({ type: "image", id: "p", folder: null, title: "", isHidden: false, source, opacity: 1, isBehind: true, fields: {} });
  const embedded = "data:image/webp;base64,UklGRg==";
  it.each(["https://example.com/seen.png", "//example.com/seen.png", "/api/anything", "javascript:alert(1)", "data:image/svg+xml;base64,PHN2Zy8+", "data:text/html;base64,PGI+", " https://example.com/a.png", "blob:https://example.com/1"])("refuses %s", (source) => {
    const graph = { ...newGraph(), items: [picture(source), newExpression({ latex: "y=x" })] } as Graph;
    expect(readGraph(graph)).toMatchObject({ skipped: 1, graph: { items: [{ type: "expression" }] } });
    expect(fromFile(fileOf(graph))!.graph.items.map((i) => i.type)).toEqual(["expression"]);
  });
  it("keeps one that is held in a file, and none in a link", async () => {
    const graph = newGraph({ items: [picture(embedded), newExpression({ latex: "y=x" })] });
    expect(asNew(graph)!.graph.items.map((i) => i.type)).toEqual(["image", "expression"]);
    // Made by hand, as a link from here leaves them out.
    const plain = new Blob([JSON.stringify(graph)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const link = `g1.${Buffer.from(await new Response(plain).arrayBuffer()).toString("base64url")}`;
    expect(await unpacked(link)).toMatchObject({ skipped: 1, graph: { items: [{ type: "expression" }] } });
    expect((await packed(graph)).dropped).toBe(1);
  });
});

describe("a table saved for a spreadsheet", () => {
  it("holds nothing that would be carried out as a formula, and leaves numbers alone", () => {
    const column = (id: string, header: string, cells: string[]) => ({ id, header, cells, color: "blue", isHidden: false, hasPoints: true, hasLine: false });
    const raw = { ...newGraph(), items: [{ type: "table", id: "t", folder: null, columns: [column("a", "x_1", ["-5", "2", "=1+1", "@SUM(A1)", "+cmd|' /C calc'!A0"]), column("b", '=HYPERLINK("https://example.com")', ["-", "a\rb", "\t=2", "3", "−4"])] }] };
    const session = start(readGraph(raw)!.graph.items);
    const lines = tableCsv(session, session.store.items[0] as Extract<Item, { type: "table" }>).split("\r\n");
    const cells = lines.flatMap((line) => line.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.map((cell) => cell.replace(/,$/, "").replace(/^"|"$/g, "")));
    expect(cells.filter((cell) => /^\s*[=+@-]/.test(cell) && Number.isNaN(Number(cell)))).toEqual([]);
    expect(cells).toContain("-5");
    expect(cells).toContain("'=1+1");
  });
});

describe("distributions of very many", () => {
  it("say undefined rather than give a wrong share", () => {
    for (const size of [1e3, 1e5, 1e6, 3e6, 1e7, 1e8, 1e12]) {
      for (const share of [D.poissonBetween(size, 0, size), D.binomialBetween(size, 0.5, 0, size / 2), D.chiBelow(size, size)]) expect(Number.isNaN(share) || Math.abs(share - 0.5) < 0.02, `${size}: ${share}`).toBe(true);
    }
    expect(D.poissonBetween(1e12, 0, 1e12)).toBeNaN();
    expect(D.chiInverse(0.5, 1e12)).toBeNaN();
    expect(D.binomialBetween(1e6, 0.5, 0, 500_000)).toBeCloseTo(0.5 + 0.5 * D.binomialAt(1e6, 0.5, 500_000), 8);
    expect(D.tInverse(0.975, 1e12)).toBeCloseTo(1.959963984540054, 9);
  });
});
