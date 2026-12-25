import { LIMITS, commandRequestSchema, type CommandErrorCode, type CommandReply } from "@/lib/commands/protocol";
import { askClaude } from "@/server/ai/claude";
import { readConfig } from "@/server/ai/config";
import { RateLimiter, isSameOrigin } from "@/server/ai/limits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OVERALL_TIMEOUT_MS = 150_000;
const limiter = new RateLimiter(() => readConfig().perMinute);

const refuse = (status: number, code: CommandErrorCode, message: string) =>
  Response.json({ status: "error", code, message } satisfies CommandReply, { status });

/** Passes one exchange of a command to Claude. Tools are described here but run in the browser. */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return refuse(403, "bad-request", "Commands can only be sent from MathLab itself.");
  if (!request.headers.get("content-type")?.startsWith("application/json")) return refuse(415, "bad-request", "Commands are sent as JSON.");

  const text = await request.text();
  if (text.length > LIMITS.body) return refuse(413, "too-large", "There is too much here for one command.");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return refuse(400, "bad-request", "The command wasn’t valid JSON.");
  }
  const parsed = commandRequestSchema.safeParse(body);
  if (!parsed.success) return refuse(400, "bad-request", "The command wasn’t in the expected form.");

  const leave = limiter.enter();
  if (!leave) return refuse(429, "rate-limited", "Too many commands at once. Wait a minute and try again.");
  try {
    // Stops the request to Claude too when the person stops the command.
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(OVERALL_TIMEOUT_MS)]);
    return Response.json(await askClaude(parsed.data, signal), { headers: { "cache-control": "no-store" } });
  } finally {
    leave();
  }
}
