"use client";

import { ChevronRight, Maximize2, Minimize2, Pause, Play, Power, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { hands, targets, useActiveTarget, useHands } from "@/lib/hands";
import { cameraPermission, type Permission } from "@/lib/hands/camera";
import type { HandsState } from "@/lib/hands/session";
import { Button, IconButton } from "@/components/ui/button";
import { closeHands } from "./hand-button";
import { CameraPromise, HandIntroduction } from "./hand-introduction";
import { HandPreview } from "./hand-preview";
import { HandSettingsList } from "./hand-settings";
import { GestureList } from "./gesture-list";
import { GESTURES, MODE_NAMES, POSE_NAMES } from "./words";

/** The Hand Tracking panel. The camera can be on only while this is open. */
export function HandTracking() {
  const isOpen = useHands((s) => s.isOpen);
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
  return isOpen ? <Panel /> : null;
}

function Panel() {
  const { status, stream, introduction, preview, verdict } = useHands(
    useShallow((s) => ({ status: s.status, stream: s.stream, introduction: s.introduction, preview: s.settings.preview, verdict: s.verdict })),
  );
  const activeId = useActiveTarget();
  const kind = targets.active?.kind ?? "plane";
  const panel = useRef<HTMLElement>(null);
  const start = () => void hands.start();

  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    // Opening the panel moves the page about, and on a small screen it covers the lower part.
    const isBeside = window.matchMedia("(min-width: 64rem)").matches;
    targets.active?.element.scrollIntoView({ block: isBeside ? "nearest" : "start" });
  }, [activeId]);

  const isOn = status === "on";
  const isLarge = preview === "large";
  const introduces = introduction && (introduction.step === "welcome" ? status === "off" : isOn);
  return (
    <aside
      ref={panel}
      tabIndex={-1}
      aria-label="Hand Tracking"
      data-status={status}
      className={`z-30 flex shrink-0 flex-col bg-canvas text-[13px] outline-none max-lg:fixed max-lg:inset-x-2 max-lg:bottom-2 max-lg:max-h-[55dvh] max-lg:rounded-md max-lg:border max-lg:border-line-strong max-lg:shadow-pop sm:max-lg:left-auto lg:border-l lg:border-line ${
        isLarge ? "sm:w-[28rem] lg:w-88 xl:w-[28rem]" : "sm:w-72"
      }`}
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line pr-2 pl-4">
        <h2 className="text-[14px] font-semibold">Hand Tracking</h2>
        <CameraLight isOn={stream !== null} />
        {stream && (
          <IconButton label={isLarge ? "Smaller preview" : "Larger preview"} onClick={() => hands.change({ preview: isLarge ? "small" : "large" })}>
            {isLarge ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </IconButton>
        )}
        <IconButton label="Close Hand Tracking" onClick={closeHands}>
          <X size={16} />
        </IconButton>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {(stream || isOn) && (
          <div className={isLarge ? "space-y-3" : "gap-3 space-y-3 max-lg:flex max-lg:space-y-0 [&>*]:max-lg:min-w-0 [&>*]:max-lg:flex-1"}>
            {stream && preview !== "hidden" && <HandPreview stream={stream} />}
            {isOn && !(introduces && preview === "hidden") && <Readings />}
          </div>
        )}
        {!introduces && <StatusLine onStart={start} />}
        {isOn && verdict === "late" && <p className="text-muted">Hands are being read slowly on this computer, so movement may lag.</p>}
        {introduces && <HandIntroduction introduction={introduction} kind={kind} onStart={start} />}
        {(isOn || status === "paused" || status === "loading" || status === "asking") && (
          <div className="flex gap-2">
            {isOn && (
              <Button className="h-8 flex-1 px-2" onClick={() => hands.pause()}>
                <Pause size={14} aria-hidden /> Pause
              </Button>
            )}
            {status === "paused" && (
              <Button variant="primary" className="h-8 flex-1 px-2" onClick={start}>
                <Play size={14} aria-hidden /> Resume
              </Button>
            )}
            <Button className="h-8 flex-1 px-2" onClick={() => hands.stop()}>
              <Power size={14} aria-hidden /> Turn off
            </Button>
          </div>
        )}
        {!introduces && (
          <>
            <Section title="Gestures" isOpenAtFirst>
              <GestureList gestures={GESTURES[kind]} />
            </Section>
            <Section title="Settings">
              <HandSettingsList kind={kind} />
            </Section>
          </>
        )}
      </div>
    </aside>
  );
}

/** Lit for exactly as long as the camera is on. */
function CameraLight({ isOn }: { isOn: boolean }) {
  return (
    <span className={`mr-auto flex items-center gap-1.5 text-[12px] ${isOn ? "font-medium text-accent" : "text-muted"}`} data-testid="camera-light">
      <span aria-hidden className={`size-2 rounded-full border ${isOn ? "border-accent bg-accent" : "border-faint"}`} />
      {isOn ? "Camera on" : "Camera off"}
    </span>
  );
}

function StatusLine({ onStart }: { onStart(): void }) {
  const { status, problem, pausedBy } = useHands(useShallow((s) => ({ status: s.status, problem: s.problem, pausedBy: s.pausedBy })));
  switch (status) {
    case "off":
      return (
        <div className="space-y-3">
          <CameraPromise />
          <Button variant="primary" className="h-8" onClick={onStart}>
            Turn on camera
          </Button>
        </div>
      );
    case "asking":
      return <p role="status">Waiting for you to allow the camera in your browser.</p>;
    case "loading":
      return <p role="status">Getting ready to read hands…</p>;
    case "paused":
      return <p role="status">{pausedBy === "hidden" ? "Paused, and the camera turned off, because this page went out of sight." : "Paused. The camera is off."}</p>;
    case "failed":
      return (
        <div role="alert" className="space-y-3">
          <p className="text-danger">{problem?.message}</p>
          <p className="text-muted">You can go on using the mouse and keyboard.</p>
          {problem?.retry && (
            <Button className="h-8" onClick={onStart}>
              Try again
            </Button>
          )}
        </div>
      );
    case "on":
      return null;
  }
}

const PERMISSIONS: Record<Permission, string> = { granted: "Allowed", denied: "Blocked", prompt: "Allowed once", unknown: "Allowed" };

/** What tracking sees now. */
function Readings() {
  const { seen, mode, held } = useHands(useShallow((s: HandsState) => ({ seen: s.hands, mode: s.mode, held: s.held })));
  const permission = usePermission();
  const sides = seen.map((h) => (h.side === "left" ? "Left" : "Right"));
  const confidence = seen.length > 0 ? Math.min(...seen.map((h) => h.confidence)) : null;
  return (
    <dl className="space-y-1" data-testid="hand-readings">
      <Reading name="Permission">{PERMISSIONS[permission]}</Reading>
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

function usePermission(): Permission {
  const [permission, setPermission] = useState<Permission>("unknown");
  useEffect(() => {
    let isMounted = true;
    void cameraPermission().then((answer) => isMounted && setPermission(answer));
    return () => {
      isMounted = false;
    };
  }, []);
  return permission;
}

function Section({ title, isOpenAtFirst = false, children }: { title: string; isOpenAtFirst?: boolean; children: ReactNode }) {
  return (
    <details open={isOpenAtFirst} className="group border-t border-line pt-3">
      <summary className="flex cursor-pointer list-none items-center gap-1 rounded font-medium [&::-webkit-details-marker]:hidden">
        <ChevronRight size={14} aria-hidden className="text-muted group-open:rotate-90" />
        {title}
      </summary>
      <div className="pt-2.5">{children}</div>
    </details>
  );
}
