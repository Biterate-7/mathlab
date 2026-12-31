import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, Engine, type LineInput, type Options } from "@/lib/grapher/engine/engine";
import { branch, type Plot, type PlotOf } from "@/lib/grapher/engine/plots";
import type { Complex, Matrix, Shape } from "@/lib/grapher/engine/values";

const lines = (...latex: string[]): LineInput[] => latex.map((text, i) => ({ id: String(i), kind: "line", latex: text }));
function graph(latex: string[], options: Partial<Options> = {}) {
  const engine = new Engine();
  engine.update(lines(...latex), { ...DEFAULT_OPTIONS, ...options });
  return engine;
}
const last = (latex: string[], options: Partial<Options> = {}) => graph(latex, options).statements.at(-1)!;
const value = (...latex: string[]) => {
  const s = last(latex);
  if (s.problem) throw new Error(s.problem.message);
  return s.value;
};
const plot = <P extends Plot["p"]>(p: P, latex: string[], options: Partial<Options> = {}): PlotOf<P> => {
  const s = last(latex, options);
  if (s.problem) throw new Error(s.problem.message);
  expect(s.plots.map((x) => x.p)).toContain(p);
  return s.plots.find((x) => x.p === p) as PlotOf<P>;
};
const curve = (latex: string[], options: Partial<Options> = {}) => branch(plot("explicit", latex, options).f, 0);

describe("working things out", () => {
  it.each([
    ["2+3\\cdot4", 14], ["-2^2", -4], ["\\frac{1}{3}+\\frac{1}{6}", 0.5], ["2^{10}", 1024], ["5!", 120], ["\\binom{10}{3}", 120], ["\\sqrt[3]{-8}", -2], ["(-8)^{\\frac{1}{3}}", -2], ["\\left|-3\\right|", 3],
    ["\\log_28", 3], ["\\log 1000", 3], ["\\ln e^2", 2], ["\\sin\\frac{\\pi}{6}", 0.5], ["\\arctan1", Math.PI / 4], ["\\cos60\\degree", 0.5], ["e^{i\\pi}+1", { re: 0, im: 0 }],
    ["\\sum_{n=1}^{100}n", 5050], ["\\prod_{k=1}^{5}k", 120], ["\\sum_{n=0}^{\\infty}\\frac{1}{2^n}", 2], ["\\sum_{n=1}^{\\infty}\\frac{1}{n^2}", Math.PI ** 2 / 6], ["\\sum_{n=0}^{\\infty}\\frac{1}{n!}", Math.E],
    ["\\int_0^3x^2dx", 9], ["\\int_0^{\\pi}\\sin xdx", 2], ["\\int_{-\\infty}^{\\infty}e^{-x^2}dx", Math.sqrt(Math.PI)], ["\\int_0^1\\frac{1}{\\sqrt{x}}dx", 2],
    ["\\lim_{x\\to0}\\frac{\\sin x}{x}", 1], ["\\lim_{x\\to\\infty}\\left(1+\\frac{1}{x}\\right)^x", Math.E], ["\\lim_{x\\to2^+}\\frac{1}{x-2}", Infinity], ["\\lim_{h\\to0}\\frac{(3+h)^2-9}{h}", 6],
    ["\\operatorname{mod}(-1,5)", 4], ["\\gcd(12,18)", 6], ["\\operatorname{round}(3.14159,2)", 3.14], ["7\\left\\{1>2:3,4\\right\\}", 28], ["\\lfloor-1.5\\rfloor", -2],
    ["\\operatorname{mean}([1,2,3,4])", 2.5], ["\\operatorname{median}([5,1,3])", 3], ["\\operatorname{stdevp}([2,4,4,4,5,5,7,9])", 2], ["\\operatorname{total}([1...10])", 55], ["\\operatorname{count}([1,3...15])", 8],
    ["\\operatorname{normalcdf}(-1.96,1.96)", 0.9500042097], ["\\operatorname{binompdf}(10,0.5,5)", 0.24609375], ["\\operatorname{distance}((0,0),(3,4))", 5], ["(1,2)\\cdot(3,4)", 11], ["\\begin{vmatrix}1&2\\\\3&4\\end{vmatrix}", -2],
  ])("%s", (latex, expected) => {
    const v = value(latex);
    if (typeof expected === "object") {
      expect((v as Complex).re).toBeCloseTo(expected.re, 9);
      expect((v as Complex).im).toBeCloseTo(expected.im, 9);
    } else if (Number.isFinite(expected)) expect(v as number).toBeCloseTo(expected, 8);
    else expect(v).toBe(expected);
  });

  it("knows when there is no answer", () => {
    for (const latex of ["\\sum_{n=1}^{\\infty}\\frac{1}{n}", "\\sum_{n=0}^{\\infty}(-1)^n", "\\int_{-1}^{1}\\frac{1}{x}dx", "\\lim_{x\\to0}\\frac{1}{x}", "\\lim_{x\\to0}\\sin\\frac{1}{x}", "\\sqrt{-1}", "\\ln(-1)", "0/0"]) expect([latex, value(latex)]).toEqual([latex, NaN]);
    for (const latex of ["1/0", "0^{-1}", "\\frac{-3}{2-2}", "\\operatorname{csc}(0)", "\\operatorname{artanh}(1)", "\\frac{1}{\\frac{1}{0}}"]) expect([latex, value(latex)]).toEqual([latex, NaN]);
    expect(value("[1,2]/0")).toEqual([NaN, NaN]);
  });
  it("tells a number that is too large from one without end", () => {
    const said = (...latex: string[]) => [last(latex).value, last(latex).note !== null];
    expect(said("10^{400}")).toEqual([Infinity, true]);
    expect(said("200!")).toEqual([Infinity, true]);
    expect(said("\\lim_{x\\to0}\\frac{1}{x^2}")).toEqual([Infinity, false]);
    expect(said("L=\\lim_{x\\to0}\\frac{1}{x^2}", "-L")).toEqual([-Infinity, false]);
    expect(said("2\\infty")).toEqual([Infinity, false]);
  });

  it("works on whole lists", () => {
    expect(value("[1,2,3]^2")).toEqual([1, 4, 9]);
    expect(value("[1,2,3]+[10,20,30]")).toEqual([11, 22, 33]);
    expect(value("[0,0.1...0.5]")).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5]);
    expect(value("L=[4,5,6]", "L[2]")).toBe(5);
    expect(value("L=[4,5,6]", "L[L>4]")).toEqual([5, 6]);
    expect(value("L=[4,5,6]", "L[2...3]")).toEqual([5, 6]);
    expect(value("[n^2\\operatorname{for}n=[1...4]]")).toEqual([1, 4, 9, 16]);
    expect(value("[(a,b)\\operatorname{for}a=[1,2],b=[3,4]]")).toEqual([[1, 3], [1, 4], [2, 3], [2, 4]]);
    expect(value("[(1,2),(3,4)]")).toEqual([[1, 2], [3, 4]]);
    expect(value("\\operatorname{join}([1],[2,3],4)")).toEqual([1, 2, 3, 4]);
    expect(value("L=[1,2]", "f(x)=x^2", "f(L)")).toEqual([1, 4]);
    expect(value("\\operatorname{sort}([3,1,2])")).toEqual([1, 2, 3]);
  });

  it("works with points, vectors, matrices and complex numbers", () => {
    expect(value("A=(1,2)", "B=(3,5)", "2A+B")).toEqual([5, 9]);
    expect(value("A=(1,2)", "A.y")).toBe(2);
    expect(value("(1,0,0)\\times(0,1,0)")).toEqual([0, 0, 1]);
    const matrix = value("A=\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}", "A^{-1}A") as Matrix;
    matrix.flat().forEach((v, i) => expect(v).toBeCloseTo([1, 0, 0, 1][i]!, 12));
    expect(value("A=\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}", "A^T")).toEqual([[1, 3], [2, 4]]);
    expect(value("A=\\begin{pmatrix}0&-1\\\\1&0\\end{pmatrix}", "A(1,0)")).toEqual([0, 1]);
    expect(value("\\operatorname{rank}\\begin{pmatrix}1&2\\\\2&4\\end{pmatrix}")).toBe(1);
    expect(value("\\operatorname{rref}\\begin{pmatrix}1&2&3\\\\4&5&6\\end{pmatrix}")).toEqual([[1, 0, -1], [0, 1, 2]]);
    expect(value("(1+2i)(3-i)")).toEqual({ re: 5, im: 5 });
    expect(value("\\left|3+4i\\right|")).toBe(5);
    expect(value("\\arg(1+i)")).toBeCloseTo(Math.PI / 4, 12);
    expect(value("\\overline{2+3i}")).toEqual({ re: 2, im: -3 });
    expect(value("\\operatorname{Re}(2+3i)")).toBe(2);
    const roots = value("\\operatorname{roots}(1,3)") as Complex[];
    expect(roots).toHaveLength(3);
    for (const z of roots) expect(Math.hypot(z.re, z.im)).toBeCloseTo(1, 12);
  });

  it("does geometry on points", () => {
    expect(value("\\operatorname{midpoint}((0,0),(4,2))")).toEqual([2, 1]);
    expect(value("\\operatorname{area}(\\operatorname{polygon}((0,0),(4,0),(4,3)))")).toBe(6);
    expect(value("\\operatorname{angle}((1,0),(0,0),(0,1))")).toBeCloseTo(Math.PI / 2, 12);
    const crossing = value("\\operatorname{intersection}(\\operatorname{line}((0,0),(1,1)),\\operatorname{line}((0,2),(2,0)))") as unknown;
    expect([crossing].flat(2).slice(0, 2)).toEqual([1, 1]);
    expect(value("\\operatorname{rotate}((1,0),\\frac{\\pi}{2},(0,0))")).toEqual([expect.closeTo(0, 12), expect.closeTo(1, 12)]);
    expect((value("\\operatorname{reflect}(\\operatorname{segment}((0,1),(1,1)),\\operatorname{line}((0,0),(1,0)))") as Shape & { a: number[] }).a[1]).toBeCloseTo(-1, 12);
  });
});

describe("what lines mean", () => {
  it.each([
    ["y=x^2", 3, 9], ["y=2x+3", 2, 7], ["y=\\sin x", 1, Math.sin(1)], ["y=e^x", 1, Math.E], ["y=\\ln x", 2, Math.log(2)], ["x^2", 4, 16], ["2y=3x+1", 1, 2], ["y-x^2=0", 5, 25], ["f(x)=3x+2", 2, 8], ["x+y=5", 2, 3],
    ["y=\\{x<0:-x,x\\ge0:x\\}", -2, 2], ["y(x)=x+1", 1, 2], ["y=\\frac{d}{dx}x^3", 2, 12], ["y=\\int_0^xt^2dt", 3, 9], ["g(t)=t^2", 3, 9], ["y=x^{\\frac{1}{3}}", -8, -2], ["y=x^{\\frac{2}{3}}", -8, 4],
  ])("%s is a curve", (latex, x, y) => expect(curve([latex])(x)).toBeCloseTo(y, 9));

  it("keeps a curve inside its restriction", () => {
    const f = curve(["y=x^2\\{0<x<3\\}"]);
    expect([f(-1), f(2), f(4)]).toEqual([NaN, 4, NaN]);
    const g = curve(["y=x^2\\{y<4\\}"]);
    expect([g(1), g(3)]).toEqual([1, NaN]);
  });

  it("tells the kinds of graph apart", () => {
    expect(plot("explicit", ["x=3"]).axis).toBe("x");
    expect(plot("explicit", ["x=y^2"]).axis).toBe("x");
    expect(plot("implicit", ["x^2+y^2=25"]).f.run(3, 4)).toBe(0);
    expect(plot("polar", ["r=2\\cos(3\\theta)"]).range()).toEqual([0, 2 * Math.PI]);
    expect(plot("polar", ["r=\\theta"]).range()[1]).toBeCloseTo(12 * Math.PI, 9);
    expect(plot("polar", ["r=\\cos\\frac{\\theta}{2}"]).range()[1]).toBeCloseTo(4 * Math.PI, 9);
    expect(plot("polar", ["r=2"]).f.run(1)).toBe(2);
    expect(plot("parametric", ["(\\cos t,\\sin t)"]).range()).toEqual([0, 2 * Math.PI]);
    expect(plot("parametric", ["(t,t^2)\\{-1<t<2\\}"]).range()).toEqual([-1, 2]);
    expect(plot("region", ["y>x^2"]).edges[0]).toMatchObject({ axis: "y", isStrict: true });
    expect(plot("region", ["x^2+y^2\\le25"]).edges[0]).toMatchObject({ axis: null, isStrict: false });
    expect(plot("region", ["x^2\\le y\\le x"]).edges).toHaveLength(2);
    expect(plot("points", ["(1,2)"]).at).toEqual([[1, 2]]);
    expect(plot("points", ["(1,2),(3,4)"]).at).toHaveLength(2);
    expect(plot("shapes", ["\\theta=\\frac{\\pi}{4}"]).shapes[0]!.s).toBe("line");
    expect(plot("implicit", ["|z-1|=2"]).f.run(3, 0)).toBeCloseTo(0, 12);
    expect(plot("roots", ["z^2=-1"]).p).toBe("roots");
    expect(plot("points", ["2+3i"]).at).toEqual([[2, 3]]);
  });

  it("takes what is said of z alone to be about every z, even beside a point that is called z", () => {
    expect(plot("points", ["z=3+4i"]).at).toEqual([[3, 4]]);
    expect(plot("implicit", ["z=3+4i", "|z-1|=2"]).f.run(3, 0)).toBeCloseTo(0, 12);
    expect(plot("region", ["z=3+4i", "|z|<2"]).edges).toHaveLength(1);
    // Anything else goes on using the point, and a number called z is still compared as one.
    expect(value("z=3+4i", "|z|")).toBeCloseTo(5, 12);
    expect(plot("explicit", ["z=2", "y=zx"]).f).toBeDefined();
    expect(last(["z=2", "z>3"]).plots).toEqual([]);
  });

  it("tells surfaces apart in space", () => {
    const space = { dimension: 3 } as const;
    expect(plot("surface", ["z=x^2+y^2"], space).f.run(1, 2)).toBe(5);
    expect(plot("surface", ["x^2+y^2"], space).axis).toBe("z");
    expect(plot("surface", ["x+2y+4z=8"], space).f.run(0, 0)).toBe(2);
    expect(plot("surface", ["y=x^2"], space).axis).toBe("y");
    expect(plot("implicit3", ["x^2+y^2+z^2=25"], space).f.run(3, 4, 0)).toBe(0);
    expect(plot("surface", ["f(x,y)=xy"], space).f.run(2, 3)).toBe(6);
    expect(plot("parametric", ["(\\cos t,\\sin t,t)"], space).f.kind).toBe("point3");
    expect(plot("surface-parametric", ["(\\cos u\\sin v,\\sin u\\sin v,\\cos v)"], space).letters).toEqual(["u", "v"]);
    expect(plot("solid", ["x^2+y^2+z^2\\le4"], space).p).toBe("solid");
    expect(plot("points", ["(1,2,3)"], space).at).toEqual([[1, 2, 3]]);
  });

  it("joins x(t) and y(t) into one curve", () => {
    const [x, y] = graph(["x(t)=3\\cos t", "y(t)=2\\sin t"]).statements;
    expect(x!.plots).toHaveLength(0);
    expect(y!.problem).toBeNull();
    expect((y!.plots[0] as PlotOf<"parametric">).f.run(0)).toEqual([3, 0]);
    expect(last(["y(t)=2\\sin t"]).note).toContain("x(t)");
  });

  it("offers sliders for letters without a value, and never for x or y", () => {
    expect(last(["y=a\\sin(bx+c)"]).problem).toMatchObject({ missing: ["a", "b", "c"], message: "a, b and c have no values yet." });
    expect(last(["y=mx+c", "x^2+y^2=k"]).problem!.missing).toEqual(["k"]);
    expect(last(["(a\\cos t,\\sin t)"]).problem!.missing).toEqual(["a"]);
    expect(last(["x^2+y^2=r^2"]).problem!.missing).toEqual(["r"]);
    expect(last(["a=1", "y=ax"]).problem).toBeNull();
  });

  it("makes a slider of a letter that is given a number", () => {
    expect(last(["a=3"]).slider).toBe(3);
    expect(last(["a=-2.5"]).slider).toBe(-2.5);
    expect(last(["a=3", "b=a+1"])).toMatchObject({ slider: null, value: 4 });
    expect(last(["x^2+y^2=r^2", "r=3"])).toMatchObject({ slider: 3, plots: [] });
    expect(last(["r\\le2", "r=3"]).plots[0]!.p).toBe("polar");
  });

  it("explains what is wrong", () => {
    const message = (...latex: string[]) => last(latex).problem?.message;
    expect(message("a=1", "a=2")).toContain("more than once");
    expect(message("a=b", "b=a")).toContain("through each other");
    expect(message("a=a+1")).toContain("→");
    expect(message("y=(1,2)")).toContain("has to equal a number");
    expect(message("[1,[2]]")).toContain("list");
    expect(message("(1,2)+3")).toContain("can’t be added");
    expect(message("xy")).toContain("isn’t an equation");
    expect(message("f(x)=x", "f(1,2)")).toContain("takes 1 value");
    expect(message("f(x)=f(x)+1", "f(1)")).toContain("without end");
    expect(last(["y="]).problem).toMatchObject({ isUnfinished: true });
    expect(message("a=", "y=ax")).toContain("a");
  });

  it("follows sequences and functions that call themselves", () => {
    expect(value("u_1=1", "u_n=2u_{n-1}+1", "u_{10}")).toBe(1023);
    expect(value("F_1=1", "F_2=1", "F_{n+2}=F_{n+1}+F_n", "F_{50}")).toBe(12586269025);
    expect(value("f(0)=1", "f(n)=nf(n-1)", "f(5)")).toBe(120);
    expect(value("f(n)=\\{n\\le1:1,nf(n-1)\\}", "f(6)")).toBe(720);
    expect(value("u_n=3n+1", "\\sum_{k=1}^{4}u_k")).toBe(34);
    const s = plot("sequence", ["u_1=1", "u_{n+1}=u_n+2"]);
    expect([s.from, s.f(1), s.f(5), s.f(2.5)]).toEqual([1, 1, 9, NaN]);
    expect(value("u_1=1", "u_n=u_{n-1}+1", "u_{20000}")).toBe(20000);
  });

  it("carries functions into each other", () => {
    expect(curve(["f(x)=x^2", "g(x)=f(x+1)", "y=g'(x)"])(2)).toBeCloseTo(6, 10);
    expect(curve(["f(x)=2x+1", "y=f^{-1}(x)"])(7)).toBeCloseTo(3, 9);
    expect(curve(["f(x)=x^3", "y=f''(x)"])(2)).toBeCloseTo(12, 10);
    expect(value("f(x)=x^2", "\\int_0^3f(x)dx")).toBeCloseTo(9, 10);
    expect(value("f(x,y)=x+2y", "f(1,2)")).toBe(5);
  });

  it("keeps to degrees when asked", () => {
    const at = (latex: string) => last([latex], { degrees: true });
    expect(at("\\sin30").value).toBeCloseTo(0.5, 12);
    expect(at("\\arctan1").value).toBeCloseTo(45, 12);
    expect(plot("polar", ["r=\\cos\\theta"], { degrees: true }).range()).toEqual([0, 360]);
    expect(curve(["y=\\frac{d}{dx}\\sin x"], { degrees: true })(0)).toBeCloseTo(Math.PI / 180, 12);
  });

  it("finds complex values only when they are allowed", () => {
    expect(last(["\\sqrt{-4}"]).value).toBe(NaN);
    expect(last(["\\sqrt{-4}"], { complex: true }).value).toEqual({ re: expect.closeTo(0, 12), im: expect.closeTo(2, 12) });
    expect(curve(["y=\\sqrt{x}"], { complex: true })(4)).toBeCloseTo(2, 12);
  });
});

describe("keeping up with changes", () => {
  it("works out only what depends on what changed", () => {
    const engine = graph(["a=1", "b=2", "y=ax", "y=bx", "f(x)=x^2", "f(b)"]);
    const before = engine.statements.map((s) => s.version);
    const program = (engine.statement("2")!.plots[0] as PlotOf<"explicit">).f;
    engine.update(lines("a=5", "b=2", "y=ax", "y=bx", "f(x)=x^2", "f(b)"));
    const after = engine.statements.map((s) => s.version);
    expect(after.map((v, i) => v !== before[i])).toEqual([true, false, true, false, false, false]);
    // The curve isn't compiled again. It reads the new value.
    expect((engine.statement("2")!.plots[0] as PlotOf<"explicit">).f).toBe(program);
    expect(program.run(2)).toBe(10);
  });

  it("notices when a letter changes what it is", () => {
    const engine = graph(["a=1", "2a"]);
    engine.update(lines("a=(1,2)", "2a"));
    expect(engine.statement("1")!.value).toEqual([2, 4]);
    engine.update(lines("a=[1,2]", "2a"));
    expect(engine.statement("1")!.value).toEqual([2, 4]);
    engine.update(lines("", "2a"));
    expect(engine.statement("1")!.problem!.missing).toEqual(["a"]);
    engine.update(lines("a=2", "2a"));
    expect(engine.statement("1")!.value).toBe(4);
  });

  it("carries a new function body everywhere it is used", () => {
    const engine = graph(["f(x)=x", "g(x)=f(x)^2", "g(3)", "g'(3)"]);
    expect([engine.statement("2")!.value, engine.statement("3")!.value]).toEqual([9, 6]);
    engine.update(lines("f(x)=2x", "g(x)=f(x)^2", "g(3)", "g'(3)"));
    expect([engine.statement("2")!.value, engine.statement("3")!.value]).toEqual([36, 24]);
  });

  it("reads a(x+1) again once a becomes a function", () => {
    const engine = graph(["a=2", "a(3)"]);
    expect(engine.statement("1")!.value).toBe(6);
    engine.update(lines("a(x)=x^2", "a(3)"));
    expect(engine.statement("1")!.value).toBe(9);
  });

  it("follows sequences whose rule uses a slider", () => {
    const engine = graph(["k=2", "u_1=1", "u_{n+1}=ku_n", "u_5"]);
    expect(engine.statement("3")!.value).toBe(16);
    engine.update(lines("k=3", "u_1=1", "u_{n+1}=ku_n", "u_5"));
    expect(engine.statement("3")!.value).toBe(81);
  });

  it("draws the same random numbers until asked for others", () => {
    const engine = graph(["\\operatorname{random}(5)"]);
    const first = engine.statement("0")!.value;
    engine.update(lines("\\operatorname{random}(5)", "a=1"));
    expect(engine.statement("0")!.value).toEqual(first);
    engine.update(lines("\\operatorname{random}(5)"), { ...DEFAULT_OPTIONS, seed: 2 });
    expect(engine.statement("0")!.value).not.toEqual(first);
  });

  it("says how a point can be dragged", () => {
    expect(last(["(1,2)"]).movers).toEqual([{ by: "own" }, { by: "own" }]);
    expect(last(["a=1", "b=2", "(a,2b+1)"]).movers).toEqual([{ by: "name", n: "a", perStep: 1 }, { by: "name", n: "b", perStep: expect.closeTo(2, 9) }]);
    expect(last(["a=1", "(a,a^2)"]).movers).toEqual([{ by: "name", n: "a", perStep: 1 }, null]);
  });

  it("holds changes ready for a click", () => {
    expect(last(["a=1", "b=2", "a\\to a+1,b\\to a"]).value).toMatchObject([{ n: "a", value: 2 }, { n: "b", value: 1 }]);
    expect(last(["a=1", "\\{a<5:a\\to a+1\\}"]).value).toMatchObject([{ n: "a", value: 2 }]);
    expect(last(["a=7", "\\{a<5:a\\to a+1\\}"]).value).toEqual([]);
    expect(last(["q\\to1"]).problem!.missing).toEqual(["q"]);
  });
});

describe("tables and fitting", () => {
  const data = (name: string, ...cells: (number | string)[]): LineInput => ({ id: name, kind: "data", name, cells: cells.map(String) });
  const fitted = (latex: string, x: number[], y: number[]) => {
    const engine = new Engine();
    engine.update([{ id: "fit", kind: "line", latex }, data("x_1", ...x), data("y_1", ...y)]);
    const s = engine.statement("fit")!;
    if (s.problem) throw new Error(s.problem.message);
    return { ...s.fit!, plots: s.plots, get: (n: string) => s.fit!.params.find((p) => p.n === n)!.value, engine };
  };

  it("reads columns, with sums in their cells", () => {
    const engine = new Engine();
    engine.update([data("x_1", 1, "1/2", "a", ""), data("y_1", 3, "", 5), { id: "s", kind: "line", latex: "2x_1" }, { id: "a", kind: "line", latex: "a=4" }]);
    expect(engine.statement("s")!.value).toEqual([2, 1, 8]);
    expect(engine.statement("y_1")!.value).toEqual([3, NaN, 5]);
  });

  it("fits a line to known data", () => {
    const { get, r2, r, engine, plots } = fitted("y_1\\sim mx_1+b", [1, 2, 3, 4, 5], [2, 4, 5, 4, 5]);
    expect(get("m")).toBeCloseTo(0.6, 12);
    expect(get("b")).toBeCloseTo(2.2, 12);
    expect(r2).toBeCloseTo(0.6, 12);
    expect(r).toBeCloseTo(Math.sqrt(0.6), 12);
    expect((plots[0] as PlotOf<"explicit">).f.run(10)).toBeCloseTo(8.2, 12);
    engine.update([{ id: "fit", kind: "line", latex: "y_1\\sim mx_1+b" }, data("x_1", 0, 1, 2), data("y_1", 1, 3, 5), { id: "m", kind: "line", latex: "2m" }]);
    expect(engine.statement("m")!.value).toBeCloseTo(4, 12);
  });

  it("fits curves of many kinds", () => {
    const x = [0, 1, 2, 3, 4, 5, 6, 7];
    const q = fitted("y_1\\sim ax_1^2+bx_1+c", x, x.map((v) => 2 * v * v - 3 * v + 1));
    expect([q.get("a"), q.get("b"), q.get("c")]).toEqual([expect.closeTo(2, 10), expect.closeTo(-3, 10), expect.closeTo(1, 9)]);
    expect(q.r2).toBe(1);
    const e = fitted("y_1\\sim ab^{x_1}", x, x.map((v) => 3 * 1.5 ** v));
    expect([e.get("a"), e.get("b")]).toEqual([expect.closeTo(3, 7), expect.closeTo(1.5, 8)]);
    const s = fitted("y_1\\sim a\\sin(bx_1+c)+d", x.concat(8, 9, 10, 11), x.concat(8, 9, 10, 11).map((v) => 2.5 * Math.sin(0.8 * v + 0.4) + 7));
    expect(s.r2).toBeCloseTo(1, 9);
    expect(Math.abs(s.get("a"))).toBeCloseTo(2.5, 6);
    const p = fitted("y_1\\sim ax_1^b", x.slice(1), x.slice(1).map((v) => 4 * v ** 1.7));
    expect(p.get("b")).toBeCloseTo(1.7, 7);
    const l = fitted("y_1\\sim a+b\\ln x_1", x.slice(1), x.slice(1).map((v) => 1 + 2 * Math.log(v)));
    expect(l.get("b")).toBeCloseTo(2, 10);
    const g = fitted("y_1\\sim\\frac{L}{1+Ae^{-kx_1}}", x, x.map((v) => 100 / (1 + 20 * Math.exp(-1.1 * v))));
    expect(g.get("L")).toBeCloseTo(100, 4);
  });
});

describe("studying a curve", () => {
  const about = (study: string, latex: string, fields: Record<string, string>, option = "", other = "", options: Partial<Options> = {}) => {
    const engine = new Engine();
    engine.update([...lines(latex, other), { id: "s", kind: "study", study: study as "tangent", of: "0", with: "1", option, fields }], { ...DEFAULT_OPTIONS, ...options });
    const s = engine.statement("s")!;
    if (s.problem) throw new Error(s.problem.message);
    return { plots: s.plots, get: (label: string) => { const r = s.readings.find((x) => x.label === label)!; return r.latex ?? (r.value as number); } };
  };

  it("finds tangents and normals", () => {
    const t = about("tangent", "y=x^2", { a: "2" });
    expect([t.get("Gradient"), t.get("Equation")]).toEqual([4, "y=4x-4"]);
    expect(about("normal", "y=x^2", { a: "2" }).get("Gradient")).toBeCloseTo(-0.25, 12);
    expect(about("tangent", "x^2+0y=y", { a: "1" }).get("Equation")).toBe("y=2x-1");
    expect(about("tangent", "(\\cos t,\\sin t)", { a: "\\frac{\\pi}{2}" }).get("Equation")).toBe("y=1");
    expect(about("tangent", "x=y^2", { a: "0" }).get("Equation")).toBe("x=0");
  });

  it("measures areas and sums", () => {
    const a = about("area", "y=x^3", { a: "-1", b: "2" });
    expect([a.get("Integral"), a.get("Area")]).toEqual([expect.closeTo(3.75, 9), expect.closeTo(4.25, 9)]);
    expect(about("between", "y=x", { a: "0", b: "1" }, "", "y=x^2").get("Area between")).toBeCloseTo(1 / 6, 10);
    expect(about("sum", "y=x^2", { a: "0", b: "3", n: "3" }, "left").get("Sum")).toBe(5);
    expect(about("sum", "y=x^2", { a: "0", b: "3", n: "3" }, "right").get("Sum")).toBe(14);
    expect(about("sum", "y=x^2", { a: "0", b: "3", n: "3" }, "trapezium").get("Sum")).toBe(9.5);
    expect(about("sum", "y=x^2", { a: "0", b: "3", n: "3" }, "middle").get("Sum")).toBe(8.75);
    expect(about("area", "r=2", {}).get("Area swept out")).toBeCloseTo(4 * Math.PI, 8);
    expect(about("area", "(3\\cos t,2\\sin t)", {}).get("Area enclosed")).toBeCloseTo(6 * Math.PI, 8);
  });

  it("finds limits, lengths, motion and volumes", () => {
    const l = about("limit", "y=\\frac{|x|}{x}", { a: "0" });
    expect([l.get("From the left"), l.get("From the right"), l.get("Limit")]).toEqual([-1, 1, NaN]);
    expect(about("length", "y=x", { a: "0", b: "1" }).get("Length")).toBeCloseTo(Math.SQRT2, 10);
    const m = about("motion", "(3\\cos t,3\\sin t)", { a: "0" });
    expect([m.get("Speed"), m.get("Velocity")]).toEqual([3, "\\left(0,\\ 3\\right)"]);
    expect(about("revolve", "y=x", { a: "0", b: "3" }, "x").get("Volume")).toBeCloseTo(9 * Math.PI, 8);
    expect(about("derivative", "y=x^3", {}).get("Derivative")).toBe("3x^{2}");
    expect((about("accumulate", "y=2x", { a: "0" }).plots[0] as PlotOf<"explicit">).f.run(3)).toBeCloseTo(9, 9);
  });
});
