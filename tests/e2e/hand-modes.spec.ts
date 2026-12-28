import { expect, test, type Locator, type Page } from "@playwright/test";
import { COLORS, add, blockIds, curvePath, latexIn, newBlockId, reload, start, watchForErrors } from "./helpers";

// What hands can do to a graph beyond moving it, done here with the mouse, which goes the same way from the first touch on.
test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } });
test.setTimeout(90_000);

type Place = [x: number, y: number];

async function takeUp(page: Page, block: Locator): Promise<void> {
  await block.getByRole("button", { name: "Hand Tracking" }).click();
  await page.getByRole("button", { name: "Skip introduction" }).click();
  await expect(page.getByRole("radiogroup", { name: "What hands do" })).toBeVisible();
}
const mode = (page: Page, name: string) => page.getByRole("radio", { name }).click();
const reading = (page: Page) => page.getByTestId("live-equation");
const handle = (page: Page, name: string) => page.locator(`[data-handle="${name}"]`).first();

async function drag(page: Page, name: string, right: number, down: number): Promise<void> {
  const at = (await handle(page, name).boundingBox())!;
  await page.mouse.move(at.x, at.y);
  await expect(handle(page, name)).toHaveAttribute("data-state", "over");
  await page.mouse.down();
  await page.mouse.move(at.x + right, at.y + down, { steps: 8 });
  await page.mouse.up();
}
async function draw(page: Page, places: Place[]): Promise<void> {
  await page.mouse.move(...places[0]!);
  await page.mouse.down();
  for (const place of places.slice(1)) await page.mouse.move(...place);
  await page.mouse.up();
}
const curve = (count: number, at: (share: number) => Place): Place[] => Array.from({ length: count + 1 }, (_, i) => at(i / count));
const middle = async (surface: Locator): Promise<Place> => {
  const box = (await surface.boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2];
};
async function visualise(page: Page, name: string): Promise<Locator> {
  const id = await newBlockId(page, async () => {
    await page.getByRole("group", { name: "Add a block" }).getByRole("button", { name: "Visualise" }).click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  });
  const block = page.locator(`[data-block-id="${id}"]`);
  await expect(block.getByRole("application")).toBeVisible();
  return block;
}

test("a curve is moved by its vertex, its equation goes with it, and each move is one step to undo", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const graph = await add(page, "Graph", "y=x^2");
  await expect.poll(async () => (await curvePath(graph, COLORS.blue)).some((d) => d.length > 200)).toBe(true);
  const typed = await latexIn(graph);
  await takeUp(page, graph);
  await mode(page, "Manipulate");
  await drag(page, "Vertex", 120, -60);
  const moved = await latexIn(graph);
  expect(moved).not.toEqual(typed);
  // y=(x-h)^2+k, with both of them above 0.
  expect(moved[0]).toMatch(/x-\d/);
  expect(moved[0]).toMatch(/\+\d/);
  const [h, k] = [/x-([\d.]+)/.exec(moved[0]!)![1]!, /\+([\d.]+)$/.exec(moved[0]!)![1]!];
  await expect(reading(page)).toContainText(h);
  await expect(reading(page)).toContainText(k);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => latexIn(graph)).toEqual(typed);
  await page.getByRole("button", { name: "Redo" }).click();
  await expect.poll(() => latexIn(graph)).toEqual(moved);

  // Navigating moves the view and never the curve.
  await mode(page, "Navigate");
  await expect(page.getByTestId("handles")).toHaveCount(0);
  await reload(page);
  expect(await latexIn(page.locator("[data-block-id]").first())).toEqual(moved);
  expect(errors).toEqual([]);
});

test("a drawn curve is read, decided on, and only then put on the graph", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const graph = await add(page, "Graph");
  await takeUp(page, graph);
  await mode(page, "Draw");
  const [x, y] = await middle(graph.getByTestId("graph-plot"));
  await draw(page, curve(70, (s) => [x - 160 + 320 * s, y + 90 - 320 * (s - 0.5) ** 2 * 1.5]));
  await page.getByRole("button", { name: "Done drawing" }).click();
  await expect(page.getByTestId("reading-name")).toHaveText("Parabola");
  await expect(page.getByTestId("reading-accuracy")).toContainText("Off by");
  expect((await latexIn(graph)).filter(Boolean)).toEqual([]);
  // Another reading of the same line, and back.
  await page.getByRole("button", { name: "Next reading" }).click();
  await expect(page.getByTestId("reading-name")).not.toHaveText("Parabola");
  await page.getByRole("button", { name: "Previous reading" }).click();
  await page.getByRole("button", { name: "Keep", exact: true }).click();
  await expect.poll(async () => (await latexIn(graph)).filter(Boolean)).toEqual([expect.stringMatching(/^y=/)]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await latexIn(graph)).filter(Boolean)).toEqual([]);

  // What is thrown away leaves nothing.
  await draw(page, curve(30, (s) => [x - 100 + 200 * s, y - 60 * s]));
  await page.getByRole("button", { name: "Done drawing" }).click();
  await expect(page.getByTestId("reading-name")).toHaveText("Straight line");
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByTestId("reading-name")).toHaveCount(0);
  expect((await latexIn(graph)).filter(Boolean)).toEqual([]);
  expect(errors).toEqual([]);
});

test("a profile is turned into a solid with slices, and undoing it goes back to the graph", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const graph = await add(page, "Graph");
  const before = await blockIds(page);
  await takeUp(page, graph);
  await mode(page, "Create 3D");
  const [x, y] = await middle(graph.getByTestId("graph-plot"));
  await draw(page, curve(80, (s) => [x + 260 * s, y - 60 - 70 * (2 * s - 0.9) ** 2]));
  await page.getByRole("button", { name: "Done drawing" }).click();
  await page.getByRole("button", { name: "Turn about x" }).click();
  await expect(reading(page)).toContainText("Volume");
  await expect(handle(page, "Slice")).toBeAttached();
  await expect(page.getByRole("radio", { name: "Manipulate" })).toBeChecked();
  expect(await blockIds(page)).toHaveLength(before.length + 1);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => blockIds(page)).toEqual(before);
  await expect(page.getByRole("radio", { name: "Create 3D" })).toBeChecked();
  await page.getByRole("button", { name: "Redo" }).click();
  await expect.poll(async () => (await blockIds(page)).length).toBe(before.length + 1);
  await expect(reading(page)).toContainText("Volume");
  expect(errors).toEqual([]);
});

test("the slice, the limits and the turn of a solid of revolution follow the hand, and its sliders still work", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const block = await visualise(page, "Solid of revolution");
  await expect(block.getByRole("application")).toHaveAttribute("data-engine", "ready");
  const slice = block.getByRole("slider", { name: "Slice" });
  await slice.focus();
  const typed = await slice.inputValue();
  await page.keyboard.press("ArrowRight");
  expect(await slice.inputValue()).not.toBe(typed);

  await takeUp(page, block);
  await mode(page, "Manipulate");
  await expect(reading(page)).toContainText("Slice");
  const text = () => reading(page).innerText();
  const [first] = [await text()];
  await drag(page, "Slice", 70, 25);
  await expect.poll(text).not.toBe(first);
  const sliced = await text();
  await drag(page, "Upper limit", 50, 20);
  await expect.poll(text).not.toBe(sliced);
  // The engine has caught up, and has the last word on the volume of what is drawn.
  await expect(reading(page)).toContainText(/V[=≈]/);
  const wider = await text();
  await drag(page, "Turn", 60, 60);
  await expect.poll(text).not.toBe(wider);
  await expect(reading(page)).not.toContainText("360°");
  for (let i = 0; i < 3; i += 1) await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(text).toBe(first);
  expect(errors).toEqual([]);
});

test("solids, surfaces and integrals are changed by hand, and say what they have become", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  for (const [name, grip, by, before] of [["3D solid", "Radius", [40, 0], "\\approx"], ["Surface", "Height", [0, -50], "z="], ["Integral", "Upper limit", [60, 0], "\\approx"]] as const) {
    const block = await visualise(page, name);
    await block.getByRole("button", { name: "Hand Tracking" }).click();
    const skip = page.getByRole("button", { name: "Skip introduction" });
    await expect(skip.or(page.getByRole("radiogroup", { name: "What hands do" })).first()).toBeVisible();
    if (await skip.isVisible()) await skip.click();
    await mode(page, "Manipulate");
    // Once the engine is ready, so that what it says is the same before and after.
    await expect(reading(page), name).toContainText(before);
    const was = await reading(page).innerText();
    const target = (await handle(page, grip).count()) > 0 ? grip : (await page.locator("[data-handle]").first().getAttribute("data-handle"))!;
    await drag(page, target, by[0], by[1]);
    await expect.poll(() => reading(page).innerText(), { message: name }).not.toBe(was);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => reading(page).innerText(), { message: name }).toBe(was);
    await page.getByRole("button", { name: "Show in page" }).click();
  }
  expect(errors).toEqual([]);
});

test("a line drawn in space becomes a curve of its own, and is still there after a reload", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const block = await visualise(page, "Drawn shape");
  await expect(block.getByRole("application")).toHaveAttribute("data-engine", "ready");
  await takeUp(page, block);
  await mode(page, "Draw");
  const [x, y] = await middle(page.getByRole("application").first());
  await draw(page, curve(80, (s) => [x - 180 + 360 * s, y - 70 * Math.sin(6 * s)]));
  await page.getByRole("button", { name: "Done drawing" }).click();
  await page.getByTestId("sketch-panel").getByRole("button", { name: "Tube" }).click();
  await expect(reading(page)).toContainText("Tube");
  await expect(page.locator('[data-handle="Radius"]')).toBeAttached();
  expect(await page.locator("[data-handle$=point]").count()).toBeGreaterThan(1);
  await expect.poll(async () => (await blockIds(page)).length).toBe(2);
  await reload(page);
  await expect(page.locator("[data-block-type=visualisation]")).toHaveCount(2);
  await expect(page.locator("[data-block-type=visualisation]").nth(1).getByRole("application")).toHaveAttribute("data-engine", "ready");
  expect(errors).toEqual([]);
});
