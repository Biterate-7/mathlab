import { expect, type Locator, type Page } from "@playwright/test";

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

export const latexIn = (scope: Page | Locator) =>
  scope.locator("math-field").evaluateAll((els) => els.map((el) => (el as unknown as { value: string }).value));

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

/** The visible x and y numbers, as a cheap reading of a plot's viewport. */
export const axisNumbers = (block: Locator) =>
  block.locator(".graph-surface text").evaluateAll((els) =>
    els.filter((el) => el.getAttribute("display") !== "none" && getComputedStyle(el).visibility !== "hidden").map((el) => el.textContent),
  );

/** Path data of the drawn curves with the given stroke colour. On screen it is a variable, with this to fall back on. */
export const curvePath = (block: Locator, color: string) =>
  block.locator(`.graph-surface path[stroke$=", ${color})"]`).evaluateAll((els) => els.map((el) => el.getAttribute("d") ?? ""));

export const COLORS = { blue: "#1d5fa8", red: "#c23b32", green: "#2a7a4b" };
