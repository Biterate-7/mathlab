import { expect, test } from "@playwright/test";
import { add, blockIds, blockMenu, latexIn, newBlockId, reload, start, watchForErrors } from "./helpers";

test("every block type can be added, edited and restored after a reload", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page, "All blocks");
  await add(page, "Text", "Some prose with $x^2$ inside. ");
  await page.keyboard.press("Control+b");
  await page.keyboard.type("Bold end");
  await add(page, "Heading", "A heading");
  await add(page, "Equation", "a=b+c");
  await add(page, "Calculation", "6*7");
  await add(page, "Graph", "y=x");
  const note = await add(page, "Note", "Because it follows.");
  await note.getByLabel("Kind of note").selectOption("proof");
  await expect(page.getByLabel("Result")).toContainText("42");

  const ids = await blockIds(page);
  await reload(page);
  await expect(page.locator("[data-block-id]")).toHaveCount(6);
  expect(await blockIds(page)).toEqual(ids);
  await expect(page.getByText("Some prose with")).toBeVisible();
  await expect(page.locator("strong", { hasText: "Bold end" })).toBeVisible();
  await expect(page.locator(".inline-math")).toHaveCount(1);
  await expect(page.getByRole("textbox", { name: "Heading" })).toHaveValue("A heading");
  await expect(page.getByLabel("Kind of note")).toHaveValue("proof");
  await expect(page.getByText("Because it follows.")).toBeVisible();
  await expect.poll(() => latexIn(page)).toEqual(["a=b+c", "6\\cdot7", "y=x"]);

  // Still editable after reopening.
  await page.locator("math-field").first().click();
  await expect(page.locator("math-field").first()).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.type("+d");
  await expect.poll(async () => (await latexIn(page))[0]).toBe("a=b+c+d");
  expect(errors).toEqual([]);
});

test("blocks keep their identity when moved by keyboard, menu and drag", async ({ page }) => {
  await start(page);
  await add(page, "Text", "First");
  await add(page, "Text", "Second");
  await add(page, "Text", "Third");
  const [a, b, c] = await blockIds(page);

  await page.keyboard.press("Alt+Shift+ArrowUp");
  expect(await blockIds(page)).toEqual([a, c, b]);
  await page.keyboard.type("!");
  await expect(page.locator(`[data-block-id="${c}"]`)).toContainText("Third!");

  await blockMenu(page, page.locator(`[data-block-id="${a}"]`), "Move down");
  expect(await blockIds(page)).toEqual([c, a, b]);

  const handle = (id: string) => page.locator(`[data-block-id="${id}"]`).getByRole("button", { name: /^Move or change/ });
  await page.locator(`[data-block-id="${b}"]`).hover();
  const from = (await handle(b!).boundingBox())!;
  const to = (await handle(c!).boundingBox())!;
  await page.mouse.move(from.x + 8, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(from.x + 8, from.y - 10, { steps: 4 });
  await page.mouse.move(to.x + 8, to.y - 4, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => blockIds(page)).toEqual([b, c, a]);
  await expect(page.getByRole("menu")).toHaveCount(0);

  await reload(page);
  await expect.poll(() => blockIds(page)).toEqual([b, c, a]);
});

test("a block can be lifted and moved with the keyboard alone", async ({ page }) => {
  await start(page);
  await add(page, "Text", "One");
  await add(page, "Text", "Two");
  const [a, b] = await blockIds(page);
  await page.locator(`[data-block-id="${b}"]`).getByRole("button", { name: /^Move or change/ }).focus();
  await page.keyboard.press("Space");
  await expect(page.getByText(/Picked up the block/)).toBeAttached();
  await page.waitForTimeout(100);
  await page.keyboard.press("ArrowUp");
  await expect(page.getByText(/Moved to position 1 of 2/)).toBeAttached();
  await page.keyboard.press("Space");
  await expect.poll(() => blockIds(page)).toEqual([b, a]);
});

test("deleting can be undone, and duplicates are independent", async ({ page }) => {
  await start(page);
  const block = await add(page, "Equation", "x+1");
  const [original] = await blockIds(page);
  const copyId = await newBlockId(page, () => blockMenu(page, block, "Duplicate"));
  const copy = page.locator(`[data-block-id="${copyId}"]`);
  await expect(page.locator(`[data-block-id="${copyId}"]:focus-within`)).toHaveCount(1);
  await page.keyboard.type("+y");
  await expect.poll(() => latexIn(copy)).toEqual(["x+1+y"]);
  expect(await latexIn(block)).toEqual(["x+1"]);

  await blockMenu(page, block, "Delete");
  expect(await blockIds(page)).toEqual([copyId]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => blockIds(page)).toEqual([original, copyId]);
  await expect.poll(() => latexIn(page)).toEqual(["x+1", "x+1+y"]);
});

test("blocks can be inserted between others and from an empty line", async ({ page }) => {
  await start(page);
  await add(page, "Text", "Above");
  await add(page, "Text", "Below");
  const [a, b] = await blockIds(page);

  const second = page.locator(`[data-block-id="${b}"]`);
  await second.getByRole("button", { name: "Insert a block here" }).click();
  await page.keyboard.type("equ");
  const middle = await newBlockId(page, () => page.keyboard.press("Enter"));
  expect(await blockIds(page)).toEqual([a, middle, b]);
  await expect(page.locator(`[data-block-id="${middle}"]`)).toHaveAttribute("data-block-type", "equation");

  // "/" in an empty text block swaps it for the chosen type.
  await add(page, "Text");
  await page.keyboard.press("/");
  await expect(page.getByRole("combobox", { name: "Insert a block" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-block-type]").last()).toHaveAttribute("data-block-type", "heading");
  await expect(page.locator("[data-block-id]")).toHaveCount(4);

  // Ctrl+Enter inserts below the current block; Escape backs out.
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("combobox", { name: "Insert a block" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-block-id]")).toHaveCount(4);
});

test("the caret travels between blocks", async ({ page }) => {
  await start(page);
  await add(page, "Heading", "Top");
  await add(page, "Text", "Middle");
  await add(page, "Equation", "x");
  const focused = () => page.locator("[data-block-type]:focus-within").getAttribute("data-block-type");
  await page.keyboard.press("ArrowUp");
  expect(await focused()).toBe("text");
  await page.keyboard.press("ArrowUp");
  expect(await focused()).toBe("heading");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  expect(await focused()).toBe("equation");
  // At the last block there is nowhere further to go, so it stays put.
  await page.keyboard.press("ArrowRight");
  expect(await focused()).toBe("equation");
});

test("Enter pressed straight after typing never discards an equation", async ({ page }) => {
  await start(page);
  await add(page, "Equation");
  await page.evaluate(() => {
    const field = document.activeElement as HTMLElement & { insert(s: string): void };
    // Change the value and press Enter within one task, as fast as is possible.
    field.insert("a^2+b^2");
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  await expect(page.locator("[data-block-type]")).toHaveCount(2);
  await expect.poll(() => latexIn(page)).toEqual(["a^2+b^2", ""]);
  await reload(page);
  await expect.poll(() => latexIn(page)).toEqual(["a^2+b^2", ""]);
});

test("the line for writing in words can be hidden", async ({ page }) => {
  await start(page);
  const bar = page.getByRole("form", { name: "Write in words" });
  await expect(bar.getByPlaceholder("Write mathematics in words, or say what to do with it")).toBeEnabled();
  await expect(bar.getByRole("button", { name: "Add to the page" })).toBeDisabled();
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByLabel("Show the line for writing in words").uncheck();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(bar).toHaveCount(0);
  await reload(page);
  await expect(bar).toHaveCount(0);
});
