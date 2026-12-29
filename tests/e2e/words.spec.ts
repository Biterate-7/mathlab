import { expect, test, type Page } from "@playwright/test";
import { add, latexIn, reload, start, watchForErrors } from "./helpers";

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

test("words that aren’t understood are kept, and nothing is sent anywhere", async ({ page }) => {
  await start(page);
  await add(page, "Equation", "x=1");
  const sent: string[] = [];
  page.on("request", (request) => request.method() !== "GET" && sent.push(request.url()));
  const notice = page.getByTestId("words-notice");
  for (const [words, why] of [["x squared plus", "stops part way"], ["Draw me a cylinder with a hole in it", "didn’t understand"], ["Can you help me?", "didn’t understand"]] as const) {
    await write(page, words);
    await expect(notice).toContainText(words);
    await expect(notice).toContainText(why);
    await notice.getByRole("button", { name: "Edit and try again" }).click();
    await expect(field(page)).toHaveValue(words);
    await expect(notice).toHaveCount(0);
  }
  expect(await latexIn(page)).toEqual(["x=1"]);
  expect(sent).toEqual([]);
  await field(page).fill("");
  await field(page).press("ArrowUp");
  await expect(field(page)).toHaveValue("Can you help me?");
});

test("a graph and an area can be asked for", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  await add(page, "Equation", "f(x)=x^2");
  await write(page, "Plot this");
  await expect(page.locator("[data-block-type=graph] .graph-surface path").first()).toBeAttached();
  await page.locator("[data-block-type=equation] math-field").click();
  await write(page, "Visualise the area under this from 0 to 2");
  await expect(page.locator("[data-block-type=visualisation]").getByLabel("Results")).toContainText("2.6666");
  await reload(page);
  await expect(page.locator("[data-block-id]")).toHaveCount(3);
  expect(errors).toEqual([]);
});

test("figures are made in words, then changed, and the changes taken back", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  await write(page, "Create a sphere with radius 4");
  const figure = page.locator("[data-block-type=visualisation]");
  await expect(figure.getByLabel("Results")).toContainText("268.08");
  await write(page, "Make it bigger");
  await expect(figure.getByLabel("Results")).toContainText("904.77");
  await write(page, "Turn it into a cylinder with height 5");
  await expect(figure.getByLabel("Results")).toContainText("565.48");
  await write(page, "undo");
  await write(page, "undo");
  await expect(figure.getByLabel("Results")).toContainText("268.08");
  await write(page, "Show the area under x squared from 0 to 2 with 10 rectangles");
  await expect(figure).toHaveCount(2);
  // What was just made is brought into view.
  await expect(figure.nth(1)).toBeInViewport({ ratio: 0.6 });
  await write(page, "Make it 100 rectangles");
  await expect(figure.nth(1).getByLabel("Results")).toContainText("2.6666");
  await expect(figure.nth(1)).toContainText("100");
  await reload(page);
  await expect(figure).toHaveCount(2);
  expect(errors).toEqual([]);
});

test("tables, steps and comparisons can be asked for", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  await write(page, "Make a table of x squared from 0 to 3");
  await expect(page.locator("[data-block-type=table] tbody tr")).toHaveCount(4);
  await write(page, "Show the steps for differentiating x squared times sine x");
  await expect(page.locator("[data-block-type=text]")).toContainText("Product rule");
  await write(page, "Where do x squared and x plus 6 meet");
  await expect.poll(async () => (await latexIn(page)).at(-1)).toContain("-2,4");
  expect(errors).toEqual([]);
});

test("a phrase that isn’t understood offers some that are, to press", async ({ page }) => {
  await start(page);
  await write(page, "x squared");
  await page$(page).toEqual(["x^2"]);
  await write(page, "Explain why the derivative is 2x");
  const tries = page.getByTestId("words-notice").getByRole("group", { name: "Things to try" });
  await expect(tries.getByRole("button")).toHaveText(["Show the steps for differentiating this", "Differentiate this"]);
  await tries.getByRole("button", { name: "Differentiate this" }).click();
  await expect(page.getByTestId("words-notice")).toHaveCount(0);
  await expect.poll(async () => (await latexIn(page)).at(-1)).toContain("2x");
  await field(page).press("ArrowUp");
  await expect(field(page)).toHaveValue("Differentiate this");
});

test("Ctrl+K reaches the line from inside an equation, which stays selected until it is let go", async ({ page }) => {
  await start(page);
  await add(page, "Equation", "x=1");
  await page.keyboard.press("Control+k");
  await expect(field(page)).toBeFocused();
  await expect(page.getByTestId("words-selection")).toContainText("Working on equation");
  await expect(page.getByText("MathLab reads this and works it out in this browser.")).toBeVisible();
  await page.getByRole("button", { name: "Don’t use this block" }).click();
  await expect(page.getByTestId("words-selection")).toHaveCount(0);
});

test("what is being typed is read back, and ways to finish it are offered", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  await write(page, "x squared minus 4");
  await page$(page).toEqual(["x^2-4"]);
  const reading = page.getByTestId("words-reading");
  const offered = page.getByRole("listbox", { name: "Suggestions" }).getByRole("option");
  await field(page).fill("how quickly is this changing");
  await expect(reading).toContainText("Differentiate");
  // Nothing happens until it is sent.
  expect(await latexIn(page)).toHaveLength(1);
  await field(page).fill("one over x plus one");
  await expect(reading).toContainText("Could be");
  // Chosen with the keyboard alone.
  await field(page).fill("find the ro");
  await expect(offered.first()).toHaveText("Find the roots");
  await field(page).press("ArrowDown");
  await expect(offered.first()).toHaveAttribute("aria-selected", "true");
  await field(page).press("Enter");
  await expect.poll(async () => (await latexIn(page)).length).toBe(2);
  await expect.poll(async () => (await latexIn(page))[1]).toContain("-2");
  // One that needs a number is written out, to be finished.
  await field(page).fill("find the tang");
  await expect(offered.first()).toContainText("Find the tangent at x =");
  await field(page).press("Tab");
  await expect(field(page)).toHaveValue(/^Find the tangent at x = $/);
  expect(errors).toEqual([]);
});

test("several things asked for at once are done in turn, and what worked is kept when one can’t be", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  await write(page, "Plot x squared minus five x plus six, find its roots and mark its turning point");
  const progress = page.getByTestId("words-progress");
  await expect(page.locator("[data-block-type=graph]")).toHaveCount(1);
  await expect.poll(async () => (await latexIn(page)).join(" ")).toMatch(/x=2.*x=3/);
  await expect(progress).toContainText("Draw the graph");
  await expect(progress.getByText(", done")).toHaveCount(3);
  await write(page, "Differentiate x cubed and then find its determinant");
  await expect.poll(async () => (await latexIn(page)).join(" ")).toContain("3x^2");
  await expect(progress).toContainText("couldn’t be done");
  expect(errors).toEqual([]);
});

test("a conversation keeps track of what “it” is", async ({ page }) => {
  await start(page);
  await write(page, "x squared plus three x minus four");
  await page$(page).toEqual(["x^2+3x-4"]);
  await write(page, "Plot it.");
  await expect(page.locator("[data-block-type=graph]")).toHaveCount(1);
  await write(page, "Find where it crosses the x axis.");
  await expect.poll(async () => (await latexIn(page)).join(" ")).toMatch(/-4/);
  await write(page, "Now differentiate it.");
  await expect.poll(async () => (await latexIn(page)).join(" ")).toContain("2x+3");
  await write(page, "Show the tangent at x equals two.");
  await expect.poll(async () => (await latexIn(page)).join(" ")).toContain("7x-8");
  await expect(page.locator("[data-block-type=graph]")).toHaveCount(1);
});
