import { expect, test, type Locator, type Page } from "@playwright/test";
import { add, latexIn, line, reload, start, watchForErrors } from "./helpers";

/** Without the spaces and the brackets round one character, which make no difference. */
const plain = (latex = "") => latex.replace(/\\,/g, " ").replace(/\{(\w)\}/g, " $1").replace(/\s+/g, " ").replace(/ (?![a-zA-Z])|(?<!\\[a-zA-Z]+) /g, "");
const expectLatex = (block: Locator, latex: string | RegExp) => {
  const found = expect.poll(async () => plain((await latexIn(block))[0]));
  return typeof latex === "string" ? found.toBe(plain(latex)) : found.toMatch(latex);
};
const suggestions = (page: Page) => page.getByRole("listbox", { name: "Suggestions" });
const picker = (page: Page) => page.getByRole("dialog", { name: "Symbols" });
/** Keys are typed with a moment between them, since each is rendered before the next. */
const type = (page: Page, text: string) => page.keyboard.type(text, { delay: 15 });
const write = async (page: Page, text: string) => {
  const block = await add(page, "Equation");
  await type(page, text);
  return block;
};

test("the names of symbols become symbols once they are complete", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  for (const [text, latex] of [
    ["iint_D f dA", "\\iint_D f dA"], ["oint_C F", "\\oint_C F"], ["forall x in RR ", /^\\forall x\\in\\(?:R|mathbb R)$/], ["A subseteq B union C", "A\\subseteq B\\cup C"],
    ["p and q implies r", "p\\land q\\Rightarrow r"], ["nabla cdot F", "\\nabla\\cdot F"], ["x neq infty ", "x\\ne\\infty"], ["phi+epsilon ", /^\\(?:var)?phi\+\\(?:var)?epsilon$/], ["\\alpha +1", "\\alpha+1"],
    ["P(A|B)", "P\\left(A|B\\right)"], ["|x|+1", "|x|+1"], ["n choose k", "\\binom{n}{k}"],
    ["lim x -> 0 sin x", "\\lim_{x\\to0}\\sin x"], ["lim_x->infty f", "\\lim_{x\\to\\infty}f"], ["lim_n a", "\\lim_{n}a"],
  ] as [string, string | RegExp][]) await expectLatex(await write(page, text), latex);
  // Words, and letters that only look like the beginning of a name, stay as they were typed.
  for (const word of ["introduction", "integral", "x", "sumo"]) await expectLatex(await write(page, `${word}+1`), `${word}+1`);
  expect(errors).toEqual([]);
});

test("a symbol can be undone, taken back and left as letters", async ({ page }) => {
  await start(page);
  const undone = await write(page, "alpha ");
  await expectLatex(undone, "\\alpha");
  await page.keyboard.press("Control+z");
  await expectLatex(undone, "alpha");
  const takenBack = await write(page, "beta+");
  await expectLatex(takenBack, "\\beta+");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expectLatex(takenBack, /^(?:beta|)$/);
  const kept = await add(page, "Equation");
  await type(page, "gamma");
  await expect(suggestions(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(suggestions(page)).toBeHidden();
  await type(page, "+1");
  await expectLatex(kept, "gamma+1");
});

test("suggestions are taken with the keyboard or the mouse, and never get in the way", async ({ page }) => {
  await start(page);
  const first = await write(page, "iiin");
  await expect(suggestions(page).getByRole("option").first()).toContainText("Triple integral");
  await page.keyboard.press("Enter");
  await expectLatex(first, "\\iiint");
  await expect(suggestions(page)).toBeHidden();

  const second = await write(page, "alp");
  await page.keyboard.press("Tab");
  await type(page, "+1");
  await expectLatex(second, "\\alpha+1");

  const third = await write(page, "nab");
  await suggestions(page).getByRole("option").first().click();
  await type(page, "f");
  await expectLatex(third, "\\nabla f");

  // Typing on closes the list, and a line of ordinary letters never opens it.
  await write(page, "xyz=abc");
  await expect(suggestions(page)).toBeHidden();
});

test("structures can be changed after they are put in, and are kept", async ({ page }) => {
  await start(page);
  const integral = await write(page, "int_0^1");
  await page.keyboard.press("ArrowRight");
  await type(page, "x dx");
  await expectLatex(integral, "\\int_0^1 x dx");
  // Back to the upper limit, to make it 15.
  await integral.locator("math-field").evaluate((el) => {
    const field = el as unknown as { position: number; lastOffset: number; getValue(from: number, to: number, format: string): string };
    for (let at = 0; at <= field.lastOffset; at += 1) if (field.getValue(Math.max(0, at - 1), at, "latex") === "1") field.position = at;
  });
  await type(page, "5");
  await expectLatex(integral, "\\int_0^{15} x dx");

  const matrix = await write(page, "matrix");
  await page.keyboard.press("Enter");
  for (const cell of ["a", "b", "c", "d"]) {
    await type(page, cell);
    if (cell !== "d") await page.keyboard.press("Tab");
  }
  await expectLatex(matrix, /^\\begin\{pmatrix\}\s*a\s*&\s*b\s*\\\\\s*c\s*&\s*d\s*\\end\{pmatrix\}$/);

  // A space in a cell stands between words, and doesn't leave the structure.
  const cases = await write(page, "cases x^2");
  for (const cell of ["x > 0", "pi", "x leq 0"]) {
    await page.keyboard.press("Tab");
    await type(page, cell);
  }
  await expectLatex(cases, /^\\begin\{cases\}\s*x\^2\s*&\s*x>0\s*\\\\\s*\\pi\s*&\s*x\\le0\s*\\end\{cases\}$/);
  const sized = await write(page, "bmatrix2x3 7");
  await expectLatex(sized, /^\\begin\{bmatrix\}\s*7(?:[^&]*&){4}[^&]*\\end\{bmatrix\}$/);

  const nested = await write(page, "sqrt(1/x");
  await expectLatex(nested, "\\sqrt{\\frac1x}");
  const before = await latexIn(page);
  await reload(page);
  await expect.poll(() => latexIn(page)).toEqual(before);
});

test("notation is copied and pasted with its structure, and read from plain text", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await start(page);
  const source = await write(page, "iint_D f dA");
  await expectLatex(source, "\\iint_D f dA");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+c");
  const copy = await add(page, "Equation");
  await page.keyboard.press("Control+v");
  await expectLatex(copy, "\\iint_D f dA");
  const pasted = await add(page, "Equation");
  await page.evaluate(() => navigator.clipboard.writeText("∀x ∈ ℝ, x² ≥ 0"));
  await page.keyboard.press("Control+v");
  await expectLatex(pasted, /^\\forall x\\in\\(?:R|mathbb R),x\^2\\ge0$/);
  await expect(suggestions(page)).toBeHidden();
});

test("the symbol picker is searched, browsed and used from the keyboard", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const block = await write(page, "y=");
  await page.keyboard.press("Control+.");
  const search = picker(page).getByLabel("Search symbols");
  await expect(search).toBeFocused();
  // By its name, its meaning, its sign, its command and its category.
  for (const [sought, name] of [["surface", "Closed surface integral"], ["belongs to", "Is a member of"], ["∇", "Nabla"], ["\\oint", "Contour integral"], ["greek", "Alpha"]] as const) {
    await search.fill(sought);
    await expect(picker(page).getByRole("button", { name, exact: true })).toBeVisible();
  }
  await search.fill("qqqq");
  await expect(picker(page).getByRole("button", { name: "Nabla" })).toHaveCount(0);
  await search.fill("nabla");
  await page.keyboard.press("Enter");
  await expect(picker(page)).toHaveCount(0);
  await type(page, "f");
  await expectLatex(block, "y=\\nabla f");

  const logic = await add(page, "Equation");
  await page.keyboard.press("Control+.");
  await picker(page).getByRole("navigation", { name: "Categories" }).getByRole("button", { name: "Logic" }).click();
  await picker(page).getByRole("button", { name: "For all", exact: true }).click();
  await type(page, "x");
  await expectLatex(logic, "\\forall x");

  const matrix = await add(page, "Equation");
  await page.keyboard.press("Control+.");
  await picker(page).getByLabel("Search symbols").fill("matrix");
  await picker(page).getByLabel("Rows").fill("3");
  await picker(page).getByLabel("Columns").fill("4");
  await picker(page).getByLabel("Brackets", { exact: true }).selectOption("Square brackets");
  await picker(page).getByRole("button", { name: "Insert" }).click();
  await type(page, "7");
  await expectLatex(matrix, /^\\begin\{bmatrix\}\s*7(?:[^&]*&){9}[^&]*\\end\{bmatrix\}$/);

  // Escape puts it away and leaves the equation as it was.
  await page.keyboard.press("Control+.");
  await page.keyboard.press("Escape");
  await expect(picker(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("calculations use the notation, and say when it has no value", async ({ page }) => {
  await start(page);
  const block = await add(page, "Calculation");
  const result = block.getByLabel("Result");
  const replace = async (text: string) => {
    await page.keyboard.press("Control+a");
    await type(page, text);
  };
  await replace("sum_k=1^10");
  await page.keyboard.press("ArrowRight");
  await type(page, "k^2");
  await expect(result).toContainText("385");
  await replace("sin(pi/6)");
  await expect(result).toContainText("\\frac{1}{2}");
  await replace("5 x 4");
  await expect(result.locator(".sr-only")).toHaveText(["20"]);
  await replace("|2-5|+1");
  await expect(result.locator(".sr-only")).toHaveText(["4"]);
  // It is written and read, and no number is made up for it.
  await replace("oint_C f dz");
  await expect(result).not.toContainText(/\d/);
  await expect(result).toContainText(/\w/);
});

test("graphs take the notation they can use, and say what they can't", async ({ page }) => {
  await start(page);
  const graph = await add(page, "Graph");
  await type(page, "y=sqrt(x)+pi ");
  await expect.poll(async () => (await latexIn(line(graph, 1)))[0]).toBe("y=\\sqrt{x}+\\pi");
  await page.keyboard.press("Control+a");
  await type(page, "y=nabla x");
  await expect(line(graph, 1)).toContainText("can’t use it in a graph");
  await page.keyboard.press("Control+.");
  await picker(page).getByLabel("Search symbols").fill("nabla");
  await expect(picker(page)).toContainText("A graph can’t use it");
});

test("the line for words reads symbols and their names", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const box = page.getByLabel("Mathematics in words");
  await box.click();
  await type(page, "iint_D f(x,y) dx dy");
  await expect(box).toHaveValue("∬_D f(x,y) dx dy");
  await page.keyboard.press("Enter");
  await expect.poll(() => latexIn(page)).toEqual(["\\iint_Df(x,y)\\,dx\\,dy"]);
  // In a sentence they are words, and undo gives back the letters.
  await type(page, "the sum of alpha and ");
  await expect(box).toHaveValue("the sum of alpha and ");
  await box.fill("");
  await type(page, "theta ");
  await expect(box).toHaveValue("θ ");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(box).toHaveValue(/theta/);
  await box.fill("");
  await page.locator("form").getByRole("button", { name: "Symbols", exact: true }).click();
  await picker(page).getByLabel("Search symbols").fill("contour");
  await page.keyboard.press("Enter");
  await type(page, " f(z) dz");
  await expect(box).toHaveValue("∮ f(z) dz");
  expect(errors).toEqual([]);
});

test("a command in a sentence becomes a symbol, and a word stays a word", async ({ page }) => {
  await start(page);
  const text = await add(page, "Text");
  await type(page, "Let \\theta be in the sum of integral parts, \\nonsense too.");
  await expect(text.locator(".inline-math .sr-only")).toHaveText(["\\theta"]);
  await expect(page.getByRole("textbox", { name: "Text" })).toContainText("be in the sum of integral parts, \\nonsense too.");
});

test("the picker fits a phone, in the dark", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, colorScheme: "dark" });
  const page = await context.newPage();
  await page.goto("/");
  await page.getByRole("button", { name: "Open notebooks" }).tap();
  await page.getByRole("button", { name: "New notebook" }).first().tap();
  await page.waitForURL((url) => url.pathname.startsWith("/n/"));
  const block = await add(page, "Equation");
  await page.getByRole("toolbar", { name: "Mathematical notation" }).getByRole("button", { name: "Symbols" }).tap();
  await expect(picker(page)).toBeVisible();
  const box = (await picker(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  // An on-screen keyboard isn't brought up before it is wanted.
  await expect(picker(page).getByLabel("Search symbols")).not.toBeFocused();
  await picker(page).getByLabel("Category").selectOption({ label: "Integrals" });
  await picker(page).getByRole("button", { name: "Double integral", exact: true }).tap();
  await expect(picker(page)).toHaveCount(0);
  await expectLatex(block, /^\\iint/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const colour = await block.locator("math-field").evaluate((el) => getComputedStyle(el).color);
  expect(Math.min(...colour.match(/\d+/g)!.slice(0, 3).map(Number))).toBeGreaterThan(150);
  await context.close();
});
