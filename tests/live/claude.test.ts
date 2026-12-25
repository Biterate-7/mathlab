import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Transport } from "@/lib/commands/agent";
import { CommandCenter } from "@/lib/commands/center";
import { getBlockPlainText } from "@/lib/notebook/block-definitions";
import { askClaude, checkService } from "@/server/ai/claude";
import { math, notebook } from "../unit/command-kit";

/** Whether the real model chooses the right actions: the acceptance scenarios, with real maths and a real notebook. */
const transport: Transport = (request, signal) => askClaude(request, signal);

async function live() {
  const nb = await notebook();
  const center = new CommandCenter({ api: nb.api, math, transport });
  const run = (instruction: string, selectedId: string | null = null) => center.submit(instruction, { notebookId: nb.notebookId, pageId: nb.pageId, selectedId });
  return { ...nb, center, run, last: () => center.store.getState().entries.at(-1)! };
}

beforeAll(async () => {
  const service = await checkService();
  if (service.status !== "ready") throw new Error(`Claude can’t be reached: ${service.message}`);
});

describe.concurrent("with the real model", () => {
  it("A–C: differentiates the selection, plots the derivative, explains it", async () => {
    const nb = await live();
    const f = nb.equation("f(x)=x^3-3x");
    expect(await nb.run("Differentiate this", f)).toBe(true);
    const made = nb.blocks()[1]!;
    expect(getBlockPlainText(made)).toMatch(/3x\^\{?2\}?-3/);
    expect(made.links).toEqual([{ relation: "derived-from", blockId: f }]);
    expect(await nb.run("Plot it")).toBe(true);
    expect(nb.only("graph")[0]!.content.expressions.some((e) => /3x\^\{?2\}?-3/.test(e.latex))).toBe(true);
    expect(await nb.run("Explain why the derivative has that form")).toBe(true);
    expect(nb.last().explanation).toBeTruthy();
    expect(nb.blocks()).toHaveLength(3);
  });

  it("D: asks which of three functions is meant", async () => {
    const nb = await live();
    const ids = ["f(x)=x^2+1", "g(x)=\\sin(x)", "h(x)=e^x"].map(nb.equation);
    const running = nb.run("Differentiate this");
    await vi.waitFor(() => expect(nb.last().status).toBe("asking"), { timeout: 90_000 });
    expect(nb.blocks()).toHaveLength(3);
    nb.center.answer("the second one");
    expect(await running).toBe(true);
    expect(nb.only("equation").some((b) => b.links[0]?.blockId === ids[1])).toBe(true);
  });

  it("E: finds and classifies stationary points, then shows them", async () => {
    const nb = await live();
    const f = nb.equation("f(x)=x^3-3x");
    await nb.run("Find the stationary points", f);
    await nb.run("Classify them");
    expect(nb.last().message).toMatch(/max/i);
    await nb.run("Plot the function and show the points");
    expect(nb.only("graph").at(-1)!.content.expressions).toHaveLength(3);
  });

  it("F–G: integrates from words, and is honest about what it can't do", async () => {
    const nb = await live();
    await nb.run("Integrate x squared");
    expect(getBlockPlainText(nb.blocks()[0]!)).toContain("x^3");
    const before = nb.blocks().length;
    await nb.run("Solve the differential equation y' = y");
    expect(nb.last().status).toBe("done");
    expect(nb.blocks()).toHaveLength(before);
  });

  it("creates a solid, then changes that one", async () => {
    const nb = await live();
    await nb.run("Create a sphere with radius 4");
    expect(nb.only("visualisation")).toMatchObject([{ content: { figure: { shape: "sphere", radius: 4 } } }]);
    await nb.run("Change its radius to 6");
    expect(nb.only("visualisation")).toMatchObject([{ content: { figure: { shape: "sphere", radius: 6 } } }]);
  });

  it("changes the number of rectangles and nothing else", async () => {
    const nb = await live();
    await nb.run("Show the area under this from 0 to 2 using 10 left rectangles", nb.equation("f(x)=x^2"));
    const { id, content } = nb.only("visualisation")[0]!;
    await nb.run("Make it 100 rectangles");
    expect(nb.only("visualisation")).toEqual([expect.objectContaining({ id, content: { ...content, figure: { ...content.figure, strips: 100 } } })]);
  });

  it("follows a correction", async () => {
    const nb = await live();
    const [f, g] = ["f(x)=x^2", "g(x)=x^5"].map(nb.equation);
    await nb.run("Differentiate this", f);
    await nb.run("No, I meant the second function");
    expect(nb.only("equation").some((b) => b.links.some((l) => l.blockId === g))).toBe(true);
  });
});
