import Anthropic from "@anthropic-ai/sdk";
import type { BetaContentBlockParam, BetaMessage, BetaMessageParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { CommandErrorCode, CommandReply, CommandRequest, ReplyBlock, ServiceStatus } from "@/lib/commands/protocol";
import { toolSpecs } from "@/lib/commands/tools";
import { readConfig, supportsFallback, supportsStrictTools } from "./config";
import { SYSTEM_PROMPT } from "./prompt";

/** The only code that talks to Claude. */
const MAX_TOKENS = 16_000;
const REQUEST_TIMEOUT_MS = 90_000;
const TOOLS = { strict: toolSpecs(), plain: toolSpecs(false) };

let client: Anthropic | null = null;
/** Finds credentials in the environment, or in the profile left by `ant auth login`. */
const getClient = (): Anthropic => (client ??= new Anthropic({ timeout: REQUEST_TIMEOUT_MS, maxRetries: 2 }));

const issue = (code: CommandErrorCode, message: string): CommandReply => ({ status: "error", code, message });

const NOT_CONFIGURED = "Commands need access to Claude, and this copy of MathLab hasn’t been given any. See “Commands” in the README.";

/**
 * One exchange. The first message is built from the request alone, so it is the
 * same each time and Claude's earlier replies stay valid and cached.
 */
export async function askClaude(request: CommandRequest, signal: AbortSignal): Promise<CommandReply> {
  const { model, effort } = readConfig();
  const messages: BetaMessageParam[] = [
    { role: "user", content: `<notebook>\n${request.context}\n</notebook>\n\n<instruction>\n${request.instruction}\n</instruction>` },
    ...request.turns.flatMap(({ reply, results }): BetaMessageParam[] => [
      { role: "assistant", content: reply as unknown as BetaContentBlockParam[] },
      { role: "user", content: results.map((r) => ({ type: "tool_result" as const, ...r })) },
    ]),
  ];
  const send = () =>
    getClient().beta.messages.create(
      {
        model,
        max_tokens: MAX_TOKENS,
        output_config: { effort },
        system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
        tools: supportsStrictTools(model) ? TOOLS.strict : TOOLS.plain,
        tool_choice: { type: "auto" },
        cache_control: { type: "ephemeral" },
        messages,
        // A declined request is passed to another Claude model before giving up.
        ...(supportsFallback(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      },
      { signal },
    );
  try {
    let message = await send();
    // The reply broke a tool's schema and must not be used. A second try usually works.
    if (message.stop_reason === "schema_enforcement_failed") message = await send();
    logUsage(message);
    return read(message);
  } catch (error) {
    return describe(error, signal);
  }
}

function read(message: BetaMessage): CommandReply {
  const { stop_reason: stop, usage } = message;
  switch (stop) {
    case "tool_use":
    case "end_turn":
      return {
        status: "ok",
        reply: message.content as unknown as ReplyBlock[],
        stop,
        model: message.model,
        usage: {
          input: usage.input_tokens,
          output: usage.output_tokens,
          cacheRead: usage.cache_read_input_tokens ?? 0,
          cacheWrite: usage.cache_creation_input_tokens ?? 0,
        },
      };
    case "refusal":
      return issue("refused", "Claude declined this request. Try putting it another way.");
    case "max_tokens":
      return issue("cut-off", "Claude’s reply was cut off because it was too long. Try asking for less at once.");
    case "model_context_window_exceeded":
      return issue("too-large", "There is too much here for one command. Try asking for less at once.");
    default:
      return issue("bad-reply", "Claude’s reply couldn’t be used. Try again.");
  }
}

function describe(error: unknown, signal: AbortSignal): CommandReply {
  if (signal.aborted) return issue("timeout", "Claude took too long to answer. Try again.");
  if (error instanceof Anthropic.APIConnectionTimeoutError) return issue("timeout", "Claude took too long to answer. Try again.");
  if (error instanceof Anthropic.APIConnectionError) return issue("offline", "MathLab couldn’t reach Claude. Check the internet connection and try again.");
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return issue("bad-key", "Claude didn’t accept this copy of MathLab’s credentials. Check them on the server.");
  }
  if (error instanceof Anthropic.NotFoundError) return issue("no-model", `The model “${readConfig().model}” isn’t available to this account. Check MATHLAB_MODEL.`);
  if (error instanceof Anthropic.RateLimitError) return issue("rate-limited", "Claude’s limit for this account has been reached. Wait a minute and try again.");
  if (error instanceof Anthropic.ContentTooLargeError) return issue("too-large", "There is too much here for one command.");
  if (error instanceof Anthropic.APIError) {
    // The wording of a request error can quote the request, so it goes to the log and not to the page.
    console.error(`Claude request failed: ${error.status ?? "no status"} ${error.name} ${error.requestID ?? ""}`.trim(), error.message.slice(0, 500));
    if (error.status === 402 || /credit balance/i.test(error.message)) return issue("no-credit", "The Claude account has no credit left. Add some in the Claude Console.");
    if (error.status !== undefined && error.status >= 500) return issue("busy", "Claude is overloaded or unavailable at the moment. Try again shortly.");
    return issue("bad-request", "Claude couldn’t accept this request. The server log has the details.");
  }
  if (isMissingCredentials(error)) return issue("not-configured", NOT_CONFIGURED);
  console.error("Command failed", error instanceof Error ? `${error.name}: ${error.message}` : error);
  return issue("failed", "Something went wrong on the server. Its log has the details.");
}

const isMissingCredentials = (error: unknown): boolean =>
  error instanceof Anthropic.AnthropicError && /credential|authentication method|api.?key/i.test(error.message);

/** Counts only. What people write is never logged. */
function logUsage({ model, usage, stop_reason, id }: BetaMessage): void {
  console.info(
    `[command] ${id} ${model} ${stop_reason} in=${usage.input_tokens} cached=${usage.cache_read_input_tokens ?? 0} written=${usage.cache_creation_input_tokens ?? 0} out=${usage.output_tokens}`,
  );
}

let known: { status: ServiceStatus; at: number } | null = null;
const KNOWN_FOR_MS = { ready: 10 * 60_000, other: 15_000 };

/** Whether commands can work, found by looking the model up. This uses no tokens. */
export async function checkService(): Promise<ServiceStatus> {
  if (known && Date.now() - known.at < (known.status.status === "ready" ? KNOWN_FOR_MS.ready : KNOWN_FOR_MS.other)) return known.status;
  const { model } = readConfig();
  let status: ServiceStatus;
  try {
    await getClient().models.retrieve(model, undefined, { timeout: 10_000, maxRetries: 0 });
    status = { status: "ready", model, message: null };
  } catch (error) {
    const problem = describe(error, new AbortController().signal);
    const { code, message } = problem.status === "error" ? problem : { code: "failed", message: "" };
    status = { status: code === "not-configured" ? "not-configured" : "error", model, message };
  }
  known = { status, at: Date.now() };
  return status;
}
