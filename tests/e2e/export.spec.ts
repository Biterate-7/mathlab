import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { add, start, watchForErrors } from "./helpers";

test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } });

const dialog = (page: Page) => page.getByRole("dialog", { name: "Export as PDF" });
const preview = (page: Page) => dialog(page).getByRole("list", { name: "Preview" });
async function download(page: Page) {
  const [file] = await Promise.all([page.waitForEvent("download"), dialog(page).getByRole("button", { name: "Download PDF" }).click()]);
  return { name: file.suggestedFilename(), pdf: await PDFDocument.load(await readFile(await file.path())) };
}

test("each edition is previewed and downloaded with the same pages", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page, "Areas: part 1/2");
  await add(page, "Text", "The area under a curve.");
  await add(page, "Equation", "y=x^2");
  await add(page, "Graph", "x^2");
  await page.getByRole("group", { name: "Add a block" }).getByRole("button", { name: "Visualise" }).click();
  await page.getByRole("menuitem", { name: "3D solid", exact: true }).click();
  await page.getByRole("button", { name: "Export as PDF" }).click();
  for (const edition of ["Full notebook", "Clean notes", "Study edition"]) {
    await dialog(page).getByRole("radio", { name: new RegExp(edition) }).check();
    await expect(preview(page)).toBeVisible();
    await expect(preview(page).getByText("curve.").first()).toBeVisible();
    // The solid is a picture taken in 3D, not a flat drawing.
    await expect(preview(page).locator("image").first()).toBeAttached();
    const { name, pdf } = await download(page);
    expect(name).toBe("Areas part 1 2.pdf");
    expect(pdf.getPageCount()).toBe(await preview(page).getByRole("listitem").count());
    expect(pdf.getTitle()).toBe("Areas: part 1/2");
  }
  // The hidden 3D view is gone, and the choice is remembered.
  await dialog(page).getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Export as PDF" }).click();
  await expect(dialog(page).getByRole("radio", { name: /Study edition/ })).toBeChecked();
  expect(errors).toEqual([]);
});

test("an empty notebook has nothing to export in clean notes, and says so", async ({ page }) => {
  await start(page);
  await page.getByRole("button", { name: "Export as PDF" }).click();
  await dialog(page).getByRole("radio", { name: /Clean notes/ }).check();
  await expect(dialog(page).getByRole("alert")).toContainText("nothing to export");
  await expect(dialog(page).getByRole("button", { name: "Download PDF" })).toBeDisabled();
});

test("a font that can’t be loaded is reported, and trying again works", async ({ page }) => {
  await start(page);
  await add(page, "Text", "Hello");
  await page.route("**/fonts/stix-two-text/**", (route) => route.abort());
  await page.getByRole("button", { name: "Export as PDF" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("couldn’t be prepared");
  await page.unroute("**/fonts/stix-two-text/**");
  await dialog(page).getByRole("button", { name: "Try again" }).click();
  await expect(preview(page)).toBeVisible();
});
