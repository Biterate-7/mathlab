import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommandReply, CommandRequest } from "@/lib/commands/protocol";
import { DEFAULT_MODEL, readConfig, supportsFallback, supportsStrictTools } from "@/server/ai/config";
import { RateLimiter, isSameOrigin, readBody } from "@/server/ai/limits";

interface Seen {
  headers: Record<string, string | string[] | undefined>;
  url: string;
  body: Record<string, unknown> & { messages: { role: string; content: unknown }[] };
}
let server: Server;
let seen: Seen[] = [];
let respond: (seen: Seen) => { status: number; body: unknown } | "hang";

const message = (over: object = {}) => ({
  id: "msg_1", type: "message", role: "assistant", model: DEFAULT_MODEL, stop_reason: "end_turn", stop_sequence: null,
  content: [{ type: "text", text: "Hi" }], usage: { input_tokens: 3, output_tokens: 2, cache_read_input_tokens: 7, cache_creation_input_tokens: null }, ...over,
});
const apiError = (status: number, type: string, text = "secret detail") => ({ status, body: { type: "error", error: { type, message: text } } });

beforeAll(async () => {
  server = createServer((request, response) => {
    let text = "";
    request.on("data", (d) => (text += d));
    request.on("end", () => {
      const item = { headers: request.headers, url: request.url!, body: text ? JSON.parse(text) : {} } as Seen;
      seen.push(item);
      const answer = respond(item);
      if (answer === "hang") return;
      response.writeHead(answer.status, { "content-type": "application/json", "retry-after-ms": "1" }).end(JSON.stringify(answer.body));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  seen = [];
  respond = () => ({ status: 200, body: message() });
  vi.resetModules();
  vi.stubEnv("ANTHROPIC_BASE_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const command: CommandRequest = { instruction: "Differentiate this", context: "Blocks: …", turns: [] };
const post = async (body: unknown, headers: Record<string, string> = {}, signal?: AbortSignal) => {
  const { POST } = await import("@/app/api/command/route");
  const response = await POST(new Request("http://localhost:3210/api/command", {
    method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), signal,
    headers: { "content-type": "application/json", origin: "http://localhost:3210", host: "localhost:3210", ...headers },
  }));
  return { status: response.status, reply: (await response.json()) as CommandReply };
};

describe("the request to Claude", () => {
  it("uses the configured model, strict tools and caching, and nothing the model rejects", async () => {
    const { reply } = await post(command);
    expect(reply).toEqual({
      status: "ok", stop: "end_turn", model: DEFAULT_MODEL, reply: [{ type: "text", text: "Hi" }],
      usage: { input: 3, output: 2, cacheRead: 7, cacheWrite: 0 },
    });
    const { body, headers } = seen[0]!;
    expect(body).toMatchObject({ model: DEFAULT_MODEL, tool_choice: { type: "auto" }, output_config: { effort: "medium" }, fallbacks: "default" });
    for (const key of ["temperature", "top_p", "top_k", "thinking"]) expect(body).not.toHaveProperty(key);
    const held = (body.tools as { name: string; strict?: boolean }[]).filter((t) => t.strict).map((t) => t.name);
    expect(held).toEqual(expect.arrayContaining(["differentiate", "add_equation", "delete_block", "finish"]));
    expect(held.some((name) => name.includes("visualisation") || name.startsWith("create_"))).toBe(false);
    expect(body.system).toMatchObject([{ cache_control: { type: "ephemeral" } }]);
    expect(headers["anthropic-beta"]).toContain("server-side-fallback-2026-07-01");
    expect(JSON.stringify(body.messages)).toContain("Differentiate this");
  });

  it("follows the environment for the model, and sends fallbacks only where they work", async () => {
    vi.stubEnv("MATHLAB_MODEL", "claude-haiku-5-5");
    vi.stubEnv("MATHLAB_EFFORT", "low");
    await post(command);
    expect(seen[0]!.body).toMatchObject({ model: "claude-haiku-5-5", output_config: { effort: "low" } });
    expect(seen[0]!.body).not.toHaveProperty("fallbacks");
    // Earlier models take fewer strict tools than there are here.
    expect((seen[0]!.body.tools as { strict?: boolean }[]).some((t) => t.strict)).toBe(false);
    expect(["claude-opus-5-6", "claude-sonnet-5-6"].every(supportsStrictTools)).toBe(true);
    expect(["claude-haiku-5-5", "claude-opus-5", "claude-fable-5-2", "claude-haiku-4-5-20251001", "claude-opus-4-8"].some(supportsStrictTools)).toBe(false);
    expect(["claude-opus-5-6", "claude-opus-5", "claude-sonnet-5-5", "claude-fable-5-2"].every(supportsFallback)).toBe(true);
    expect(["claude-sonnet-5", "claude-haiku-5-5", "claude-opus-4-8"].some(supportsFallback)).toBe(false);
    expect(readConfig({ MATHLAB_EFFORT: "silly", MATHLAB_MODEL: "" })).toMatchObject({ model: DEFAULT_MODEL, effort: "medium" });
  });

  it("replays earlier exchanges unchanged, with all results in one message", async () => {
    const reply = [{ type: "thinking", thinking: "", signature: "s" }, { type: "tool_use", id: "t1", name: "solve", input: {} }, { type: "tool_use", id: "t2", name: "solve", input: {} }] as CommandRequest["turns"][0]["reply"];
    const results = [{ tool_use_id: "t1", content: "a", is_error: false }, { tool_use_id: "t2", content: "b", is_error: true }];
    await post({ ...command, turns: [{ reply, results }] });
    const { messages } = seen[0]!.body;
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(messages[1]!.content).toEqual(reply);
    expect(messages[2]!.content).toEqual(results.map((r) => ({ type: "tool_result", ...r })));
  });

  it("throws away a reply that broke a schema, and tries once more", async () => {
    respond = () => ({ status: 200, body: message(seen.length === 1 ? { stop_reason: "schema_enforcement_failed" } : {}) });
    expect((await post(command)).reply.status).toBe("ok");
    expect(seen).toHaveLength(2);
    respond = () => ({ status: 200, body: message({ stop_reason: "schema_enforcement_failed" }) });
    expect((await post(command)).reply).toMatchObject({ code: "bad-reply" });
    expect(seen).toHaveLength(4);
  });

  it.each([["refusal", "refused"], ["max_tokens", "cut-off"], ["model_context_window_exceeded", "too-large"], ["pause_turn", "bad-reply"]])("reports a reply that ended with %s", async (stop_reason, code) => {
    respond = () => ({ status: 200, body: message({ stop_reason }) });
    expect((await post(command)).reply).toMatchObject({ status: "error", code });
  });
});

describe("when Claude can't be used", () => {
  it.each([
    [401, "authentication_error", "bad-key"], [403, "permission_error", "bad-key"], [404, "not_found_error", "no-model"],
    [429, "rate_limit_error", "rate-limited"], [529, "overloaded_error", "busy"], [500, "api_error", "busy"], [400, "invalid_request_error", "bad-request"],
  ])("explains a %i", async (status, type, code) => {
    respond = () => apiError(status, type);
    const { reply } = await post(command);
    expect(reply).toMatchObject({ status: "error", code });
    expect(JSON.stringify(reply)).not.toContain("secret detail");
  });

  it("recognises an account without credit", async () => {
    respond = () => apiError(400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API.");
    expect((await post(command)).reply).toMatchObject({ code: "no-credit" });
  });

  it("explains a missing connection", async () => {
    vi.stubEnv("ANTHROPIC_BASE_URL", "http://127.0.0.1:1");
    expect((await post(command)).reply).toMatchObject({ code: "offline" });
  });

  it("stops asking when the person stops the command", async () => {
    respond = () => "hang";
    const abort = new AbortController();
    const running = post(command, {}, abort.signal);
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    abort.abort();
    expect((await running).reply.status).toBe("error");
  });

  it("says when it hasn't been set up, without a request", async () => {
    // Points the SDK away from any sign-in on the computer running the tests.
    vi.stubEnv("ANTHROPIC_API_KEY", undefined);
    vi.stubEnv("ANTHROPIC_AUTH_TOKEN", undefined);
    vi.stubEnv("ANTHROPIC_CONFIG_DIR", "/nonexistent");
    expect((await post(command)).reply).toMatchObject({ code: "not-configured" });
    expect(seen).toHaveLength(0);
  });
});

describe("the route", () => {
  it("accepts only well-formed commands", async () => {
    expect((await post("{")).status).toBe(400);
    expect((await post({ ...command, instruction: "  " })).status).toBe(400);
    expect((await post({ ...command, instruction: "x".repeat(2001) })).status).toBe(400);
    expect((await post({ ...command, turns: [{ reply: [{ type: "image" }], results: [] }] })).status).toBe(400);
    expect((await post("x".repeat(600_001))).status).toBe(413);
    expect((await post(command, { "content-type": "text/plain" })).status).toBe(415);
    expect(seen).toHaveLength(0);
  });

  it("refuses other sites", async () => {
    expect((await post(command, { origin: "https://elsewhere.example" })).status).toBe(403);
    const from = (headers: Record<string, string>) => isSameOrigin(new Request("http://localhost/", { headers }));
    expect(from({ "sec-fetch-site": "cross-site", origin: "http://localhost", host: "localhost" })).toBe(false);
    expect(from({})).toBe(false);
    expect(from({ origin: "null", host: "localhost" })).toBe(false);
    expect(from({ "sec-fetch-site": "same-origin", host: "localhost" })).toBe(true);
    expect(from({ "sec-fetch-site": "same-origin" })).toBe(false);
    expect(from({ origin: "http://[::1]:3210", host: "[::1]:3210" })).toBe(true);
  });

  it("answers only to names it knows, and doesn’t believe forwarding headers", async () => {
    // Another site's name pointed at this computer: origin and host agree.
    const rebound = { origin: "http://evil.example:3210", host: "evil.example:3210", "sec-fetch-site": "same-origin" };
    expect((await post(command, rebound)).status).toBe(403);
    expect((await post(command, { origin: "http://evil.example", "x-forwarded-host": "evil.example" })).status).toBe(403);
    expect(seen).toHaveLength(0);
    vi.stubEnv("MATHLAB_ALLOWED_HOSTS", "maths.example, Notes.example");
    expect((await post(command, { origin: "https://notes.example", host: "notes.example" })).status).toBe(200);
    expect((await post(command, rebound)).status).toBe(403);
  });

  it("stops reading a body once it is too big or too slow", async () => {
    const streamed = (pull: (c: ReadableStreamDefaultController<Uint8Array>) => void, cancel = () => {}) =>
      new Request("http://localhost/", { method: "POST", body: new ReadableStream<Uint8Array>({ pull, cancel }), duplex: "half" } as RequestInit);
    let sent = 0;
    const cancelled = vi.fn();
    const endless = streamed((c) => { sent += 1000; c.enqueue(new Uint8Array(1000).fill(97)); }, cancelled);
    expect(await readBody(endless, { bytes: 5000, ms: 5000 })).toEqual({ refused: "too-large" });
    expect(sent).toBeLessThan(10_000);
    expect(cancelled).toHaveBeenCalled();
    expect(await readBody(streamed(() => {}), { bytes: 5000, ms: 30 })).toEqual({ refused: "too-slow" });
    // A letter split between two pieces is put back together.
    const pieces = [new Uint8Array([0xcf]), new Uint8Array([0x80])];
    expect(await readBody(streamed((c) => { const next = pieces.shift(); if (next) c.enqueue(next); else c.close(); }), { bytes: 10, ms: 5000 })).toEqual({ text: "π" });
  });

  it("limits how many commands run in a minute", async () => {
    vi.stubEnv("MATHLAB_REQUESTS_PER_MINUTE", "2");
    expect((await post(command)).status).toBe(200);
    expect((await post(command)).status).toBe(200);
    expect(await post(command)).toMatchObject({ status: 429, reply: { code: "rate-limited" } });
    expect(seen).toHaveLength(2);
  });

  it("frees a place when work ends or a minute passes", () => {
    let now = 0;
    const limiter = new RateLimiter(() => 3, 1, () => now);
    const leave = limiter.enter()!;
    expect(limiter.enter()).toBeNull();
    leave();
    leave();
    limiter.enter()!();
    limiter.enter()!();
    expect(limiter.enter()).toBeNull();
    now = 60_000;
    expect(limiter.enter()).not.toBeNull();
  });
});

describe("the status check", () => {
  const status = async () => {
    const { GET } = await import("@/app/api/command/status/route");
    return (await GET(new Request("http://localhost/api/command/status", { headers: { "sec-fetch-site": "same-origin", host: "localhost" } }))).json();
  };
  it("confirms the model once, then remembers", async () => {
    respond = () => ({ status: 200, body: { id: DEFAULT_MODEL, type: "model", display_name: "Opus", created_at: "2026-01-01T00:00:00Z" } });
    expect(await status()).toEqual({ status: "ready", model: DEFAULT_MODEL, message: null });
    await status();
    expect(seen.map((s) => s.url)).toEqual([expect.stringContaining(`/v1/models/${DEFAULT_MODEL}`)]);
  });
  it("reports a rejected key without revealing it", async () => {
    respond = () => apiError(401, "authentication_error");
    const reply = await status();
    expect(reply.status).toBe("error");
    expect(JSON.stringify(reply)).not.toContain("test-key");
  });
});
