import { readFile } from "node:fs/promises";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { add, board, expectDrawn, expectNotDrawn, latexIn, line, lines, paste, placeOf, pressLine, reload, saved, start, watchForErrors, writeLines } from "./helpers";

/** What the graphing engine can do, on a graph in a page. */

async function newGraph(page: Page): Promise<Locator> {
  await start(page);
  const graph = await add(page, "Graph");
  await expect(line(graph, 1).locator("math-field")).toBeFocused();
  return graph;
}

test("curves follow sliders, which play, undo and survive a reload", async ({ page }) => {
  const errors = watchForErrors(page);
  const graph = await newGraph(page);
  await writeLines(page, "y=ax^2");
  // The caret is still in the power, so the rest comes after leaving it.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("+b");
  const row = line(graph, 1);
  await expect(row.getByRole("button", { name: "Create slider for a" })).toBeVisible();
  await expect(row.getByRole("button", { name: "Create slider for x" })).toHaveCount(0);
  await row.getByRole("button", { name: "All" }).click();
  await expect(lines(graph)).toHaveCount(3);
  await expectDrawn(graph, "blue", 2, 5);

  const a = page.getByRole("slider", { name: "a", exact: true });
  await a.focus();
  await page.keyboard.press("Home");
  await expect(a).toHaveAttribute("aria-valuetext", "−10");
  await expectDrawn(graph, "blue", 0.5, -1.5);
  await expectNotDrawn(graph, "blue", 2, 5);

  await page.getByRole("button", { name: "Play b" }).click();
  const b = page.getByRole("slider", { name: "b", exact: true });
  const first = await b.getAttribute("aria-valuetext");
  await expect(b).not.toHaveAttribute("aria-valuetext", first!);
  await page.getByRole("button", { name: "Pause b" }).click();
  const stopped = await b.getAttribute("aria-valuetext");
  await page.waitForTimeout(300);
  expect(await b.getAttribute("aria-valuetext")).toBe(stopped);

  await graph.getByRole("button", { name: "Undo" }).click();
  await expect(a).not.toHaveAttribute("aria-valuetext", "−10");
  await graph.getByRole("button", { name: "Redo" }).click();
  await expect(a).toHaveAttribute("aria-valuetext", "−10");

  const played = await b.getAttribute("aria-valuetext");
  await reload(page);
  await expect(lines(graph)).toHaveCount(3);
  await expect(a).toHaveAttribute("aria-valuetext", "−10");
  await expect(b).toHaveAttribute("aria-valuetext", played!);
  expect(errors).toEqual([]);
});

test("draws each kind of line where it belongs, and nothing across a break", async ({ page }) => {
  const errors = watchForErrors(page);
  const graph = await newGraph(page);
  await paste(page, ["x^2+y^2=25", "y=1/x", "r=2cos(3θ)", "(7+cos(t), 5+sin(t))", "y={x<-6: -x-12, x>=-6: x}", "y>x+8"].join("\n"));
  await expect(lines(graph)).toHaveCount(6);
  await expectDrawn(graph, "blue", 3, 4);
  await expectDrawn(graph, "blue", -5, 0);
  await expectDrawn(graph, "orange", 0.5, 2);
  await expectDrawn(graph, "orange", -0.5, -2);
  await expectNotDrawn(graph, "orange", 0, 3);
  await expectNotDrawn(graph, "orange", 0, -3);
  await expectDrawn(graph, "green", 2, 0);
  await expectDrawn(graph, "violet", 8, 5);
  await expectDrawn(graph, "violet", 7, 4);
  await expectDrawn(graph, "ochre", -7, -5);
  await expectNotDrawn(graph, "ochre", -6, -3);
  expect(errors).toEqual([]);
});

test("explains mistakes and carries on", async ({ page }) => {
  const errors = watchForErrors(page);
  const graph = await newGraph(page);
  await paste(page, "y=sin(\ny=foo(x)\n1/0\ny=x");
  await expect(lines(graph)).toHaveCount(4);
  await expect(line(graph, 1).getByRole("note")).toBeVisible();
  await expect(line(graph, 3)).toContainText("undefined");
  await expectDrawn(graph, "violet", 3, 3);
  expect(errors).toEqual([]);
});

test("a point can be dragged, or moved from the keyboard, and what depends on it follows", async ({ page }) => {
  const errors = watchForErrors(page);
  const graph = await newGraph(page);
  await paste(page, "A=(1,2)\nB=(4,6)\ndistance(A,B)");
  await expect(line(graph, 3)).toContainText("5");
  const from = await placeOf(graph, 1, 2);
  const to = await placeOf(graph, 4, 2);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, to.y + 4, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await latexIn(line(graph, 1)))[0]).toMatch(/^A=\\left\((3\.9|4|4\.0)\d*,(1\.9|2|2\.0)\d*\\right\)$/);

  const handle = page.getByRole("button", { name: /^Point B at/ });
  await handle.focus();
  for (let i = 0; i < 3; i += 1) await page.keyboard.press("ArrowUp");
  await expect(handle).not.toHaveAccessibleName(/\(4, 6\)/);
  await expect(line(graph, 3)).not.toHaveText(/=5$/);
  expect(errors).toEqual([]);
});

test("a pasted table is plotted, fitted and described", async ({ page }) => {
  const errors = watchForErrors(page);
  const graph = await newGraph(page);
  await paste(page, "1\t3\n2\t5\n3\t7\n4\t9");
  await expect(page.getByLabel("Row 4, column 2")).toHaveValue("9");
  await page.getByRole("button", { name: "Fit a curve" }).click();
  await page.getByRole("button", { name: /^Linear/ }).click();
  const fit = line(graph, 2);
  await expect(fit).toContainText("R²");
  await expect.poll(async () => (await fit.textContent())!.replace(/\s/g, "")).toMatch(/m=2.*b=1/);
  await page.getByRole("button", { name: "Statistics" }).click();
  await expect(line(graph, 1)).toContainText("Mean");
  // The line changes with the numbers.
  await page.getByLabel("Row 4, column 2").fill("30");
  await expect.poll(async () => (await fit.textContent())!.replace(/\s/g, "")).not.toMatch(/m=2b/);
  expect(errors).toEqual([]);
});

test("finds what matters about a curve, and adds a tangent and an area", async ({ page }) => {
  const errors = watchForErrors(page);
  const graph = await newGraph(page);
  await writeLines(page, "y=x^2");
  await page.getByRole("button", { name: "Analysis" }).click();
  const panel = page.getByRole("complementary", { name: "Analysis" });
  await expect(panel).toContainText("Minimum");
  await expect(panel).toContainText("(0, 0)");
  await panel.getByRole("button", { name: "Tangent" }).click();
  // Where the panel had taken the place of the list, it makes way for the new line.
  await expect(panel).toHaveCount(0);
  const tangent = line(graph, 2);
  await tangent.getByLabel("At", { exact: true }).fill("2");
  await expect.poll(async () => (await tangent.textContent())!.replace(/\s/g, "")).toMatch(/y=4x[−-]4/);
  await page.getByRole("button", { name: "Analysis" }).click();
  await panel.getByRole("button", { name: "Area under it" }).click();
  await expect(page.locator("[data-line]", { hasText: "Area under it" })).toContainText("9");
  expect(errors).toEqual([]);
});

test("how a slider moves can be set, and is remembered", async ({ page }) => {
  const errors = watchForErrors(page);
  const graph = await newGraph(page);
  await paste(page, "y=ax+b+c\na=1\nb=2\nc=3");
  await expect(lines(graph)).toHaveCount(4);
  await graph.getByLabel("Smallest a").fill("0");
  await graph.getByLabel("Largest a").fill("4");
  await page.keyboard.press("Enter");
  const a = graph.getByRole("slider", { name: "a", exact: true });
  await expect(a).toHaveAttribute("max", "4");
  await graph.getByRole("button", { name: "How a moves" }).click();
  await page.getByLabel("Step", { exact: true }).fill("0.5");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await a.focus();
  await page.keyboard.press("ArrowRight");
  await expect(a).toHaveAttribute("aria-valuetext", "1.5");
  // The others stay where they were.
  await expect(graph.getByRole("slider", { name: "b", exact: true })).toHaveAttribute("aria-valuetext", "2");
  await expectDrawn(graph, "blue", 0, 5);
  await reload(page);
  await expect(a).toHaveAttribute("aria-valuetext", "1.5");
  await expect(a).toHaveAttribute("max", "4");
  await a.focus();
  await page.keyboard.press("ArrowRight");
  await expect(a).toHaveAttribute("aria-valuetext", "2");
  expect(errors).toEqual([]);
});

test("a link, a file and an image all carry the graph", async ({ page, context }) => {
  const errors = watchForErrors(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const graph = await newGraph(page);
  await paste(page, "y=ax\na=2");
  await expect(lines(graph)).toHaveCount(2);
  await graph.getByRole("button", { name: "Graph settings" }).click();
  await graph.getByLabel("Name of the graph").fill("Shared line");
  await saved(page);
  const share = async (item: RegExp) => {
    await graph.getByRole("button", { name: "Share and export" }).click();
    await page.getByRole("menuitem", { name: item }).click();
  };

  await share(/^Copy link/);
  await expect(page.getByText(/^Link copied/)).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  // It opens as a page of its own, once, and so does a link from when graphs had an address of their own.
  for (const address of [link, link.replace("/#", "/g/shared#")]) {
    const other = await context.newPage();
    await other.goto(address);
    await other.waitForURL(/\/n\/[^#]*$/);
    await expect(other.getByLabel("Page title")).toHaveValue("Shared line");
    const shared = other.locator("[data-block-type=graph]");
    await expect(shared).toHaveCount(1);
    await expectDrawn(shared, "blue", 2, 4);
    await saved(other);
    await other.reload();
    await expect(shared).toHaveCount(1);
    await other.close();
  }

  const saving = page.waitForEvent("download");
  await share(/^Save as a file/);
  const file = await (await saving).path();
  expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject({ kind: "mathlab-graph", graph: { title: "Shared line" } });

  await share(/^Save as an image/);
  const picture = page.waitForEvent("download");
  await page.getByRole("radio", { name: /^SVG/ }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const svg = await readFile(await (await picture).path(), "utf8");
  expect(svg).toMatch(/^<svg/);
  expect(svg).toContain("<title>Shared line</title>");
  expect(svg).not.toMatch(/NaN|undefined/);
  expect(errors).toEqual([]);
});

test("a link made to do harm neither freezes the page nor reaches another site", async ({ page, context }) => {
  const elsewhere: string[] = [];
  page.on("request", (request) => {
    if (/^https?:/.test(request.url()) && new URL(request.url()).hostname !== "localhost" && new URL(request.url()).hostname !== "127.0.0.1") elsewhere.push(request.url());
  });
  await newGraph(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await writeLines(page, "y=2x");
  await saved(page);
  await page.getByRole("button", { name: "Share and export" }).click();
  await page.getByRole("menuitem", { name: /^Copy link/ }).click();
  await expect(page.getByText(/^Link copied/)).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());

  const [address, packed] = link.split("#g1.");
  const graph = JSON.parse(inflateRawSync(Buffer.from(packed!, "base64url")).toString());
  const endless = "\\sum_{n=1}^{999999999999}n";
  graph.settings = { ...graph.settings, xStep: endless, yStep: endless };
  const [first] = graph.items;
  graph.items.push(
    { ...first, id: "slow", latex: "\\operatorname{nCr}(10^{12},5\\cdot 10^{11})+\\operatorname{total}(\\operatorname{unique}([1...100000]))" },
    ...Array.from({ length: 12 }, (_, i) => ({ ...first, id: `label${i}`, latex: `(1,${i})`, hasLabel: true, label: `\${${endless}+${i}}` })),
    { ...first, id: "many", latex: "L=[1...100000]" },
    ...Array.from({ length: 4 }, (_, i) => ({ ...first, id: `circles${i}`, latex: `\\operatorname{circle}((\\frac{L}{10000},${i}),1)` })),
    { type: "image", id: "spy", folder: null, title: "", isHidden: false, source: "https://example.com/seen.png", opacity: 1, isBehind: true, fields: { width: "4", height: "4" } },
  );
  await page.goto("about:blank");
  await page.goto(`${address}#g1.${deflateRawSync(JSON.stringify(graph)).toString("base64url")}`);
  await page.waitForURL(/\/n\/[^#]*$/);
  const shared = page.locator("[data-block-type=graph]");
  await expect(lines(shared)).toHaveCount(19);
  await expect(shared.getByText("This has too many points or shapes to draw, so it was left out.")).toHaveCount(4);
  await expectDrawn(shared, "blue", 2, 4);
  // It still does what it is told, without a long wait.
  await pressLine(shared, 1);
  await page.keyboard.press("End");
  await page.keyboard.type("+1");
  await expectDrawn(shared, "blue", 2, 5);
  // So does the page around it, and the pictures of the graph elsewhere.
  await add(page, "Text", "Still here");
  await saved(page);
  await page.getByRole("button", { name: "Version history" }).click();
  await expect(page.getByRole("dialog", { name: "Version history" })).toContainText("Still here");
  expect(elsewhere).toEqual([]);
});

test("clicking a point carries out what it is set to do", async ({ page }) => {
  const errors = watchForErrors(page);
  const graph = await newGraph(page);
  await paste(page, "k=0\nP=(2,3)");
  await expect(lines(graph)).toHaveCount(2);
  await page.getByRole("button", { name: "Actions for line 2" }).click();
  await page.getByRole("menuitem", { name: "Do something when clicked" }).click();
  await expect(page.getByLabel("What clicking line 2 does", { exact: true })).toBeFocused();
  await page.keyboard.type("k->k+1");
  const at = await placeOf(graph, 2, 3);
  const k = page.getByRole("slider", { name: "k", exact: true });
  await page.mouse.click(at.x, at.y);
  await expect(k).toHaveAttribute("aria-valuetext", "1");
  await page.mouse.click(at.x, at.y);
  await expect(k).toHaveAttribute("aria-valuetext", "2");
  expect(errors).toEqual([]);
});

test("the size of text chosen for a graph reaches its lines", async ({ page }) => {
  const graph = await newGraph(page);
  await writeLines(page, "y=x");
  const size = () => line(graph, 1).locator("math-field").evaluate((field) => parseFloat(getComputedStyle(field).fontSize));
  const before = await size();
  await page.getByRole("button", { name: "Graph settings" }).click();
  await page.getByLabel("Text size").selectOption({ label: "Larger" });
  await expect.poll(size).toBeCloseTo(before * 1.5, 1);
});

test("a curve turned about an axis is measured, and is a solid in 3D", async ({ page }) => {
  await newGraph(page);
  await writeLines(page, "y=x");
  await page.getByRole("button", { name: "Analysis" }).click();
  await page.getByRole("button", { name: "Solid of revolution" }).click();
  const study = page.locator("[data-line]", { hasText: "Solid of revolution" });
  // A cone 3 long and 3 across at its base: 9π.
  await expect(study).toContainText("28.2743");
  await expect(study).toContainText("Switch to 3D to see the solid.");
  await page.getByRole("radio", { name: "3D" }).click();
  await expect(study).toContainText("28.2743");
  await expect(study).not.toContainText("Choose");
});

test("draws and turns a surface in 3D", async ({ page }) => {
  const errors = watchForErrors(page);
  const graph = await newGraph(page);
  await paste(page, "z=x^2+y^2\nx^2+y^2+z^2=25");
  await page.getByRole("radio", { name: "3D" }).click();
  const canvas = board(graph).locator("canvas").first();
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(1500);
  const before = await canvas.screenshot();
  const box = (await board(graph).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 160, box.y + box.height / 2 + 30, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await canvas.screenshot()).equals(before)).toBe(false);
  expect(errors.filter((text) => !/GPU stall|WebGL/i.test(text))).toEqual([]);
});
