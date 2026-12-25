import { expect, test, type Page } from "@playwright/test";
import { add, blockIds, latexIn, reload, saved, start, watchForErrors } from "./helpers";

const field = (page: Page) => page.getByRole("textbox", { name: "Command", exact: true });
const result = (page: Page) => page.getByRole("region", { name: "Command result" });
const block = (page: Page, id: string) => page.locator(`[data-block-id="${id}"]`);
async function run(page: Page, instruction: string, outcome: string | RegExp) {
  await field(page).fill(instruction);
  await field(page).press("Enter");
  await expect(result(page)).toContainText(outcome);
}
const typeOf = (page: Page) => page.locator("[data-block-id]").evaluateAll((els) => els.map((e) => e.getAttribute("data-block-type")));

test("differentiate, plot, explain, insert, reload: everything survives", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page, "Calculus");
  await add(page, "Equation", "f(x)=x^3");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("-3x");
  const original = (await latexIn(page))[0]!;
  const [f] = await blockIds(page);

  // A: the selection is shown and used, and the original is untouched.
  await expect(page.getByTestId("command-selection")).toContainText("Acting on equation");
  await run(page, "Differentiate this", "The derivative is on the page.");
  await expect(page.locator("[data-block-id]")).toHaveCount(2);
  const [, derivative] = await blockIds(page);
  expect((await latexIn(page))[0]).toBe(original);
  expect((await latexIn(page))[1]).toMatch(/3x\^2-3/);

  // B: "it" is the derivative.
  await run(page, "Plot it", "Plotted.");
  await expect(page.locator("[data-block-id]")).toHaveCount(3);
  const drawn = (await blockIds(page))[2]!;
  await expect(block(page, drawn).locator(".graph-surface path").first()).toBeAttached();
  expect((await latexIn(block(page, drawn) as never))[0]).toMatch(/3x\^2-3$/);

  // C: the explanation is offered, then added.
  await run(page, "Explain why the derivative has that form", "power rule");
  const explanation = page.getByRole("region", { name: "Explanation" });
  await expect(explanation.locator("li")).toHaveCount(2);
  await expect(page.locator("[data-block-id]")).toHaveCount(3);
  await page.getByRole("button", { name: "Add to page" }).click();
  await expect(result(page)).toContainText("Added to the page");
  await expect(page.locator("[data-block-id]")).toHaveCount(4);

  const ids = await blockIds(page);
  const latex = await latexIn(page);
  expect(ids.slice(0, 2)).toEqual([f, derivative]);
  await reload(page);
  await expect(page.locator("[data-block-id]")).toHaveCount(4);
  expect(await blockIds(page)).toEqual(ids);
  await expect.poll(() => latexIn(page)).toEqual(latex);
  await expect(page.getByLabel("Kind of note")).toHaveValue("explanation");
  await expect(page.locator(".inline-math").first()).toBeVisible();
  await expect(page.getByText("Written by Claude. Not checked by the maths engine.")).toHaveCount(1);
  await expect(block(page, ids[2]!).locator(".graph-surface path").first()).toBeAttached();
  expect(errors).toEqual([]);
});

test("with three functions and nothing selected, it asks which one", async ({ page }) => {
  await start(page);
  await add(page, "Equation", "f(x)=x+1");
  await add(page, "Equation", "g(x)=5x");
  await add(page, "Equation", "h(x)=x-2");
  await page.getByRole("button", { name: "Don’t use this block" }).click();
  await run(page, "Differentiate this", "Which function should be differentiated?");
  await expect(page.locator("[data-block-id]")).toHaveCount(3);
  await result(page).getByRole("group", { name: "Question" }).getByRole("button").nth(1).click();
  await expect(result(page)).toContainText("The derivative is on the page.");
  const latex = await latexIn(page);
  expect(latex).toHaveLength(4);
  expect(latex[2]).toMatch(/=5$/);
});

test("stationary points, then a graph that shows them", async ({ page }) => {
  await start(page);
  await add(page, "Equation", "f(x)=x^3");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("-3x");
  await run(page, "Find the stationary points", "There are two.");
  await run(page, "Plot the function and show the points", "The points are marked");
  expect(await typeOf(page)).toEqual(["equation", "equation", "graph"]);
  const drawn = page.locator('[data-block-type="graph"]');
  await expect(drawn.locator("math-field")).toHaveCount(3);
  await expect(drawn.locator(".graph-surface ellipse, .graph-surface circle").first()).toBeAttached();
  await result(page).getByRole("button", { name: "Details" }).click();
  await expect(page.getByTestId("command-details")).toContainText("Sent to Claude: your instruction, 2 blocks");
  await expect(page.getByTestId("command-details")).toContainText("claude-opus-5-6");
});

test("unsupported requests are answered honestly and change nothing", async ({ page }) => {
  await start(page);
  await add(page, "Equation", "x=1");
  const before = await latexIn(page);
  await run(page, "Solve a differential equation", "can’t solve differential equations");
  await run(page, "Solve the inequality", "nothing was added");
  expect(await latexIn(page)).toEqual(before);
});

test("a deletion waits for confirmation and can be undone", async ({ page }) => {
  await start(page);
  await add(page, "Equation", "a=1");
  await add(page, "Equation", "b=2");
  const ids = await blockIds(page);
  await run(page, "Delete this", "Delete this block?");
  await page.getByRole("button", { name: "Keep it" }).click();
  await expect(result(page)).toContainText("Nothing was deleted.");
  await block(page, ids[0]!).locator("math-field").click();
  await run(page, "Delete this", "Delete this block?");
  await result(page).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(result(page)).toContainText("Deleted.");
  expect(await blockIds(page)).toEqual([ids[1]]);
  await result(page).getByRole("button", { name: "Undo" }).click();
  await expect(result(page)).toContainText("Undone.");
  expect(await blockIds(page)).toEqual(ids);
  await reload(page);
  expect(await blockIds(page)).toEqual(ids);
});

test("failures keep the instruction and the page as they were", async ({ page }) => {
  await start(page);
  await add(page, "Equation", "x=1");
  await run(page, "Overload", "couldn’t accept this request");
  await expect(field(page)).toHaveValue("Overload");
  await page.context().setOffline(true);
  await run(page, "Plot it", "couldn’t reach its server");
  await page.context().setOffline(false);
  await expect(page.getByTestId("command-selection")).toBeVisible();
  await page.route("**/api/command", (route) => route.fulfill({ status: 200, body: "<html>" }));
  await run(page, "Plot it", "reply couldn’t be read");
  expect(await latexIn(page)).toEqual(["x=1"]);
});

test("a running command can be stopped, and only one runs at a time", async ({ page }) => {
  await start(page);
  await run(page, "Wait", "Reading your request");
  await field(page).fill("Another");
  await field(page).press("Enter");
  await expect(field(page)).toHaveValue("Another");
  await page.getByRole("button", { name: "Stop the command" }).click();
  await expect(result(page)).toContainText("Stopped.");
  await field(page).fill("");
  await field(page).press("ArrowUp");
  await expect(field(page)).toHaveValue("Wait");
});

test("a table of values is added and survives a reload", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  await run(page, "Table", "Added a table.");
  const table = page.getByRole("table");
  await expect(table.getByRole("row")).toHaveCount(6);
  await reload(page);
  await expect(table.getByRole("row")).toHaveCount(6);
  expect(errors).toEqual([]);
});

test("Ctrl+K reaches the command bar from inside an equation, which stays selected", async ({ page }) => {
  await start(page);
  await add(page, "Equation", "x=1");
  await page.keyboard.press("Control+k");
  await expect(field(page)).toBeFocused();
  await expect(page.getByTestId("command-selection")).toBeVisible();
  await expect(page.getByText(/send your words and this page to Claude/)).toBeVisible();
});

test("Settings shows whether Claude is connected", async ({ page }) => {
  await start(page);
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByText("Connected to claude-opus-5-6.")).toBeVisible();
});

test.describe("voice", () => {
  const install = (page: Page, mode: "works" | "denied" | "missing") =>
    page.addInitScript((kind) => {
      class Fake {
        onstart: (() => void) | null = null;
        onresult: ((e: object) => void) | null = null;
        onerror: ((e: object) => void) | null = null;
        onend: (() => void) | null = null;
        start() {
          setTimeout(() => {
            if (kind === "denied") {
              this.onerror?.({ error: "not-allowed" });
              return this.onend?.();
            }
            this.onstart?.();
            this.onresult?.({ results: [{ isFinal: true, 0: { transcript: "integrate x cubed" } }] });
          }, 50);
        }
        stop() { this.onend?.(); }
        abort() { this.onend?.(); }
      }
      const value = kind === "missing" ? undefined : Fake;
      Object.defineProperty(window, "SpeechRecognition", { value, configurable: true });
      Object.defineProperty(window, "webkitSpeechRecognition", { value, configurable: true });
    }, mode);

  test("speech becomes editable text that is sent only on request", async ({ page }) => {
    await install(page, "works");
    await start(page);
    await page.getByRole("button", { name: "Speak a command" }).click();
    await expect(field(page)).toHaveValue("integrate x cubed");
    await page.getByRole("button", { name: "Stop listening" }).click();
    await expect(page.getByRole("button", { name: "Speak a command" })).toBeVisible();
    await expect(result(page)).toHaveCount(0);
    await field(page).fill("integrate x squared");
    await field(page).press("Enter");
    await expect(result(page)).toContainText("Integrated.");
    expect((await latexIn(page))[0]).toMatch(/x\^3/);
    await saved(page);
  });

  test("a blocked microphone and an unsupported browser are explained", async ({ page, context }) => {
    await install(page, "denied");
    await start(page);
    await page.getByRole("button", { name: "Speak a command" }).click();
    await expect(page.getByText(/microphone is blocked/)).toBeVisible();
    const other = await context.newPage();
    await install(other, "missing");
    await start(other);
    await other.getByRole("button", { name: "Speak a command" }).click();
    await expect(other.getByText(/can’t turn speech into text/)).toBeVisible();
  });
});
