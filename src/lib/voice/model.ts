/** The speech model used on this device: Whisper base, English, by OpenAI, in the ONNX form published by its maintainers. */
export const MODEL = {
  id: "onnx-community/whisper-base.en",
  /** Pinned, so that what is downloaded is what was tested. */
  revision: "51eefc0af78b103839eda9e7e4f4186acc6517fe",
  bytes: 79_500_000,
  host: "huggingface.co",
} as const;

/** Whether it is already kept by this browser, and so needs no download. */
export async function isModelStored(): Promise<boolean> {
  if (typeof caches === "undefined") return false;
  try {
    const store = await caches.open("transformers-cache");
    const files = (await store.keys()).map((request) => request.url).filter((url) => url.includes(MODEL.id) && url.includes(MODEL.revision));
    return ["encoder_model_quantized.onnx", "decoder_model_merged_quantized.onnx", "tokenizer.json"].every((name) => files.some((url) => url.endsWith(name)));
  } catch {
    return false;
  }
}

export async function deleteModel(): Promise<void> {
  if (typeof caches !== "undefined") await caches.delete("transformers-cache");
}
