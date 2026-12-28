"use client";

import { ChevronDown, ChevronRight, Hand, Pause, Play, Power } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { fillWindow, leaveWindow } from "@/lib/graph/stage";
import { hands, targets, useActiveTarget, useActivity, useHands } from "@/lib/hands";
import { cameraPermission, type Permission } from "@/lib/hands/camera";
import type { HandsState, Status } from "@/lib/hands/session";
import { Button } from "@/components/ui/button";
import { closeHands } from "./hand-button";
import { GestureList } from "./gesture-list";
import { CameraPromise, HandIntroduction } from "./hand-introduction";
import { ModeBar } from "./mode-bar";
import { HandPreview } from "./hand-preview";
import { HandSettingsList } from "./hand-settings";
import { MODE_NAMES, POSE_NAMES, gesturesFor } from "./words";

/** Hand Tracking's small display, over whatever is on screen. The camera can be on only while this is shown. */
export function HandTracking() {
  const isOpen = useHands((s) => s.isOpen);
  const activeId = useActiveTarget();
  useEffect(() => {
    const onVisibility = () => hands.setHidden(document.visibilityState === "hidden");
    const onLeave = () => hands.stop();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onLeave);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onLeave);
      hands.stop();
    };
  }, []);
  // The graph in hand gets the whole window, for as long as hands are on it. The full screen is left for the person to ask for.
  useLayoutEffect(() => {
    if (isOpen && activeId !== null) fillWindow(activeId);
    else leaveWindow();
  }, [isOpen, activeId]);
  return isOpen ? (
    <div className="flex flex-wrap items-start justify-end gap-2">
      <ModeBar />
      <Hud />
    </div>
  ) : null;
}

const STATUS: Record<Status, { label: string; light: string }> = {
  off: { label: "Tracking Off", light: "bg-white/35" },
  asking: { label: "Waiting for Camera", light: "bg-amber-300" },
  loading: { label: "Starting Tracking", light: "bg-amber-300" },
  on: { label: "Tracking Active", light: "bg-green-400" },
  paused: { label: "Tracking Paused", light: "bg-amber-300" },
  failed: { label: "Tracking Stopped", light: "bg-red-400" },
};

function Hud() {
  const status = useHands((s) => s.status);
  const hud = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const { isExpanded, setExpanded } = useExpansion(hud);
  const { label, light } = STATUS[status];

  useEffect(() => {
    hud.current?.focus({ preventScroll: true });
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !isExpanded || event.defaultPrevented) return;
    setExpanded(false);
    toggle.current?.focus();
  };
  return (
    <aside ref={hud} tabIndex={-1} aria-label="Hand Tracking" data-status={status} className="relative outline-none" onKeyDown={onKeyDown}>
      <p role="status" className="sr-only">
        {label}
      </p>
      <button
        ref={toggle}
        type="button"
        aria-expanded={isExpanded}
        aria-controls="hand-details"
        title={isExpanded ? "Hide details" : "Show details"}
        className="hud flex h-8 items-center gap-2 rounded-full pr-2 pl-2.5 whitespace-nowrap shadow-pop transition-colors duration-200 hover:bg-[rgb(18_21_25/0.94)]"
        onClick={() => setExpanded(!isExpanded)}
      >
        <Hand size={14} aria-hidden className="text-muted" />
        {label}
        <span aria-hidden data-testid="tracking-light" className={`size-2 rounded-full transition-colors duration-200 ${light}`} />
        <ChevronDown size={14} aria-hidden className={`text-muted transition-transform duration-200 ${isExpanded ? "rotate-180" : ""}`} />
      </button>
      <Details isShown={isExpanded} />
    </aside>
  );
}

/**
 * Whether the details are shown. They show themselves when there is something
 * to answer or to read, and put themselves away once tracking is going, unless
 * the person has opened or closed them.
 */
function useExpansion(hud: { current: HTMLElement | null }) {
  const [isExpanded, setIsExpanded] = useState(() => hands.state.status !== "on");
  const isOwnDoing = useRef(isExpanded);
  useEffect(
    () =>
      hands.store.subscribe((now, before) => {
        const isGoing = (s: HandsState) => s.status === "on" && s.introduction === null;
        const needsReading = (s: HandsState) => s.status === "failed" || s.introduction !== null;
        // Something else is being done now, and with the mouse if the camera is off.
        if (now.activity !== before.activity && now.activity !== "navigate" && !needsReading(now)) return setIsExpanded(false);
        if (needsReading(now) && !needsReading(before)) {
          isOwnDoing.current = true;
          setIsExpanded(true);
        } else if (isGoing(now) && !isGoing(before) && isOwnDoing.current) {
          isOwnDoing.current = false;
          // Focus would be lost along with the button that was pressed.
          if (hud.current?.contains(document.activeElement)) targets.active?.element.focus({ preventScroll: true });
          setIsExpanded(false);
        }
      }),
    [hud],
  );
  return {
    isExpanded,
    setExpanded(next: boolean) {
      isOwnDoing.current = false;
      setIsExpanded(next);
    },
  };
}

function Details({ isShown }: { isShown: boolean }) {
  const { status, stream, introduction, preview, verdict } = useHands(
    useShallow((s) => ({ status: s.status, stream: s.stream, introduction: s.introduction, preview: s.settings.preview, verdict: s.verdict })),
  );
  const activity = useActivity(useActiveTarget());
  const kind = targets.active?.kind ?? "plane";
  const start = () => void hands.start();

  const isOn = status === "on";
  const isLarge = preview === "large";
  const introduces = introduction && (introduction.step === "welcome" ? status === "off" : isOn);
  return (
    <div
      id="hand-details"
      hidden={!isShown}
      className={`hud absolute top-full right-0 mt-1.5 max-h-[calc(100dvh-7rem)] max-w-[calc(100vw-1.5rem)] origin-top-right space-y-3 overflow-y-auto overscroll-contain rounded-lg p-3 shadow-pop transition-[opacity,scale,display] transition-discrete duration-150 [&[hidden]]:scale-95 [&[hidden]]:opacity-0 starting:scale-95 starting:opacity-0 ${
        isLarge && stream ? "w-88" : "w-76"
      }`}
    >
      <Group name="Camera">
        <div className={isLarge ? "space-y-2" : "flex items-center gap-3"}>
          {stream && preview !== "hidden" && (
            <div className={isLarge ? "" : "w-28 shrink-0"}>
              <HandPreview stream={stream} />
            </div>
          )}
          <dl className="min-w-0 flex-1 space-y-1">
            <Reading name="Camera">
              <span data-testid="camera-light">{stream ? "On" : "Off"}</span>
            </Reading>
            <PermissionReading status={status} />
          </dl>
        </div>
        {!introduces && <StatusLine onStart={start} />}
        {(isOn || status === "paused" || status === "loading" || status === "asking") && (
          <div className="flex gap-2">
            {isOn && (
              <Button className="h-7! flex-1 px-2" onClick={() => hands.pause()}>
                <Pause size={13} aria-hidden /> Pause
              </Button>
            )}
            {status === "paused" && (
              <Button variant="primary" className="h-7! flex-1 px-2" onClick={start}>
                <Play size={13} aria-hidden /> Resume
              </Button>
            )}
            <Button className="h-7! flex-1 px-2 whitespace-nowrap" onClick={closeHands}>
              <Power size={13} aria-hidden /> Turn off tracking
            </Button>
          </div>
        )}
      </Group>
      {introduces && <HandIntroduction introduction={introduction} kind={kind} onStart={start} />}
      {isOn && !introduces && (
        <Group name="Tracking">
          <Readings />
          {verdict === "late" && <p className="text-muted">Hands are being read slowly on this computer, so movement may lag.</p>}
        </Group>
      )}
      {!introduces && (
        <div>
          <Section title="Gesture help">
            <GestureList gestures={gesturesFor(kind, activity)} />
          </Section>
          <Section title="Settings">
            <HandSettingsList kind={kind} />
          </Section>
        </div>
      )}
    </div>
  );
}

function StatusLine({ onStart }: { onStart(): void }) {
  const { status, problem, pausedBy } = useHands(useShallow((s) => ({ status: s.status, problem: s.problem, pausedBy: s.pausedBy })));
  const dismiss = (
    <Button className="h-7! px-2.5" onClick={closeHands}>
      Close
    </Button>
  );
  switch (status) {
    case "off":
      return (
        <>
          <CameraPromise />
          <div className="flex gap-2">
            <Button variant="primary" className="h-7! px-2.5" onClick={onStart}>
              Turn on camera
            </Button>
            {dismiss}
          </div>
        </>
      );
    case "asking":
      return <p>Waiting for you to allow the camera in your browser.</p>;
    case "loading":
      return <p>Getting ready to read hands…</p>;
    case "paused":
      return <p>{pausedBy === "hidden" ? "Paused, and the camera turned off, because this page went out of sight." : "Paused. The camera is off."}</p>;
    case "failed":
      return (
        <div role="alert" className="space-y-2">
          <p className="text-danger">{problem?.message}</p>
          <p className="text-muted">You can go on using the mouse and keyboard.</p>
          <div className="flex gap-2">
            {problem?.retry && (
              <Button variant="primary" className="h-7! px-2.5" onClick={onStart}>
                Try again
              </Button>
            )}
            {dismiss}
          </div>
        </div>
      );
    case "on":
      return null;
  }
}

/** While the camera is on it has been allowed, whatever the browser says about next time. */
const ALLOWED: Record<Permission, string> = { granted: "Allowed", denied: "Blocked", prompt: "Allowed once", unknown: "Allowed" };
const NOT_ON: Record<Permission, string> = { granted: "Allowed", denied: "Blocked", prompt: "Will be asked for", unknown: "Not known" };

function PermissionReading({ status }: { status: Status }) {
  const [permission, setPermission] = useState<Permission>("unknown");
  useEffect(() => {
    let isCurrent = true;
    void cameraPermission().then((answer) => isCurrent && setPermission(answer));
    return () => {
      isCurrent = false;
    };
  }, [status]);
  return <Reading name="Permission">{(status === "on" ? ALLOWED : NOT_ON)[permission]}</Reading>;
}

/** What tracking sees now. */
function Readings() {
  const { seen, mode, held } = useHands(useShallow((s: HandsState) => ({ seen: s.hands, mode: s.mode, held: s.held })));
  const sides = seen.map((h) => (h.side === "left" ? "Left" : "Right"));
  const confidence = seen.length > 0 ? Math.min(...seen.map((h) => h.confidence)) : null;
  return (
    <dl className="space-y-1" data-testid="hand-readings">
      <Reading name="Hands">{sides.length === 0 ? "None in view" : sides.length === 2 && sides[0] !== sides[1] ? "Both" : sides.join(", ")}</Reading>
      <Reading name="Gesture">{seen.length === 0 ? POSE_NAMES.none : [...new Set(seen.map((h) => POSE_NAMES[h.pose]))].join(", ")}</Reading>
      <Reading name="Confidence">{confidence === null ? "–" : `${confidence}%`}</Reading>
      <Reading name="Doing">{held ? "Waiting for a clear view" : MODE_NAMES[mode]}</Reading>
    </dl>
  );
}

function Reading({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted">{name}</dt>
      <dd className="truncate text-right tabular-nums">{children}</dd>
    </div>
  );
}

function Group({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section aria-label={name} className="space-y-2 not-first:border-t not-first:border-line not-first:pt-3">
      {children}
    </section>
  );
}

/** Closed until asked for. Opening one closes the other, so the details stay small. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details name="hand-details" className="group/section border-t border-line">
      <summary className="flex h-8 cursor-pointer list-none items-center gap-1 rounded text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
        <ChevronRight size={13} aria-hidden className="transition-transform duration-200 group-open/section:rotate-90" />
        {title}
      </summary>
      <div className="pt-1 pb-2">{children}</div>
    </details>
  );
}
