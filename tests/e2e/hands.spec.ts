import { expect, test, type Locator, type Page } from "@playwright/test";
import type { Shown } from "../hands/fake-camera";
import { fakeCamera } from "./hands-kit";
import { COLORS, add, axisNumbers, blockMenu, curvePath, latexIn, newBlockId, start, watchForErrors } from "./helpers";

// Hands are drawn into a stand-in camera and found by the real model, all in software.
test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } });
test.setTimeout(90_000);
// One at a time: finding hands without a graphics card takes most of a computer.
test.describe.configure({ mode: "default" });

const panelOf = (page: Page) => page.getByRole("complementary", { name: "Hand Tracking" });
const overlayOf = (block: Locator) => block.getByTestId("hand-overlay");
const handButton = (block: Locator) => block.getByRole("button", { name: "Hand Tracking" });
const relaxed: Shown = { pose: "relaxed", x: 0.5, y: 0.5 };

const details = (panel: Locator) => panel.locator("#hand-details");
const toggle = (panel: Locator) => panel.getByRole("button", { name: /^Tracking/ });

/** Opens Hand Tracking for a graph, passes over the introduction and turns the camera on. */
async function takeUp(page: Page, block: Locator): Promise<Locator> {
  await handButton(block).click();
  const panel = panelOf(page);
  await panel.getByRole("button", { name: "Skip introduction" }).click();
  await panel.getByRole("button", { name: "Turn on camera" }).click();
  await expect(panel).toHaveAttribute("data-status", "on");
  // Once it is going, only the small display is left.
  await expect(details(panel)).toBeHidden();
  await expect(toggle(panel)).toHaveText("Tracking Active");
  return panel;
}

/** Where the parabola y = x² is on the graph, in pixels, and how wide it is a little above its lowest point. */
async function parabola(block: Locator) {
  const numbers = (await curvePath(block, COLORS.blue)).join(" ").match(/-?\d+(\.\d+)?/g)!.map(Number);
  const points = Array.from({ length: Math.floor(numbers.length / 2) }, (_, i) => ({ x: numbers[2 * i]!, y: numbers[2 * i + 1]! }));
  const lowest = points.reduce((low, p) => (p.y > low.y ? p : low));
  // The curve is drawn through points several pixels apart, which fall elsewhere on it whenever it moves. So this looks between them.
  const level = lowest.y - 40;
  const sides = points.slice(1).flatMap((b, i) => {
    const a = points[i]!;
    return a.y > level === b.y > level ? [] : [a.x + ((b.x - a.x) * (level - a.y)) / (b.y - a.y)];
  });
  const [left, right] = [Math.min(...sides), Math.max(...sides)];
  return { x: (left + right) / 2, y: lowest.y, width: right - left };
}

async function graphOfParabola(page: Page) {
  const graph = await add(page, "Graph", "y=x^2");
  await expect.poll(async () => (await curvePath(graph, COLORS.blue)).some((d) => d.length > 200)).toBe(true);
  await expect.poll(async () => (await axisNumbers(graph)).length).toBeGreaterThan(2);
  return graph;
}

test("hands move, zoom, read and reset a graph without touching its mathematics", async ({ page }) => {
  const errors = watchForErrors(page);
  const elsewhere: string[] = [];
  page.on("request", (r) => !r.url().startsWith("http://localhost") && !/^(data|blob):/.test(r.url()) && elsewhere.push(r.url()));
  await start(page);
  const camera = await fakeCamera(page);
  const graph = await graphOfParabola(page);
  await page.keyboard.press("Enter");
  await expect(graph.locator("math-field").nth(1)).toBeFocused();
  await page.keyboard.type("y=x+2");
  await expect.poll(async () => (await curvePath(graph, COLORS.red)).length).toBeGreaterThan(0);
  const latex = await latexIn(graph);
  await camera.show(relaxed);

  // Showing the panel asks for nothing.
  await handButton(graph).click();
  await expect(panelOf(page)).toContainText("never recorded, stored or sent anywhere");
  expect(await camera.requests()).toEqual([]);
  await handButton(graph).click();
  await expect(panelOf(page)).toHaveCount(0);

  const panel = await takeUp(page, graph);
  expect(await camera.requests()).toEqual([expect.objectContaining({ audio: false })]);
  await expect(panel.getByTestId("camera-light")).toHaveText("On");
  const mode = overlayOf(graph);
  const home = await parabola(graph);
  // A hand has to be seen open before it can take hold.
  await expect(panel.getByTestId("hand-readings")).toContainText("Right");

  // Moving. A hand to the right takes the graph to the right.
  await camera.show({ ...relaxed, pose: "pinch" });
  await expect(mode).toHaveAttribute("data-mode", "pan");
  await camera.move(900, { x: 0.6, y: 0.4 });
  await expect.poll(async () => (await parabola(graph)).x - home.x).toBeGreaterThan(55);
  expect((await parabola(graph)).y).toBeLessThan(home.y - 25);
  expect((await parabola(graph)).width).toBeCloseTo(home.width, -1);
  await expect(panel.getByTestId("hand-readings")).toContainText("Pinch");
  await camera.show({ ...relaxed, x: 0.6, y: 0.4 });
  await expect(mode).toHaveAttribute("data-mode", "idle");

  // Resetting shows that it is about to.
  await camera.show({ pose: "palm", x: 0.5, y: 0.5 });
  await expect(mode).toHaveAttribute("data-mode", "reset");
  await expect(mode).toContainText("Hold still to reset the view");
  await expect.poll(async () => Math.abs((await parabola(graph)).x - home.x)).toBeLessThan(1);

  // Zooming.
  const both = (pose: Shown["pose"], apart: number): Shown[] => [{ pose, side: "left", x: 0.5 - apart / 2, y: 0.5, size: 0.2 }, { pose, side: "right", x: 0.5 + apart / 2, y: 0.5, size: 0.2 }];
  await camera.show(...both("relaxed", 0.36));
  await expect(panel.getByTestId("hand-readings")).toContainText("Both");
  await camera.show(...both("pinch", 0.36));
  await expect(mode).toHaveAttribute("data-mode", "zoom");
  await camera.move(1000, { x: 0.22 }, { x: 0.78 });
  await expect.poll(async () => (await parabola(graph)).width).toBeGreaterThan(home.width * 1.15);
  expect(Math.abs((await parabola(graph)).x - home.x)).toBeLessThan(2);
  await camera.show(...both("relaxed", 0.56));
  await expect(mode).toHaveAttribute("data-mode", "idle");
  await camera.show({ pose: "palm", x: 0.5, y: 0.5 });
  await expect.poll(async () => Math.abs((await parabola(graph)).width - home.width)).toBeLessThan(1);

  expect(await latexIn(graph)).toEqual(latex);
  await handButton(graph).click();
  await expect(panel).toHaveCount(0);
  expect(await camera.isOn()).toBe(false);
  expect(elsewhere).toEqual([]);
  expect(errors).toEqual([]);
});

test("a hand reads coordinates, selects where curves cross, and pauses with a fist", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const camera = await fakeCamera(page);
  const graph = await graphOfParabola(page);
  await page.keyboard.press("Enter");
  await expect(graph.locator("math-field").nth(1)).toBeFocused();
  await page.keyboard.type("y=1");
  await expect.poll(async () => (await curvePath(graph, COLORS.red)).length).toBeGreaterThan(0);
  await camera.show(relaxed);
  await takeUp(page, graph);
  const mode = overlayOf(graph);

  await camera.show({ pose: "point", x: 0.5, y: 0.75, size: 0.2 });
  await expect(mode).toHaveAttribute("data-mode", "point");
  const aim = graph.getByTestId("hand-aim");
  const read = async () => (await aim.innerText()).match(/\(([^,]+), (.+)\)/)!.slice(1).map((t) => Number(t.replace("−", "-"))) as [number, number];
  await expect(aim).toHaveText(/\(.+, .+\)/);
  const [x] = await read();
  await camera.move(700, { x: 0.65 });
  await expect.poll(async () => (await read())[0]).toBeGreaterThan(x + 2);

  // Bring two fingers to where the curves cross, at (1, 1), steering by what the graph says.
  let at = { x: 0.52, y: 0.72 };
  await camera.show({ pose: "two", ...at, size: 0.2 });
  await expect(mode).toHaveAttribute("data-mode", "select");
  const settled = async () => {
    for (let last = ""; ; await page.waitForTimeout(350)) {
      const now = await aim.innerText();
      if (now === last) return now;
      last = now;
    }
  };
  for (let i = 0; i < 12 && !(await settled()).includes("Crossing (1, 1)"); i += 1) {
    const [px, py] = await read();
    at = { x: at.x + (1 - px) * 0.024, y: at.y - (1 - py) * 0.03 };
    await camera.move(300, at);
  }
  // Resting on the way may have marked a spot too near for this one to count as new, so the hand is lifted and put back.
  await camera.show(relaxed);
  await expect(mode).toHaveAttribute("data-mode", "idle");
  await camera.show({ pose: "two", ...at, size: 0.2 });
  await expect(graph.getByTestId("hand-mark")).toHaveText("Crossing (1, 1)");

  // What is marked stays on its point as the graph moves, by any means.
  const mark = graph.getByTestId("hand-mark");
  await camera.show({ pose: "fist", x: 0.5, y: 0.5 });
  await expect(mode).toHaveAttribute("data-mode", "paused");
  const before = (await mark.boundingBox())!;
  const plot = (await graph.getByTestId("graph-plot").boundingBox())!;
  await page.mouse.move(plot.x + 100, plot.y + 60);
  await page.mouse.down();
  await page.mouse.move(plot.x + 160, plot.y + 100, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await mark.boundingBox())!.x - before.x).toBeCloseTo(60, 0);
  expect((await mark.boundingBox())!.y - before.y).toBeCloseTo(40, 0);

  // Using the mouse also ended the pause, so the hand has to make a gesture again.
  await camera.show(relaxed);
  await expect(mode).toHaveAttribute("data-mode", "idle");
  expect(errors).toEqual([]);
});

test("hands turn, slide and zoom a surface, and take it home", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const camera = await fakeCamera(page);
  const id = await newBlockId(page, async () => {
    await page.getByRole("group", { name: "Add a block" }).getByRole("button", { name: "Visualise" }).click();
    await page.getByRole("menuitem", { name: "Surface", exact: false }).first().click();
  });
  const surface = page.locator(`[data-block-id="${id}"]`);
  const figure = surface.getByRole("application");
  await expect(figure).toHaveAttribute("data-engine", "ready");
  // The labels on the axes move with the camera.
  const labels = () => surface.locator("svg.pointer-events-none text").evaluateAll((all) => all.map((t) => [Number(t.getAttribute("x")), Number(t.getAttribute("y"))]));
  const spread = (all: number[][]) => Math.max(...all.map(([x]) => x!)) - Math.min(...all.map(([x]) => x!));
  await expect.poll(async () => (await labels()).length).toBeGreaterThan(3);
  await camera.show(relaxed);
  const panel = await takeUp(page, surface);
  await expect(panel).toContainText("no points to select");
  await expect.poll(async () => (await labels()).length).toBeGreaterThan(3);
  const home = await labels();
  const mode = overlayOf(surface);
  const apart = (a: number[][], b: number[][]) => Math.max(...a.map(([x, y], i) => Math.hypot(x! - (b[i]?.[0] ?? 0), y! - (b[i]?.[1] ?? 0))));

  await camera.show({ pose: "rotate", x: 0.45, y: 0.5 });
  await expect(mode).toHaveAttribute("data-mode", "rotate");
  await camera.move(800, { x: 0.6 });
  await expect(mode).toContainText("Turning");
  await expect.poll(async () => apart(await labels(), home)).toBeGreaterThan(40);

  await camera.show(relaxed);
  await expect(mode).toHaveAttribute("data-mode", "idle");
  await camera.show({ ...relaxed, pose: "pinch" });
  await expect(mode).toHaveAttribute("data-mode", "pan");
  const turned = await labels();
  await camera.move(800, { x: 0.6 });
  // Sliding takes everything the same way.
  await expect.poll(async () => (await labels()).every(([x], i) => x! > turned[i]![0]! + 20)).toBe(true);

  const both = (pose: Shown["pose"], gap: number): Shown[] => [{ pose, side: "left", x: 0.5 - gap / 2, y: 0.5, size: 0.2 }, { pose, side: "right", x: 0.5 + gap / 2, y: 0.5, size: 0.2 }];
  await camera.show(...both("relaxed", 0.56));
  await expect(mode).toHaveAttribute("data-mode", "idle");
  const wide = spread(await labels());
  await camera.show(...both("pinch", 0.56));
  await expect(mode).toHaveAttribute("data-mode", "zoom");
  await camera.move(1000, { x: 0.33 }, { x: 0.67 });
  await expect.poll(async () => spread(await labels())).toBeLessThan(wide * 0.8);

  await camera.show({ pose: "palm", x: 0.5, y: 0.5 });
  await expect.poll(async () => apart(await labels(), home)).toBeLessThan(1);
  expect(errors).toEqual([]);
});

/** Steers a pointing hand by the cursor it moves, as a person does, until that is where it should be. */
async function bring(page: Page, camera: Awaited<ReturnType<typeof fakeCamera>>, block: Locator, to: () => Promise<{ x: number; y: number }>) {
  const cursor = overlayOf(block).locator("svg").first();
  let at = { x: 0.5, y: 0.6 };
  await camera.show({ pose: "point", ...at });
  await expect(overlayOf(block)).toHaveAttribute("data-mode", "point");
  for (let i = 0; i < 14; i += 1) {
    await page.waitForTimeout(450);
    const [box, aim] = [(await cursor.boundingBox())!, await to()];
    const [dx, dy] = [aim.x - (box.x + box.width / 2), aim.y - (box.y + box.height / 2)];
    if (Math.hypot(dx, dy) < 5) return at;
    at = { x: at.x + dx * 0.00055, y: at.y + dy * 0.0009 };
    await camera.move(250, at);
  }
  throw new Error("The hand never got there");
}

test("a finger draws a line, and it is on the graph as soon as the finger is lifted", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const camera = await fakeCamera(page);
  const graph = await add(page, "Graph");
  await camera.show(relaxed);
  await takeUp(page, graph);
  const mode = overlayOf(graph);
  const written = async () => (await latexIn(graph)).filter(Boolean);

  await page.getByRole("radio", { name: "Draw" }).click();
  await camera.show({ pose: "point", x: 0.35, y: 0.82, size: 0.2 });
  await expect(mode).toHaveAttribute("data-mode", "draw");
  await camera.move(1600, { x: 0.65, y: 0.68 });
  expect(await written()).toEqual([]);
  await camera.show(relaxed);
  await expect(mode).toHaveAttribute("data-mode", "idle");
  await expect(page.getByTestId("reading-name")).toHaveText("Straight line");
  await expect.poll(written).toEqual([expect.stringMatching(/^y=[^^]*x/)]);

  // Turning about while navigating never draws.
  await page.getByRole("radio", { name: "Navigate" }).click();
  await camera.show({ pose: "point", x: 0.4, y: 0.5, size: 0.2 });
  await expect(mode).toHaveAttribute("data-mode", "point");
  await camera.move(700, { x: 0.6 });
  await expect(page.getByTestId("sketch-panel")).toHaveCount(0);
  expect(await written()).toHaveLength(1);
  expect(errors).toEqual([]);
});

test("a pinch takes hold of a point of a curve, and its equation follows the hand", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const camera = await fakeCamera(page);
  const graph = await graphOfParabola(page);
  const typed = await latexIn(graph);
  await camera.show(relaxed);
  const panel = await takeUp(page, graph);
  const mode = overlayOf(graph);
  await page.getByRole("radio", { name: "Deform" }).click();
  const vertex = page.locator('[data-handle="Vertex"]');
  const place = async () => { const box = (await vertex.boundingBox())!; return { x: box.x, y: box.y }; };

  const at = await bring(page, camera, graph, place);
  await expect(vertex).toHaveAttribute("data-state", "over");
  await camera.show({ pose: "pinch", ...at });
  await expect(mode).toHaveAttribute("data-mode", "grab");
  await camera.move(1000, { x: at.x + 0.12, y: at.y - 0.12 });
  await expect(vertex).toHaveAttribute("data-state", "held");
  // The equation is already right while the hand still holds it.
  const live = page.getByTestId("live-equation");
  await expect(live).toContainText("x−");
  expect(await latexIn(graph)).toEqual(typed);
  await camera.show({ ...relaxed, x: at.x + 0.12, y: at.y - 0.12 });
  await expect(mode).toHaveAttribute("data-mode", "idle");
  await expect.poll(async () => (await latexIn(graph))[0]).toMatch(/x-\d/);
  await expect(panel).toHaveAttribute("data-status", "on");

  // Taken back without the camera starting again.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => latexIn(graph)).toEqual(typed);
  expect(await camera.requests()).toHaveLength(1);
  expect(errors).toEqual([]);
});

test("a hand moves the slice through a solid of revolution, and turns the solid without moving it", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const camera = await fakeCamera(page);
  const id = await newBlockId(page, async () => {
    await page.getByRole("group", { name: "Add a block" }).getByRole("button", { name: "Visualise" }).click();
    await page.getByRole("menuitem", { name: "Solid of revolution", exact: true }).click();
  });
  const solid = page.locator(`[data-block-id="${id}"]`);
  await expect(solid.getByRole("application")).toHaveAttribute("data-engine", "ready");
  await camera.show(relaxed);
  await takeUp(page, solid);
  const mode = overlayOf(solid);
  await page.getByRole("radio", { name: "Deform" }).click();
  const slice = page.locator('[data-handle="Slice"]');
  const place = async () => { const box = (await slice.boundingBox())!; return { x: box.x, y: box.y }; };
  const says = async () => Number(/Slice\s*x = ([\d.]+)/.exec(await page.getByTestId("live-equation").innerText())![1]);
  const before = await says();

  const at = await bring(page, camera, solid, place);
  await expect(slice).toHaveAttribute("data-state", "over");
  await camera.show({ pose: "pinch", ...at });
  await expect(mode).toHaveAttribute("data-mode", "grab");
  await camera.move(900, { x: at.x + 0.08, y: at.y + 0.02 });
  await expect.poll(says).toBeGreaterThan(before + 0.3);
  await camera.show(relaxed);
  await expect(mode).toHaveAttribute("data-mode", "idle");
  const after = await says();
  expect(await page.getByRole("slider", { name: "Position of the slice" }).inputValue()).toBe(String(Math.round((after / 4) * 200) / 200));

  // The gesture for turning goes on turning the view.
  const was = await place();
  await camera.show({ pose: "rotate", x: 0.45, y: 0.5 });
  await expect(mode).toHaveAttribute("data-mode", "rotate");
  await camera.move(700, { x: 0.58 });
  await expect.poll(async () => Math.hypot((await place()).x - was.x, (await place()).y - was.y)).toBeGreaterThan(15);
  expect(await says()).toBe(after);
  expect(errors).toEqual([]);
});

test("one hand moves and turns an object, and two hands resize it", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const camera = await fakeCamera(page);
  const id = await newBlockId(page, async () => {
    await page.getByRole("group", { name: "Add a block" }).getByRole("button", { name: "Visualise" }).click();
    await page.getByRole("menuitem", { name: "Solid of revolution", exact: true }).click();
  });
  const solid = page.locator(`[data-block-id="${id}"]`);
  await expect(solid.getByRole("application")).toHaveAttribute("data-engine", "ready");
  await camera.show(relaxed);
  await takeUp(page, solid);
  const mode = overlayOf(solid);
  const says = async () => (await page.getByTestId("live-equation").innerText()).replace(/\s+/g, " ").replaceAll("−", "-");
  const place = async () => /Moved by \(([^)]*)\)/.exec(await says())![1]!.split(",").map(Number);
  const apart = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]!));
  const middle = async () => { const box = (await solid.getByRole("application").boundingBox())!; return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
  const maths = await latexIn(solid);

  await page.getByRole("radio", { name: "Grab" }).click();
  const at = await bring(page, camera, solid, middle);
  await expect(mode).toContainText("Pinch and move: Move the object");
  await camera.show({ pose: "pinch", ...at });
  await expect(mode).toHaveAttribute("data-mode", "grab");
  // Taking hold of it doesn’t make it jump.
  expect(apart(await place(), [0, 0, 0])).toBeLessThan(0.5);
  await camera.move(900, { x: at.x + 0.1, y: at.y - 0.05 });
  await expect.poll(async () => apart(await place(), [0, 0, 0])).toBeGreaterThan(0.8);
  // Out of sight for a moment, it isn’t dropped somewhere else.
  await camera.show(relaxed);
  await expect(mode).toHaveAttribute("data-mode", "idle");
  const moved = await place();
  await page.waitForTimeout(600);
  expect(await place()).toEqual(moved);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(place).toEqual([0, 0, 0]);

  await page.getByRole("radio", { name: "Rotate" }).click();
  const on = await bring(page, camera, solid, middle);
  await camera.show({ pose: "pinch", ...on });
  await expect(mode).toHaveAttribute("data-mode", "grab");
  await camera.move(900, { x: on.x + 0.1, y: on.y + 0.05 });
  await expect.poll(says).toMatch(/Turned by [\d.]+° about/);
  await camera.show(relaxed);
  await expect(mode).toHaveAttribute("data-mode", "idle");
  // Only where it lies has changed so far.
  expect(await latexIn(solid)).toEqual(maths);

  const both = (pose: Shown["pose"], gap: number): Shown[] => [{ pose, side: "left", x: 0.5 - gap / 2, y: 0.5, size: 0.2 }, { pose, side: "right", x: 0.5 + gap / 2, y: 0.5, size: 0.2 }];
  await camera.show(...both("relaxed", 0.4));
  await page.waitForTimeout(700);
  await camera.show(...both("pinch", 0.4));
  await expect(mode).toHaveAttribute("data-mode", "stretch");
  await camera.move(1000, { x: 0.22 }, { x: 0.78 });
  await expect(mode).toHaveAttribute("data-mode", "stretch");
  await camera.show(...both("relaxed", 0.56));
  await expect(mode).toHaveAttribute("data-mode", "idle");
  // Larger, and so is its equation: that isn’t a zoom.
  await expect.poll(() => latexIn(solid)).not.toEqual(maths);
  expect(errors).toEqual([]);
});

test("the introduction is learnt by doing, and remembered", async ({ page }) => {
  await start(page);
  const camera = await fakeCamera(page);
  const graph = await graphOfParabola(page);
  await handButton(graph).click();
  const panel = panelOf(page);
  const step = panel.getByRole("region", { name: "Introduction" });
  await expect(step).toHaveAttribute("data-step", "welcome");
  await panel.getByRole("button", { name: "Turn on camera" }).click();
  await expect(step).toHaveAttribute("data-step", "place");
  await expect(step).toContainText("No hand in view yet");
  await camera.show({ pose: "palm", x: 0.5, y: 0.5 });
  await expect(step).toHaveAttribute("data-step", "point");
  await camera.show({ pose: "point", x: 0.5, y: 0.7 });
  await expect(step).toHaveAttribute("data-step", "pinch");
  await camera.show(relaxed);
  await page.waitForTimeout(600);
  await camera.show({ ...relaxed, pose: "pinch" });
  await expect(overlayOf(graph)).toHaveAttribute("data-mode", "pan");
  await camera.move(900, { x: 0.72 });
  await expect(step).toHaveAttribute("data-step", "zoom");
  await panel.getByRole("button", { name: "Skip this step" }).click();
  await expect(step).toHaveAttribute("data-step", "adjust");
  await panel.getByRole("slider", { name: "Sensitivity" }).fill("1.5");
  await panel.getByRole("button", { name: "Next" }).click();
  await panel.getByRole("button", { name: "Finish" }).click();
  await expect(details(panel)).toBeHidden();
  await toggle(panel).click();
  await expect(panel.getByText("Pinch and move")).toBeHidden();
  await panel.getByText("Gesture help", { exact: true }).click();
  await expect(panel.getByText("Pinch and move")).toBeVisible();

  await page.reload();
  await handButton(graph).click();
  await expect(panel.getByRole("button", { name: "Turn on camera" })).toBeVisible();
  await expect(step).toHaveCount(0);
  await panel.getByText("Settings", { exact: true }).click();
  await expect(panel.getByRole("slider", { name: "Sensitivity" })).toHaveValue("1.5");
  await panel.getByRole("button", { name: "Restore defaults" }).click();
  await expect(panel.getByRole("slider", { name: "Sensitivity" })).toHaveValue("1");
  const kept = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("hand")));
  expect(kept).toEqual(["mathlab:hand-tracking"]);
});

test("a refused, missing or lost camera is explained, and the mouse goes on working", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const camera = await fakeCamera(page);
  const graph = await graphOfParabola(page);
  await handButton(graph).click();
  const panel = panelOf(page);
  await panel.getByRole("button", { name: "Skip introduction" }).click();
  await camera.answer("NotAllowedError");
  await panel.getByRole("button", { name: "Turn on camera" }).click();
  await expect(panel.getByRole("alert")).toContainText("The camera is blocked for MathLab");
  await expect(panel.getByTestId("camera-light")).toHaveText("Off");
  await camera.answer("NotFoundError");
  await panel.getByRole("button", { name: "Try again" }).click();
  await expect(panel.getByRole("alert")).toContainText("No camera was found");

  const home = await parabola(graph);
  await graph.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(async () => (await parabola(graph)).width).toBeGreaterThan(home.width * 1.1);

  await camera.answer("allow");
  await camera.show(relaxed);
  await panel.getByRole("button", { name: "Try again" }).click();
  await expect(panel).toHaveAttribute("data-status", "on");
  await camera.unplug();
  await expect(panel.getByRole("alert")).toContainText("The camera stopped");
  await expect(overlayOf(graph)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the camera goes off when it is paused, out of sight, or its graph is gone", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const camera = await fakeCamera(page);
  const graph = await graphOfParabola(page);
  await camera.show(relaxed);
  const panel = await takeUp(page, graph);
  expect(await camera.isOn()).toBe(true);

  await toggle(panel).click();
  await panel.getByRole("button", { name: "Pause" }).click();
  expect(await camera.isOn()).toBe(false);
  await expect(panel).toContainText("Paused. The camera is off.");
  await expect(toggle(panel)).toHaveText("Tracking Paused");
  await panel.getByRole("button", { name: "Resume" }).click();
  await expect(panel).toHaveAttribute("data-status", "on");

  // Going to another tab. It doesn't come back on by itself.
  const setVisibility = (state: string) =>
    page.evaluate((s) => {
      Object.defineProperty(document, "visibilityState", { value: s, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  await setVisibility("hidden");
  expect(await camera.isOn()).toBe(false);
  await setVisibility("visible");
  await expect(panel).toContainText("went out of sight");
  expect(await camera.isOn()).toBe(false);
  await panel.getByRole("button", { name: "Resume" }).click();
  await expect(panel).toHaveAttribute("data-status", "on");

  // Changing the expression, back in the page, keeps it on. Deleting the graph turns it off.
  await page.getByRole("button", { name: "Show in page" }).click();
  await toggle(panel).click();
  await graph.locator("math-field").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type("+1");
  await page.waitForTimeout(2000);
  await expect(panel).toHaveAttribute("data-status", "on");
  await blockMenu(page, graph, "Delete");
  await expect(panel).toHaveCount(0);
  expect(await camera.isOn()).toBe(false);
  await expect(page.getByText("The graph was closed, so hand tracking and the camera were turned off.")).toBeVisible();
  expect(errors).toEqual([]);
});

test("tracking carries on through full screen, resizing and its own display opening and closing", async ({ page }) => {
  const errors = watchForErrors(page);
  await start(page);
  const camera = await fakeCamera(page);
  const graph = await graphOfParabola(page);
  const latex = await latexIn(graph);
  await camera.show(relaxed);
  const panel = await takeUp(page, graph);
  const mode = overlayOf(graph);
  const workers = page.workers().length;
  const plot = graph.getByTestId("graph-plot");
  const share = async () => {
    const [box, screen] = [(await plot.boundingBox())!, page.viewportSize()!];
    return (box.width * box.height) / (screen.width * screen.height);
  };
  const stage = page.locator("[data-stage]");
  const isFull = () => page.evaluate(() => document.fullscreenElement !== null);

  // Tracking gives the graph the window. The full screen waits to be asked for.
  await expect(stage).toHaveAttribute("data-stage", "window");
  expect(await share()).toBeGreaterThan(0.93);
  expect(await isFull()).toBe(false);
  await expect(page.getByTestId("stage-legend")).toContainText("y=x^2");
  await page.getByRole("button", { name: "Full screen" }).click();
  await expect(stage).toHaveAttribute("data-stage", "screen");
  await expect.poll(isFull).toBe(true);
  await expect.poll(share).toBe(1);

  // Hands work there as anywhere else.
  await expect(panel.getByTestId("hand-readings")).toContainText("Right");
  const home = await parabola(graph);
  await camera.show({ ...relaxed, pose: "pinch" });
  await expect(mode).toHaveAttribute("data-mode", "pan");
  await camera.move(700, { x: 0.6 });
  await expect.poll(async () => (await parabola(graph)).x - home.x).toBeGreaterThan(55);
  await camera.show({ ...relaxed, x: 0.6 });
  await expect(mode).toHaveAttribute("data-mode", "idle");
  const moved = await axisNumbers(graph);

  // Opening and closing the display takes nothing from the graph.
  await toggle(panel).click();
  await expect(details(panel).getByLabel("What the camera sees")).toBeVisible();
  expect(await share()).toBe(1);

  await page.keyboard.press("Escape");
  await expect(stage).toHaveAttribute("data-stage", "window");
  await expect.poll(isFull).toBe(false);
  await expect(panel).toHaveAttribute("data-status", "on");
  await expect(details(panel)).toBeVisible();
  expect((await axisNumbers(graph)).filter((n) => moved.includes(n)).length).toBeGreaterThan(5);

  // Escape again only folds the display away.
  await toggle(panel).focus();
  await page.keyboard.press("Escape");
  await expect(details(panel)).toBeHidden();
  await expect(stage).toHaveAttribute("data-stage", "window");

  for (const size of [{ width: 1024, height: 640 }, { width: 1920, height: 1080 }, { width: 1366, height: 768 }]) {
    await page.setViewportSize(size);
    await expect.poll(share).toBeGreaterThan(0.93);
    await expect.poll(async () => (await graph.locator(".graph-surface svg").boundingBox())!.height).toBe(size.height - 40);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(panel).toHaveAttribute("data-status", "on");
  }
  await camera.show({ ...relaxed, pose: "pinch" });
  await expect(mode).toHaveAttribute("data-mode", "pan");

  // All of it with one camera, opened once, and one tracker.
  expect(await camera.requests()).toHaveLength(1);
  expect(await page.evaluate(() => window.fakeCamera.tracks.filter((t) => t.readyState === "live").length)).toBe(1);
  expect(page.workers()).toHaveLength(workers);
  expect(await latexIn(graph)).toEqual(latex);

  await toggle(panel).click();
  await panel.getByRole("button", { name: "Turn off tracking" }).click();
  await expect(panel).toHaveCount(0);
  await expect(stage).toHaveCount(0);
  expect(await camera.isOn()).toBe(false);
  await expect(handButton(graph)).toBeFocused();
  expect(errors).toEqual([]);
});

test("the display fits a small screen and leaves the graph the rest", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open notebooks" }).click();
  await page.getByRole("complementary").getByRole("button", { name: "New notebook" }).click();
  await page.waitForURL((url) => url.pathname.startsWith("/n/"));
  await page.keyboard.press("Escape");
  const camera = await fakeCamera(page);
  const graph = await graphOfParabola(page);
  await camera.show(relaxed);
  const panel = await takeUp(page, graph);
  const [plot, small] = [(await graph.getByTestId("graph-plot").boundingBox())!, (await panel.boundingBox())!];
  expect([plot.width, plot.height]).toEqual([390, 740]);
  expect(small.height).toBeLessThan(40);
  await toggle(panel).click();
  await expect(panel.getByRole("button", { name: "Pause" })).toBeVisible();
  const box = (await details(panel).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(box.y + box.height).toBeLessThanOrEqual(780);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
