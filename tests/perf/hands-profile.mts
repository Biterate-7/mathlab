/**
 * Measures hand tracking in a real browser, from the picture to the screen: a
 * drawn hand goes through the camera code, the real model and the graph.
 *
 *   npm run build, then: npx next start --port 3220
 *   node tests/perf/hands-profile.mts [gpu|software] [port] [plane|space|long]
 *
 * `long` goes on for a minute with a hand that keeps being lost, and says whether anything slows down or piles up.
 * The numbers belong to the computer it runs on.
 */
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { chromium, type CDPSession, type Locator, type Page } from "@playwright/test";

const [, , variant = "gpu", port = "3220"] = process.argv;
const ARGS = variant === "gpu" ? ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
const SECONDS = 4;

interface Log {
  frames: number[];
  finds: { asked: number; answered: number; took: number; copy: number }[];
  hand: [time: number, x: number][];
  cursor: [time: number, x: number][];
  pictures: number;
  long: number[];
  copy: number;
}
declare global {
  interface Window { perf: Log }
}

/** Runs before the app: notes when things happen without changing what they do. */
function watchPage(): void {
  const perf: Log = (window.perf = { frames: [], finds: [], hand: [], cursor: [], pictures: 0, long: [], copy: 0 });
  const Real = window.Worker;
  window.Worker = class extends Real {
    private readonly asked: { time: number; at: number }[] = [];
    constructor(...args: ConstructorParameters<typeof Worker>) {
      super(...args);
      this.addEventListener("message", ({ data }) => {
        if (!data || typeof data !== "object" || !("took" in data)) return;
        const i = this.asked.findIndex((a) => a.time === data.time);
        if (i < 0) return;
        perf.finds.push({ asked: this.asked[i]!.at, answered: performance.now(), took: data.took, copy: perf.copy });
        this.asked.splice(0, i + 1);
      });
    }
    override postMessage(message: unknown, ...rest: never[]): void {
      if (message && typeof message === "object" && "picture" in message) this.asked.push({ time: (message as { time: number }).time, at: performance.now() });
      super.postMessage(message, ...rest);
    }
  };
  const copy = window.createImageBitmap.bind(window);
  window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
    const from = performance.now();
    const picture = await copy(...args);
    perf.copy = performance.now() - from;
    return picture;
  }) as typeof createImageBitmap;
  new PerformanceObserver((list) => perf.long.push(...list.getEntries().map((e) => e.duration))).observe({ entryTypes: ["longtask"] });
  const tick = (now: number) => {
    perf.frames.push(now);
    const cursor = document.querySelector<HTMLElement>('[data-testid="hand-overlay"] > div');
    const at = cursor?.style.opacity === "1" ? /translate(?:3d)?\((-?[\d.]+)px/.exec(cursor.style.transform)?.[1] : undefined;
    if (at !== undefined) perf.cursor.push([performance.now(), Number(at)]);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const quantile = (all: number[], q: number) => [...all].sort((a, b) => a - b)[Math.min(all.length - 1, Math.floor(all.length * q))] ?? NaN;
const round = (v: number, places = 1) => Number(v.toFixed(places));

/** How far one wave is behind another, in milliseconds, where they fit best. */
function lagBetween(from: [number, number][], to: [number, number][]): number {
  if (from.length < 20 || to.length < 20) return NaN;
  const at = (all: [number, number][], t: number) => {
    let i = all.findIndex(([time]) => time > t);
    if (i <= 0) i = i < 0 ? all.length - 1 : 1;
    const [a, b] = [all[i - 1]!, all[i]!];
    return a[1] + ((b[1] - a[1]) * Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0] || 1))));
  };
  const times = to.map(([t]) => t).filter((t) => t > to[0]![0] + 600);
  const ys = times.map((t) => at(to, t));
  let [best, bestFit] = [NaN, -Infinity];
  for (let lag = 0; lag <= 500; lag += 2) {
    const xs = times.map((t) => at(from, t - lag));
    const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
    const [mx, my] = [mean(xs), mean(ys)];
    const dot = (a: number[], ma: number, b: number[], mb: number) => a.reduce((s, v, i) => s + (v - ma) * (b[i]! - mb), 0);
    const fit = dot(xs, mx, ys, my) / Math.sqrt(dot(xs, mx, xs, mx) * dot(ys, my, ys, my));
    if (fit > bestFit) [best, bestFit] = [lag, fit];
  }
  return best;
}

const metrics = async (cdp: CDPSession) => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));

async function measure(page: Page, cdp: CDPSession, name: string, act: () => Promise<unknown>): Promise<void> {
  await page.evaluate(() => Object.assign(window.perf, { frames: [], finds: [], hand: [], cursor: [], long: [] }));
  const before = await metrics(cdp);
  await act();
  const after = await metrics(cdp);
  const log = await page.evaluate(() => window.perf);
  const gaps = log.frames.slice(1).map((t, i) => t - log.frames[i]!);
  const per = (key: string) => round((((after[key] ?? 0) - (before[key] ?? 0)) * 1000) / Math.max(1, log.frames.length), 2);
  const spans = log.finds.slice(1).map((f, i) => f.asked - log.finds[i]!.asked);
  console.log(JSON.stringify({
    scenario: name,
    screen: { fps: round(1000 / quantile(gaps, 0.5)), p95: round(quantile(gaps, 0.95)), worst: round(Math.max(...gaps)), long: log.long.length },
    mainThread: { taskPerFrame: per("TaskDuration"), script: per("ScriptDuration"), layout: per("LayoutDuration"), style: per("RecalcStyleDuration") },
    ...(log.finds.length > 5 && {
      hands: { perSecond: round(1000 / quantile(spans, 0.5)), inference: round(quantile(log.finds.map((f) => f.took), 0.5)), inferenceP95: round(quantile(log.finds.map((f) => f.took), 0.95)), roundTrip: round(quantile(log.finds.map((f) => f.answered - f.asked), 0.5)), copy: round(quantile(log.finds.map((f) => f.copy), 0.5)) },
      handToCursor: lagBetween(log.hand, log.cursor),
    }),
  }));
}

/** Swings the hand from side to side, or round, for as long as is measured. */
const swing = (page: Page, seconds: number, period: number, both = false) =>
  page.evaluate(async ([ms, each, isBoth]) => {
    const camera = window.fakeCamera as unknown as { hands: { to: { x: number; y: number }; from: unknown }[] };
    const start = performance.now();
    const homes = camera.hands.map((h) => ({ x: h.to.x, y: h.to.y }));
    camera.hands.forEach((hand, i) => {
      const home = homes[i]!;
      const way = isBoth && i === 0 ? -1 : 1;
      const to = { ...hand.to };
      Object.defineProperty(to, "x", { configurable: true, enumerable: true, get: () => home.x + way * (isBoth ? 0.06 : 0.13) * Math.sin(((performance.now() - start) / each) * 2 * Math.PI) });
      hand.to = to;
    });
    const watch = setInterval(() => window.perf.hand.push([performance.now(), camera.hands.at(-1)!.to.x]), 4);
    await new Promise((done) => setTimeout(done, ms));
    clearInterval(watch);
    camera.hands.forEach((hand, i) => (hand.to = { ...hand.to, ...homes[i]! }));
  }, [seconds * 1000, period, both] as const);

interface Kit {
  page: Page;
  cdp: CDPSession;
  show(...hands: object[]): Promise<void>;
  takeUp(block: Locator): Promise<void>;
  mode(name: string): Promise<unknown>;
  block(): Locator;
}
const relaxed = { pose: "relaxed", x: 0.5, y: 0.5 };

const browser = await chromium.launch({ channel: "chromium", args: ARGS });
try {
  // Each figure has a page of its own, so that neither slows the other down.
  for (const part of [plane, space, long].filter((p) => (process.argv[4] ? p.name === process.argv[4] : p !== long))) {
  const page = await browser.newPage({ baseURL: `http://localhost:${port}`, viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (e) => console.log("ERROR", e.message));
  // tsx-like helpers aren't needed: the function is sent as it is.
  await page.addInitScript(watchPage);
  await page.route("**/hands-kit/*", (route) => {
    const name = path.basename(new URL(route.request().url()).pathname);
    return route.fulfill({ contentType: "text/javascript", body: stripTypeScriptTypes(readFileSync(path.join(import.meta.dirname, "../hands", `${name}.ts`), "utf8")) });
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  await page.goto("/");
  const url = page.url();
  await page.getByRole("complementary").getByRole("button", { name: "New notebook" }).click();
  await page.waitForURL((u) => u.href !== url && u.pathname.startsWith("/n/"));
  await page.evaluate(async () => {
    const kit = await import(`${location.origin}/hands-kit/fake-camera`);
    const camera = (window.fakeCamera = new kit.FakeCamera());
    for (const pose of ["point", "pinch", "relaxed"] as const) camera.prepare({ pose });
    for (const pose of ["pinch", "relaxed"] as const) for (const side of ["left", "right"] as const) camera.prepare({ pose, side, size: 0.2 });
  });
  const show = (...hands: object[]) => page.evaluate((all) => window.fakeCamera.show(...(all as never[])), hands);
  const takeUp = async (block: Locator) => {
    await block.getByRole("button", { name: "Hand Tracking" }).click();
    const skip = page.getByRole("button", { name: "Skip introduction" });
    if (await skip.isVisible().catch(() => false)) await skip.click();
    await page.getByRole("button", { name: "Turn on camera" }).click();
    await page.waitForSelector('[data-status="on"]', { timeout: 60_000 });
    await page.waitForTimeout(1500);
  };
  const mode = (name: string) => page.waitForSelector(`[data-testid="hand-overlay"][data-mode="${name}"]`, { timeout: 15_000 });
  const block = () => page.locator("[data-block-id]").last();
  await part({ page, cdp, show, takeUp, mode, block });
  await page.close();
  }
} finally {
  await browser.close();
}

async function plane({ page, cdp, show, takeUp, mode, block }: Kit): Promise<void> {
  await page.getByRole("group", { name: "Add a block" }).getByRole("button", { name: "Graph", exact: true }).click();
  await page.waitForSelector("[data-block-id]:focus-within");
  await page.keyboard.type("y=x^2");
  await page.waitForTimeout(1500);
  await show(relaxed);
  await takeUp(block());
  await show({ ...relaxed, pose: "point" });
  await mode("point");
  await measure(page, cdp, "2D: pointing", () => swing(page, SECONDS, 1600));
  await show(relaxed);
  await page.waitForTimeout(500);
  await show({ ...relaxed, pose: "pinch" });
  await mode("pan");
  await measure(page, cdp, "2D: moving the view", () => swing(page, SECONDS, 1600));
  await show(relaxed);
  await deform(page);
  await show();
  await dragWithMouse(page, cdp, "2D", "Vertex");
}

/** Its name has changed, and the version before is measured with this as well. */
async function deform(page: Page): Promise<void> {
  await page.waitForTimeout(400);
  for (const name of ["Deform", "Manipulate"]) await page.getByRole("radio", { name }).click({ timeout: 1000 }).catch(() => undefined);
  await page.waitForTimeout(500);
}
async function dragWithMouse(page: Page, cdp: CDPSession, where: string, name: string): Promise<void> {
  const at = (await page.locator(`[data-handle="${name}"]`).first().boundingBox())!;
  await measure(page, cdp, `${where}: changing "${name}" by mouse`, async () => {
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    for (let i = 1; i <= 90; i += 1) await page.mouse.move(at.x + 50 * Math.sin(i / 8), at.y - 30 * Math.sin(i / 8));
    await page.mouse.up();
  });
  await page.waitForTimeout(400);
}

async function space({ page, cdp, show, takeUp, mode, block }: Kit): Promise<void> {
  await page.getByRole("group", { name: "Add a block" }).getByRole("button", { name: "Visualise" }).click();
  await page.getByRole("menuitem", { name: "Solid of revolution", exact: true }).click();
  await page.waitForTimeout(3500);
  await show(relaxed);
  await takeUp(block());
  await show({ ...relaxed, pose: "pinch" });
  await Promise.race([mode("pan"), mode("rotate"), mode("grab"), mode("turn")]).catch(() => undefined);
  await measure(page, cdp, "3D: turning with a pinch", () => swing(page, SECONDS, 1600));
  await show(relaxed);
  for (const name of ["Grab", "Rotate"]) {
    const radio = page.getByRole("radio", { name, exact: true });
    if ((await radio.count()) === 0) continue;
    await radio.click();
    await page.waitForTimeout(400);
    // Low enough for the fingertips to be on the solid.
    await show({ ...relaxed, y: 0.68 });
    // Without a graphics card it takes a while to be seen there.
    await page.waitForTimeout(1000);
    await show({ ...relaxed, y: 0.68, pose: "pinch" });
    await mode("grab");
    await measure(page, cdp, `3D: ${name.toLowerCase()} with one hand`, () => swing(page, SECONDS, 1600));
    await show(relaxed);
    await page.waitForTimeout(600);
  }
  await deform(page);
  const names = await page.locator("[data-handle]").evaluateAll((all) => all.map((e) => e.getAttribute("data-handle")));
  console.log(JSON.stringify({ handles: names }));
  await show();
  for (const name of [names.find((n) => /radius|curve|height|profile/i.test(n ?? "")), names.find((n) => /slice/i.test(n ?? "")), names.find((n) => /from|to|limit|end/i.test(n ?? ""))]) {
    if (name) await dragWithMouse(page, cdp, "3D", name);
  }
}

async function long({ page, cdp, show, takeUp, mode, block }: Kit): Promise<void> {
  await page.getByRole("group", { name: "Add a block" }).getByRole("button", { name: "Visualise" }).click();
  await page.getByRole("menuitem", { name: "Surface", exact: true }).click();
  await page.waitForTimeout(3500);
  await show(relaxed);
  await takeUp(block());
  await page.getByRole("radio", { name: "Rotate", exact: true }).click();
  // A hand has to be seen open after the change, or its pinch isn't taken for a new one.
  await page.waitForTimeout(600);
  const heap = async () => {
    await cdp.send("HeapProfiler.collectGarbage");
    return round((await metrics(cdp)).JSHeapUsedSize! / 1e6);
  };
  const rounds = 10;
  for (let i = 0; i < rounds; i += 1) {
    const act = async () => {
      await show({ ...relaxed, pose: "pinch" });
      await mode("grab");
      await swing(page, 2, 1600);
      // Out of sight for less time than ends a gesture, and then for longer.
      await show();
      await page.waitForTimeout(120);
      await show({ ...relaxed, pose: "pinch" });
      await swing(page, 1.5, 1600);
      await show();
      await page.waitForTimeout(700);
      await show(relaxed);
      await page.waitForTimeout(500);
    };
    // Only the first and the last are told, to be compared.
    if (i === 0 || i === rounds - 1) {
      await measure(page, cdp, `Surface turned, round ${i + 1} of ${rounds}`, act);
      const heapMB = await heap();
      const now = await metrics(cdp);
      console.log(JSON.stringify({ heapMB, elements: now.Nodes, listeners: now.JSEventListeners }));
    } else await act();
  }
}
