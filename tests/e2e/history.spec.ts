import { expect, test, type Page } from "@playwright/test";
import { add, blockIds, latexIn, reload, start, watchForErrors } from "./helpers";

const dialog = (page: Page) => page.getByRole("dialog", { name: "Version history" });
async function commit(page: Page, name: string) {
  await page.getByRole("button", { name: "Version history" }).click();
  await dialog(page).getByLabel("Commit name").fill(name);
  await dialog(page).getByRole("button", { name: "Commit", exact: true }).click();
  await expect(dialog(page).getByRole("heading", { name, exact: true })).toBeVisible();
}
const close = (page: Page) => dialog(page).getByRole("button", { name: "Close" }).click();

test("a commit can be compared with, restored and returned from", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page, "Limits");
  await add(page, "Equation", "a=1");
  await add(page, "Text", "First thoughts");
  const ids = await blockIds(page);
  await commit(page, "Start");
  await close(page);

  await page.locator("math-field").first().click();
  // The field takes focus a moment after the click.
  await expect(page.locator("[data-block-type=equation]:focus-within")).toHaveCount(1);
  await page.keyboard.press("End");
  await page.keyboard.type("+b");
  await expect.poll(() => latexIn(page)).toEqual(["a=1+b"]);
  await add(page, "Heading", "Added later");
  await page.getByRole("button", { name: "Version history" }).click();
  await expect(dialog(page)).toContainText("1 block added, 1 changed since the last commit");
  await expect(dialog(page).locator("section")).toContainText("Added later");

  await dialog(page).getByRole("button", { name: /^Start/ }).click();
  // Compared with something later, the changes still read forwards.
  await dialog(page).getByText("Changes", { exact: true }).click();
  await dialog(page).getByRole("combobox").selectOption({ label: "Now" });
  await expect(dialog(page)).toContainText("What changed from “Start” to Now");
  await expect(dialog(page).locator("section")).toContainText("Added later");
  await dialog(page).getByRole("button", { name: "Restore" }).click();
  await page.getByRole("dialog", { name: "Restore “Start”?" }).getByRole("button", { name: "Restore" }).click();
  await expect(dialog(page)).toBeHidden();
  expect(await blockIds(page)).toEqual(ids);
  await expect.poll(() => latexIn(page)).toEqual(["a=1"]);
  await reload(page);
  expect(await blockIds(page)).toEqual(ids);

  // What was replaced is still there.
  await page.getByRole("button", { name: "Version history" }).click();
  await dialog(page).getByRole("button", { name: /^Before restoring/ }).click();
  await dialog(page).getByText("Contents", { exact: true }).click();
  await expect(dialog(page)).toContainText("Added later");
  expect(errors).toEqual([]);
});

test("cancelling a restore changes nothing", async ({ page }) => {
  await start(page);
  await add(page, "Heading", "One");
  await commit(page, "A");
  await dialog(page).getByRole("button", { name: "Restore" }).click();
  await page.getByRole("dialog", { name: "Restore “A”?" }).getByRole("button", { name: "Cancel" }).click();
  await expect(dialog(page).getByRole("list", { name: "Versions" }).getByRole("listitem")).toHaveCount(2);
});

test("another tab sees a restored notebook", async ({ page, context }) => {
  await start(page);
  await add(page, "Heading", "Before");
  await commit(page, "A");
  await close(page);
  await page.getByRole("textbox", { name: "Heading" }).fill("After");
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.getByRole("textbox", { name: "Heading" })).toHaveValue("After");
  await page.getByRole("button", { name: "Version history" }).click();
  await dialog(page).getByRole("button", { name: /^A/ }).click();
  await dialog(page).getByRole("button", { name: "Restore" }).click();
  await page.getByRole("dialog", { name: "Restore “A”?" }).getByRole("button", { name: "Restore" }).click();
  await expect(other.getByRole("textbox", { name: "Heading" })).toHaveValue("Before");
});
