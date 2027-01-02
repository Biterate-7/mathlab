import { expect, test } from "@playwright/test";
import { add, latexIn, reload, start, watchForErrors } from "./helpers";

test("natural typing produces structured, typeset mathematics", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const type = async (text: string, expected: string | RegExp) => {
    const block = await add(page, "Equation", text);
    await expect.poll(async () => (await latexIn(block))[0]).toMatch(typeof expected === "string" ? new RegExp(`^${escape(expected)}$`) : expected);
    // Typeset output, not raw source.
    await expect(block.locator("math-field").locator(".ML__latex")).toHaveCount(1);
  };
  await type("1/2", "\\frac12");
  await type("x^2", "x^2");
  await type("sqrt2", "\\sqrt2");
  await type("alpha+beta ", "\\alpha+\\beta");
  await type("sin(x)", /^\\sin\\left\(x\\right\)$|^\\sin\(x\)$/);
  await type("x_1", "x_1");
  await type("sum_k=1", /^\\sum_\{k=1\}\^\{\\placeholder\{\}\}/);
  await reload(page);
  await expect.poll(async () => (await latexIn(page)).slice(0, 4)).toEqual(["\\frac12", "x^2", "\\sqrt2", "\\alpha+\\beta"]);
  expect(errors).toEqual([]);
});

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test("the notation strip builds integrals, limits, roots and matrices", async ({ page }) => {
  await start(page);
  const strip = page.getByRole("toolbar", { name: "Mathematical notation" });
  const insert = async (tool: string, fill: string, expected: RegExp) => {
    const block = await add(page, "Equation");
    await strip.getByRole("button", { name: tool, exact: true }).click();
    if (fill) await page.keyboard.type(fill);
    await expect.poll(async () => (await latexIn(block))[0]).toMatch(expected);
  };
  await insert("Integral", "0", /^\\int_0\^\{\\placeholder\{\}\}|^\\int_\{0\}/);
  await insert("Limit", "0", /^\\lim_\{x\\to0\}/);
  await insert("Root of any order", "3", /^\\sqrt\[3\]/);
  await insert("Fraction", "1", /^\\frac\{?1/);

  const matrix = await add(page, "Equation");
  await strip.getByRole("button", { name: "Symbols" }).click();
  await page.getByRole("dialog", { name: "Symbols" }).getByLabel("Search symbols").fill("2 by 2 matrix");
  await page.getByRole("button", { name: "2 by 2 matrix", exact: true }).click();
  await page.keyboard.type("1");
  await expect.poll(async () => (await latexIn(matrix))[0]).toMatch(/^\\begin\{pmatrix\}\s*1/);
});

test("calculations are right, update when edited, and explain failure", async ({ page }) => {
  await start(page);
  const block = await add(page, "Calculation", "1/3");
  const result = block.getByLabel("Result");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("+1/4");
  await expect(result).toContainText("\\frac{7}{12}");
  await expect(result).toContainText("0.583333333333");

  const replace = async (text: string) => {
    await page.keyboard.press("Control+a");
    await page.keyboard.type(text);
  };
  await replace("1/0");
  await expect(result).toContainText("Undefined: this divides by zero.");
  await replace("a+1");
  await expect(result).toContainText("a has no value");
  await replace("2+");
  await expect(result).toContainText("An operator is missing a value");
  await replace("2+3=");
  await expect(result.locator(".sr-only")).toHaveText("5");
  await replace("sin(30)");
  await expect(result).toContainText("-0.98803162409");
  await block.getByLabel("Angle unit").selectOption("degrees");
  await expect(result).toContainText("\\frac{1}{2}");

  await reload(page);
  await expect(page.getByLabel("Angle unit")).toHaveValue("degrees");
  await expect(page.getByLabel("Result")).toContainText("\\frac{1}{2}");
});

test("a runaway calculation is stopped and the page stays usable", async ({ page }) => {
  await start(page);
  const block = await add(page, "Calculation");
  await page.evaluate(() => {
    const field = document.activeElement as HTMLElement & { insert(s: string): void };
    field.insert("\\sum_{k=1}^{10000000000}\\sin(k^2)");
  });
  await add(page, "Text", "Still responsive");
  await expect(page.getByTestId("canvas").getByText("Still responsive")).toBeVisible();
  await expect(block.getByLabel("Result")).toContainText("takes too long");
});

test("maths within text can be created, reopened and removed", async ({ page }) => {
  await start(page);
  await add(page, "Text", "Let ");
  await page.keyboard.press("Control+m");
  const field = page.locator("[popover] math-field");
  await expect(field).toBeFocused();
  // At a person's pace, so that every key is rendered before the next.
  await page.keyboard.type("x/2", { delay: 80 });
  await page.keyboard.press("Enter");
  await expect(field).toHaveCount(0);
  await page.keyboard.type(" be small.");
  const inline = page.locator(".inline-math");
  await expect(inline.locator(".sr-only")).toHaveText("\\frac{x}{2}");
  await expect(page.getByRole("textbox", { name: "Text" })).toContainText("be small.");

  await reload(page);
  await inline.click();
  await expect(field).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.type("+1");
  await page.keyboard.press("Enter");
  await expect(inline.locator(".sr-only")).toHaveText("\\frac{x}{2}+1");

  await inline.click();
  await expect(field).toBeFocused();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Enter");
  await expect(inline).toHaveCount(0);
});
