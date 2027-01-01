import { readFile } from "node:fs/promises";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { shadeOf, type CurveColor, type Theme } from "@/lib/grapher/project/colors";
import { add, start, watchForErrors } from "./helpers";

const board = (page: Page) => page.getByRole("application", { name: "Graph", exact: true });
const lines = (page: Page) => page.locator("[data-line]");
const line = (page: Page, n: number) => lines(page).nth(n - 1);
const graphSaved = (page: Page) => expect(page.getByTestId("graph-save-state")).toHaveText("Saved");

async function newGraph(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("complementary").getByRole("button", { name: "New graph" }).click();
  await page.waitForURL(/\/g\/gr_/);
  await expect(board(page)).toBeVisible();
  await expect(line(page, 1).locator("math-field")).toBeFocused();
}
/** Types lines one after another, as a person would. */
async function write(page: Page, ...texts: string[]): Promise<void> {
  for (const [i, text] of texts.entries()) {
    if (i > 0) await page.keyboard.press("Enter");
    await expect(page.locator("[data-line] math-field:focus")).toHaveCount(1);
    await page.keyboard.type(text);
  }
}
/** Pastes several lines into the one being worked on. */
const paste = (page: Page, text: string) =>
  page.evaluate((given) => {
    const data = new DataTransfer();
    data.setData("text/plain", given);
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true, composed: true }));
  }, text);

/** Where a place on the graph is on the page, from the graph's own description of what it shows. */
async function placeOf(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const described = (await board(page).getAttribute("aria-describedby"))!;
  const words = page.locator(`[id="${described}"]`);
  // It is brought up to date a moment after the graph is.
  await expect(words).toContainText("It shows x from");
  const text = (await words.textContent())!.replaceAll("−", "-");
  const [, left, right, low, high] = /x from (\S+) to (\S+) and y from (\S+) to ([-\d.]+\d)/.exec(text)!.map(Number);
  const box = (await board(page).boundingBox())!;
  return { x: box.x + ((x - left!) / (right! - left!)) * box.width, y: box.y + ((high! - y) / (high! - low!)) * box.height };
}
/** Whether something of this colour is drawn at a place on the graph. */
async function isDrawnAt(page: Page, color: CurveColor, x: number, y: number, theme: Theme = "light", within = 3): Promise<boolean> {
  const at = await placeOf(page, x, y);
  return board(page).evaluate((canvas: HTMLCanvasElement, { at, shade, within }) => {
    const box = canvas.getBoundingClientRect();
    const scale = canvas.width / box.width;
    const size = Math.ceil((within * 2 + 1) * scale);
    const { data } = canvas.getContext("2d")!.getImageData(Math.round((at.x - box.x - within) * scale), Math.round((at.y - box.y - within) * scale), size, size);
    const wanted = [1, 3, 5].map((i) => parseInt(shade.slice(i, i + 2), 16));
    for (let i = 0; i < data.length; i += 4) if (wanted.every((v, k) => Math.abs(data[i + k]! - v) < 26)) return true;
    return false;
  }, { at, shade: shadeOf(color, theme), within });
}
const expectDrawn = (page: Page, color: CurveColor, x: number, y: number, theme?: Theme) => expect.poll(() => isDrawnAt(page, color, x, y, theme), { message: `${color} at (${x}, ${y})` }).toBe(true);
const expectNotDrawn = (page: Page, color: CurveColor, x: number, y: number) => expect.poll(() => isDrawnAt(page, color, x, y), { message: `no ${color} at (${x}, ${y})` }).toBe(false);
const mathsIn = (scope: Locator) => scope.locator("math-field").evaluateAll((els) => els.map((el) => (el as unknown as { value: string }).value));

test("curves follow sliders, which play, undo and survive a reload", async ({ page }) => {
  const errors = watchForErrors(page);
  await newGraph(page);
  await write(page, "y=ax^2");
  // The caret is still in the power, so the rest comes after leaving it.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("+b");
  const row = line(page, 1);
  await expect(row.getByRole("button", { name: "Create slider for a" })).toBeVisible();
  await expect(row.getByRole("button", { name: "Create slider for x" })).toHaveCount(0);
  await row.getByRole("button", { name: "All" }).click();
  await expect(lines(page)).toHaveCount(3);
  await expectDrawn(page, "blue", 2, 5);

  const a = page.getByRole("slider", { name: "a", exact: true });
  await a.focus();
  await page.keyboard.press("Home");
  await expect(a).toHaveAttribute("aria-valuetext", "−10");
  await expectDrawn(page, "blue", 0.5, -1.5);
  await expectNotDrawn(page, "blue", 2, 5);

  await page.getByRole("button", { name: "Play b" }).click();
  const b = page.getByRole("slider", { name: "b", exact: true });
  const first = await b.getAttribute("aria-valuetext");
  await expect(b).not.toHaveAttribute("aria-valuetext", first!);
  await page.getByRole("button", { name: "Pause b" }).click();
  const stopped = await b.getAttribute("aria-valuetext");
  await page.waitForTimeout(300);
  expect(await b.getAttribute("aria-valuetext")).toBe(stopped);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(a).not.toHaveAttribute("aria-valuetext", "−10");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(a).toHaveAttribute("aria-valuetext", "−10");

  await page.getByLabel("Name of the graph").fill("Parabolas");
  await graphSaved(page);
  await page.reload();
  await expect(page.getByLabel("Name of the graph")).toHaveValue("Parabolas");
  await expect(lines(page)).toHaveCount(3);
  await expect(a).toHaveAttribute("aria-valuetext", "−10");
  expect(errors).toEqual([]);
});

test("draws each kind of line where it belongs, and nothing across a break", async ({ page }) => {
  const errors = watchForErrors(page);
  await newGraph(page);
  await paste(page, ["x^2+y^2=25", "y=1/x", "r=2cos(3θ)", "(7+cos(t), 5+sin(t))", "y={x<-6: -x-12, x>=-6: x}", "y>x+8"].join("\n"));
  await expect(lines(page)).toHaveCount(6);
  await expectDrawn(page, "blue", 3, 4);
  await expectDrawn(page, "blue", -5, 0);
  await expectDrawn(page, "orange", 0.5, 2);
  await expectDrawn(page, "orange", -0.5, -2);
  await expectNotDrawn(page, "orange", 0, 3);
  await expectNotDrawn(page, "orange", 0, -3);
  await expectDrawn(page, "green", 2, 0);
  await expectDrawn(page, "violet", 8, 5);
  await expectDrawn(page, "violet", 7, 4);
  await expectDrawn(page, "ochre", -7, -5);
  await expectNotDrawn(page, "ochre", -6, -3);
  expect(errors).toEqual([]);
});

test("explains mistakes and carries on", async ({ page }) => {
  const errors = watchForErrors(page);
  await newGraph(page);
  await paste(page, "y=sin(\ny=foo(x)\n1/0\ny=x");
  await expect(lines(page)).toHaveCount(4);
  await expect(line(page, 1).getByRole("note")).toBeVisible();
  await expect(line(page, 3)).toContainText("undefined");
  await expectDrawn(page, "violet", 3, 3);
  expect(errors).toEqual([]);
});

test("a point can be dragged, or moved from the keyboard, and what depends on it follows", async ({ page }) => {
  const errors = watchForErrors(page);
  await newGraph(page);
  await paste(page, "A=(1,2)\nB=(4,6)\ndistance(A,B)");
  await expect(line(page, 3)).toContainText("5");
  const from = await placeOf(page, 1, 2);
  const to = await placeOf(page, 4, 2);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, to.y + 4, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await mathsIn(line(page, 1)))[0]).toMatch(/^A=\\left\((3\.9|4|4\.0)\d*,(1\.9|2|2\.0)\d*\\right\)$/);

  const handle = page.getByRole("button", { name: /^Point B at/ });
  await handle.focus();
  for (let i = 0; i < 3; i += 1) await page.keyboard.press("ArrowUp");
  await expect(handle).not.toHaveAccessibleName(/\(4, 6\)/);
  await expect(line(page, 3)).not.toContainText("=5");
  expect(errors).toEqual([]);
});

test("a pasted table is plotted, fitted and described", async ({ page }) => {
  const errors = watchForErrors(page);
  await newGraph(page);
  await paste(page, "1\t3\n2\t5\n3\t7\n4\t9");
  await expect(page.getByLabel("Row 4, column 2")).toHaveValue("9");
  await page.getByRole("button", { name: "Fit a curve" }).click();
  await page.getByRole("button", { name: /^Linear/ }).click();
  const fit = line(page, 2);
  await expect(fit).toContainText("R²");
  await expect.poll(async () => (await fit.textContent())!.replace(/\s/g, "")).toMatch(/m=2.*b=1/);
  await page.getByRole("button", { name: "Statistics" }).click();
  await expect(line(page, 1)).toContainText("Mean");
  // The line changes with the numbers.
  await page.getByLabel("Row 4, column 2").fill("30");
  await expect.poll(async () => (await fit.textContent())!.replace(/\s/g, "")).not.toMatch(/m=2b/);
  expect(errors).toEqual([]);
});

test("finds what matters about a curve, and adds a tangent and an area", async ({ page }) => {
  const errors = watchForErrors(page);
  await newGraph(page);
  await write(page, "y=x^2");
  await page.getByRole("button", { name: "Analysis" }).click();
  const panel = page.getByRole("complementary", { name: "Analysis" });
  await expect(panel).toContainText("Minimum");
  await expect(panel).toContainText("(0, 0)");
  await panel.getByRole("button", { name: "Tangent" }).click();
  const tangent = line(page, 2);
  await tangent.getByLabel("At", { exact: true }).fill("2");
  await expect.poll(async () => (await tangent.textContent())!.replace(/\s/g, "")).toMatch(/y=4x[−-]4/);
  await panel.getByRole("button", { name: "Area under it" }).click();
  await expect(page.locator("[data-line]", { hasText: "Area under it" })).toContainText("9");
  expect(errors).toEqual([]);
});

test("a link, a file, an image and a notebook all carry the graph", async ({ page, context }) => {
  const errors = watchForErrors(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await newGraph(page);
  await paste(page, "y=ax\na=2");
  await expect(lines(page)).toHaveCount(2);
  await page.getByLabel("Name of the graph").fill("Shared line");
  await graphSaved(page);
  const share = async (item: RegExp) => {
    await page.getByRole("button", { name: "Share and export" }).click();
    await page.getByRole("menuitem", { name: item }).click();
  };

  await share(/^Copy link/);
  await expect(page.getByText(/^Link copied/)).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const other = await context.newPage();
  await other.goto(link);
  await other.waitForURL(/\/g\/gr_/);
  await expect(other.getByLabel("Name of the graph")).toHaveValue("Shared line");
  await expect(lines(other)).toHaveCount(2);
  await other.close();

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

  await share(/^Add to a notebook/);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Open it" }).click();
  await page.waitForURL(/\/n\//);
  await expect.poll(() => mathsIn(page.locator("[data-block-id]").last())).toContain("y=2x");
  expect(errors).toEqual([]);
});

test("a graph on a page opens in the workspace", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const block = await add(page, "Graph", "y=x^3");
  await expect(block.locator('.graph-surface path[stroke$=", #1d5fa8)"]').first()).toBeVisible();
  await block.getByRole("button", { name: "Open a copy in the graphing workspace" }).click();
  await page.waitForURL(/\/g\/gr_/);
  await expect(lines(page)).toHaveCount(1);
  await expectDrawn(page, "blue", 1, 1);
  expect(errors).toEqual([]);
});

test("a link made to do harm neither freezes the page nor reaches another site", async ({ page, context }) => {
  const elsewhere: string[] = [];
  page.on("request", (request) => {
    if (/^https?:/.test(request.url()) && new URL(request.url()).hostname !== "localhost" && new URL(request.url()).hostname !== "127.0.0.1") elsewhere.push(request.url());
  });
  await newGraph(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await write(page, "y=2x");
  await graphSaved(page);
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
  await page.waitForURL(/\/g\/gr_/);
  await expect(lines(page)).toHaveCount(19);
  await expect(page.getByText("This has too many points or shapes to draw, so it was left out.")).toHaveCount(4);
  await expectDrawn(page, "blue", 2, 4);
  // It still does what it is told, without a long wait.
  await line(page, 1).locator("math-field, .syntax").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type("+1");
  await expectDrawn(page, "blue", 2, 5);
  expect(elsewhere).toEqual([]);
});

test("clicking a point carries out what it is set to do", async ({ page }) => {
  const errors = watchForErrors(page);
  await newGraph(page);
  await paste(page, "k=0\nP=(2,3)");
  await expect(lines(page)).toHaveCount(2);
  await page.getByRole("button", { name: "Actions for line 2" }).click();
  await page.getByRole("menuitem", { name: "Do something when clicked" }).click();
  await expect(page.getByLabel("What clicking line 2 does", { exact: true })).toBeFocused();
  await page.keyboard.type("k->k+1");
  const at = await placeOf(page, 2, 3);
  const k = page.getByRole("slider", { name: "k", exact: true });
  await page.mouse.click(at.x, at.y);
  await expect(k).toHaveAttribute("aria-valuetext", "1");
  await page.mouse.click(at.x, at.y);
  await expect(k).toHaveAttribute("aria-valuetext", "2");
  expect(errors).toEqual([]);
});

test("the size of text chosen for a graph reaches its lines", async ({ page }) => {
  await newGraph(page);
  await write(page, "y=x");
  const size = () => line(page, 1).locator("math-field").evaluate((field) => parseFloat(getComputedStyle(field).fontSize));
  const before = await size();
  await page.getByRole("button", { name: "Graph settings" }).click();
  await page.getByLabel("Text size").selectOption({ label: "Larger" });
  await expect.poll(size).toBeCloseTo(before * 1.5, 1);
});

test("a curve turned about an axis is measured, and is a solid in 3D", async ({ page }) => {
  await newGraph(page);
  await write(page, "y=x");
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
  await newGraph(page);
  await paste(page, "z=x^2+y^2\nx^2+y^2+z^2=25");
  await page.getByRole("radio", { name: "3D" }).click();
  const canvas = board(page).locator("canvas").first();
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(1500);
  const before = await canvas.screenshot();
  const box = (await board(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 160, box.y + box.height / 2 + 30, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await canvas.screenshot()).equals(before)).toBe(false);
  expect(errors.filter((text) => !/GPU stall|WebGL/i.test(text))).toEqual([]);
});

test("fits a phone, and says when a graph isn’t here", async ({ page }) => {
  const errors = watchForErrors(page);
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("/g/gr_nothing");
  await expect(page.getByRole("heading", { name: "This graph isn’t here" })).toBeVisible();
  await page.getByRole("button", { name: "New graph" }).last().click();
  await expect(board(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: "Graph settings" }).click();
  await expect(page.getByRole("complementary", { name: "Graph settings" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("a graph has the app's colours, until it is given its own", async ({ page }) => {
  const errors = watchForErrors(page);
  const around = () => page.locator("div.h-dvh").evaluate((el) => getComputedStyle(el).backgroundColor);
  const choose = async (name: string) => {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Settings" });
    await dialog.getByText(name, { exact: true }).click();
    await dialog.getByRole("button", { name: "Done" }).click();
  };
  await newGraph(page);
  await write(page, "y=x");
  await expectDrawn(page, "blue", 3, 3);
  await choose("Dark");
  await expectDrawn(page, "blue", 3, 3, "dark");
  expect(await around()).toBe("rgb(17, 17, 17)");

  await page.getByRole("button", { name: "Graph settings" }).click();
  await page.getByRole("radio", { name: "Light", exact: true }).click();
  await expectDrawn(page, "blue", 3, 3, "light");
  expect(await around()).toBe("rgb(255, 255, 255)");
  await graphSaved(page);
  await page.reload();
  await expectDrawn(page, "blue", 3, 3, "light");
  expect(await around()).toBe("rgb(255, 255, 255)");

  await page.getByRole("button", { name: "Graph settings" }).click();
  await page.getByRole("radio", { name: "The same as the rest of MathLab" }).click();
  await expectDrawn(page, "blue", 3, 3, "dark");
  await choose("Light");
  await expectDrawn(page, "blue", 3, 3, "light");
  expect(errors).toEqual([]);
});
