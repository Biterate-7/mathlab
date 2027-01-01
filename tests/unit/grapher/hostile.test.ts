import { afterEach, describe, expect, it, vi } from "vitest";
import { fitGraph } from "@/lib/graph/fit";
import * as D from "@/lib/grapher/analysis/distributions";
import { DEFAULT_OPTIONS, Engine } from "@/lib/grapher/engine/engine";
import { TooSlow, tick, unlessSlow, withLimit } from "@/lib/grapher/engine/guard";
import { GRAPH_VERSION, newExpression, newGraph, readGraph, type Graph, type Item } from "@/lib/grapher/project/model";
import { readLines } from "@/lib/grapher/project/outside";
import { asNew, fileOf, fromFile, packed, unpacked } from "@/lib/grapher/project/share";
import { GraphStore } from "@/lib/grapher/project/store";
import { tableCsv } from "@/lib/grapher/project/tables";
import { resultOf } from "@/lib/grapher/project/tests";
import { labelText, layersOf } from "@/lib/grapher/runtime/layers";
import { Session } from "@/lib/grapher/runtime/session";

/** As it is written in a link or a file. */
const carried = (graph: Graph) => ({ version: GRAPH_VERSION, ...graph });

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
  // One look at the clock for a whole list isn’t enough when each member takes long. The limit is short, so that a fast computer doesn’t finish first.
  it.each([
    "\\operatorname{invt}(\\frac{L}{100001},30)", "\\operatorname{invnorm}(\\frac{L}{100001})", "\\operatorname{binomcdf}(3000000,0.5,1499900,1499000+\\frac{L}{50})", "\\operatorname{poissoncdf}(1000000,0,999000+\\frac{L}{50})", "\\operatorname{chisqcdf}(0,1999000+\\frac{L}{50},2000000)",
    "\\operatorname{translate}(P,(L,1))", "\\operatorname{area}(\\operatorname{translate}(P,(L,1)))", "\\operatorname{intersection}(P,\\operatorname{translate}(P,(0,0.5)))", "\\sum_{n=1}^{10^{9}}\\operatorname{area}(\\operatorname{translate}(P,(n,1)))", "\\sum_{n=1}^{10^{9}}\\det(nM)", "\\sum_{n=1}^{10^{9}}\\operatorname{count}(\\operatorname{eigenvalues}(nM))", "\\operatorname{unique}(\\operatorname{repeat}([P],300))",
  ])("stops %s, with large lists, shapes and matrices", (latex) => {
    const matrix = Array.from({ length: 20 }, (_, i) => Array.from({ length: 20 }, (__, j) => (i * 7 + j * j) % 10 + (i === j ? 9 : 0)).join("&")).join("\\\\");
    const engine = new Engine();
    engine.update(["L=[1...100000]", "P=\\operatorname{polygon}((L,\\sin(L)))", `M=\\begin{pmatrix}${matrix}\\end{pmatrix}`].map((text, i) => ({ id: String(i), kind: "line" as const, latex: text })), DEFAULT_OPTIONS);
    expect(["0", "1", "2"].map((id) => engine.statement(id)!.problem)).toEqual([null, null, null]);
    const { took } = timed(() => expect(() => withLimit(50, () => engine.calculate(latex).run())).toThrow(TooSlow));
    expect(took).toBeLessThan(SOON);
  });
  it("doesn’t let lists grow by being put together again and again", () => {
    const engine = new Engine();
    const names = Array.from({ length: 24 }, (_, i) => `J_{${i}}`);
    engine.update([{ id: "0", kind: "line", latex: `${names[0]}=[1...60000]` }, ...names.slice(1).map((name, i) => ({ id: String(i + 1), kind: "line" as const, latex: `${name}=\\operatorname{join}(${names[i]},${names[i]})` }))], DEFAULT_OPTIONS);
    expect(engine.statement("1")!.problem?.message).toBe("This list would have more than 100 000 members.");
    expect(valueOf("\\operatorname{count}(\\operatorname{join}([1...50000],[1...50000]))").value).toBe(100_000);
    expect(valueOf("\\operatorname{total}([1...50000],[1...49999],1)").value).toBe(2_500_000_001);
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
  it("holds for the values of a test", () => {
    const rows = Array.from({ length: 6 }, (_, i) => Array.from({ length: 6 }, (__, j) => `${ENDLESS}+${6 * i + j}`));
    const session = start([{ type: "test", id: "t", folder: null, test: "independence", title: "", source: "data", tail: "two", fields: {}, rows, isOpen: true }]);
    const test = session.store.items[0] as Extract<Item, { type: "test" }>;
    const { took, result } = timed(() => resultOf(session, test));
    expect(result).toEqual({ problem: TOO_LONG, isUnfinished: false });
    expect(took).toBeLessThan(SOON);
  });
  it("holds for choosing a view, for all the curves that are asked for in words", () => {
    const lines = Array.from({ length: 12 }, (_, i) => newExpression({ id: `c${i}`, latex: `y=x+${ENDLESS}+${i}` }));
    const { took, result } = timed(() => fitGraph([...readLines(newGraph({ items: lines })).values()].flatMap((line) => line.shown), null));
    expect(Object.values(result.viewport).every(Number.isFinite)).toBe(true);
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

describe("very many points and shapes", () => {
  const CIRCLES = "\\operatorname{circle}((L,1),2)";
  const drawnBy = (session: Session) => layersOf(session).map((layer) => layer.id);
  const lines = (...texts: [string, string][]) => [newExpression({ id: "l", latex: "L=[1...100000]" }), ...texts.map(([id, latex]) => newExpression({ id, latex }))];

  it("are left out where they would take too long to draw, and the line says so", () => {
    const session = start(lines(["circles", CIRCLES], ["tangle", "\\operatorname{polygon}((L,\\sin(L)))"], ["dots", "(L,1)"], ["few", "\\operatorname{circle}(([1...50],1),2)"]));
    expect(["circles", "tangle", "dots", "few"].map((id) => drawnBy(session).includes(id))).toEqual([false, false, true, true]);
    expect(session.failure("circles")).toBe("This has too many points or shapes to draw, so it was left out.");
    expect(session.failure("few")).toBeNull();
    // What it comes to is still known.
    expect(session.statement("circles")!.problem).toBeNull();
  });
  it("share one allowance, which hiding a line gives back", () => {
    const session = start(lines(["one", "(L,1)"], ["two", "(L,2)"]));
    expect([drawnBy(session).includes("one"), drawnBy(session).includes("two")]).toEqual([true, false]);
    expect(session.failure("two")).toBe("There are too many points and shapes on this graph to draw these too.");
    session.store.update("one", { isHidden: true });
    session.refresh();
    expect([drawnBy(session).includes("one"), drawnBy(session).includes("two")]).toEqual([false, true]);
    expect(session.failure("two")).toBeNull();
  });
});

describe("pictures in a graph from someone else", () => {
  const picture = (source: string): Item => ({ type: "image", id: "p", folder: null, title: "", isHidden: false, source, opacity: 1, isBehind: true, fields: {} });
  const embedded = "data:image/webp;base64,UklGRg==";
  it.each(["https://example.com/seen.png", "//example.com/seen.png", "/api/anything", "javascript:alert(1)", "data:image/svg+xml;base64,PHN2Zy8+", "data:text/html;base64,PGI+", " https://example.com/a.png", "blob:https://example.com/1"])("refuses %s", (source) => {
    const graph = { ...newGraph(), items: [picture(source), newExpression({ latex: "y=x" })] } as Graph;
    expect(readGraph(carried(graph))).toMatchObject({ skipped: 1, graph: { items: [{ type: "expression" }] } });
    expect(fromFile(fileOf(graph))!.graph.items.map((i) => i.type)).toEqual(["expression"]);
  });
  it("keeps one that is held in a file, and none in a link", async () => {
    const graph = newGraph({ items: [picture(embedded), newExpression({ latex: "y=x" })] });
    expect(asNew(carried(graph))!.graph.items.map((i) => i.type)).toEqual(["image", "expression"]);
    // Made by hand, as a link from here leaves them out.
    const plain = new Blob([JSON.stringify(carried(graph))]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const link = `g1.${Buffer.from(await new Response(plain).arrayBuffer()).toString("base64url")}`;
    expect(await unpacked(link)).toMatchObject({ skipped: 1, graph: { items: [{ type: "expression" }] } });
    expect((await packed(graph)).dropped).toBe(1);
  });
});

describe("a table saved for a spreadsheet", () => {
  const column = (id: string, header: string, cells: string[]) => ({ id, header, cells, color: "blue", isHidden: false, hasPoints: true, hasLine: false });
  const csvOf = (...columns: ReturnType<typeof column>[]): string => {
    const session = start(readGraph({ ...carried(newGraph()), items: [{ type: "table", id: "t", folder: null, columns }] })!.graph.items);
    return tableCsv(session, session.store.items[0] as Extract<Item, { type: "table" }>);
  };
  /** As a spreadsheet reads it. Quotes only count at the start of a cell, and many countries split at semicolons. */
  function cellsOf(csv: string, separator: string): string[] {
    const cells: string[] = [];
    for (let i = 0; i <= csv.length; i += 1) {
      let cell = "";
      if (csv[i] === '"') {
        for (i += 1; i < csv.length && (csv[i] !== '"' || csv[i + 1] === '"'); i += 1) {
          if (csv[i] === '"') i += 1;
          cell += csv[i];
        }
        i += 1;
      }
      for (; i < csv.length && csv[i] !== separator && !/[\r\n]/.test(csv[i]!); i += 1) cell += csv[i];
      cells.push(cell);
    }
    return cells;
  }
  const isActive = (cell: string) => /^[\s"]*[=+\-@＝＋－＠]/.test(cell) && !/^-\d+([.,]\d*)?$/.test(cell);
  const SLY = ["=1+1", "@SUM(A1)", "+cmd|' /C calc'!A0", "-", "\t=2", "\n-5+1", "a\rb", "a;=1+1", "a\t=1+1", "a\n=1+1", 'a;"=1+1"', "a; \t=1+1", "a|=1+1", "＝1+1", ";;=1+1", 'a";=1+1'];

  it.each([",", ";", "\t"])("holds nothing that would be carried out as a formula where cells end at %j", (separator) => {
    for (const text of SLY) {
      expect(cellsOf(csvOf(column("a", "x_1", ["2", text]), column("b", text, [text, "3"])), separator).filter(isActive), JSON.stringify(text)).toEqual([]);
    }
  });
  it("can’t be made to continue a number in the cell before", () => {
    // Where a comma is the decimal mark, -5,1+… would be read as one formula.
    expect(csvOf(column("a", "x_1", ["-5"]), column("b", "y_1", ["1+cmd|'/C calc'!A0"]))).toBe(`x_1,y_1\r\n-5,"1+cmd|'/C calc'!A0"`);
  });
  it("leaves numbers and plain words alone", () => {
    expect(csvOf(column("a", "x_1", ["-5", "2.5", "10^{-9}", "", "7"]), column("b", "y_1", ["Été 2", "n.a.", "3", 'say "hi"', "1,2"]))).toBe('x_1,y_1\r\n-5,Été 2\r\n2.5,n.a.\r\n1e-9,3\r\n,"say ""hi"""\r\n7,"1,2"');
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
