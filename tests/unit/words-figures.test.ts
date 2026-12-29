import { describe, expect, it } from "vitest";
import type { Figure } from "@/lib/notebook/figures";
import { words } from "./words-kit";

async function after(...lines: string[]) {
  const s = await words();
  for (const line of lines) await s.write(line);
  return { ...s, figures: (): Figure[] => s.only("visualisation").map((b) => b.content.figure) };
}
/** The figure these lines leave on the page. */
const figure = async (...lines: string[]): Promise<Figure> => {
  const s = await after(...lines);
  expect(s.figures(), s.state().notice?.message).toHaveLength(1);
  return s.figures()[0]!;
};
const problem = async (...lines: string[]) => (await after(...lines)).state().notice?.message;

describe("solids", () => {
  it.each([
    ["Create a sphere with radius 4", { shape: "sphere", radius: 4 }],
    ["draw a cone with a height of 3 and a diameter of 4", { shape: "cone", height: 3, radius: 2 }],
    ["make a 3 by 4 by 5 cuboid", { shape: "cuboid", length: 3, width: 4, height: 5 }],
    ["draw a cube of side 3 cut in half", { shape: "cube", width: 3, section: 1.5 }],
    ["what’s the volume of a cylinder with radius 2 and height 7", { shape: "cylinder", radius: 2, height: 7 }],
  ])("%s", async (line, expected) => {
    expect(await figure(line)).toMatchObject({ kind: "solid", ...expected });
  });
  it("says which sizes it chose", async () => {
    const s = await after("draw a cylinder");
    expect(s.state().notice).toMatchObject({ kind: "info", message: expect.stringMatching(/chose 2 and 4 for its radius and height/) });
  });
  it.each([
    [["make it bigger"], { shape: "sphere", radius: 6 }],
    [["change its radius to 7"], { radius: 7 }],
    [["double the radius"], { radius: 8 }],
    [["turn it into a cylinder with height 5"], { shape: "cylinder", radius: 4, height: 5 }],
    [["make it a cone", "cut it in half", "make it twice as tall"], { shape: "cone", height: 8, section: 4 }],
    [["cut it at 2", "remove the cut"], { section: null }],
    [["turn it 45 degrees about the z axis"], { rotation: [0, 0, 45] }],
  ])("a sphere of radius 4, then %s", async (lines, expected) => {
    expect(await figure("Create a sphere with radius 4", ...lines)).toMatchObject(expected);
  });
  it("refuses what the shape doesn’t have, and changes nothing", async () => {
    const s = await after("Create a sphere with radius 4", "make it 6 tall");
    expect(s.state().notice?.message).toBe("A sphere has no height. It has a radius.");
    expect(s.figures()[0]).toMatchObject({ radius: 4 });
    expect(await problem("Create a sphere with radius 4", "cut it at 20")).toMatch(/between 0 and 8/);
    expect(await problem("Create a sphere with radius 4", "use 20 rectangles")).toMatch(/3D solid, which has no rectangles/);
    expect(await problem("Create a sphere with radius 5000")).toMatch(/Sizes can be from/);
  });
  it("can be undone", async () => {
    const s = await after("Create a sphere with radius 4", "make it bigger");
    s.session.undo();
    expect(s.figures()[0]).toMatchObject({ radius: 4 });
    s.session.undo();
    expect(s.figures()).toEqual([]);
  });
});

describe("areas and rectangles", () => {
  it("draws them, and changes only what is asked for", async () => {
    const s = await after("show the area under x squared from 0 to 2 with 10 rectangles");
    expect(s.figures()[0]).toMatchObject({ kind: "area", expression: "x^2", from: "0", to: "2", method: "midpoint", strips: 10 });
    await s.write("Make it 100 rectangles");
    expect(s.figures()[0]).toMatchObject({ method: "midpoint", strips: 100, from: "0", to: "2" });
    await s.write("use left rectangles");
    await s.write("use 50 rectangles");
    expect(s.figures()[0]).toMatchObject({ method: "left", strips: 50 });
    await s.write("change the upper limit to 3");
    await s.write("change the function to x cubed");
    expect(s.figures()[0]).toMatchObject({ expression: "x^3", from: "0", to: "3" });
    await s.write("hide the rectangles");
    expect(s.figures()[0]).toMatchObject({ method: "none" });
  });
  it("chooses limits where the curve meets the axis, and says so", async () => {
    const s = await after("4 minus x squared", "show the area under this");
    expect(s.figures()[0]).toMatchObject({ from: "-2", to: "2" });
    expect(s.state().notice).toMatchObject({ kind: "info", message: expect.stringContaining("from $-2$ to $2$") });
  });
  it("takes them from an integral", async () => {
    expect(await figure("\\int_{0}^{1}x^3\\,dx", "visualise this")).toMatchObject({ kind: "area", expression: "x^3", from: "0", to: "1" });
  });
  it("won’t draw more than can be told apart", async () => {
    expect(await problem("show the area under x squared from 0 to 2", "use 5000 rectangles")).toMatch(/from 1 to 1000/);
  });
});

describe("solids of revolution", () => {
  it("turns a curve, then changes how", async () => {
    const s = await after("x squared", "Rotate this about the x axis", "make it from 0 to 3", "about the y axis instead", "turn it 180 degrees");
    expect(s.figures()).toMatchObject([{ kind: "revolution", expression: "x^2", from: "0", to: "3", axis: "y", angle: 180 }]);
    expect(s.only("visualisation")[0]!.links).toEqual([{ relation: "visualises", blockId: s.blocks()[0]!.id }]);
  });
  it("turns the region that is drawn", async () => {
    const s = await after("show the area under x squared from 0 to 1", "rotate this about the x axis");
    expect(s.figures()[1]).toMatchObject({ kind: "revolution", from: "0", to: "1" });
  });
});

describe("sums and surfaces", () => {
  it("draws a sum, in any of its views", async () => {
    const s = await after("visualise the sum of k squared from 1 to 10");
    expect(s.figures()[0]).toMatchObject({ kind: "summation", term: "k^2", from: 1, to: 10, view: "terms" });
    await s.write("show it as shapes");
    expect(s.figures()[0]).toMatchObject({ view: "geometric" });
    await s.write("show 20 terms");
    expect(s.figures()[0]).toMatchObject({ to: 20 });
  });
  it("won’t make shapes of a sum that has none", async () => {
    expect(await problem("visualise the sum of one over k from 1 to 10", "show it as shapes")).toMatch(/no picture made of shapes/);
  });
  it("draws anything in x and y with depth", async () => {
    expect(await figure("plot z equals x squared plus y squared", "cut it at 2")).toMatchObject({ kind: "surface", expression: "x^2+y^2", slice: { axis: "z", at: 2 } });
    expect(await figure("draw sine x times cosine y as a surface")).toMatchObject({ kind: "surface" });
  });
});

describe("which figure is meant", () => {
  it("is the only one that suits the change", async () => {
    const s = await after("show the area under x squared from 0 to 2", "draw a sphere with radius 2", "use 20 rectangles");
    expect(s.figures()).toMatchObject([{ kind: "area", strips: 20, method: "midpoint" }, { kind: "solid", radius: 2 }]);
  });
  it("is asked about when there are several", async () => {
    const s = await after("draw a sphere with radius 2", "draw a cone with radius 1 and height 2");
    s.select(null);
    await s.write("make it bigger");
    expect(s.pending()).toMatchObject([{ reason: "choose", chosen: null }]);
    s.session.choose(s.state().proposals[0]!.id, 1);
    await s.session.accept(s.state().proposals[0]!.id);
    expect(s.figures()).toMatchObject([{ radius: 2 }, { radius: 1.5, height: 3 }]);
  });
  it("needs one", async () => {
    expect(await problem("make it 100 rectangles")).toMatch(/no figure on this page/);
    expect(await problem("play it")).toMatch(/no figure on this page/);
  });
});
