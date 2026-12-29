import { expect, test, type Locator, type Page } from "@playwright/test";
import { add, blockIds, latexIn, reload, saved, start, watchForErrors } from "./helpers";

let errors: string[];
test.beforeEach(({ page }) => { errors = watchForErrors(page); });
test.afterEach(() => expect(errors).toEqual([]));

/** A diagram with ways to use it by places on the plane, one unit of which is 40 pixels until it is zoomed. */
async function diagram(page: Page) {
  const block = await add(page, "Diagram");
  const canvas = block.getByTestId("diagram-canvas");
  await canvas.scrollIntoViewIfNeeded();
  const at = async (x: number, y: number): Promise<[number, number]> => {
    const [left, top] = await canvas.locator("svg > g").first().evaluate((g) => { const m = (g as SVGGElement).getScreenCTM()!; return [m.e, m.f]; });
    return [left! + x * 40, top! - y * 40];
  };
  const click = async (x: number, y: number, modifier?: "Shift") => {
    const [a, b] = await at(x, y);
    if (modifier) await page.keyboard.down(modifier);
    await page.mouse.move(a, b);
    await page.mouse.click(a, b);
    if (modifier) await page.keyboard.up(modifier);
  };
  const drag = async (points: [number, number][], steps = 6) => {
    await page.mouse.move(...(await at(...points[0]!)));
    await page.mouse.down();
    for (const point of points.slice(1)) await page.mouse.move(...(await at(...point)), { steps });
    await page.mouse.up();
  };
  const tool = async (group: string, name: string) => {
    await block.getByRole("button", { name: `${group}: all tools` }).click();
    await page.getByRole("menuitem", { name: new RegExp(`^${name}(?: \\S)?$`) }).click();
  };
  const panel = block.getByRole("region", { name: "Properties" });
  /** What a measurement in the panel says. */
  const size = (name: string) => panel.getByRole("textbox", { name, exact: true });
  return { block, canvas, at, click, drag, tool, panel, size };
}
const say = async (page: Page, words: string) => {
  const box = page.getByRole("textbox", { name: "Mathematics in words" });
  await box.fill(words);
  await box.press("Enter");
};
const heading = (panel: Locator) => panel.getByRole("heading", { level: 3 });

test("draws a shape freehand, makes it exact, and gives the drawing back", async ({ page }) => {
  await start(page);
  const d = await diagram(page);
  await d.block.getByRole("button", { name: "Draw freehand" }).click();
  await d.drag([[-6, -2], [-2.02, -1.95], [-2, 1.03], [-5.9, -1.9]], 12);
  // Put right at once, with other ways to take it.
  await expect(d.block.getByRole("button", { name: "Right-angled", exact: true })).toBeVisible();
  await expect(d.canvas.getByText("A", { exact: true })).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(d.canvas.getByText("A", { exact: true })).toHaveCount(0);
  // The strokes are still there as they were drawn.
  await expect(d.canvas.locator("svg path").first()).toBeVisible();
  await page.keyboard.press("Control+Shift+z");
  await expect(d.canvas.getByText("A", { exact: true })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await d.click(-3, -1.5);
  await expect(heading(d.panel)).toHaveText("Triangle ABC");
});

test("builds on a triangle, and everything follows when a corner is moved", async ({ page }) => {
  await start(page);
  const d = await diagram(page);
  await d.tool("Shapes", "Right-angled triangle");
  await d.click(-6, -2);
  await d.click(-2, 1);
  await expect(d.size("AB")).toHaveValue("4");
  await expect(d.size("Area")).toHaveValue("6");
  // Used in a calculation, which is worked out again as the triangle changes.
  await d.panel.getByRole("button", { name: "Use Area in a calculation" }).click();
  const calculation = page.locator("[data-block-id]").nth(1);
  await expect(calculation.getByTitle("Area of triangle ABC")).toBeVisible();
  const result = calculation.getByRole("status", { name: "Result" });
  await expect(result).toContainText("6");
  await d.canvas.scrollIntoViewIfNeeded();
  await d.click(-3, -1.5);
  await d.size("AB").fill("8");
  await d.size("AB").press("Enter");
  await expect(d.size("Area")).toHaveValue("12");
  await expect(result).toContainText("12");
  // The angle is still a right angle.
  await expect(d.size("∠ABC")).toHaveValue("90");
  await reload(page);
  await expect(page.locator("[data-block-id]").nth(1).getByRole("status", { name: "Result" })).toContainText("12");
});

test("follows instructions about what is chosen, and asks when it isn’t clear", async ({ page }) => {
  await start(page);
  await say(page, "Draw a right-angled triangle");
  const block = page.locator("[data-block-id]").first();
  const canvas = block.getByTestId("diagram-canvas");
  await expect(canvas.getByText("C", { exact: true })).toBeVisible();
  await expect(page.getByTestId("words-selection")).toContainText("triangle ABC");
  await say(page, "Label this side as x");
  const question = page.getByTestId("proposal");
  await expect(question).toContainText("Which side?");
  await question.getByRole("button", { name: "BC" }).click();
  await expect(canvas.getByText("x", { exact: true })).toBeVisible();
  await say(page, "Show all the angles");
  await expect(canvas.getByText("90°")).toBeVisible();
  await say(page, "Reflect this shape across the y-axis");
  await expect(canvas.getByText("A′")).toBeVisible();
  await say(page, "Calculate the area");
  await expect(page.getByTestId("words-notice")).toContainText("The area of");
  await expect.poll(() => blockIds(page)).toHaveLength(2);
  await page.getByRole("button", { name: "Undo", exact: true }).last().click();
  await expect.poll(() => blockIds(page)).toHaveLength(1);
});

test("shades an overlap and the parts of a shape", async ({ page }) => {
  await start(page);
  const d = await diagram(page);
  await d.tool("Shapes", "Circle");
  await d.click(-5, 0);
  await d.click(-3, 0);
  await d.tool("Shapes", "Circle");
  await d.click(-3, 0);
  await d.click(-1, 0);
  await d.tool("Shade and divide", "Shade");
  await d.click(-4, 0.4);
  await page.keyboard.press("Escape");
  await d.click(-4, 0.4);
  await expect(heading(d.panel)).toHaveText(/overlap|shad/i);
  // Two circles of radius 2 through each other’s centres: 8π/3 − 2√3.
  await expect(d.panel).toContainText("4.91");
  await say(page, "Draw a rectangle 4 by 2");
  await say(page, "Divide this rectangle into four equal sections");
  await say(page, "Shade 3 of the parts");
  await expect(d.panel).toContainText("0.75");
});

test("writes in a model, and draws a graph on the diagram", async ({ page }) => {
  await start(page);
  const d = await diagram(page);
  await d.block.getByRole("button", { name: "Models" }).click();
  await page.getByRole("menuitem", { name: "Two-way table" }).click();
  await d.click(-3, 0);
  await expect(heading(d.panel)).toHaveText("Two-way table");
  await say(page, "Draw the graph of y = x^2 on the diagram");
  await expect(d.canvas.locator("svg path").first()).toBeVisible();
  await expect.poll(async () => (await latexIn(page)).length).toBe(0);
  await saved(page);
});

test("fills the window with the line for instructions still below it", async ({ page }) => {
  await start(page);
  const d = await diagram(page);
  await d.block.getByRole("button", { name: "Fill window" }).click();
  const box = page.getByRole("textbox", { name: "Mathematics in words" });
  await expect(box).toBeVisible();
  await say(page, "Draw a square with side 3");
  await expect(heading(d.panel)).toHaveText("Square ABCD");
  const [drawing, line] = [await d.canvas.boundingBox(), await box.boundingBox()];
  expect(drawing!.y + drawing!.height).toBeLessThanOrEqual(line!.y);
  await page.getByRole("button", { name: "Show in page" }).click();
  await expect(page.getByLabel("Page title")).toBeVisible();
});

test("is still there after a reload, with its title and its shapes", async ({ page }) => {
  await start(page);
  const d = await diagram(page);
  await d.block.getByRole("textbox", { name: "Title" }).fill("Two shapes");
  await d.tool("Shapes", "Rectangle");
  await d.click(-6, -2);
  await d.click(-2, 1);
  await expect(d.size("Area")).toHaveValue("12");
  await reload(page);
  const block = page.locator("[data-block-id]").first();
  await expect(block.getByRole("textbox", { name: "Title" })).toHaveValue("Two shapes");
  await expect(block.getByTestId("diagram-canvas").getByText("D", { exact: true })).toBeVisible();
});

test("never asks for a camera", async ({ page }) => {
  await page.addInitScript(() => {
    const asked = { count: 0 };
    Object.assign(window, { asked });
    if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => { asked.count += 1; return Promise.reject(new Error("asked")); };
  });
  await start(page);
  const d = await diagram(page);
  await d.block.getByRole("button", { name: "Draw freehand" }).click();
  await d.drag([[-4, 0], [-1, 1]]);
  expect(await page.evaluate(() => (window as unknown as { asked: { count: number } }).asked.count)).toBe(0);
});

test("is compared with an earlier version, restored, and exported", async ({ page }) => {
  await start(page, "Shapes");
  const d = await diagram(page);
  await d.tool("Shapes", "Rectangle");
  await d.click(-6, -2);
  await d.click(-2, 1);
  await expect(d.size("Area")).toHaveValue("12");
  const dialog = page.getByRole("dialog", { name: "Version history" });
  const versions = page.getByRole("button", { name: "Version history" });
  await versions.click();
  await dialog.getByLabel("Commit name").fill("Start");
  await dialog.getByRole("button", { name: "Commit", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Start", exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await say(page, "Rotate it 90 degrees clockwise about A");
  await expect(d.canvas.getByText("B′", { exact: true })).toBeVisible();
  await versions.click();
  await expect(dialog).toContainText("1 block changed since the last commit");
  await dialog.getByRole("button", { name: /^Start/ }).click();
  await dialog.getByRole("button", { name: "Restore" }).click();
  await page.getByRole("dialog", { name: "Restore “Start”?" }).getByRole("button", { name: "Restore" }).click();
  await expect(dialog).toBeHidden();
  await expect(d.canvas.getByText("B′", { exact: true })).toHaveCount(0);
  await expect(d.canvas.getByText("B", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Export as PDF" }).click();
  const exporting = page.getByRole("dialog", { name: "Export as PDF" });
  await expect(exporting.getByRole("list", { name: "Preview" }).locator("path").first()).toBeAttached();
  const [file] = await Promise.all([page.waitForEvent("download"), exporting.getByRole("button", { name: "Download PDF" }).click()]);
  expect(file.suggestedFilename()).toBe("Shapes.pdf");
});

test("is drawn on and zoomed with fingers", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 820, height: 1100 }, hasTouch: true });
  const page = await context.newPage();
  await page.goto("/");
  await page.getByRole("button", { name: "New notebook" }).first().click();
  await page.waitForURL("**/n/**");
  const d = await diagram(page);
  await d.block.getByRole("button", { name: "Draw freehand" }).click();
  const [x, y] = await d.at(0, 0);
  const touch = await context.newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", points: [number, number][]) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([a, b], id) => ({ x: a, y: b, id })) });
  await send("touchStart", [[x - 120, y + 60]]);
  for (let i = 1; i <= 24; i += 1) await send("touchMove", [[x - 120 + i * 8, y + 60 - i * 5]]);
  await send("touchEnd", []);
  await expect(d.canvas.getByText("A", { exact: true })).toHaveCount(1);
  // Two fingers moving apart.
  const labels = async () => (await d.canvas.getByText(/^[AB]$/).evaluateAll((all) => all.map((one) => one.getBoundingClientRect().x))).sort((a, b) => a - b);
  const [a, b] = await labels();
  await send("touchStart", [[x - 60, y], [x + 60, y]]);
  for (let i = 1; i <= 10; i += 1) await send("touchMove", [[x - 60 - i * 6, y], [x + 60 + i * 6, y]]);
  await send("touchEnd", []);
  await expect.poll(async () => { const [c, e] = await labels(); return (e! - c!) / (b! - a!); }).toBeGreaterThan(1.5);
  await context.close();
});

test("hides a shape, keeps what is built on it, and shows it again", async ({ page }) => {
  await start(page);
  const d = await diagram(page);
  await d.tool("Shapes", "Rectangle");
  await d.click(-6, -2);
  await d.click(-2, 1);
  await say(page, "Reflect it in the y-axis");
  await expect(d.canvas.getByText("A′", { exact: true })).toBeVisible();
  await d.click(-3, -1);
  await expect(heading(d.panel)).toHaveText("Rectangle ABCD");
  await d.panel.getByRole("button", { name: "Hide", exact: true }).click();
  await expect(d.canvas.getByText("A", { exact: true })).toHaveCount(0);
  await expect(d.canvas.getByText("A′", { exact: true })).toBeVisible();
  await reload(page);
  await expect(d.canvas.getByText("A′", { exact: true })).toBeVisible();
  await expect(d.canvas.getByText("A", { exact: true })).toHaveCount(0);
  await d.block.getByRole("button", { name: "Diagram options" }).click();
  await page.getByRole("button", { name: "Show what is hidden" }).click();
  await expect(d.canvas.getByText("A", { exact: true })).toBeVisible();
});
