import { AutomaticSpeechRecognitionPipeline, LogitsProcessor, LogitsProcessorList, env, pipeline, type Tensor } from "@huggingface/transformers";
import { MODEL } from "./model";

/** Turns speech into words with Whisper, inside the browser. Nothing said leaves the computer. */
export type WhisperRequest = { id: number; audio: Float32Array } | { load: true };
export type WhisperReply =
  | { progress: number }
  | { ready: true }
  | { failed: "network" | "failed"; detail: string }
  | { id: number; transcript: string; confidence: number | null }
  | { id: number; error: string };

const reply = (message: WhisperReply) => self.postMessage(message);

env.allowLocalModels = false;
if (env.backends.onnx.wasm) {
  // The engine that runs the model comes with MathLab, as static files. Left alone, the library would fetch it from a public CDN.
  env.backends.onnx.wasm.wasmPaths = {
    mjs: new URL("onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs", import.meta.url).href,
    wasm: new URL("onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm", import.meta.url).href,
  };
  // Some cores are left for the maths engine and the page.
  env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(8, Math.floor((navigator.hardwareConcurrency || 2) * 0.6))) : 1;
}

/** Notes how likely each chosen word was, without changing the choice. */
class Certainty extends LogitsProcessor {
  private readonly logs: number[] = [];
  _call(_: bigint[][], logits: Tensor): Tensor {
    const data = logits.data as Float32Array;
    let best = -Infinity;
    for (const x of data) if (x > best) best = x;
    let total = 0;
    for (const x of data) total += Math.exp(x - best);
    this.logs.push(-Math.log(total));
    return logits;
  }
  get value(): number | null {
    return this.logs.length === 0 ? null : Math.exp(this.logs.reduce((a, b) => a + b, 0) / this.logs.length);
  }
}

let model: Promise<AutomaticSpeechRecognitionPipeline> | null = null;
function load(): Promise<AutomaticSpeechRecognitionPipeline> {
  const sizes = new Map<string, { loaded: number; total: number }>();
  model ??= pipeline("automatic-speech-recognition", MODEL.id, {
    revision: MODEL.revision, device: "wasm", dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
    progress_callback: (info) => {
      if (info.status !== "progress") return;
      sizes.set(info.file, { loaded: info.loaded, total: info.total });
      const loaded = [...sizes.values()].reduce((sum, f) => sum + f.loaded, 0);
      reply({ progress: Math.min(1, loaded / MODEL.bytes) });
    },
  }).catch((error: unknown) => {
    model = null;
    throw error;
  });
  return model;
}

self.onmessage = async ({ data }: MessageEvent<WhisperRequest>) => {
  let recogniser: AutomaticSpeechRecognitionPipeline;
  try {
    recogniser = await load();
    if ("load" in data) return reply({ ready: true });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return reply({ failed: /fetch|network|locate file|status/i.test(detail) ? "network" : "failed", detail });
  }
  try {
    const certainty = new Certainty();
    const processors = new LogitsProcessorList();
    processors.push(certainty);
    const seconds = data.audio.length / 16_000;
    const result = await recogniser(data.audio, { logits_processor: processors, max_new_tokens: Math.min(200, Math.ceil(24 + seconds * 12)) } as never);
    reply({ id: data.id, transcript: (Array.isArray(result) ? result[0] : result)?.text.trim() ?? "", confidence: certainty.value });
  } catch (error) {
    reply({ id: data.id, error: error instanceof Error ? error.message : String(error) });
  }
};
