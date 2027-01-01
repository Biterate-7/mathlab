import { expect, test } from "@playwright/test";
import { COLORS, add, axisNumbers, blockMenu, curvePath, newBlockId, latexIn, reload, start, watchForErrors } from "./helpers";

const drawn = async (paths: string[]) => paths.some((d) => d.length > 200);

test("several curves share a graph, can be edited, and survive a reload", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const graph = await add(page, "Graph", "y=x^2");
  await expect.poll(async () => drawn(await curvePath(graph, COLORS.blue))).toBe(true);
  await page.keyboard.press("Enter");
  await expect(graph.locator("math-field").nth(1)).toBeFocused();
  await page.keyboard.type("y=sin(x)");
  await expect.poll(async () => drawn(await curvePath(graph, COLORS.red))).toBe(true);
  await page.keyboard.press("Enter");
  await expect(graph.locator("math-field").nth(2)).toBeFocused();
  await page.keyboard.type("x^2+y^2=4");
  await expect.poll(async () => drawn(await curvePath(graph, COLORS.green))).toBe(true);

  // Editing one expression redraws that curve and leaves the others alone.
  const [blue, red] = [await curvePath(graph, COLORS.blue), await curvePath(graph, COLORS.red)];
  await graph.locator("math-field").first().click();
  await expect(graph.locator("math-field").first()).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.type("-4");
  await expect.poll(() => curvePath(graph, COLORS.blue)).not.toEqual(blue);
  expect(await curvePath(graph, COLORS.red)).toEqual(red);

  // Hiding keeps the expression.
  await graph.getByRole("button", { name: "Show red curve" }).click();
  await expect.poll(async () => (await curvePath(graph, COLORS.red)).length).toBe(0);

  await reload(page);
  await expect.poll(() => latexIn(graph)).toHaveLength(3);
  await expect.poll(async () => drawn(await curvePath(graph, COLORS.blue))).toBe(true);
  await expect.poll(async () => drawn(await curvePath(graph, COLORS.green))).toBe(true);
  expect(await curvePath(graph, COLORS.red)).toHaveLength(0);
  await expect(graph.getByRole("button", { name: "Show red curve" })).toHaveAttribute("aria-pressed", "false");
  expect(errors).toEqual([]);
});

test("a dragged graph ends up where the pointer let go, however quick the drag", async ({ page }) => {
  await start(page);
  const graph = await add(page, "Graph", "(1,1)");
  const point = graph.locator(`.graph-surface ellipse[fill$=", ${COLORS.blue})"]`);
  await expect(point).toBeVisible();
  const place = async () => {
    const box = (await point.boundingBox())!;
    return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  };
  // Sent all at once, so that the moves come faster than the graph is redrawn.
  const drag = (...path: [number, number][]) =>
    graph.locator(".graph-surface").evaluate((surface, spots) => {
      const { left, top } = surface.getBoundingClientRect();
      spots.forEach(([x, y], i) => {
        const type = i === 0 ? "pointerdown" : i === spots.length - 1 ? "pointerup" : "pointermove";
        const [clientX, clientY] = [left + x, top + y];
        (document.elementFromPoint(clientX, clientY) ?? document).dispatchEvent(
          new PointerEvent(type, { clientX, clientY, pointerId: 1, pointerType: "mouse", isPrimary: true, bubbles: true, cancelable: true, buttons: type === "pointerup" ? 0 : 1 }),
        );
      });
    }, path);

  const before = await place();
  await drag([100, 60], [130, 80], [160, 100], [160, 100]);
  await expect.poll(place).toEqual({ x: before.x + 60, y: before.y + 40 });

  // A click moves nothing, and neither does letting go somewhere else.
  await drag([100, 60], [100, 60]);
  await drag([100, 60], [100, -40]);
  await page.waitForTimeout(100);
  expect(await place()).toEqual({ x: before.x + 60, y: before.y + 40 });
});

test("the view zooms and pans by mouse, wheel, buttons and keys, and is remembered", async ({ page }) => {
  await start(page);
  const graph = await add(page, "Graph", "y=x");
  const plot = graph.getByTestId("graph-plot");
  await expect.poll(() => axisNumbers(graph)).toContain("8");
  let before = await axisNumbers(graph);
  const changed = async () => {
    await expect.poll(() => axisNumbers(graph)).not.toEqual(before);
    before = await axisNumbers(graph);
  };

  const box = (await plot.boundingBox())!;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  // Until the graph is clicked the wheel belongs to the page.
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(150);
  expect(await axisNumbers(graph)).toEqual(before);

  await page.mouse.down();
  await page.mouse.move(centre.x + 150, centre.y + 60, { steps: 6 });
  await page.mouse.up();
  await changed();
  for (let i = 0; i < 5; i += 1) await page.mouse.wheel(0, -120);
  await changed();
  await graph.getByRole("button", { name: "Zoom out" }).click();
  await graph.getByRole("button", { name: "Zoom out" }).click();
  await changed();
  await plot.focus();
  for (let i = 0; i < 4; i += 1) await page.keyboard.press("ArrowRight");
  await changed();

  await page.waitForTimeout(400);
  await reload(page);
  await expect.poll(() => axisNumbers(graph)).toEqual(before);

  await graph.getByRole("button", { name: "Reset view" }).click();
  await expect.poll(() => axisNumbers(graph)).toContain("−8");
});

test("settings and size apply at once and persist", async ({ page }) => {
  await start(page);
  const graph = await add(page, "Graph", "y=x");
  await expect.poll(() => axisNumbers(graph)).toContain("8");
  await graph.getByRole("button", { name: "Graph settings" }).click();
  await page.getByLabel("Axis numbers").uncheck();
  await expect.poll(() => axisNumbers(graph)).toHaveLength(0);
  await page.getByLabel("Axis numbers").check();
  await page.getByLabel("Grid").uncheck();

  await page.getByLabel("x minimum").fill("0");
  await page.getByLabel("x maximum").fill("-5");
  await page.keyboard.press("Enter");
  await expect(page.getByText("The first number must be smaller")).toBeVisible();
  await page.getByLabel("x maximum").fill("100");
  await page.keyboard.press("Enter");
  await expect.poll(() => axisNumbers(graph)).toContain("80");
  await page.keyboard.press("Escape");

  const plot = graph.getByTestId("graph-plot");
  const height = (await plot.boundingBox())!.height;
  const handle = graph.getByRole("separator", { name: "Graph height" });
  await handle.scrollIntoViewIfNeeded();
  const grip = (await handle.boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + 4);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + 84, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await plot.boundingBox())!.height).toBeCloseTo(height + 80, -1);
  // The drawing takes up the new room too.
  await expect.poll(async () => (await graph.locator(".graph-surface svg").boundingBox())!.height).toBe((await plot.boundingBox())!.height);

  await reload(page);
  await expect.poll(() => axisNumbers(graph)).toContain("80");
  expect((await plot.boundingBox())!.height).toBeCloseTo(height + 80, -1);
  await graph.getByRole("button", { name: "Graph settings" }).click();
  await expect(page.getByLabel("Grid")).not.toBeChecked();
});

test("the plot follows the width of the notebook", async ({ page }) => {
  await start(page);
  const graph = await add(page, "Graph", "x^2+y^2=9");
  const surface = graph.locator(".graph-surface svg");
  await expect(surface).toBeVisible();
  for (const width of [1280, 700, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await expect
      .poll(async () => {
        const [svg, plot] = [await surface.boundingBox(), await graph.getByTestId("graph-plot").boundingBox()];
        return Math.abs(svg!.width - plot!.width) + Math.abs(svg!.height - plot!.height);
      })
      .toBeLessThan(2);
    expect((await surface.boundingBox())!.height).toBeGreaterThan(200);
    // Nothing spills out sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test("a graph takes the full screen and comes back as it was", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const graph = await add(page, "Graph", "y=x^2");
  await expect.poll(async () => drawn(await curvePath(graph, COLORS.blue))).toBe(true);
  const plot = graph.getByTestId("graph-plot");
  await plot.focus();
  for (let i = 0; i < 3; i += 1) await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(400);
  const [home, box, latex] = [await axisNumbers(graph), await plot.boundingBox(), await latexIn(graph)];
  const isFull = () => page.evaluate(() => document.fullscreenElement !== null);

  for (const leave of [() => page.keyboard.press("Escape"), () => page.getByRole("button", { name: "Exit full screen" }).click()]) {
    await graph.getByRole("button", { name: "Full screen" }).click();
    await expect.poll(isFull).toBe(true);
    const { width, height } = page.viewportSize()!;
    await expect.poll(() => plot.boundingBox()).toEqual({ x: 0, y: 0, width, height });
    await expect.poll(async () => (await graph.locator(".graph-surface svg").boundingBox())!.height).toBe(height);
    // Nothing underneath can be reached.
    expect(await page.evaluate(() => document.querySelector("[data-testid=canvas] h1")!.closest("[inert]") !== null)).toBe(true);
    await leave();
    await expect(page.locator("[data-stage], [inert]")).toHaveCount(0);
    await expect.poll(isFull).toBe(false);
    await expect.poll(() => axisNumbers(graph)).toEqual(home);
    expect(await plot.boundingBox()).toEqual(box);
  }
  expect(await latexIn(graph)).toEqual(latex);
  // The view was never changed, so there is nothing to undo or save, and the wheel works on it.
  await graph.getByRole("button", { name: "Full screen" }).click();
  await expect(plot).toBeFocused();
  await page.mouse.move(400, 300);
  await page.mouse.wheel(0, -240);
  await expect.poll(() => axisNumbers(graph)).not.toEqual(home);
  expect(errors).toEqual([]);
});

test("expressions that cannot be drawn say why", async ({ page }) => {
  await start(page);
  const graph = await add(page, "Graph", "y=ax");
  await expect(graph).toContainText("a has no value here. Graphs can use x and y.");
  await page.keyboard.press("Control+a");
  await page.keyboard.type("y>x");
  await expect(graph).toContainText("Inequalities can’t be shaded yet.");
  await page.keyboard.press("Control+a");
  await page.keyboard.type("y=1/x");
  await expect.poll(async () => drawn(await curvePath(graph, COLORS.blue))).toBe(true);
});

test("an equation can be graphed, and hovering a curve reads off its coordinates", async ({ page }) => {
  await start(page);
  const equation = await add(page, "Equation", "y=x^2-1");
  const id = await newBlockId(page, () => blockMenu(page, equation, "Graph this"));
  const graph = page.locator(`[data-block-id="${id}"]`);
  await expect.poll(() => latexIn(graph)).toEqual(["y=x^2-1"]);
  await expect.poll(async () => drawn(await curvePath(graph, COLORS.blue))).toBe(true);
  const plot = graph.getByTestId("graph-plot");
  await plot.scrollIntoViewIfNeeded();
  const box = (await plot.boundingBox())!;
  const unit = box.width / 20;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + unit);
  await expect(graph.getByTestId("trace")).toContainText(/^\((0|−?0\.0\d*), −(1|0\.99\d*)\)$/);
});

test("complex numbers and equations in z are drawn as they are typed", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const graph = await add(page, "Graph", "z=3+4i");
  await expect(graph.locator(`.graph-surface ellipse[fill$=", ${COLORS.blue})"]`)).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(graph.locator("math-field").nth(1)).toBeFocused();
  // Typed as on a keyboard: without Shift, that key is a backslash.
  await page.keyboard.press("Shift+Backslash");
  await page.keyboard.type("z-1");
  await page.keyboard.press("Shift+Backslash");
  await page.keyboard.type("=2");
  await expect.poll(async () => drawn(await curvePath(graph, COLORS.red))).toBe(true);
  await page.keyboard.press("Enter");
  await expect(graph.locator("math-field").nth(2)).toBeFocused();
  await page.keyboard.type("arg(z)=pi/4");
  await expect.poll(async () => (await curvePath(graph, COLORS.green)).some((d) => d.length > 20)).toBe(true);
  await page.keyboard.press("Enter");
  await expect(graph.locator("math-field").nth(3)).toBeFocused();
  await page.keyboard.type("z^2=-1");
  await expect(graph.getByText("Both sides have to be real")).toBeVisible();
  expect(errors).toEqual([]);
});
