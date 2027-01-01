import { expect, test, type Locator, type Page } from "@playwright/test";
import { shadeOf } from "@/lib/grapher/project/colors";
import { add, blockIds, blockMenu, board, expectDrawn, expectNotDrawn, latexIn, line, lines, newBlockId, paste, placeOf, pressLine, reload, saved, start, viewOf, watchForErrors, writeLines } from "./helpers";

/** Graphs as blocks of a page: put in, moved about, worked on beside each other, and kept. */

const graphs = (page: Page) => page.locator("[data-block-type=graph]");
const field = (page: Page) => page.getByRole("textbox", { name: "Mathematics in words" });
const say = async (page: Page, words: string) => {
  await field(page).fill(words);
  await field(page).press("Enter");
};
const middleOf = async (block: Locator) => {
  const box = (await board(block).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

test("several curves share a graph, can be edited, and survive a reload", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const graph = await add(page, "Graph");
  await writeLines(page, "y=x^2", "y=sin(x)", "x^2+y^2=9");
  await expectDrawn(graph, "blue", 2, 4);
  await expectDrawn(graph, "orange", 1.571, 1);
  await expectDrawn(graph, "green", 3, 0);

  // Editing one line redraws that curve and leaves the others alone.
  await pressLine(graph, 1);
  await page.keyboard.press("End");
  await page.keyboard.type("-4");
  await expectDrawn(graph, "blue", 0, -4);
  await expectNotDrawn(graph, "blue", 2, 4);
  await expectDrawn(graph, "orange", 1.571, 1);

  // Hiding keeps the line.
  await graph.getByRole("button", { name: "Hide line 2" }).click();
  await expectNotDrawn(graph, "orange", 1.571, 1);

  await reload(page);
  await expect.poll(() => latexIn(graph)).toHaveLength(3);
  await expectDrawn(graph, "blue", 0, -4);
  await expectDrawn(graph, "green", 3, 0);
  await expectNotDrawn(graph, "orange", 1.571, 1);
  await expect(graph.getByRole("button", { name: "Show line 2" })).toHaveAttribute("aria-pressed", "false");
  expect(errors).toEqual([]);
});

test("a line that is pressed as soon as the page opens takes what is typed", async ({ page }) => {
  await start(page);
  const graph = await add(page, "Graph");
  await writeLines(page, "y=x");
  // The editor for mathematics is only fetched once a line is used, and here it is slow to come.
  await saved(page);
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await route.continue();
  });
  await page.reload();
  await line(graph, 1).locator(".syntax").first().click();
  await page.mouse.move(5, 5);
  await expect(line(graph, 1).locator("math-field")).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.type("+3");
  await expectDrawn(graph, "blue", 1, 4);
});

test("two graphs on a page know nothing of each other, with writing before, between and after them", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  await add(page, "Text", "Before. ");
  const first = await add(page, "Graph");
  await writeLines(page, "y=ax");
  await line(first, 1).getByRole("button", { name: "Create slider for a" }).click();
  await add(page, "Equation", "e=mc");
  const second = await add(page, "Graph");
  await writeLines(page, "y=ax^2");
  await page.keyboard.press("ArrowRight");
  await line(second, 1).getByRole("button", { name: "Create slider for a" }).click();
  await add(page, "Calculation", "6*7");

  // The same letter is a different one on each.
  const [a, b] = [first.getByRole("slider", { name: "a", exact: true }), second.getByRole("slider", { name: "a", exact: true })];
  await a.focus();
  await page.keyboard.press("Home");
  await expect(a).toHaveAttribute("aria-valuetext", "−10");
  await expect(b).toHaveAttribute("aria-valuetext", "1");
  await second.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(async () => (await viewOf(second)).x[1]).toBeLessThan((await viewOf(first)).x[1]);
  const views = [await viewOf(first), await viewOf(second)];
  await expectDrawn(second, "blue", 1, 1);

  await reload(page);
  await expect(page.locator("[data-block-id]")).toHaveCount(5);
  await expect(a).toHaveAttribute("aria-valuetext", "−10");
  await expect(b).toHaveAttribute("aria-valuetext", "1");
  await expect.poll(async () => [await viewOf(first), await viewOf(second)]).toEqual(views);
  expect(errors).toEqual([]);
});

test("a graph is copied, moved and deleted like any other block, and all of it can be taken back", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  await add(page, "Text", "Words");
  const graph = await add(page, "Graph");
  await writeLines(page, "y=ax");
  await line(graph, 1).getByRole("button", { name: "Create slider for a" }).click();
  const [text, original] = await blockIds(page);
  const copyId = await newBlockId(page, () => blockMenu(page, graph, "Duplicate"));
  const copy = page.locator(`[data-block-id="${copyId}"]`);
  const slider = (block: Locator) => block.getByRole("slider", { name: "a", exact: true });
  await slider(copy).focus();
  await page.keyboard.press("End");
  await expect(slider(copy)).toHaveAttribute("aria-valuetext", "10");
  await expect(slider(graph)).toHaveAttribute("aria-valuetext", "1");
  await expectDrawn(copy, "blue", 0.5, 5);
  await expectDrawn(graph, "blue", 3, 3);

  await blockMenu(page, copy, "Move up");
  expect(await blockIds(page)).toEqual([text, copyId, original]);
  // It is still at work after being moved.
  await expectDrawn(copy, "blue", 0.5, 5);
  await blockMenu(page, copy, "Delete");
  await expect(graphs(page)).toHaveCount(1);
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await expect(graphs(page)).toHaveCount(2);
  await expect(slider(copy)).toHaveAttribute("aria-valuetext", "10");
  await blockMenu(page, copy, "Delete");
  await reload(page);
  expect(await blockIds(page)).toEqual([text, original]);
  await expect(slider(graph)).toHaveAttribute("aria-valuetext", "1");
  expect(errors).toEqual([]);
});

test("moving a slider or the view changes nothing on the page outside the graph", async ({ page }) => {
  await start(page);
  await add(page, "Text", "Some words that stay as they are.");
  await add(page, "Equation", "y=x+1");
  const other = await add(page, "Graph");
  await writeLines(page, "y=x");
  const graph = await add(page, "Graph");
  await writeLines(page, "y=ax");
  await line(graph, 1).getByRole("button", { name: "Create slider for a" }).click();
  await saved(page);
  const id = await graph.getAttribute("data-block-id");
  await page.evaluate((own) => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver((changes) => {
      for (const { target } of changes) {
        const block = (target instanceof Element ? target : target.parentElement)?.closest("[data-block-id]");
        if (block && block.getAttribute("data-block-id") !== own) seen.push(block.getAttribute("data-block-type") ?? "");
      }
    }).observe(document.querySelector("[data-testid=canvas]")!, { subtree: true, childList: true, attributes: true, characterData: true });
  }, id);
  const slider = graph.getByRole("slider", { name: "a", exact: true });
  await slider.focus();
  await page.evaluate(() => { (window as unknown as { seen: string[] }).seen.length = 0; });
  for (let i = 0; i < 12; i += 1) await page.keyboard.press("ArrowRight");
  await graph.getByRole("button", { name: "Zoom in" }).click();
  await saved(page);
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
  await expectDrawn(other, "blue", 2, 2);
});

test("the view zooms and pans by mouse, wheel, buttons and keys, and is remembered", async ({ page }) => {
  await start(page);
  const graph = await add(page, "Graph", "y=x");
  await expectDrawn(graph, "blue", 3, 3);
  const home = await viewOf(graph);
  let before = home;
  const changed = async () => {
    await expect.poll(() => viewOf(graph)).not.toEqual(before);
    await page.waitForTimeout(700);
    before = await viewOf(graph);
  };
  const centre = await middleOf(graph);

  // Until the graph is clicked the wheel belongs to the page.
  await page.mouse.move(centre.x, centre.y + 40);
  await page.mouse.wheel(0, -60);
  await page.waitForTimeout(700);
  expect(await viewOf(graph)).toEqual(before);

  await page.mouse.down();
  await page.mouse.move(centre.x + 90, centre.y + 80, { steps: 6 });
  await page.mouse.up();
  await changed();
  expect(before.x[0]).toBeLessThan(home.x[0]);
  for (let i = 0; i < 5; i += 1) await page.mouse.wheel(0, -120);
  await changed();
  expect(before.x[1] - before.x[0]).toBeLessThan(home.x[1] - home.x[0]);
  await graph.getByRole("button", { name: "Zoom out" }).click();
  await graph.getByRole("button", { name: "Zoom out" }).click();
  await changed();
  await board(graph).focus();
  for (let i = 0; i < 4; i += 1) await page.keyboard.press("ArrowRight");
  await changed();

  await reload(page);
  await expect.poll(() => viewOf(graph)).toEqual(before);
  await graph.getByRole("button", { name: "Reset view" }).click();
  await expect.poll(() => viewOf(graph)).toEqual(home);
});

test("settings and size apply at once and persist", async ({ page }) => {
  await start(page);
  const graph = await add(page, "Graph", "y=x");
  const settings = graph.getByRole("button", { name: "Graph settings" });
  await settings.click();
  const panel = graph.getByRole("complementary", { name: "Graph settings" });
  await panel.getByLabel("Name of the graph").fill("A straight line");
  await panel.getByRole("radio", { name: "Polar" }).click();
  await panel.getByRole("radio", { name: "Degrees" }).click();
  await panel.getByLabel("Name of the x-axis").fill("Time");
  await panel.getByLabel("Same scale on both axes").click();
  await panel.getByLabel("Lowest x").fill("0");
  await panel.getByLabel("Highest x").fill("100");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await viewOf(graph)).x).toEqual([0, 100]);
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toHaveCount(0);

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
  await expect.poll(async () => (await board(graph).boundingBox())!.height).toBe((await plot.boundingBox())!.height);

  await reload(page);
  await expect(graph.getByText("A straight line", { exact: true })).toBeVisible();
  await expect.poll(async () => (await viewOf(graph)).x).toEqual([0, 100]);
  expect((await plot.boundingBox())!.height).toBeCloseTo(height + 80, -1);
  await settings.click();
  await expect(panel.getByRole("radio", { name: "Polar" })).toBeChecked();
  await expect(panel.getByRole("radio", { name: "Degrees" })).toBeChecked();
  await expect(panel.getByLabel("Name of the x-axis")).toHaveValue("Time");
});

test("the graph follows the width of the page, down to a phone’s", async ({ page }) => {
  await start(page);
  const graph = await add(page, "Graph", "x^2+y^2=9");
  await expectDrawn(graph, "blue", 3, 0);
  for (const width of [1280, 700, 375]) {
    await page.setViewportSize({ width, height: 800 });
    await expect
      .poll(async () => {
        const [canvas, plot] = [await board(graph).boundingBox(), await graph.getByTestId("graph-plot").boundingBox()];
        return Math.abs(canvas!.width - plot!.width) + Math.abs(canvas!.height - plot!.height);
      })
      .toBeLessThan(2);
    expect((await board(graph).boundingBox())!.height).toBeGreaterThan(200);
    expect((await board(graph).boundingBox())!.width).toBeGreaterThan(280);
    // Nothing spills out sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expectDrawn(graph, "blue", 3, 0);
  }
  await graph.getByRole("button", { name: "Graph settings" }).click();
  await expect(graph.getByRole("complementary", { name: "Graph settings" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("a graph takes the full screen and comes back as it was", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const graph = await add(page, "Graph", "y=x^2");
  await expectDrawn(graph, "blue", 2, 4);
  const before = await viewOf(graph);
  await board(graph).focus();
  for (let i = 0; i < 3; i += 1) await page.keyboard.press("ArrowRight");
  await expect.poll(() => viewOf(graph)).not.toEqual(before);
  await page.waitForTimeout(700);
  const plot = graph.getByTestId("graph-plot");
  const [home, box, latex] = [await viewOf(graph), await plot.boundingBox(), await latexIn(graph)];
  const isFull = () => page.evaluate(() => document.fullscreenElement !== null);

  for (const leave of [() => page.keyboard.press("Escape"), () => page.getByRole("button", { name: "Exit full screen" }).click()]) {
    await graph.getByRole("button", { name: "Full screen" }).click();
    await expect.poll(isFull).toBe(true);
    const { width, height } = page.viewportSize()!;
    await expect.poll(() => plot.boundingBox()).toEqual({ x: 0, y: 0, width, height });
    await expect.poll(async () => (await board(graph).boundingBox())!.height).toBe(height);
    // Nothing underneath can be reached.
    expect(await page.evaluate(() => document.querySelector("[data-testid=canvas] h1")!.closest("[inert]") !== null)).toBe(true);
    await leave();
    await expect(page.locator("[data-stage], [inert]")).toHaveCount(0);
    await expect.poll(isFull).toBe(false);
    await expect.poll(() => viewOf(graph)).toEqual(home);
    expect(await plot.boundingBox()).toEqual(box);
  }
  expect(await latexIn(graph)).toEqual(latex);
  expect(errors).toEqual([]);
});

test("an equation can be graphed, and a curve reads off its coordinates", async ({ page }) => {
  await start(page);
  const equation = await add(page, "Equation", "y=x^2-1");
  const id = await newBlockId(page, () => blockMenu(page, equation, "Graph this"));
  const graph = page.locator(`[data-block-id="${id}"]`);
  await expect.poll(() => latexIn(graph)).toEqual(["y=x^2-1"]);
  await expectDrawn(graph, "blue", 2, 3);
  await board(graph).scrollIntoViewIfNeeded();
  const at = await placeOf(graph, 1.5, 1.25);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 4, at.y - 12, { steps: 4 });
  await page.mouse.up();
  await expect(graph.getByTestId("graph-plot")).toContainText("Gradient 3");
});

test("undoing works on the graph that is being worked on, and leaves writing elsewhere to itself", async ({ page }) => {
  await start(page);
  const equation = await add(page, "Equation", "p=q");
  const graph = await add(page, "Graph");
  await writeLines(page, "y=x");
  await page.keyboard.press("Enter");
  await expect(lines(graph)).toHaveCount(2);
  await board(graph).focus();
  await page.keyboard.press("Control+z");
  await expect(lines(graph)).toHaveCount(1);
  expect(await latexIn(equation)).toEqual(["p=q"]);
  // The keys that move a graph are ordinary keys while something is being written.
  const view = await viewOf(graph);
  await equation.locator("math-field").click();
  await expect(equation.locator("math-field")).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.type("+f0t");
  await page.waitForTimeout(700);
  expect(await viewOf(graph)).toEqual(view);
  expect(await latexIn(equation)).toEqual(["p=q+f0t"]);
});

test("asking for graphs in words puts them on the page, and changes the one that is chosen", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const url = page.url();
  await say(page, "Draw the graph of x^2");
  await expect(graphs(page)).toHaveCount(1);
  await expectDrawn(graphs(page), "blue", 2, 4);

  await say(page, "Add the derivative to this graph");
  await expect(lines(graphs(page))).toHaveCount(2);
  await expectDrawn(graphs(page), "orange", 2, 4);
  await expectDrawn(graphs(page), "orange", 1, 2);
  await expect(graphs(page)).toHaveCount(1);

  // Each of these is about something of its own.
  for (const [words, x, y] of [["Plot y = sin(x)", 1.571, 1], ["Graph 2x + 3y = 12", 3, 2], ["Plot f(x) = x^2 - 4x + 3", 2, -1], ["Add a slider for a to y = ax^2", 1, 1]] as const) {
    const before = await graphs(page).count();
    await page.getByTestId("canvas").getByLabel("Page title").click();
    await say(page, words);
    await expect(graphs(page), words).toHaveCount(before + 1);
    await expectDrawn(graphs(page).last(), "blue", x, y);
  }
  await expect(graphs(page).last().getByRole("slider", { name: "a", exact: true })).toBeVisible();
  await page.getByTestId("canvas").getByLabel("Page title").click();
  const alone = await graphs(page).count();
  await say(page, "Compare x^2 and x^3");
  await expect(graphs(page)).toHaveCount(alone + 1);
  await expectDrawn(graphs(page).last(), "blue", 1.5, 2.25);
  await expectDrawn(graphs(page).last(), "orange", 1.5, 3.375);

  // One that makes no sense says so, and changes nothing.
  const count = await graphs(page).count();
  await say(page, "Plot x^2 + + )");
  await expect(page.getByText("“x^2 + + )” can’t be drawn, because it has a closing bracket too many.")).toBeVisible();
  expect(await graphs(page).count()).toBe(count);
  expect(page.url()).toBe(url);
  expect(errors).toEqual([]);
});

test("a graph is compared with an earlier version, restored, and exported", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page, "Versions");
  const graph = await add(page, "Graph");
  await paste(page, "y=ax^2\na=1");
  await expectDrawn(graph, "blue", 2, 4);
  const history = page.getByRole("dialog", { name: "Version history" });
  await page.getByRole("button", { name: "Version history" }).click();
  await history.getByRole("textbox").fill("Start");
  await history.getByRole("button", { name: "Commit", exact: true }).click();
  await expect(history.getByRole("button", { name: /^Start/ })).toBeVisible();
  await history.getByRole("button", { name: "Close" }).click();

  const a = graph.getByRole("slider", { name: "a", exact: true });
  await a.focus();
  await page.keyboard.press("Home");
  await expect(a).toHaveAttribute("aria-valuetext", "−10");
  await page.getByRole("button", { name: "Version history" }).click();
  await expect(history).toContainText("1 block changed since the last commit");
  await expect(history.locator("section")).toContainText("Line changed from");
  await history.getByRole("button", { name: /^Start/ }).click();
  await history.getByRole("button", { name: "Restore" }).click();
  await page.getByRole("dialog", { name: "Restore “Start”?" }).getByRole("button", { name: "Restore" }).click();
  await expect(history).toBeHidden();
  // The graph that is open takes in what was restored.
  await expect(a).toHaveAttribute("aria-valuetext", "1");
  await expectDrawn(graph, "blue", 2, 4);

  await page.getByRole("button", { name: "Export as PDF" }).click();
  const dialog = page.getByRole("dialog", { name: "Export as PDF" });
  await expect(dialog.getByRole("list", { name: "Preview" }).locator(`path[stroke="${shadeOf("blue", "light")}"]`).first()).toBeAttached();
  const saving = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download PDF" }).click();
  expect((await saving).suggestedFilename()).toBe("Versions.pdf");
  expect(errors).toEqual([]);
});

test("there is nowhere to go for graphs but a page", async ({ page }) => {
  await start(page, "Only pages");
  const sidebar = page.getByRole("complementary", { name: "Notebooks" });
  await expect(sidebar.getByRole("button", { name: "New notebook" })).toBeVisible();
  await expect(sidebar.getByText(/graph/i)).toHaveCount(0);
  await expect(page.locator('a[href^="/g"]')).toHaveCount(0);
  // The address one used to have still leads somewhere, and says that it isn't here.
  await saved(page);
  await page.goto("/g/gr_nothing");
  await expect(page.getByText(/^That graph isn’t here/)).toBeVisible();
  await page.waitForURL(/\/n\//);
});

test("graphs that were made outside notebooks are moved into one, and old links to them still work", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page, "Mine");
  await saved(page);
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const asked = indexedDB.open("mathlab");
      asked.onsuccess = () => resolve(asked.result);
      asked.onerror = () => reject(asked.error);
    });
    const item = (id: string, latex: string) => ({ type: "expression", id, folder: null, latex, color: "blue", isHidden: false, label: "", hasLabel: false, fields: {}, onClick: "", hasArrows: false });
    const kept = (id: string, title: string, items: object[]) => ({ id, version: 1, title, createdAt: 1, updatedAt: 1, items, view: { x: [-4, 4], y: [-4, 4] }, home: { x: [-4, 4], y: [-4, 4] }, space: {}, settings: { theme: "dark" }, seed: 1 });
    await new Promise<void>((resolve, reject) => {
      const work = db.transaction("graphs", "readwrite");
      work.objectStore("graphs").put(kept("gr_old", "Waves", [item("a", "y=k\\sin(x)"), item("b", "k=2")]));
      work.oncomplete = () => resolve();
      work.onerror = () => reject(work.error);
    });
    db.close();
    // One that a closed tab had no time to save.
    localStorage.setItem("mathlab:graph:gr_late", JSON.stringify(kept("gr_late", "Late", [item("c", "y=x")])));
  });
  await page.goto("/g/gr_old");
  await page.waitForURL(/\/n\/nb_graphs\/pg_gr_old/);
  await expect(page.getByText(/^Graphs are part of notebooks now\. Your 2 graphs/)).toBeVisible();
  await expect(page.getByLabel("Page title")).toHaveValue("Waves");
  await expectDrawn(graphs(page), "blue", 1.571, 2);
  await page.getByRole("link", { name: "Late" }).click();
  await expect(page.getByLabel("Page title")).toHaveValue("Late");
  await expectDrawn(graphs(page), "blue", 2, 2);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("mathlab:graph:")))).toEqual([]);
  await page.reload();
  await expect(page.getByLabel("Page title")).toHaveValue("Late");
  await expectDrawn(graphs(page), "blue", 2, 2);
  await expect(page.getByRole("link", { name: "Mine" })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("complex numbers and equations in z are drawn as they are typed", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const graph = await add(page, "Graph");
  await paste(page, "z=3+4i\n|z-1|=2\narg(z)=pi/4");
  await expect(lines(graph)).toHaveCount(3);
  await expectDrawn(graph, "blue", 3, 4);
  await expectDrawn(graph, "orange", 3, 0);
  await expectDrawn(graph, "green", 2, 2);
  await expectNotDrawn(graph, "green", -2, -2);
  expect(errors).toEqual([]);
});
