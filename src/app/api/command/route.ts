import { LIMITS, commandRequestSchema, type CommandErrorCode, type CommandReply } from "@/lib/commands/protocol";
import { askClaude } from "@/server/ai/claude";
import { readConfig } from "@/server/ai/config";
import { RateLimiter, isSameOrigin, readBody } from "@/server/ai/limits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OVERALL_TIMEOUT_MS = 150_000;
const BODY_TIMEOUT_MS = 10_000;
/** In UTF-8, for each unit of a string's length. */
const MOST_BYTES_A_CHARACTER = 3;
const limiter = new RateLimiter(() => readConfig().perMinute);

const refuse = (status: number, code: CommandErrorCode, message: string) =>
  Response.json({ status: "error", code, message } satisfies CommandReply, { status });

/** Passes one exchange of a command to Claude. Tools are described here but run in the browser. */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return refuse(403, "bad-request", "Commands can only be sent from MathLab itself.");
  if (!request.headers.get("content-type")?.startsWith("application/json")) return refuse(415, "bad-request", "Commands are sent as JSON.");

  // Counted before anything is read, so that a flood of large bodies is turned away too.
  const leave = limiter.enter();
  if (!leave) return refuse(429, "rate-limited", "Too many commands at once. Wait a minute and try again.");
  try {
    const body = await readBody(request, { bytes: LIMITS.body * MOST_BYTES_A_CHARACTER, ms: BODY_TIMEOUT_MS });
    if ("refused" in body && body.refused === "too-slow") return refuse(408, "bad-request", "The command took too long to arrive.");
    if ("refused" in body || body.text.length > LIMITS.body) return refuse(413, "too-large", "There is too much here for one command.");
    let json: unknown;
    try {
      json = JSON.parse(body.text);
    } catch {
      return refuse(400, "bad-request", "The command wasn’t valid JSON.");
    }
    const parsed = commandRequestSchema.safeParse(json);
    if (!parsed.success) return refuse(400, "bad-request", "The command wasn’t in the expected form.");

    // Stops the request to Claude too when the person stops the command.
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(OVERALL_TIMEOUT_MS)]);
    return Response.json(await askClaude(parsed.data, signal), { headers: { "cache-control": "no-store" } });
  } finally {
    leave();
  }
}
