import { z } from "zod";

/**
 * What passes between the browser and the server while a command runs. The
 * server handles one exchange with Claude at a time and remembers nothing: the
 * browser carries the exchanges so far, because it is where tools run.
 */
export const LIMITS = {
  instruction: 2000,
  context: 40_000,
  turns: 14,
  resultsPerTurn: 24,
  result: 16_000,
  body: 600_000,
} as const;

/** Blocks of Claude's own reply, handed back unchanged. */
const replyBlockSchema = z.looseObject({
  type: z.enum(["text", "thinking", "redacted_thinking", "tool_use", "fallback"]),
});
export type ReplyBlock = z.infer<typeof replyBlockSchema>;

export const toolResultSchema = z.object({
  tool_use_id: z.string().min(1).max(200),
  content: z.string().max(LIMITS.result),
  is_error: z.boolean(),
});
export type ToolResult = z.infer<typeof toolResultSchema>;

export const commandRequestSchema = z.object({
  instruction: z.string().trim().min(1).max(LIMITS.instruction),
  context: z.string().max(LIMITS.context),
  turns: z
    .array(z.object({ reply: z.array(replyBlockSchema).min(1).max(60), results: z.array(toolResultSchema).min(1).max(LIMITS.resultsPerTurn) }))
    .max(LIMITS.turns),
});
export type CommandRequest = z.infer<typeof commandRequestSchema>;

export const usageSchema = z.object({ input: z.number(), output: z.number(), cacheRead: z.number(), cacheWrite: z.number() });
export type Usage = z.infer<typeof usageSchema>;

export const COMMAND_ERRORS = [
  "not-configured", "bad-key", "no-model", "no-credit", "rate-limited", "busy", "timeout", "offline", "refused", "too-large", "cut-off", "bad-request", "bad-reply", "failed",
] as const;
export type CommandErrorCode = (typeof COMMAND_ERRORS)[number];

export const commandReplySchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    reply: z.array(replyBlockSchema),
    stop: z.enum(["tool_use", "end_turn"]),
    model: z.string(),
    usage: usageSchema,
  }),
  z.object({ status: z.literal("error"), code: z.enum(COMMAND_ERRORS), message: z.string() }),
]);
export type CommandReply = z.infer<typeof commandReplySchema>;

export const statusSchema = z.object({
  /** "ready" once the service has confirmed the credentials and the model. */
  status: z.enum(["ready", "not-configured", "error"]),
  model: z.string(),
  message: z.string().nullable(),
});
export type ServiceStatus = z.infer<typeof statusSchema>;
