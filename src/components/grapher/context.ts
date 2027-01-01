"use client";

import { createContext, use, useSyncExternalStore } from "react";
import { useStore } from "zustand";
import type { Statement } from "@/lib/grapher/engine/engine";
import type { Theme } from "@/lib/grapher/project/colors";
import type { GraphState } from "@/lib/grapher/project/store";
import type { Session } from "@/lib/grapher/runtime/session";
import { FocusRegistry } from "@/lib/store/ui";

export const SessionContext = createContext<Session | null>(null);

/** The block of the page that holds the graph. */
export const BlockContext = createContext<string>("");
export const useBlockId = (): string => use(BlockContext);

export function useSession(): Session {
  const session = use(SessionContext);
  if (!session) throw new Error("There is no graph open here.");
  return session;
}
/** Part of the document. */
export function useGraph<T>(selector: (state: GraphState) => T): T {
  return useStore(useSession().store.api, selector);
}
/** Something the session works out, which has to be the same object while nothing about it changes. */
export function useLive<T>(read: (session: Session) => T): T {
  const session = useSession();
  return useSyncExternalStore(session.subscribe, () => read(session), () => read(session));
}
export const useStatement = (id: string): Statement | null => useLive((session) => session.statement(id));
/** The colours it has now, whether they are its own or the app's. */
export const useGraphTheme = (): Theme => useLive((session) => session.theme);
/** Renders again after anything at all has changed, for lists of findings and the like. */
export const useSessionVersion = (): number => useLive((session) => session.getVersion());
export function useClock(id: string): boolean {
  const { clock } = useSession();
  return useSyncExternalStore(clock.subscribe, () => clock.isRunning(id), () => false);
}

/** Moves the caret between lines, including to ones that aren't on screen yet. */
export const lineFocus = new FocusRegistry();
