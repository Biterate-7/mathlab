import { expect, test, type Locator, type Page } from "@playwright/test";
import { COLORS, add, blockIds, curvePath, latexIn, newBlockId, reload, start, watchForErrors } from "./helpers";

// Changing a graph on the graph itself, with its editing tools and the mouse.
test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } });
test.setTimeout(90_000);

type Place = [x: number, y: number];

async function takeUp(page: Page, block: Locator): Promise<void> {
  await block.getByRole("button", { name: "Editing tools" }).click();
  await expect(page.getByRole("radiogroup", { name: "Tool", exact: true })).toBeVisible();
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
  await mode(page, "Deform");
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

const written = async (block: Locator) => (await latexIn(block)).filter(Boolean);
const named = (page: Page) => page.getByTestId("reading-name");

test("a drawn curve goes on the graph as what was meant, and can be read another way or given back", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const graph = await add(page, "Graph");
  await takeUp(page, graph);
  await mode(page, "Draw");
  const [x, y] = await middle(graph.getByTestId("graph-plot"));
  await draw(page, curve(70, (s) => [x - 160 + 320 * s, y + 90 - 320 * (s - 0.5) ** 2 * 1.5 + 2 * Math.sin(37 * s)]));
  // Nobody has to say that it is finished.
  await expect(named(page)).toHaveText("Parabola");
  await expect.poll(() => written(graph)).toEqual([expect.stringMatching(/^y=.*x.*\^\{2\}/)]);
  const [parabola] = await written(graph);
  // Another reading of the same line takes its place, and back.
  await page.getByRole("button", { name: "Next reading" }).click();
  await expect(named(page)).not.toHaveText("Parabola");
  await expect.poll(async () => (await written(graph))[0]).not.toBe(parabola);
  expect(await written(graph)).toHaveLength(1);
  await page.getByRole("button", { name: "Previous reading" }).click();
  await expect.poll(() => written(graph)).toEqual([parabola]);
  // The line as it was drawn, which can then be kept as it is.
  await page.getByRole("button", { name: "Original" }).click();
  await expect.poll(() => written(graph)).toEqual([]);
  await page.getByRole("button", { name: "Keep as drawn" }).click();
  await expect(named(page)).toHaveText("Freeform curve");
  await expect.poll(async () => (await written(graph)).length).toBe(1);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => written(graph)).toEqual([]);
  expect(errors).toEqual([]);
});

test("rough shapes are put right, and what is no shape stays as it was drawn", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const graph = await add(page, "Graph");
  await takeUp(page, graph);
  await mode(page, "Draw");
  const [x, y] = await middle(graph.getByTestId("graph-plot"));
  const wobble = (s: number, by = 3) => by * (Math.sin(41 * s) + 0.6 * Math.sin(67 * s + 1));
  const along = (corners: Place[], by = 3) => curve(26 * (corners.length - 1), (s): Place => {
    const at = Math.min(corners.length - 1.0001, s * (corners.length - 1));
    const [a, b] = [corners[Math.floor(at)]!, corners[Math.floor(at) + 1]!];
    return [a[0] + (b[0] - a[0]) * (at % 1) + wobble(s, by), a[1] + (b[1] - a[1]) * (at % 1) + wobble(s + 0.3, by)];
  });
  const shapes: [string, Place[]][] = [
    ["Straight line", along([[x - 170, y + 60], [x + 150, y - 90]])],
    ["Circle", curve(90, (s) => { const [r, a] = [105 + wobble(s), 0.4 + 2 * Math.PI * s]; return [x + r * Math.cos(a), y + 0.97 * r * Math.sin(a)]; })],
    ["Rectangle", along([[x - 150, y - 70], [x + 146, y - 76], [x + 152, y + 72], [x - 147, y + 77], [x - 151, y - 66]])],
    ["Triangle", along([[x - 130, y + 80], [x + 140, y + 84], [x + 20, y - 110], [x - 127, y + 77]])],
    ["Freeform curve", curve(90, (s) => [x - 180 + 360 * s, y - 80 * Math.sin(2 + 7 * s ** 2) * (0.3 + s) - 40 * Math.sin(17 * s) * s])],
  ];
  for (const [name, places] of shapes) {
    await draw(page, places);
    await expect(named(page), name).toHaveText(name);
    await expect.poll(async () => (await written(graph)).length, { message: name }).toBeGreaterThan(0);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect.poll(() => written(graph), { message: name }).toEqual([]);
  }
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
  await expect(page.getByRole("radio", { name: "Deform" })).toBeChecked();
  expect(await blockIds(page)).toHaveLength(before.length + 1);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => blockIds(page)).toEqual(before);
  await expect(page.getByRole("radio", { name: "Create 3D" })).toBeChecked();
  await page.getByRole("button", { name: "Redo" }).click();
  await expect.poll(async () => (await blockIds(page)).length).toBe(before.length + 1);
  await expect(reading(page)).toContainText("Volume");
  expect(errors).toEqual([]);
});

test("the slice, the limits and the turn of a solid of revolution follow the pointer, and its sliders still work", async ({ page }) => {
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
  await mode(page, "Deform");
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

test("solids, surfaces and integrals are changed by their handles, and say what they have become", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  for (const [name, grip, by, before] of [["3D solid", "Radius", [40, 0], "\\approx"], ["Surface", "Height", [0, -50], "z="], ["Integral", "Upper limit", [60, 0], "\\approx"]] as const) {
    const block = await visualise(page, name);
    await takeUp(page, block);
    await mode(page, "Deform");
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
  // Only what is near the screen is drawn in 3D.
  await page.locator("[data-block-type=visualisation]").nth(1).scrollIntoViewIfNeeded();
  await expect(page.locator("[data-block-type=visualisation]").nth(1).getByRole("application")).toHaveAttribute("data-engine", "ready");
  expect(errors).toEqual([]);
});

/** What the panel says of where an object is: the three numbers, and how far it is turned. */
async function lying(page: Page): Promise<{ at: number[]; turned: string }> {
  const text = (await reading(page).innerText()).replace(/\s+/g, " ").replaceAll("−", "-");
  return { at: /Moved by \(([^)]*)\)/.exec(text)![1]!.split(",").map(Number), turned: /Turned by (.*?)(?: Put back|$)/.exec(text)![1]! };
}

test("an object is grabbed, turned and put back, and what it is stays the same", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const block = await visualise(page, "Solid of revolution");
  await expect(block.getByRole("application")).toHaveAttribute("data-engine", "ready");
  const maths = await latexIn(block);
  await takeUp(page, block);
  await mode(page, "Grab");
  const [x, y] = await middle(page.getByRole("application").first());
  await expect.poll(() => lying(page)).toEqual({ at: [0, 0, 0], turned: "0°" });

  // Sideways and up, and towards the person with the wheel.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 120, y - 60, { steps: 8 });
  const flat = await lying(page);
  await page.mouse.wheel(0, -200);
  await expect.poll(async () => (await lying(page)).at).not.toEqual(flat.at);
  await page.mouse.up();
  const moved = await lying(page);
  expect(moved.at.every((v) => Math.abs(v) > 0.01)).toBe(true);
  expect(moved.turned).toBe("0°");

  // Taken hold of again, it starts from where it is.
  await page.mouse.move(x + 120, y - 60);
  await page.mouse.down();
  await page.mouse.move(x + 121, y - 60);
  const again = await lying(page);
  expect(Math.hypot(...again.at.map((v, i) => v - moved.at[i]!))).toBeLessThan(0.1);
  await page.mouse.up();

  await mode(page, "Rotate");
  await page.mouse.move(x + 120, y - 60);
  await page.mouse.down();
  await page.mouse.move(x + 190, y - 10, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await lying(page)).turned).toMatch(/\d+(\.\d+)?° about \(/);
  expect(await latexIn(block)).toEqual(maths);

  // It is kept, and can be taken back or put back.
  const turned = (await lying(page)).turned;
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => (await lying(page)).turned).toBe("0°");
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect.poll(async () => (await lying(page)).turned).toBe(turned);
  await page.getByRole("button", { name: "Put back" }).click();
  await expect.poll(() => lying(page)).toEqual({ at: [0, 0, 0], turned: "0°" });
  await expect(page.getByRole("button", { name: "Put back" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a complex number is dragged to another place, and is still written as one", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const graph = await add(page, "Graph", "3+4i");
  await expect(graph.locator(`.graph-surface ellipse[fill$=", ${COLORS.blue})"]`)).toBeVisible();
  await takeUp(page, graph);
  await mode(page, "Deform");
  await drag(page, "Complex number", -60, 80);
  const [moved] = await latexIn(graph);
  expect(moved).toMatch(/^\d(\.\d+)?\+(\d(\.\d+)?)?i$/);
  expect(moved).not.toBe("3+4i");
  await expect(graph.locator(`.graph-surface ellipse[fill$=", ${COLORS.blue})"]`)).toBeVisible();
  expect(errors).toEqual([]);
});
