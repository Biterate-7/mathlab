import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import type { Page } from "@playwright/test";
import type { Answer, FakeCamera, Shown } from "../hands/fake-camera";

declare global {
  interface Window {
    fakeCamera: FakeCamera;
  }
}

/** Puts the fake camera in the page. Its pictures go through the app's own camera code and the real model. */
export async function fakeCamera(page: Page) {
  await page.route("**/hands-kit/*", (route) => {
    const name = path.basename(new URL(route.request().url()).pathname);
    const file = path.join(__dirname, "../hands", `${name}.ts`);
    return route.fulfill({ contentType: "text/javascript", body: stripTypeScriptTypes(readFileSync(file, "utf8")) });
  });
  const load = () =>
    page.evaluate(async () => {
      const kit = (await import(/* @vite-ignore */ `${location.origin}/hands-kit/fake-camera`)) as typeof import("../hands/fake-camera");
      window.fakeCamera = new kit.FakeCamera();
      window.fakeCamera.prepare(...(["palm", "fist", "point", "two", "rotate", "pinch", "relaxed"] as const).map((pose) => ({ pose })));
      window.fakeCamera.prepare(...(["pinch", "relaxed"] as const).flatMap((pose) => (["left", "right"] as const).map((side) => ({ pose, side, size: 0.2 }))));
    });
  await load();
  return {
    load,
    show: (...hands: Shown[]) => page.evaluate((all) => window.fakeCamera.show(...all), hands),
    move: (milliseconds: number, ...places: { x?: number; y?: number }[]) => page.evaluate(([ms, all]) => window.fakeCamera.move(ms, ...all), [milliseconds, places] as const),
    answer: (answer: Answer) => page.evaluate((a) => void (window.fakeCamera.answer = a), answer),
    isOn: () => page.evaluate(() => window.fakeCamera.isOn),
    requests: () => page.evaluate(() => window.fakeCamera.requests),
    /** As when it is unplugged. */
    unplug: () => page.evaluate(() => window.fakeCamera.tracks.forEach((t) => { t.stop(); t.dispatchEvent(new Event("ended")); })),
  };
}
