import { z } from "zod";

/** Settings for the service that interprets commands. Read on the server only. */
export const DEFAULT_MODEL = "claude-opus-5-6";

const schema = z.object({
  /** Any Claude model that can use tools. */
  MATHLAB_MODEL: z.string().trim().regex(/^[\w.:@/-]{3,120}$/).catch(DEFAULT_MODEL),
  MATHLAB_EFFORT: z.enum(["low", "medium", "high", "xhigh", "max"]).catch("medium"),
  /** Names this server answers to besides this computer's own, separated by commas. */
  MATHLAB_ALLOWED_HOSTS: z.string().catch(""),
  /** Requests to Claude allowed each minute, across everyone using this server. */
  MATHLAB_REQUESTS_PER_MINUTE: z.coerce.number().int().min(1).max(1000).catch(40),
});

export function readConfig(env: Record<string, string | undefined> = process.env) {
  const { MATHLAB_MODEL: model, MATHLAB_EFFORT: effort, MATHLAB_REQUESTS_PER_MINUTE: perMinute, MATHLAB_ALLOWED_HOSTS: names } = schema.parse(env);
  const hosts = names.split(",").map((name) => name.trim().toLowerCase()).filter(Boolean);
  return { model, effort, perMinute, hosts };
}

/**
 * Claude 5.5 and earlier take at most 20 strict tools, fewer than there are
 * here. They are given the same tools without the promise, and the browser
 * checks every request in any case.
 */
export const supportsStrictTools = (model: string): boolean =>
  !/(-preview|-4(-\d{1,2})?|-5(-[0-5])?)(-\d{8})?$/.test(model);

/** Models that can hand a declined request to another model within the same call. */
export const supportsFallback = (model: string): boolean =>
  /^claude-(fable-5|mythos-5|opus-5|sonnet-5-[56])(-|$)/.test(model);
