import { expect, test, type Page } from "@playwright/test";
import { latexIn, reload, start, watchForErrors } from "./helpers";

// Mathematics written in words, which MathLab reads and works out itself.
const field = (page: Page) => page.getByRole("textbox", { name: "Mathematics in words" });
const proposals = (page: Page) => page.getByTestId("proposal");
const write = async (page: Page, words: string) => {
  await field(page).fill(words);
  await field(page).press("Enter");
};
const page$ = (page: Page) => expect.poll(async () => (await latexIn(page)).map((l) => l.replace(/\s/g, "")));

test("words become mathematics, and unclear ones become a question", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  await write(page, "x squared plus three x minus four equals zero");
  await page$(page).toEqual(["x^2+3x-4=0"]);
  await write(page, "one over x plus two");
  await expect(proposals(page)).toHaveCount(1);
  const choices = proposals(page).getByRole("group", { name: "Which did you mean?" }).getByRole("button");
  await expect(choices).toHaveCount(2);
  expect(await latexIn(page)).toHaveLength(1);
  await choices.nth(1).click();
  await expect(proposals(page)).toHaveCount(0);
  await expect(page.locator("[data-block-id]")).toHaveCount(2);
  await reload(page);
  await expect(page.locator("[data-block-id]")).toHaveCount(2);
  expect(errors).toEqual([]);
});

test("a derivation in words is separate entries that can be corrected, undone and named", async ({ page }) => {
  await start(page);
  await write(page, "Start with x squared plus five x plus six equals zero");
  await page$(page).toEqual(["x^2+5x+6=0"]);
  await write(page, "Factorise the equation");
  await expect(page.locator("[data-block-id]")).toHaveCount(2);
  await write(page, "Therefore x is equal to minus two or minus three");
  await expect(page.locator("[data-block-id]")).toHaveCount(3);
  await write(page, "Actually change the three to five");
  await expect.poll(async () => (await latexIn(page))[2]).toMatch(/5/);
  const before = (await latexIn(page)).slice(0, 2);
  await page.getByRole("button", { name: "Undo", exact: true }).last().click();
  await expect.poll(async () => (await latexIn(page))[2]).toMatch(/3/);
  expect((await latexIn(page)).slice(0, 2)).toEqual(before);
  await page.locator("[data-block-id]").first().locator("math-field").click();
  await write(page, "Call this equation one");
  await expect(page.getByRole("button", { name: /^Equation 1\./ })).toBeVisible();
  await reload(page);
  await expect(page.getByRole("button", { name: /^Equation 1\./ })).toBeVisible();
});

test("what is waiting can be edited, rejected or accepted together", async ({ page }) => {
  await start(page);
  await write(page, "y");
  await expect(proposals(page)).toHaveCount(1);
  await expect(proposals(page)).toContainText("Check that this is right.");
  await proposals(page).getByRole("button", { name: "Edit" }).click();
  await expect(proposals(page).locator("math-field")).toBeFocused();
  await page.keyboard.type("+1");
  await page.keyboard.press("Enter");
  await page$(page).toEqual(["y+1"]);
  await write(page, "a");
  await expect(proposals(page)).toHaveCount(1);
  await proposals(page).getByRole("button", { name: "Reject" }).click();
  await expect(proposals(page)).toHaveCount(0);
  await write(page, "b");
  await write(page, "c");
  await expect(proposals(page)).toHaveCount(2);
  await page.getByRole("button", { name: "Accept all" }).click();
  await page$(page).toEqual(["y+1", "b", "c"]);
});

test("words that aren’t understood are kept, and go nowhere by themselves", async ({ page }) => {
  let sent = 0;
  await page.route("**/api/command", (route) => { sent += 1; return route.continue(); });
  await start(page);
  await write(page, "x squared plus");
  const notice = page.getByTestId("words-notice");
  await expect(notice).toContainText("x squared plus");
  expect(sent).toBe(0);
  await notice.getByRole("button", { name: "Edit and try again" }).click();
  await expect(field(page)).toHaveValue("x squared plus");
  await expect(notice).toHaveCount(0);
});
