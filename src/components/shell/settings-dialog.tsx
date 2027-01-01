"use client";

import type { ReactNode } from "react";
import type { AngleUnit } from "@/lib/notebook/model";
import { useWorkspace, workspace } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ThemeChoice } from "@/components/theme/theme-choice";
import { shortcuts } from "@/lib/shortcuts";

export function SettingsDialog({ onClose }: { onClose(): void }) {
  const settings = useWorkspace((s) => s.settings);
  return (
    <Dialog title="Settings" onClose={onClose}>
      <h3 className="mt-4 mb-2 font-semibold">Appearance</h3>
      <ThemeChoice />
      <h3 className="mt-6 font-semibold">Notebooks</h3>
      <div className="mt-3 space-y-4">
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

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-4">
      <span>{label}</span>
      {children}
    </label>
  );
}
