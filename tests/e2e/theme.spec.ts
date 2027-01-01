import { expect, test, type Page } from "@playwright/test";
import { add, expectDrawn, expectNotDrawn, newBlockId, pressLine, saved, start, watchForErrors, writeLines } from "./helpers";

const theme = (page: Page) => page.evaluate(() => document.documentElement.getAttribute("theme"));
const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const DARK = "rgb(17, 17, 17)";
const LIGHT = "rgb(255, 255, 255)";

async function choose(page: Page, name: "Light" | "Dark" | "System") {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await dialog.getByText(name, { exact: true }).click();
  await expect(dialog.getByRole("radio", { name })).toBeChecked();
  return dialog;
}

/** Everything on screen that has the background of a light page. */
const whites = (page: Page) =>
  page.evaluate(() => {
    // Painted, since colours can be given in several ways.
    const brush = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
    return [...document.querySelectorAll<HTMLElement>("body, body *")].flatMap((el) => {
      brush.clearRect(0, 0, 1, 1);
      brush.fillStyle = getComputedStyle(el).backgroundColor;
      brush.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = brush.getImageData(0, 0, 1, 1).data;
      const { width, height } = el.getBoundingClientRect();
      // Marks such as the bar that takes hold of something may be light. Surfaces may not.
      return Math.min(r!, g!, b!) > 200 && a! > 80 && width > 12 && height > 12 ? [`${el.tagName} ${el.className}`] : [];
    });
  });

test("the theme is chosen in the settings, at once and for good", async ({ page }) => {
  const errors = watchForErrors(page);
  await page.emulateMedia({ colorScheme: "light" });
  await start(page);
  expect(await background(page)).toBe(LIGHT);
  expect(await whites(page)).not.toEqual([]);

  const dialog = await choose(page, "Dark");
  expect(await background(page)).toBe(DARK);
  await page.keyboard.press("ArrowLeft");
  await expect(dialog.getByRole("radio", { name: "Light" })).toBeChecked();
  expect(await background(page)).toBe(LIGHT);
  await page.keyboard.press("ArrowRight");
  await dialog.getByRole("button", { name: "Done" }).click();

  await page.reload();
  expect(await background(page)).toBe(DARK);
  await page.goto("/nothing/here");
  await expect(page.getByRole("heading")).toBeVisible();
  expect(await background(page)).toBe(DARK);
  expect(errors.filter((e) => !e.includes("404"))).toEqual([]);
});

test("the system's theme is followed until another is chosen", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await start(page);
  expect(await theme(page)).toBe("dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => theme(page)).toBe("light");

  await (await choose(page, "Dark")).getByRole("button", { name: "Done" }).click();
  await page.emulateMedia({ colorScheme: "dark" });
  await page.emulateMedia({ colorScheme: "light" });
  expect(await theme(page)).toBe("dark");

  await choose(page, "System");
  expect(await theme(page)).toBe("light");
});

test("the wrong theme is never painted", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => localStorage.setItem("mathlab:theme", "dark"));
  // Without any of the app's own scripts, only the one in the head can have done it.
  await page.route(/\.js(\?|$)/, (route) => route.abort());
  await page.goto("/");
  expect(await theme(page)).toBe("dark");
  expect(await background(page)).toBe(DARK);
});

test("a choice reaches the other tabs", async ({ page, context }) => {
  await start(page);
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.getByLabel("Page title")).toBeVisible();
  await choose(page, "Dark");
  await expect.poll(() => theme(other)).toBe("dark");
});

/** What each drawing on the page is painted on. */
const papers = (page: Page) =>
  page.locator("canvas").evaluateAll((all) => all.flatMap((canvas) => {
    // Some hold only what lies over a graph, and are clear.
    const [r, g, b, a] = (canvas as HTMLCanvasElement).getContext("2d")?.getImageData(3, 3, 1, 1).data ?? [];
    return a === 255 ? [`rgb(${r}, ${g}, ${b})`] : [];
  }));

test("everything on a page is dark, and a graph keeps its place and its curves", async ({ page }) => {
  const errors = watchForErrors(page);
  await page.emulateMedia({ colorScheme: "light" });
  await start(page);
  await add(page, "Text", "Some words");
  await add(page, "Calculation", "2+3");
  await newBlockId(page, async () => {
    await page.getByRole("group", { name: "Add a block" }).getByRole("button", { name: "Visualise" }).click();
    await page.getByRole("menuitem", { name: "Integral", exact: true }).click();
  });
  const graph = await add(page, "Graph");
  await writeLines(page, "y=x^2-1");
  await expectDrawn(graph, "blue", 2, 3);
  await expect.poll(() => papers(page)).toEqual([LIGHT, LIGHT]);

  await (await choose(page, "Dark")).getByRole("button", { name: "Done" }).click();
  expect(await whites(page)).toEqual([]);
  await expectDrawn(graph, "blue", 2, 3, "dark");
  await expect.poll(() => papers(page)).toEqual([DARK, DARK]);

  // It is still a graph: it zooms and can be written in.
  await graph.getByRole("button", { name: "Zoom in" }).click();
  await pressLine(graph, 1);
  await page.keyboard.press("End");
  await page.keyboard.type("+1");
  await expectDrawn(graph, "blue", 1, 1, "dark");

  await newBlockId(page, () => page.getByRole("group", { name: "Add a block" }).getByRole("button", { name: "Diagram", exact: true }).click());
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  expect(await whites(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test("a graph can keep colours of its own, on a page of either theme", async ({ page }) => {
  const errors = watchForErrors(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await start(page);
  const graph = await add(page, "Graph");
  const around = () => graph.locator("[data-graph-editor]").evaluate((el) => getComputedStyle(el).backgroundColor);
  const give = async (name: string) => {
    await graph.getByRole("button", { name: "Graph settings" }).click();
    await graph.getByRole("radio", { name, exact: true }).click();
    await graph.getByRole("button", { name: "Graph settings" }).click();
  };
  await writeLines(page, "y=x");
  await expectDrawn(graph, "blue", 2, 2, "dark");
  expect(await around()).toBe(DARK);

  await give("Light");
  await expectDrawn(graph, "blue", 2, 2, "light");
  expect(await around()).toBe(LIGHT);
  expect(await background(page)).toBe(DARK);
  await saved(page);
  await page.reload();
  await expectDrawn(graph, "blue", 2, 2, "light");

  await give("High contrast");
  await expectDrawn(graph, "blue", 2, 2, "contrast");
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => background(page)).toBe(LIGHT);
  expect(await around()).toBe("rgb(0, 0, 0)");

  await give("The same as the rest of MathLab");
  await expectDrawn(graph, "blue", 2, 2, "light");
  await expectNotDrawn(graph, "blue", 2, -2);
  expect(errors).toEqual([]);
});
