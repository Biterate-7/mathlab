import { expect, type Locator, type Page } from "@playwright/test";
import { shadeOf, type CurveColor, type Theme } from "@/lib/grapher/project/colors";

/** Fails a test on any console error or uncaught exception. */
export function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(`Uncaught: ${e.message}`));
  return errors;
}

export async function newNotebook(page: Page, title?: string): Promise<void> {
  const before = page.url();
  await page.getByRole("complementary").getByRole("button", { name: "New notebook" }).click();
  await page.waitForURL((url) => url.href !== before && url.pathname.startsWith("/n/"));
  await expect(page.getByLabel("Page title")).toHaveValue("");
  if (title) await page.getByLabel("Notebook title").fill(title);
}

export async function start(page: Page, title?: string): Promise<void> {
  await page.goto("/");
  await newNotebook(page, title);
}

export type Kind = "Text" | "Heading" | "Equation" | "Calculation" | "Graph" | "Diagram" | "Note";

/** Adds a block at the end and waits until it can be typed into. */
export async function add(page: Page, kind: Kind, text?: string): Promise<Locator> {
  const id = await newBlockId(page, () =>
    page.getByRole("group", { name: "Add a block" }).getByRole("button", { name: kind, exact: true }).click(),
  );
  const block = page.locator(`[data-block-id="${id}"]`);
  await expect(page.locator(`[data-block-id="${id}"]:focus-within`)).toHaveCount(1);
  if (text) await page.keyboard.type(text);
  return block;
}

export const blockIds = (page: Page) =>
  page.locator("[data-block-id]").evaluateAll((els) => els.map((el) => el.getAttribute("data-block-id")!));

export async function newBlockId(page: Page, action: () => Promise<void>): Promise<string> {
  const before = await blockIds(page);
  await action();
  await expect(page.locator("[data-block-id]")).toHaveCount(before.length + 1);
  return (await blockIds(page)).find((id) => !before.includes(id))!;
}

/** Every expression, in order. The lines of a graph that aren't being worked on are only typeset. */
export const latexIn = (scope: Page | Locator) =>
  scope.locator("math-field, [data-line] [role=textbox] .sr-only").evaluateAll((els) => els.map((el) => (el.matches("math-field") ? (el as unknown as { value: string }).value : el.textContent!)));

export const saved = (page: Page) => expect(page.getByTestId("save-state")).toHaveText("Saved");

export async function reload(page: Page) {
  await saved(page);
  await page.reload();
  await expect(page.getByLabel("Page title")).toBeVisible();
}

export async function blockMenu(page: Page, block: Locator, item: string) {
  await block.hover({ position: { x: 5, y: 5 } });
  await block.getByRole("button", { name: /^Move or change/ }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

// ---------------------------------------------------------------- graphs

/** The drawing itself, which is a canvas. What is on it is read from its description and its pixels. */
export const board = (block: Locator) => block.getByRole("application", { name: "Graph", exact: true });
/** Its expressions, sliders, tables and so on. */
export const lines = (block: Locator) => block.locator("[data-line]");
export const line = (block: Locator, n: number) => lines(block).nth(n - 1);

/** What part of the plane a graph shows, from its own description. */
export async function viewOf(block: Locator): Promise<{ x: [number, number]; y: [number, number] }> {
  const described = (await board(block).getAttribute("aria-describedby"))!;
  const words = block.locator(`[id="${described}"]`);
  // It is brought up to date a moment after the graph is.
  await expect(words).toContainText("It shows x from");
  const text = (await words.textContent())!.replaceAll("−", "-");
  const [, left, right, low, high] = /x from (\S+) to (\S+) and y from (\S+) to ([-\d.]*\d)/.exec(text)!.map(Number);
  return { x: [left!, right!], y: [low!, high!] };
}
/** Where a place on a graph is on the page. */
export async function placeOf(block: Locator, x: number, y: number): Promise<{ x: number; y: number }> {
  const view = await viewOf(block);
  const box = (await board(block).boundingBox())!;
  return { x: box.x + ((x - view.x[0]) / (view.x[1] - view.x[0])) * box.width, y: box.y + ((view.y[1] - y) / (view.y[1] - view.y[0])) * box.height };
}
/** Whether something of this colour is drawn at a place on a graph. */
async function isDrawnAt(block: Locator, color: CurveColor, x: number, y: number, theme: Theme, within = 3): Promise<boolean> {
  const at = await placeOf(block, x, y);
  return board(block).evaluate((canvas: HTMLCanvasElement, { at, shade, within }) => {
    const box = canvas.getBoundingClientRect();
    const scale = canvas.width / box.width;
    const size = Math.ceil((within * 2 + 1) * scale);
    const { data } = canvas.getContext("2d")!.getImageData(Math.round((at.x - box.x - within) * scale), Math.round((at.y - box.y - within) * scale), size, size);
    const wanted = [1, 3, 5].map((i) => parseInt(shade.slice(i, i + 2), 16));
    for (let i = 0; i < data.length; i += 4) if (wanted.every((v, k) => Math.abs(data[i + k]! - v) < 26)) return true;
    return false;
  }, { at, shade: shadeOf(color, theme), within });
}
export const expectDrawn = (block: Locator, color: CurveColor, x: number, y: number, theme: Theme = "light") => expect.poll(() => isDrawnAt(block, color, x, y, theme), { message: `${color} at (${x}, ${y})` }).toBe(true);
export const expectNotDrawn = (block: Locator, color: CurveColor, x: number, y: number) => expect.poll(() => isDrawnAt(block, color, x, y, "light"), { message: `no ${color} at (${x}, ${y})` }).toBe(false);

/** Presses a line, which puts the caret in it. */
export async function pressLine(block: Locator, n: number): Promise<void> {
  await line(block, n).locator(".syntax").first().click();
  await expect(line(block, n).locator("math-field")).toBeFocused();
}
/** Types lines one after another, as a person would. */
export async function writeLines(page: Page, ...texts: string[]): Promise<void> {
  for (const [i, text] of texts.entries()) {
    if (i > 0) {
      const before = await page.locator("[data-line]").count();
      await page.keyboard.press("Enter");
      await expect(page.locator("[data-line]")).toHaveCount(before + 1);
    }
    await expect(page.locator("[data-line] math-field:focus")).toHaveCount(1);
    await page.keyboard.type(text);
  }
}
/** Pastes several lines into the one being worked on. */
export const paste = (page: Page, text: string) =>
  page.evaluate((given) => {
    const data = new DataTransfer();
    data.setData("text/plain", given);
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true, composed: true }));
  }, text);
