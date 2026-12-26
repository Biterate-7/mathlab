import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, expect, test, type Page } from "@playwright/test";
import { latexIn, start, watchForErrors } from "./helpers";

/**
 * Real sound, through the browser's microphone, MathLab's own segmentation and
 * the real speech model. Nothing here is a stand-in except that the sound comes
 * from a file: clear synthetic voices with no background noise. It shows that
 * the parts work together, not how well anyone's own voice will be recognised.
 *
 * It needs two things that aren't in the repository. tests/audio/README.md says
 * how to get them. Without them these tests are skipped.
 */
const CLIPS = process.env.MATHLAB_SPEECH_CLIPS ?? "tests/audio/clips";
const MODEL = process.env.MATHLAB_SPEECH_MODEL ?? "tests/audio/model";
const hasAudio = existsSync(join(CLIPS, "quadratic.wav")) && existsSync(join(MODEL, "onnx/encoder_model_quantized.onnx"));

test.skip(!hasAudio, "The speech model and clips aren’t here. See tests/audio/README.md.");
test.describe.configure({ mode: "serial", timeout: 150_000 });

const RATE = 16_000;
/** The samples of a 16 kHz, 16 bit, one channel WAV file. */
function samples(name: string): Buffer {
  const file = readFileSync(join(CLIPS, `${name}.wav`));
  const data = file.indexOf("data", 12, "latin1");
  return file.subarray(data + 8, data + 8 + file.readUInt32LE(data + 4));
}
/** Clips one after another, with silence of the given seconds between. */
function recording(path: string, parts: (string | number)[]): number {
  const body = Buffer.concat(parts.map((p) => (typeof p === "number" ? Buffer.alloc(Math.round(p * RATE) * 2) : samples(p))));
  const head = Buffer.alloc(44);
  head.write("RIFF", 0); head.writeUInt32LE(36 + body.length, 4); head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
  head.write("data", 36); head.writeUInt32LE(body.length, 40);
  writeFileSync(path, Buffer.concat([head, body]));
  return body.length / 2 / RATE;
}

async function withMicrophone(path: string, baseURL: string, run: (page: Page) => Promise<void>) {
  const browser = await chromium.launch({
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${path}%noloop`],
  });
  try {
    const context = await browser.newContext({ baseURL });
    const outside: string[] = [];
    // The model comes from disk instead of the network, and nothing else may leave the computer.
    await context.route((url) => url.hostname !== "localhost", (route) => {
      const url = new URL(route.request().url());
      const file = /\/onnx-community\/whisper-base\.en\/resolve\/\w+\/(.+)$/.exec(url.pathname)?.[1];
      const found = file && join(MODEL, decodeURIComponent(file));
      if (!found || !existsSync(found)) {
        outside.push(route.request().url());
        return route.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" } });
      }
      return route.fulfill({ path: found, headers: { "access-control-allow-origin": "*", "content-length": String(statSync(found).size) } });
    });
    const page = await context.newPage();
    const errors = watchForErrors(page);
    // What the model made of the sound, for reading beside the result.
    await page.addInitScript(() => {
      window.Worker = class extends Worker {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          this.addEventListener("message", ({ data }) => {
            if (data && typeof data === "object" && "transcript" in data) console.log(`Heard after ${(performance.now() / 1000).toFixed(1)} s (${Number(data.confidence).toFixed(2)}): ${data.transcript}`);
          });
        }
      };
    });
    page.on("console", (m) => m.text().startsWith("Heard") && console.log(m.text()));
    await start(page);
    await run(page);
    expect(outside).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
}
const status = (page: Page) => page.getByTestId("listening-status");
const choose = async (page: Page, mode: string) => {
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await page.getByRole("button", { name: /^On this device/ }).click();
};
const maths = async (page: Page) => (await latexIn(page)).map((l) => l.replace(/\s/g, ""));

test("a derivation spoken aloud, with conversation in the middle of it", async ({ baseURL }, info) => {
  const path = info.outputPath("derivation.wav");
  recording(path, [1, "start", 2, "hear-me", 2, "factorise-equation", 2, "lunch", 2, "therefore", 2]);
  await withMicrophone(path, baseURL!, async (page) => {
    await choose(page, "Continuous");
    await expect(status(page)).toHaveAttribute("data-microphone", "on", { timeout: 60_000 });
    await page.getByLabel("Add automatically").check();
    await expect(page.locator("[data-block-id], [data-testid=proposal]")).toHaveCount(3, { timeout: 90_000 });
    // “Factorise” is heard as “facto Reiss”. MathLab works out what was meant, but asks before acting on it.
    const unsure = page.getByTestId("proposal");
    await expect(unsure).toContainText("Check that this is right.");
    await unsure.getByRole("button", { name: "Accept" }).click();
    await expect(page.locator("[data-block-id]")).toHaveCount(3);
    const written = await maths(page);
    expect(written[0]).toBe("x^2+5x+6=0");
    expect(written[1]).toMatch(/\(x\+2(\\right)?\)(\\left)?\(x\+3(\\right)?\)=0|\(x\+3(\\right)?\)(\\left)?\(x\+2(\\right)?\)=0/);
    expect(written[2]).toMatch(/x=-2.*-3/);
    await page.getByRole("button", { name: "Stop listening" }).click();
    await expect(page.getByRole("radio", { name: "Off" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("listening-status")).toHaveCount(0, { timeout: 30_000 });
    expect(await maths(page)).toHaveLength(3);
  });
});

test("push to speak, waiting to be accepted", async ({ baseURL }, info) => {
  const path = info.outputPath("push.wav");
  const seconds = recording(path, [0.4, "quadratic", 0.4]);
  await withMicrophone(path, baseURL!, async (page) => {
    await choose(page, "Push to speak");
    await expect(status(page)).toHaveAttribute("data-microphone", "off");
    await page.getByRole("button", { name: "Push to speak" }).click();
    await expect(status(page)).toHaveAttribute("data-microphone", "on", { timeout: 60_000 });
    await page.waitForTimeout(seconds * 1000 + 500);
    await page.getByRole("button", { name: "Stop recording" }).click();
    const waiting = page.getByTestId("proposal");
    await expect(waiting).toHaveCount(1, { timeout: 45_000 });
    expect(await maths(page)).toEqual([]);
    await waiting.getByRole("button", { name: "Accept" }).click();
    await expect.poll(() => maths(page)).toEqual(["x^2+3x-4=0"]);
  });
});

test("an ambiguous fraction is asked about, and silence writes nothing", async ({ baseURL }, info) => {
  const path = info.outputPath("ambiguous.wav");
  recording(path, [4, "ambiguous-fraction", 3]);
  await withMicrophone(path, baseURL!, async (page) => {
    await choose(page, "Continuous");
    await page.getByLabel("Add automatically").check();
    await expect(page.getByRole("group", { name: "Which did you mean?" }).getByRole("button")).toHaveCount(2, { timeout: 90_000 });
    expect(await maths(page)).toEqual([]);
  });
});
