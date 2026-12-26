import { expect, test, type Page } from "@playwright/test";
import { add, blockIds, latexIn, reload, start, watchForErrors } from "./helpers";

/**
 * Typing and speaking mathematics. The speech here is a stand-in for the
 * browser's recogniser that hands over ready-made words, so these tests show
 * what MathLab does with words and not how well speech is recognised.
 * recorded-speech.spec.ts does that.
 */
const field = (page: Page) => page.getByRole("textbox", { name: "Mathematics in words" });
const proposals = (page: Page) => page.getByTestId("proposal");
const status = (page: Page) => page.getByTestId("listening-status");
const mode = (page: Page, name: string) => page.getByRole("radio", { name, exact: true });
const write = async (page: Page, words: string) => {
  await field(page).fill(words);
  await field(page).press("Enter");
};
const page$ = (page: Page) => expect.poll(async () => (await latexIn(page)).map((l) => l.replace(/\s/g, "")));

type Kind = "works" | "denied" | "missing";
interface Speaker { say(words: string): void; open: boolean; started: number }
const install = (page: Page, kind: Kind = "works") =>
  page.addInitScript((k) => {
    const speaker = { open: false, started: 0, say: (_: string) => {} };
    class Fake {
      onstart: (() => void) | null = null;
      onresult: ((e: object) => void) | null = null;
      onerror: ((e: object) => void) | null = null;
      onend: (() => void) | null = null;
      results: object[] = [];
      start() {
        speaker.started += 1;
        setTimeout(() => {
          if (k === "denied") {
            this.onerror?.({ error: "not-allowed" });
            return this.onend?.();
          }
          speaker.open = true;
          speaker.say = (transcript) => {
            this.results.push({ isFinal: true, 0: { transcript, confidence: 0.93 } });
            this.onresult?.({ results: this.results });
          };
          this.onstart?.();
        }, 20);
      }
      stop() { speaker.open = false; this.onend?.(); }
      abort() { speaker.open = false; this.onend?.(); }
    }
    const value = k === "missing" ? undefined : Fake;
    Object.defineProperty(window, "SpeechRecognition", { value, configurable: true });
    Object.defineProperty(window, "webkitSpeechRecognition", { value, configurable: true });
    Object.assign(window, { speaker });
  }, kind);
const speaker = (page: Page) => page.evaluate(() => { const { open, started } = (window as unknown as { speaker: Speaker }).speaker; return { open, started }; });
const say = (page: Page, words: string) => page.evaluate((w) => (window as unknown as { speaker: Speaker }).speaker.say(w), words);
async function listen(page: Page, name = "Continuous") {
  await mode(page, name).click();
  await page.getByRole("button", { name: /^By the browser/ }).click();
  if (name === "Continuous") await expect(status(page)).toContainText("Listening");
}

test("typed words become mathematics, and unclear ones become a question", async ({ page }) => {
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

test("the microphone is off until it is asked for, and the choice of recogniser is explained first", async ({ page }) => {
  await install(page);
  await start(page);
  await expect(mode(page, "Off")).toHaveAttribute("aria-checked", "true");
  await expect(status(page)).toHaveCount(0);
  await mode(page, "Continuous").click();
  const choice = page.getByRole("region", { name: "How should speech be recognised?" });
  await expect(choice).toContainText("What you say never leaves this computer.");
  await expect(choice).toContainText("Chrome sends it to Google.");
  expect((await speaker(page)).started).toBe(0);
  await choice.getByRole("button", { name: "Not now" }).click();
  expect((await speaker(page)).started).toBe(0);
  await expect(mode(page, "Off")).toHaveAttribute("aria-checked", "true");
});

test("continuous listening offers mathematics, ignores conversation and stops at once", async ({ page }) => {
  await install(page);
  await start(page);
  await listen(page);
  await expect(status(page)).toHaveAttribute("data-microphone", "on");
  await expect(status(page)).toContainText("through your browser’s speech service");
  await say(page, "Can you hear me?");
  await say(page, "I think we should get some lunch after this");
  await say(page, "x squared plus three x minus four equals zero");
  await expect(proposals(page)).toHaveCount(1);
  expect(await blockIds(page)).toEqual([]);
  await proposals(page).getByRole("button", { name: "Accept" }).click();
  await page$(page).toEqual(["x^2+3x-4=0"]);
  await expect(proposals(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Stop listening" }).click();
  await expect(mode(page, "Off")).toHaveAttribute("aria-checked", "true");
  expect((await speaker(page)).open).toBe(false);
});

test("what is waiting can be edited, rejected or accepted together", async ({ page }) => {
  await install(page);
  await start(page);
  await listen(page);
  await say(page, "y equals two x");
  await expect(proposals(page)).toHaveCount(1);
  await proposals(page).getByRole("button", { name: "Edit" }).click();
  await expect(proposals(page).locator("math-field")).toBeFocused();
  await page.keyboard.type("+1");
  await page.keyboard.press("Enter");
  await page$(page).toEqual(["y=2x+1"]);
  await say(page, "a equals one");
  await expect(proposals(page)).toHaveCount(1);
  await proposals(page).getByRole("button", { name: "Reject" }).click();
  await expect(proposals(page)).toHaveCount(0);
  await say(page, "b equals two");
  await say(page, "c equals three");
  await expect(proposals(page)).toHaveCount(2);
  await page.getByRole("button", { name: "Accept all" }).click();
  await page$(page).toEqual(["y=2x+1", "b=2", "c=3"]);
});

test("adding automatically writes what is clear and still asks about what isn’t", async ({ page }) => {
  await install(page);
  await start(page);
  await listen(page);
  await page.getByLabel("Add automatically").check();
  await say(page, "x squared plus five x plus six equals zero");
  await page$(page).toEqual(["x^2+5x+6=0"]);
  await say(page, "square root of x plus three");
  await expect(proposals(page)).toHaveCount(1);
  await say(page, "are you hungry");
  await expect(page.locator("[data-block-id]")).toHaveCount(1);
  // Reloading never turns the microphone back on.
  await reload(page);
  await expect(mode(page, "Off")).toHaveAttribute("aria-checked", "true");
  expect((await speaker(page)).started).toBe(0);
});

test("push to speak records while held, or from one click to the next", async ({ page }) => {
  await install(page);
  await start(page);
  await listen(page, "Push to speak");
  expect((await speaker(page)).started).toBe(0);
  await page.getByRole("button", { name: "Push to speak" }).hover();
  await page.mouse.down();
  await expect(status(page)).toContainText("Recording");
  await say(page, "y equals x cubed");
  await page.waitForTimeout(400);
  await page.mouse.up();
  await expect(proposals(page)).toHaveCount(1);
  expect((await speaker(page)).open).toBe(false);
  await page.getByRole("button", { name: "Push to speak" }).click();
  await expect(status(page)).toContainText("Recording");
  await say(page, "accept");
  await page.getByRole("button", { name: "Stop recording" }).click();
  await page$(page).toEqual(["y=x^3"]);
});

test("words that aren’t understood are kept and go nowhere by themselves", async ({ page }) => {
  await install(page);
  let sent = 0;
  await page.route("**/api/command", (route) => { sent += 1; return route.continue(); });
  await start(page);
  await add(page, "Equation", "f(x)=x^2");
  await listen(page, "Push to speak");
  const button = page.getByRole("button", { name: "Push to speak" });
  await button.click();
  await expect(status(page)).toContainText("Recording");
  await say(page, "Visualise the area under this curve");
  await page.getByRole("button", { name: "Stop recording" }).click();
  const notice = page.getByTestId("spoken-notice");
  await expect(notice).toContainText("Visualise the area under this curve");
  expect(sent).toBe(0);
  await notice.getByRole("button", { name: "Edit and try again" }).click();
  await expect(field(page)).toHaveValue("Visualise the area under this curve");
});

test("leaving the page turns the microphone off", async ({ page }) => {
  await install(page);
  await start(page);
  await listen(page);
  await page.getByRole("complementary").getByRole("button", { name: "New notebook" }).click();
  await expect.poll(async () => (await speaker(page)).open).toBe(false);
  await expect(mode(page, "Off")).toHaveAttribute("aria-checked", "true");
});

test("a blocked microphone and an unsupported browser are explained", async ({ page, context }) => {
  await install(page, "denied");
  await start(page);
  await mode(page, "Continuous").click();
  await page.getByRole("button", { name: /^By the browser/ }).click();
  await expect(page.getByTestId("spoken-notice")).toContainText(/microphone is blocked/i);
  await expect(mode(page, "Off")).toHaveAttribute("aria-checked", "true");
  const other = await context.newPage();
  await install(other, "missing");
  await start(other);
  await mode(other, "Continuous").click();
  await expect(other.getByTestId("spoken-notice")).toContainText("can’t listen here");
});
