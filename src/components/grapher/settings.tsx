"use client";

import type { ReactNode } from "react";
import { UNTITLED_GRAPH, type GraphSettings, type SpaceView, type View } from "@/lib/grapher/project/model";
import { shortcutsHere } from "./keys";
import { typedNumber } from "@/lib/grapher/engine/write";
import { isSoundView } from "@/lib/grapher/runtime/view";
import { useGraph, useSession, useSessionVersion } from "./context";
import { Choice, Segments, SmallField, Switch, TextField } from "./controls";
import { useState } from "react";

/** Everything about the paper that the curves are drawn on. */
export function SettingsPanel() {
  const session = useSession();
  const { store } = session;
  const settings = useGraph((s) => s.graph.settings);
  useSessionVersion();
  const set = (change: Partial<GraphSettings>, tag?: string) => store.setSettings(change, tag && `settings/${tag}`);
  const is3d = settings.dimension === 3;
  const title = useGraph((s) => s.graph.title);
  return (
    <div className="space-y-5">
      <Part title="Name"><TextField label="Name of the graph" value={title} placeholder={UNTITLED_GRAPH} className="w-full" onChange={(next) => store.rename(next)} /></Part>
      <Part title="Angles">
        <Segments label="Angles" value={settings.isDegrees ? "degrees" : "radians"} options={[{ value: "radians", label: "Radians" }, { value: "degrees", label: "Degrees" }]} onChange={(v) => set({ isDegrees: v === "degrees" })} />
      </Part>
      <Part title={is3d ? "Box" : "What is seen"}>{is3d ? <SpaceEnds /> : <ViewEnds />}</Part>
      <Part title="Grid">
        <Segments
          label="Grid"
          value={is3d && settings.grid !== "none" ? "all" : settings.grid}
          options={is3d ? [{ value: "all", label: "Shown" }, { value: "none", label: "Hidden" }] : [{ value: "all", label: "Fine" }, { value: "major", label: "Plain" }, { value: "polar", label: "Polar" }, { value: "none", label: "None" }]}
          onChange={(grid) => set({ grid })}
        />
        <Switch label="Axes" isOn={settings.hasAxes} onChange={(hasAxes) => set({ hasAxes })} />
        <Switch label="Numbers" isOn={settings.hasNumbers} onChange={(hasNumbers) => set({ hasNumbers })} />
        {!settings.isDegrees && <Switch label="In multiples of π" hint={is3d ? undefined : "Along the x-axis"} isOn={settings.isPi} onChange={(isPi) => set({ isPi })} />}
        {!is3d && (
          <>
            <Switch label="Zero at the origin" isOn={settings.hasOrigin} onChange={(hasOrigin) => set({ hasOrigin })} />
            <Switch label="Arrows on the axes" isOn={settings.hasArrows} onChange={(hasArrows) => set({ hasArrows })} />
            <Switch label="Crosshair" hint="Lines through the pointer" isOn={settings.hasCrosshair} onChange={(hasCrosshair) => set({ hasCrosshair })} />
            <Line label="Number every"><SmallField label="Step along x" value={settings.xStep} placeholder="auto" onChange={(xStep) => set({ xStep }, "xStep")} /><SmallField label="Step up y" value={settings.yStep} placeholder="auto" onChange={(yStep) => set({ yStep }, "yStep")} /></Line>
            <Line label="Finer lines between"><Choice label="Finer lines between" value={String(settings.divisions)} options={[0, 1, 2, 4, 5, 10].map((n) => ({ value: String(n), label: n === 0 ? "Automatic" : n === 1 ? "None" : String(n - 1) }))} onChange={(n) => set({ divisions: Number(n) })} /></Line>
          </>
        )}
      </Part>
      <Part title="Names of the axes">
        <div className="flex gap-2">
          <TextField label="Name of the x-axis" value={settings.xLabel} placeholder="x" className="min-w-0 flex-1" onChange={(xLabel) => set({ xLabel })} />
          <TextField label="Name of the y-axis" value={settings.yLabel} placeholder="y" className="min-w-0 flex-1" onChange={(yLabel) => set({ yLabel })} />
          {is3d && <TextField label="Name of the z-axis" value={settings.zLabel} placeholder="z" className="min-w-0 flex-1" onChange={(zLabel) => set({ zLabel })} />}
        </div>
      </Part>
      <Part title="Look">
        <Segments label="Colours" value={settings.theme} options={[{ value: "app", label: "App", name: "The same as the rest of MathLab" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "contrast", label: "Contrast", name: "High contrast" }]} onChange={(theme) => set({ theme })} />
        <Line label="Text size"><Choice label="Text size" value={String(settings.textSize)} options={[["0.85", "Small"], ["1", "Normal"], ["1.25", "Large"], ["1.5", "Larger"], ["2", "Largest"]].map(([value, label]) => ({ value: value!, label: label! }))} onChange={(v) => set({ textSize: Number(v) })} /></Line>
        <Line label="Figures shown"><Choice label="Figures shown" value={String(settings.precision)} options={[3, 4, 5, 6, 8, 10, 12, 14].map((n) => ({ value: String(n), label: String(n) }))} onChange={(v) => set({ precision: Number(v) })} /></Line>
      </Part>
      <Part title="Complex numbers">
        <Switch label="Complex plane" hint="Letters may be complex, and z = x + iy" isOn={settings.isComplex} onChange={(isComplex) => set({ isComplex })} />
      </Part>
      <Part title="Keyboard">
        <dl className="space-y-1">
          {shortcutsHere(is3d).map(([keys, does]) => (
            <div key={does} className="flex justify-between gap-4"><dt className="text-muted">{does}</dt><dd className="shrink-0">{keys}</dd></div>
          ))}
        </dl>
      </Part>
    </div>
  );
}
const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-2">
    <h3 className="font-medium">{title}</h3>
    {children}
  </section>
);
const Line = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex min-h-8 items-center justify-between gap-3"><span>{label}</span><span className="flex gap-1.5">{children}</span></div>
);

/** Two ends that are only passed on once they make sense together. */
function Ends({ name, value, onChange }: { name: string; value: readonly [number, number]; onChange(ends: [number, number]): void }) {
  const session = useSession();
  const [draft, setDraft] = useState<[string, string] | null>(null);
  const shown = draft ?? (value.map((v) => typedNumber(v)) as [string, string]);
  const read = (text: string): number => {
    try {
      const v = session.engine.calculate(text.replace("−", "-")).run();
      return typeof v === "number" ? v : NaN;
    } catch {
      return NaN;
    }
  };
  const ends = shown.map(read) as [number, number];
  const isFine = ends.every(Number.isFinite) && ends[1] > ends[0];
  const change = (i: 0 | 1, text: string) => {
    const next = [...shown] as [string, string];
    next[i] = text;
    setDraft(next);
  };
  const finish = () => {
    if (draft && isFine) onChange(ends);
    setDraft(null);
  };
  return (
    <div className="flex items-center gap-2">
      <SmallField label={`Lowest ${name}`} value={shown[0]} className="w-20" problem={isFine ? null : "The first has to be a number below the second."} onChange={(text) => change(0, text)} onDone={finish} />
      <span className="flex-1 text-center text-muted">≤ {name} ≤</span>
      <SmallField label={`Highest ${name}`} value={shown[1]} className="w-20" problem={isFine ? null : "The second has to be a number above the first."} onChange={(text) => change(1, text)} onDone={finish} />
    </div>
  );
}
function ViewEnds() {
  const session = useSession();
  const { store } = session;
  const isLocked = useGraph((s) => s.graph.settings.isLocked);
  const { view } = session;
  const show = (next: View) => {
    if (!isSoundView(next)) return;
    // Ends typed by hand are kept exactly, which equal scales would not allow.
    if (isLocked) store.setSettings({ isLocked: false });
    // Kept at once, so that the other end can be typed straight after.
    session.setView(next, true);
  };
  return (
    <>
      <Ends name="x" value={view.x} onChange={(x) => show({ ...session.view, x })} />
      <Ends name="y" value={view.y} onChange={(y) => show({ ...session.view, y })} />
      <Switch label="Same scale on both axes" isOn={isLocked} onChange={(locked) => store.setSettings({ isLocked: locked })} />
      <button type="button" className="chip" onClick={() => store.setHome(session.view)}>Start from this view</button>
    </>
  );
}
function SpaceEnds() {
  const { store } = useSession();
  const space = useGraph((s) => s.graph.space);
  const set = (axis: "x" | "y" | "z") => (ends: [number, number]) => store.setSpace({ [axis]: ends } as Partial<SpaceView>);
  return <>{(["x", "y", "z"] as const).map((axis) => <Ends key={axis} name={axis} value={space[axis]} onChange={set(axis)} />)}</>;
}
