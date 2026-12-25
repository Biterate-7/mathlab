"use client";

import { useStore } from "zustand";
import { createId } from "@/lib/id";
import { mathClient } from "@/lib/math/client";
import { createWorkspaceApi } from "@/lib/notebook/workspace-api";
import { workspace } from "@/lib/store";
import { useUi } from "@/lib/store/ui";
import { pauseFigure, playFigure } from "@/lib/visualisation/play";
import type { Transport } from "./agent";
import { CommandCenter, type CommandState } from "./center";
import { commandReplySchema, statusSchema, type CommandReply, type ServiceStatus } from "./protocol";

const failure = (code: Extract<CommandReply, { status: "error" }>["code"], message: string): CommandReply => ({ status: "error", code, message });

/** Reaches Claude through MathLab's own server, which holds the credentials. */
const transport: Transport = async (request, signal) => {
  let text: string;
  try {
    const response = await fetch("/api/command", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request), signal,
    });
    text = await response.text();
  } catch (error) {
    if (signal.aborted) throw error;
    return failure("offline", "MathLab couldn’t reach its server. Check the connection and try again.");
  }
  const reply = commandReplySchema.safeParse(parseJson(text));
  return reply.success ? reply.data : failure("bad-reply", "The server’s reply couldn’t be read. Try again.");
};

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export const commands = new CommandCenter({
  api: createWorkspaceApi(workspace),
  // Each request has its own owner, since a newer request replaces an owner's older one.
  math: (operation, input) => mathClient.request(createId("job"), operation, input),
  transport,
  player: { play: playFigure, pause: pauseFigure },
  // The next command is more likely about what this one made.
  onSelectionUsed: (blockId) => {
    if (useUi.getState().activeBlockId === blockId) useUi.setState({ activeBlockId: null });
  },
});

export function useCommands<T>(selector: (state: CommandState) => T): T {
  return useStore(commands.store, selector);
}

export async function fetchServiceStatus(): Promise<ServiceStatus | null> {
  try {
    const parsed = statusSchema.safeParse(await (await fetch("/api/command/status")).json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
