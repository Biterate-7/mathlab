import { localOnly } from "./local-only";
import type { Point, RawHand } from "./types";

/** Finds hands in pictures with MediaPipe's Hand Landmarker, away from the page so that graphs stay smooth. */
export type Delegate = "GPU" | "CPU";
export type RecognizerRequest = { load: Delegate } | { picture: ImageBitmap; time: number };
export type RecognizerReply =
  | { ready: Delegate }
  | { failed: string }
  | { time: number; hands: RawHand[]; took: number }
  | { time: number; error: string };

/** The parts of the library used here. It is served as it came, from public/hand-tracking, and has no types there. */
interface Landmarker {
  detectForVideo(picture: ImageBitmap, time: number): {
    landmarks: Point[][];
    worldLandmarks: Point[][];
    handedness: { categoryName: string; score: number }[][];
  };
  close(): void;
}
interface Library {
  HandLandmarker: { createFromOptions(files: object, options: object): Promise<Landmarker> };
}

const FILES = "/hand-tracking";
const reply = (message: RecognizerReply) => self.postMessage(message);
self.fetch = localOnly(self.fetch.bind(self), self.location.origin);
// The engine writes its progress notes where errors go. Real errors still go there.
const { error, info } = console;
console.error = (...parts: unknown[]) => (typeof parts[0] === "string" && parts[0].startsWith("INFO:") ? info : error)(...parts);

let landmarker: Landmarker | null = null;
let latest = -Infinity;

/** Leaves the file alone when the app is bundled, and loads it as it was published. */
const fetchModule = (name: string): Promise<unknown> => import(/* turbopackIgnore: true */ /* webpackIgnore: true */ new URL(`${FILES}/${name}`, self.location.origin).href);

async function load(delegate: Delegate): Promise<Landmarker> {
  const library = (await fetchModule("vision_bundle.mjs")) as Library;
  // Left to itself the library loads its engine in a way that depends on what kind of worker this is, and the
  // bundler makes a different kind in development than in production. It takes one that is already here.
  const engine = (await fetchModule("vision_wasm_module_internal.js")) as { default: unknown };
  Object.assign(self, { ModuleFactory: engine.default });
  return library.HandLandmarker.createFromOptions({ wasmLoaderPath: "", wasmBinaryPath: `${FILES}/vision_wasm_module_internal.wasm` }, {
    baseOptions: { modelAssetPath: `${FILES}/hand_landmarker.task`, delegate },
    runningMode: "VIDEO",
    numHands: 2,
    // Doubtful hands are reported and then judged by the tracker, which knows what came before.
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
}

/** Drawing in software is slower than not using the graphics card at all. */
function hasGraphicsCard(): boolean {
  const gl = new OffscreenCanvas(1, 1).getContext("webgl2");
  if (!gl) return false;
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return !/swiftshader|llvmpipe|software|basic render/i.test(name);
}

async function start(wanted: Delegate): Promise<void> {
  landmarker?.close();
  landmarker = null;
  latest = -Infinity;
  const first: Delegate = wanted === "GPU" && hasGraphicsCard() ? "GPU" : "CPU";
  try {
    landmarker = await load(first);
    return reply({ ready: first });
  } catch (error) {
    if (first === "CPU") return reply({ failed: String(error) });
  }
  try {
    landmarker = await load("CPU");
    reply({ ready: "CPU" });
  } catch (error) {
    reply({ failed: String(error) });
  }
}

const tidy = ({ x, y, z }: Point): Point => ({ x, y, z });

self.onmessage = ({ data }: MessageEvent<RecognizerRequest>) => {
  if ("load" in data) return void start(data.load);
  const { picture, time } = data;
  const started = performance.now();
  try {
    // The library refuses a time that isn't later than the last.
    if (!landmarker || time <= latest) return reply({ time, hands: [], took: 0 });
    latest = time;
    const found = landmarker.detectForVideo(picture, time);
    const hands = found.landmarks.map((image, i): RawHand => {
      const named = found.handedness[i]?.[0];
      return { image: image.map(tidy), world: (found.worldLandmarks[i] ?? []).map(tidy), side: named?.categoryName === "Left" ? "left" : "right", score: named?.score ?? 0 };
    });
    reply({ time, hands, took: performance.now() - started });
  } catch (error) {
    reply({ time, error: String(error) });
  } finally {
    picture.close();
  }
};
