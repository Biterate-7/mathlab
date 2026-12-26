import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * The engine that runs the speech model, served by MathLab itself. Left alone,
 * the library would fetch it from a public CDN each time.
 */
const FILES: Record<string, string> = {
  "ort-wasm-simd-threaded.asyncify.mjs": "text/javascript",
  "ort-wasm-simd-threaded.asyncify.wasm": "application/wasm",
};

export const dynamic = "force-static";
export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(FILES).map((file) => ({ file }));

export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }): Promise<Response> {
  const { file } = await params;
  const type = Object.hasOwn(FILES, file) ? FILES[file] : undefined;
  if (!type) return new Response(null, { status: 404 });
  const body = await readFile(path.join(process.cwd(), "node_modules", "onnxruntime-web", "dist", file));
  return new Response(new Uint8Array(body), { headers: { "content-type": type } });
}
