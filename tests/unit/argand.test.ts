import { describe, expect, it } from "vitest";
import { parseExpression } from "@/lib/math/evaluate";
import { createPlot, looksComplex, looksGraphable, type Plot } from "@/lib/math/plot";
import { shapeLatex, shapeOf } from "@/lib/shape";
import { createGraphExpression } from "@/lib/notebook/block-definitions";
import { createBlock } from "@/lib/notebook/factory";
import { DEFAULT_SETTINGS, type BlockOf } from "@/lib/notebook/model";
import { workOutGraph } from "@/lib/visualisation/graph-scene";
import { math, words } from "./words-kit";

const L = String.raw;
const WINDOW = { left: -10, right: 10, bottom: -6, top: 6 };

function jsonOf(latex: string) {
  const parsed = parseExpression({ latex });
  if (parsed.status !== "parsed") throw new Error(`${latex} wasn't read: ${JSON.stringify(parsed)}`);
  return parsed.json;
}
function plot(latex: string): Plot {
  const result = createPlot(jsonOf(latex));
  if (result.status !== "plot") throw new Error(`${latex}: ${result.issue.message}`);
  return result.plot;
}
function problem(latex: string): string {
  const result = createPlot(jsonOf(latex));
  return result.status === "issue" ? result.issue.message : `drawn as ${result.plot.kind}`;
}
/** How far from holding an equation is at a place. NaN where nothing is drawn. */
function at(latex: string, x: number, y: number): number {
  const p = plot(latex);
  if (p.kind === "implicit") return p.f(x, y);
  if (p.kind === "y-of-x") return p.f(x) - y;
  if (p.kind === "x-of-y") return p.f(y) - x;
  throw new Error(`${latex} is a ${p.kind}`);
}

describe("complex numbers on a graph", () => {
  it.each([
    ["3+4i", 3, 4],
    [L`3+4\imaginaryI`, 3, 4],
    ["i", 0, 1],
    ["-2i", 0, -2],
    ["5i-2", -2, 5],
    ["z=3-4i", 3, -4],
    ["z_1=1+i", 1, 1],
    ["w=2-i", 2, -1],
    ["z=5", 5, 0],
    ["(1+i)^2", 0, 2],
    ["i^{-1}", 0, -1],
    ["3i^2", -3, 0],
    ["i(2+i)", -1, 2],
    [L`\frac{1+i}{1-i}`, 0, 1],
    [L`\overline{3+4i}`, 3, -4],
    [L`z=|3+4i|`, 5, 0],
    [L`z=2(\cos\frac{\pi}{3}+i\sin\frac{\pi}{3})`, 1, Math.sqrt(3)],
    [L`z=2e^{i\pi/3}`, 1, Math.sqrt(3)],
    [L`2\exponentialE^{\frac{\imaginaryI\pi}{3}}`, 1, Math.sqrt(3)],
    [L`z=\sqrt{-4}`, 0, 2],
    [L`z=1+\sqrt{-4}`, 1, 2],
    [L`\sqrt{i}`, Math.SQRT1_2, Math.SQRT1_2],
  ])("draws %s as a point", (latex, x, y) => {
    const p = plot(latex);
    if (p.kind !== "point") throw new Error(`${latex} is a ${p.kind}`);
    expect(p.x).toBeCloseTo(x, 12);
    expect(p.y).toBeCloseTo(y, 12);
  });

  it.each<[latex: string, on: [number, number][], off: [number, number][]]>([
    ["|z|=2", [[2, 0], [0, -2]], [[1, 0]]],
    [L`\left|z-(1+2i)\right|=3`, [[4, 2], [1, -1]], [[0, 0]]],
    ["|z-1|=|z+i|", [[1, -1], [-3, 3]], [[1, 1]]],
    ["|z-1|+|z+1|=4", [[2, 0], [0, Math.sqrt(3)]], [[0, 2]]],
    [L`z\overline{z}=4`, [[0, 2]], [[1, 1]]],
    [L`\Re(z)=2`, [[2, 5]], [[1, 0]]],
    [L`\operatorname{Re}z=2`, [[2, 5]], [[1, 0]]],
    [L`\operatorname{\mathrm{Re}}\left(z\right)=-4`, [[-4, 1]], [[1, 0]]],
    [L`\operatorname{Im}(z^2)=2`, [[1, 1], [-1, -1]], [[1, -1]]],
    [L`\arg(z)=\frac{\pi}{4}`, [[1, 1], [5, 5]], [[1, 2]]],
    [L`\arg(z-1-i)=\frac{2\pi}{3}`, [[0, 1 + Math.sqrt(3)]], [[0, 0]]],
    [L`\arg(z)=-\frac{\pi}{2}`, [[0, -3]], []],
    [L`\arg(z)=\pi`, [[-3, 0]], []],
    [L`\arg(iz)=\pi`, [[0, 3]], []],
    [L`\arg\left(\frac{z-1}{z+1}\right)=\frac{\pi}{4}`, [[0, 1 + Math.SQRT2]], [[0, 1]]],
  ])("draws %s as a curve", (latex, on, off) => {
    for (const [x, y] of on) expect(at(latex, x, y), `${x}, ${y}`).toBeCloseTo(0, 9);
    for (const [x, y] of off) expect(at(latex, x, y), `${x}, ${y}`).not.toBeCloseTo(0, 2);
  });

  it("draws an argument on one side only, with no line where angles start again", () => {
    expect(at(L`\arg(z)=\frac{\pi}{4}`, -1, -1)).toBeNaN();
    expect(at(L`\arg(z)=-\frac{\pi}{2}`, 0, 3)).toBeNaN();
    expect(at(L`\arg(z)=\pi`, 3, 0)).toBeNaN();
    // The rest of that circle, below the real axis.
    expect(at(L`\arg\left(\frac{z-1}{z+1}\right)=\frac{\pi}{4}`, 0, 1 - Math.SQRT2)).toBeNaN();
  });

  it.each([
    ["z^2=-1", "Both sides have to be real"],
    ["z=a+bi", "a has no value"],
    ["z^2", "as an equation"],
    [L`z=\frac{1}{0}+i`, "no defined value"],
    [L`\arg(z)=7`, "No number has this argument"],
    ["y=ix", "Complex numbers are graphed on their own"],
    ["|3+4i|=5", "without z"],
    ["|z|<2", "Inequalities"],
  ])("explains why %s can’t be drawn", (latex, message) => expect(problem(latex)).toContain(message));

  it("leaves everything else as it was", () => {
    expect(plot("f(z)=z^2").kind).toBe("y-of-x");
    expect(plot(L`\sum_{i=1}^{3}i`).kind).toBe("y-of-x");
    expect(plot("5").kind).toBe("y-of-x");
  });

  it("offers graphing where it makes sense", () => {
    expect(["3+4i", L`3+4\imaginaryI`, "z=3+4i", "z_1=2i", "|z-1|=2", L`\arg(z)=\frac{\pi}{4}`, L`\operatorname{Re}(z)=2`, L`2e^{i\pi}`].filter((l) => !looksComplex(l))).toEqual([]);
    expect(["a+b", "5", "z", "x=2", L`\sin(2)`, L`\sum_{i=1}^{3}i`, "f(z)=z^2", "x=i,x=-i", "a+bi"].filter((l) => looksComplex(l) || (l.startsWith("|") && looksGraphable(l)))).toEqual([]);
  });

  it("can be dragged, and stays a complex number", () => {
    const moved = (latex: string, x: number, y: number) => {
      const next = shapeOf(jsonOf(latex), WINDOW)!.drag("point", { x, y }, WINDOW);
      const written = shapeLatex(next);
      const p = plot(written);
      expect(p, written).toMatchObject({ kind: "point", x, y });
      return written;
    };
    expect(moved("3+4i", 2, -1)).toBe("2-i");
    expect(moved("z=3+4i", 2, 3)).toBe("z=2+3i");
    moved("3+4i", 3, 0);
    moved("3+4i", 0, 2);
    moved("3+4i", 0, 0);
    expect(shapeOf(jsonOf("|z-1|=|z+i|"), WINDOW)).toBeNull();
  });
});

describe("complex numbers asked for in words", () => {
  const drawn = async (...said: string[]) => {
    const page = await words();
    for (const text of said) await page.write(text);
    await page.settled();
    return page.only("graph").at(-1)?.content.expressions.map((e) => e.latex) ?? page.state().notice?.message;
  };
  it.each([
    ["plot arg(z) = pi/4", L`\arg(z)=\frac{\pi}{4}`],
    ["draw arg z = pi/4", L`\arg(z)=\frac{\pi}{4}`],
    ["plot arg(z - 1) = pi/3", L`\arg(z-1)=\frac{\pi}{3}`],
    ["plot Re(z) = 2", L`\operatorname{Re}(z)=2`],
    ["graph Im(z) = -1", L`\operatorname{Im}(z)=-1`],
    ["plot |z - 1| = |z + i|", "|z-1|=|z+i|"],
  ])("%s", async (said, latex) => {
    expect(await drawn(said)).toEqual([latex]);
    expect(["implicit", "y-of-x", "x-of-y"]).toContain(plot(latex).kind);
  });
  it("draws several together", async () => {
    expect(await drawn("plot 1 + i and 2 - 3i")).toEqual(["1+i", "2-3i"]);
    expect(await drawn("plot 3 + 4i", "add |z| = 5 to the graph")).toEqual(["3+4i", "|z|=5"]);
  });
  it("still draws surfaces, and says what it can’t do", async () => {
    const page = await words();
    await page.write("plot z = x^2 + y^2");
    await page.settled();
    expect(page.only("visualisation")).toHaveLength(1);
    expect(await drawn("draw the locus of points equidistant from two lines")).toContain("from its equation");
    expect(await drawn("plot z")).toContain("no expression on this page");
  });
});

it("is drawn the same way for printing", async () => {
  const { content } = createBlock("page", { type: "graph" }, DEFAULT_SETTINGS) as BlockOf<"graph">;
  const expressions = [L`\arg\left(\frac{z-1}{z+1}\right)=\frac{\pi}{4}`, "3+4i"].map((latex) => createGraphExpression(latex));
  const { key, draw } = await workOutGraph({ ...content, expressions }, math);
  expect(key.map((k) => k.problem)).toEqual([null, null]);
  const { items } = draw(600, 360);
  expect(items.filter((i) => i.kind === "circle")).toHaveLength(1);
  const arc = items.flatMap((i) => (i.kind === "path" && i.stroke === key[0]!.color ? i.lines : []));
  expect(arc.length).toBeGreaterThan(20);
  // All of it is above the real axis, which is halfway down.
  expect(Math.max(...arc.flat().map(([, y]) => y))).toBeLessThan(180 + 3);
});
