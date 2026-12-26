import { expect, test } from "@playwright/test";
import { add, blockIds, latexIn, newNotebook, reload, saved, start, watchForErrors } from "./helpers";

test("first visit welcomes, and a new notebook opens on a ready page", async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Start a notebook" })).toBeVisible();
  await page.getByRole("main").getByRole("button", { name: "New notebook" }).click();
  await expect(page.getByRole("heading", { name: "This page is empty." })).toBeVisible();
  await expect(page.getByText(/^Add an equation, write a note or create a graph\./)).toBeVisible();
  expect(errors).toEqual([]);
});

test("notebooks and pages can be created, renamed and switched without mixing contents", async ({ page }) => {
  await start(page, "Algebra");
  const sidebar = page.getByRole("complementary");
  await page.getByLabel("Page title").fill("Groups");
  await add(page, "Text", "Group theory notes");

  await sidebar.getByRole("button", { name: "New page" }).click();
  await expect(page.getByLabel("Page title")).toHaveValue("");
  await page.getByLabel("Page title").fill("Rings");
  await add(page, "Text", "Ring theory notes");

  await newNotebook(page, "Topology");
  await add(page, "Equation", "V-E+F=2");

  // Leave immediately after typing: nothing unsaved may be lost.
  await sidebar.getByRole("link", { name: "Algebra" }).click();
  await expect(page.getByLabel("Page title")).toHaveValue("Rings");
  await expect(page.getByText("Ring theory notes")).toBeVisible();
  await expect(page.getByText("Group theory notes")).toHaveCount(0);
  await expect(sidebar.getByRole("link", { name: "Rings" })).toHaveAttribute("aria-current", "page");
  await sidebar.getByRole("link", { name: "Groups" }).click();
  await expect(page.getByText("Group theory notes")).toBeVisible();

  // Rename from the sidebar.
  await sidebar.getByRole("link", { name: "Groups" }).hover();
  await sidebar.getByRole("button", { name: "Actions for Groups" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.keyboard.type("Group axioms");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Page title")).toHaveValue("Group axioms");

  await reload(page);
  await expect(page.getByLabel("Notebook title")).toHaveValue("Algebra");
  await expect(page.getByLabel("Page title")).toHaveValue("Group axioms");
  await sidebar.getByRole("link", { name: "Topology" }).click();
  await expect.poll(() => latexIn(page)).toEqual(["V-E+F=2"]);
});

test("pages can be reordered and deleted", async ({ page }) => {
  await start(page, "N");
  const sidebar = page.getByRole("complementary");
  await page.getByLabel("Page title").fill("One");
  await sidebar.getByRole("button", { name: "New page" }).click();
  await expect(page.getByLabel("Page title")).toHaveValue("");
  await page.getByLabel("Page title").fill("Two");
  const pages = sidebar.getByRole("list", { name: "Pages in N" }).getByRole("link");
  await expect(pages).toHaveText(["One", "Two"]);

  await sidebar.getByRole("link", { name: "Two" }).hover();
  await sidebar.getByRole("button", { name: "Actions for Two" }).click();
  await page.getByRole("menuitem", { name: "Move up" }).click();
  await expect(pages).toHaveText(["Two", "One"]);

  await sidebar.getByRole("button", { name: "Actions for Two" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete page" }).click();
  await expect(pages).toHaveText(["One"]);
  await expect(page.getByLabel("Page title")).toHaveValue("One");
});

test("deleting a notebook asks first and leaves the others intact", async ({ page }) => {
  await start(page, "Keep");
  await add(page, "Text", "Precious");
  await newNotebook(page, "Discard");
  const sidebar = page.getByRole("complementary");
  const openDelete = async () => {
    await sidebar.getByRole("link", { name: "Discard" }).hover();
    await sidebar.getByRole("button", { name: "Actions for Discard" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
  };
  await openDelete();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(sidebar.getByRole("link", { name: "Discard" })).toBeVisible();
  await openDelete();
  await page.getByRole("button", { name: "Delete notebook" }).click();
  await expect(sidebar.getByRole("link", { name: "Discard" })).toHaveCount(0);
  await expect(page.getByText("Precious")).toBeVisible();
  await reload(page);
  await expect(page.getByText("Precious")).toBeVisible();
  await expect(sidebar.getByRole("link", { name: "Discard" })).toHaveCount(0);
});

test("addresses that lead nowhere are explained", async ({ page }) => {
  await start(page);
  const url = new URL(page.url());
  await saved(page);
  await page.goto(`/n/${url.pathname.split("/")[2]}/pg_missing`);
  await expect(page.getByRole("heading", { name: "This page isn’t here" })).toBeVisible();
  await page.goto("/n/nb_missing/pg_missing");
  await expect(page.getByRole("heading", { name: "This notebook isn’t here" })).toBeVisible();
  await page.getByRole("button", { name: "Open your notebooks" }).click();
  await expect(page.getByLabel("Page title")).toBeVisible();
});

test("work typed just before a reload is not lost", async ({ page }) => {
  await start(page);
  await add(page, "Text", "Typed a moment ago");
  await page.reload(); // no wait for "Saved"
  await expect(page.getByText("Typed a moment ago")).toBeVisible();
  expect(await blockIds(page)).toHaveLength(1);
});

test("a failed save is reported, and retried until it works", async ({ page }) => {
  await start(page);
  await saved(page);
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    Object.assign(window, { repair: () => (IDBObjectStore.prototype.put = original) });
    IDBObjectStore.prototype.put = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await add(page, "Text", "Unsaved for now");
  await expect(page.getByText("Unable to save")).toBeVisible();
  await expect(page.getByText("Saved", { exact: true })).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { repair(): void }).repair());
  await page.getByRole("button", { name: "Try again" }).click();
  await reload(page);
  await expect(page.getByText("Unsaved for now")).toBeVisible();
});

test("a second tab sees what the first one saves", async ({ page, context }) => {
  await start(page);
  await add(page, "Text", "First");
  await saved(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.getByText("First")).toBeVisible();
  await page.keyboard.type(" and second");
  await expect(other.getByText("First and second")).toBeVisible();
});
