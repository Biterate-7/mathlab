"use client";

import { useEffect, useState, type ReactNode } from "react";
import { fetchServiceStatus } from "@/lib/commands";
import type { ServiceStatus } from "@/lib/commands/protocol";
import type { AngleUnit } from "@/lib/notebook/model";
import { useWorkspace, workspace } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { shortcuts } from "@/lib/shortcuts";
import { listening } from "@/lib/spoken";
import { MODEL, deleteModel, isModelStored } from "@/lib/voice/model";

export function SettingsDialog({ onClose }: { onClose(): void }) {
  const settings = useWorkspace((s) => s.settings);
  return (
    <Dialog title="Settings" onClose={onClose}>
      <div className="mt-4 space-y-4">
        <Row label="Angles in new calculations">
          <select
            className="h-8 rounded border border-line-strong bg-canvas px-2"
            value={settings.defaultAngleUnit}
            onChange={(e) => workspace.updateSettings({ defaultAngleUnit: e.target.value as AngleUnit })}
          >
            <option value="radians">Radians</option>
            <option value="degrees">Degrees</option>
          </select>
        </Row>
        <Row label="Show the line for writing in words">
          <input
            type="checkbox"
            className="size-4 accent-accent"
            checked={settings.showCommandBar}
            onChange={(e) => workspace.updateSettings({ showCommandBar: e.target.checked })}
          />
        </Row>
      </div>
      <h3 className="mt-6 font-semibold">Voice input</h3>
      <SpeechSettings />
      <h3 className="mt-6 font-semibold">Claude</h3>
      <CommandService />
      <p className="mt-2 text-muted">
        MathLab reads mathematics and instructions in this browser and works them out here. Something you type that it can’t do
        itself is sent to Claude, a service run by Anthropic, with the contents of the open page, the titles of the notebook’s
        other pages and a short summary of recent requests. Another page is sent only if Claude needs to read it. What you say
        aloud is sent only if you press Ask Claude.
      </p>
      <h3 className="mt-6 font-semibold">Keyboard</h3>
      <dl className="mt-2 space-y-1.5">
        {shortcuts.map(({ keys, does }) => (
          <div key={does} className="flex justify-between gap-4">
            <dt className="text-muted">{does}</dt>
            <dd className="shrink-0">{keys}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-6 text-muted">Notebooks are stored in this browser only. Clearing its site data deletes them.</p>
      <div className="mt-5 flex justify-end">
        <Button onClick={onClose}>Done</Button>
      </div>
    </Dialog>
  );
}

/** Who recognises speech, and what that means for where the sound goes. */
function SpeechSettings() {
  const provider = useWorkspace((s) => s.settings.speechProvider);
  const autoInsert = useWorkspace((s) => s.settings.autoInsert);
  const [isStored, setStored] = useState(false);
  useEffect(() => {
    let isOpen = true;
    void isModelStored().then((stored) => isOpen && setStored(stored));
    return () => {
      isOpen = false;
    };
  }, []);
  return (
    <div className="mt-2 space-y-3">
      <Row label="Speech is recognised">
        <select
          className="h-8 rounded border border-line-strong bg-canvas px-2"
          value={provider ?? ""}
          onChange={(e) => {
            listening.setMode("off");
            workspace.updateSettings({ speechProvider: e.target.value === "device" || e.target.value === "browser" ? e.target.value : null });
          }}
        >
          <option value="">Ask me</option>
          <option value="device">On this device</option>
          <option value="browser">By the browser</option>
        </select>
      </Row>
      <Row label="Add what is understood clearly without asking">
        <input type="checkbox" className="size-4 accent-accent" checked={autoInsert} onChange={(e) => workspace.updateSettings({ autoInsert: e.target.checked })} />
      </Row>
      <p className="text-muted">
        On this device, speech is recognised by a model that runs in this browser and nothing you say is sent anywhere. It is
        downloaded once from {MODEL.host}. The browser’s own recogniser may send what you say to its maker’s service, as Chrome
        does to Google. The microphone is always off when MathLab opens, and no recording is kept.
      </p>
      {isStored && (
        <p className="text-muted">
          The speech model takes up about {Math.round(MODEL.bytes / 1e6)} MB.{" "}
          <button type="button" className="rounded text-ink underline underline-offset-2" onClick={() => void deleteModel().then(() => setStored(false))}>Delete it</button>
        </p>
      )}
    </div>
  );
}

/** Asks the server only when Settings is open. */
function CommandService() {
  const [status, setStatus] = useState<ServiceStatus | null | "checking">("checking");
  useEffect(() => {
    let isOpen = true;
    void fetchServiceStatus().then((s) => isOpen && setStatus(s));
    return () => {
      isOpen = false;
    };
  }, []);
  if (status === "checking") return <p className="mt-2 text-muted">Checking the connection to Claude…</p>;
  if (status === null) return <p className="mt-2 text-danger">MathLab’s server couldn’t be reached.</p>;
  if (status.status === "ready") return <p className="mt-2">Connected to {status.model}.</p>;
  return <p className="mt-2 text-danger">{status.message}</p>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-4">
      <span>{label}</span>
      {children}
    </label>
  );
}
