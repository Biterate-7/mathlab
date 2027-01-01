import { expect, test, type Page } from "@playwright/test";
import { add, latexIn, paste, reload, start, watchForErrors, type Kind } from "./helpers";

// A times sign is ×, * or an x with a space on either side, wherever mathematics is typed.
const tight = (latex: string[]) => latex.map((l) => l.replace(/\s/g, ""));
const result = (page: Page) => page.getByRole("status", { name: "Result" });

test("an x between two values becomes a times sign as it is typed", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  for (const kind of ["Equation", "Calculation", "Graph"] satisfies Kind[]) {
    const block = await add(page, kind);
    for (const [typed, expected] of [
      ["5 x 4", "5\\times4"], ["5 × 4", "5\\times4"], ["5 * 4", "5\\cdot4"], ["5 x (2+3)", "5\\times\\left(2+3\\right)"], ["1/2 x 4", "\\frac12\\times4"],
      ["3 × (x + 2)", "3\\times\\left(x+2\\right)"], ["2 x 3 x 4", "2\\times3\\times4"],
      ["5x", "5x"], ["x + 5", "x+5"], ["2x + 3", "2x+3"], ["5x(2+3)", "5x\\left(2+3\\right)"],
    ] as const) {
      await page.keyboard.type(typed);
      await expect.poll(async () => tight(await latexIn(block))[0], `${kind}: ${typed}`).toBe(expected);
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.press("Backspace");
    }
  }
  expect(errors).toEqual([]);
});

test("a calculation multiplies however it is written", async ({ page }) => {
  await start(page);
  const block = await add(page, "Calculation");
  for (const [typed, expected] of [["5 x 4", "20"], ["5x4", "20"], ["5 × 4", "20"], ["5 x -4", "−20"], ["3(2 + 4 x 5)", "66"]] as const) {
    await page.keyboard.type(typed);
    await expect(result(page), typed).toContainText(expected.replace("−", ""));
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
  }
  await paste(page, "5 x (2+3)");
  await expect.poll(async () => tight(await latexIn(block))).toEqual(["5\\times(2+3)"]);
  await expect(result(page)).toContainText("25");
});

test("words multiply with into, and keep it on the page", async ({ page }) => {
  await start(page);
  const field = page.getByRole("textbox", { name: "Mathematics in words" });
  for (const text of ["5 into 4", "5 x 4", "x INTO 5", "3 into (x + 2)"]) {
    await field.fill(text);
    await field.press("Enter");
  }
  const expected = ["5\\cdot4=20", "5\\cdot4=20", "5x", "3(x+2)"];
  await expect.poll(async () => tight(await latexIn(page))).toEqual(expected);
  await reload(page);
  await expect.poll(async () => tight(await latexIn(page))).toEqual(expected);
});
