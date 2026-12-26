"use client";

import { Mic } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { canUseBrowserSpeech, listening, useListening } from "@/lib/spoken";
import { useWorkspace, workspace } from "@/lib/store";
import type { ListeningMode } from "@/lib/voice/listening";
import { MODEL, isModelStored } from "@/lib/voice/model";

const MODES: { mode: ListeningMode; label: string; hint: string }[] = [
  { mode: "off", label: "Off", hint: "The microphone is off" },
  { mode: "push", label: "Push to speak", hint: "The microphone is on only while you speak to it" },
  { mode: "continuous", label: "Continuous", hint: "The microphone stays on until you stop it" },
];
const MEGABYTES = Math.round(MODEL.bytes / 1e6);

/** Off, push to speak, or continuous. The first time, asks who should turn the speech into text. */
export function ModeSwitch({ onAsk }: { onAsk(mode: ListeningMode): void }) {
  const mode = useListening((s) => s.mode);
  const choose = (next: ListeningMode) => {
    if (next !== "off" && workspace.state.settings.speechProvider === null) onAsk(next);
    else listening.setMode(next);
  };
  return (
    <div role="radiogroup" aria-label="Voice input" className="flex items-center">
      <Mic size={13} aria-hidden className="mr-1" />
      {MODES.map((m) => (
        <button
          key={m.mode}
          type="button"
          role="radio"
          aria-checked={mode === m.mode}
          title={m.hint}
          onClick={() => choose(m.mode)}
          className={`rounded px-1.5 py-0.5 ${mode === m.mode ? "bg-panel-strong font-medium text-ink" : "hover:bg-panel hover:text-ink"}`}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}

/** How long a press may last and still count as a click that starts recording rather than holding it. */
const TAP_MS = 350;

/** Held down, it records until let go. Clicked, it records until clicked again. */
export function PushButton() {
  const isOpen = useListening((s) => s.phase !== null);
  const pressedAt = useRef<number | null>(null);
  const press = () => {
    if (listening.isOpen) {
      pressedAt.current = null;
      listening.release();
      return;
    }
    pressedAt.current = performance.now();
    listening.press();
  };
  const lift = () => {
    const began = pressedAt.current;
    pressedAt.current = null;
    if (began !== null && performance.now() - began > TAP_MS) listening.release();
  };
  return (
    <button
      type="button"
      aria-label={isOpen ? "Stop recording" : "Push to speak"}
      title={isOpen ? "Stop recording" : "Hold to speak, or click to start and click again to stop"}
      aria-pressed={isOpen}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        press();
      }}
      onPointerUp={lift}
      onPointerCancel={lift}
      onKeyDown={(e) => {
        if ((e.key !== " " && e.key !== "Enter") || e.repeat) return;
        e.preventDefault();
        press();
      }}
      onKeyUp={(e) => (e.key === " " || e.key === "Enter") && lift()}
      className={`flex size-8 touch-none items-center justify-center rounded select-none ${isOpen ? "bg-danger text-white" : "text-muted hover:bg-panel-strong hover:text-ink"}`}
    >
      <Mic size={16} aria-hidden />
    </button>
  );
}

/** Asked once, before the microphone is ever opened, because the choice decides where the sound goes. */
export function ProviderChoice({ mode, onDone }: { mode: ListeningMode; onDone(): void }) {
  const [isStored, setStored] = useState(false);
  const [hasBrowser] = useState(canUseBrowserSpeech);
  useEffect(() => {
    let isShown = true;
    void isModelStored().then((stored) => isShown && setStored(stored));
    return () => {
      isShown = false;
    };
  }, []);
  const choose = (speechProvider: "device" | "browser") => {
    workspace.updateSettings({ speechProvider });
    onDone();
    listening.setMode(mode);
  };
  return (
    <section aria-label="How should speech be recognised?" className="mb-2 rounded-lg border border-line bg-canvas px-4 py-3">
      <p className="font-medium">How should speech be recognised?</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <Choice title="On this device" onClick={() => choose("device")}>
          What you say never leaves this computer. {isStored ? "The speech model is already here." : `Needs a speech model from ${MODEL.host}, downloaded once (about ${MEGABYTES} MB).`}
        </Choice>
        <Choice title="By the browser" disabled={!hasBrowser} onClick={() => choose("browser")}>
          {hasBrowser ? "Starts at once. Your browser may send what you say to its maker’s service. Chrome sends it to Google." : "This browser has no speech recogniser of its own."}
        </Choice>
      </div>
      <p className="mt-2 text-[13px] text-muted">
        MathLab keeps no recording either way. You can change this in Settings.{" "}
        <button type="button" onClick={onDone} className="rounded text-ink underline underline-offset-2">Not now</button>
      </p>
    </section>
  );
}

function Choice({ title, disabled = false, onClick, children }: { title: string; disabled?: boolean; onClick(): void; children: React.ReactNode }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className="rounded-md border border-line-strong px-3 py-2 text-left hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent">
      <span className="font-medium">{title}</span>
      <span className="mt-0.5 block text-[13px] leading-5 text-muted">{children}</span>
    </button>
  );
}

/** What voice input is doing, in words. The dot shows whenever the microphone is on. */
export function ListeningStatus({ isWorking }: { isWorking: boolean }) {
  const { mode, phase, interim, waiting, progress } = useListening((s) => s);
  const provider = useWorkspace((s) => s.settings.speechProvider);
  const isOn = phase === "listening" || phase === "hearing";
  const text =
    phase === "loading" ? (progress === null || progress >= 1 ? "Starting the speech model…" : `Downloading the speech model, ${Math.round(progress * 100)}%`)
    : phase === "starting" ? "Waiting for the microphone…"
    : isOn ? (interim ? `“${interim}”` : waiting > 0 || isWorking ? "Listening, and writing down what was said…" : mode === "push" ? "Recording" : phase === "hearing" ? "Hearing you" : "Listening")
    : waiting > 0 || isWorking ? "Writing down what was said…"
    : mode === "push" ? "Hold the microphone button to speak"
    : null;
  if (!text) return null;
  return (
    <span role="status" data-testid="listening-status" data-microphone={isOn ? "on" : "off"} className="flex min-w-0 items-center gap-1.5 text-muted">
      {isOn && <span aria-hidden className="size-2 shrink-0 rounded-full bg-danger" />}
      <span className="truncate">{text}</span>
      {isOn && provider === "browser" && !interim && <span className="shrink-0 text-faint">through your browser’s speech service</span>}
    </span>
  );
}
