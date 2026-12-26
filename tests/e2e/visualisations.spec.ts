import { expect, test, type Locator, type Page } from "@playwright/test";
import { add, blockIds, blockMenu, newBlockId, reload, start, watchForErrors } from "./helpers";

// Draws 3D in software, so that it works on machines without a graphics card.
test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } });

async function visualise(page: Page, name: string): Promise<Locator> {
  const id = await newBlockId(page, async () => {
    await page.getByRole("group", { name: "Add a block" }).getByRole("button", { name: "Visualise" }).click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  });
  return page.locator(`[data-block-id="${id}"]`);
}
const results = (block: Locator) => block.getByLabel("Results");
const run = async (page: Page, text: string, expected: string) => {
  const field = page.getByRole("textbox", { name: "Mathematics in words" });
  await field.fill(text);
  await field.press("Enter");
  await expect(page.getByRole("region", { name: "Command result" })).toContainText(expected);
};

test("a sum can be stepped through, played, paused and reset, and is kept", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const sum = await visualise(page, "Summation");
  await expect(results(sum)).toContainText("Total");
  await sum.getByRole("button", { name: "Start again" }).click();
  await expect(sum).toContainText("0 of 10 terms");
  await sum.getByRole("button", { name: "Step forward" }).click();
  await sum.getByRole("button", { name: "Step forward" }).click();
  await expect(sum).toContainText("2 of 10 terms");
  await sum.getByRole("button", { name: "Step back" }).click();
  await expect(sum).toContainText("1 of 10 terms");
  await sum.getByRole("button", { name: "Add up the terms" }).click();
  await expect(sum).toContainText(/[3-5] of 10 terms/);
  await sum.getByRole("button", { name: "Pause" }).click();
  const paused = /(\d+) of 10 terms/.exec(await sum.innerText())![0];
  await reload(page);
  await expect(page.locator("[data-block-type=visualisation]")).toContainText(paused);
  expect(errors).toEqual([]);
});

test("a series says what is proved about it, not what the partial sums look like", async ({ page }) => {
  await start(page);
  const equation = await add(page, "Equation");
  await equation.locator("math-field").evaluate((el) => {
    const field = el as unknown as { value: string; dispatchEvent(e: Event): void };
    field.value = "\\sum_{k=1}^{\\infty}\\frac{1}{k}";
    field.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  await blockMenu(page, equation, "Visualise this sum");
  const sum = page.locator("[data-block-type=visualisation]");
  await expect(results(sum)).toContainText("diverges");
  await expect(sum.getByLabel("Infinite")).toBeChecked();
});

test("rectangles close in on an integral, and the figure keeps its settings", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const area = await visualise(page, "Integral");
  await expect(results(area)).toContainText("Integral");
  await area.getByRole("combobox").first().selectOption({ label: "Midpoint rectangles" });
  const strips = area.getByRole("textbox", { name: "Strips" });
  await strips.fill("40");
  await strips.press("Enter");
  await expect(results(area)).toContainText("40 strips");
  await reload(page);
  await expect(page.locator("[data-block-type=visualisation]").getByRole("textbox", { name: "Strips" })).toHaveValue("40");
  expect(errors).toEqual([]);
});

test("a solid is measured again when it changes, can be cut, and is drawn in 3D", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const solid = await visualise(page, "3D solid");
  await expect(solid.locator('[data-engine="ready"]')).toBeVisible();
  const before = await results(solid).innerText();
  const radius = solid.getByRole("textbox", { name: "Radius value" });
  await radius.fill("4");
  await radius.press("Enter");
  await expect(results(solid)).not.toHaveText(before);
  await expect(results(solid)).toContainText("268.08");
  await solid.getByLabel("Cross-section").check();
  await expect(results(solid)).toContainText("Circle cut");
  await expect(solid.locator("canvas")).toHaveCount(1);
  await reload(page);
  const again = page.locator("[data-block-type=visualisation]");
  await expect(again.getByRole("textbox", { name: "Radius value" })).toHaveValue("4");
  await expect(again.getByLabel("Cross-section")).toBeChecked();
  expect(errors).toEqual([]);
});

test("a solid of revolution shows its flat region and its solid, also on a narrow screen", async ({ page }) => {
  await start(page);
  const block = await visualise(page, "Solid of revolution");
  await expect(results(block)).toContainText("Volume");
  await page.setViewportSize({ width: 390, height: 800 });
  await block.getByRole("application").scrollIntoViewIfNeeded();
  await expect(block.locator('[data-engine="ready"]')).toBeVisible();
  expect((await block.locator("canvas").boundingBox())!.height).toBeGreaterThan(200);
});

test("commands make a figure once and then change that one", async ({ page }) => {
  await start(page);
  await run(page, "Create a sphere with radius 4", "The sphere has volume");
  const solid = page.locator("[data-block-type=visualisation]");
  await expect(solid.getByRole("textbox", { name: "Radius value" })).toHaveValue("4");
  await run(page, "Change its radius to 6", "The radius is now 6.");
  await expect(solid.getByRole("textbox", { name: "Radius value" })).toHaveValue("6");
  expect(await blockIds(page)).toHaveLength(1);
  await page.getByRole("region", { name: "Command result" }).getByRole("button", { name: "Undo" }).click();
  await expect(solid.getByRole("textbox", { name: "Radius value" })).toHaveValue("4");
});

test("“make it 100 rectangles” keeps the function and the limits", async ({ page }) => {
  await start(page);
  await add(page, "Equation", "f(x)=x^2");
  await run(page, "Visualise the area under this curve", "The area is shown.");
  await run(page, "Make it 100 rectangles", "There are 100 rectangles now.");
  const area = page.locator("[data-block-type=visualisation]");
  await expect(area).toHaveCount(1);
  await expect(area.getByRole("textbox", { name: "Strips" })).toHaveValue("100");
  await expect(results(area)).toContainText("2.6666");
});
