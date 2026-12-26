"use client";

import type { ReactNode } from "react";
import { hands, useHands } from "@/lib/hands";
import { RANGES, type HandSettings } from "@/lib/hands/settings";
import type { GraphTarget } from "@/lib/hands/targets";
import { Choice, Slider } from "@/components/visualisation/controls";

type Slid = keyof typeof RANGES;
const times = (v: number) => `${Number(v.toFixed(2))} times`;
const share = (v: number) => `${Math.round(v * 100)}%`;
const SLIDERS: Record<Slid, { name: string; hint: string; say(value: number): string }> = {
  sensitivity: { name: "Sensitivity", hint: "How far things move with your hand", say: times },
  pan: { name: "Moving", hint: "How far the graph moves with a pinch", say: times },
  zoom: { name: "Zooming", hint: "How much two hands zoom", say: times },
  rotate: { name: "Turning", hint: "How far a figure turns", say: times },
  smoothing: { name: "Smoothing", hint: "More is steadier. Less is quicker.", say: share },
  care: { name: "Caution", hint: "More makes gestures harder to set off by accident. Less makes them quicker.", say: share },
  pinch: { name: "Pinch distance", hint: "How far apart finger and thumb may be and still count as a pinch", say: share },
  area: { name: "Tracking area", hint: "How much of the camera’s picture stands for the whole graph. It is the dashed box in the preview.", say: share },
};

export function HandSlider({ setting }: { setting: Slid }) {
  const value = useHands((s) => s.settings[setting]);
  const { name, hint, say } = SLIDERS[setting];
  return (
    <Row name={name} hint={hint}>
      <Slider label={name} text={null} {...RANGES[setting]} value={value} describe={say} onChange={(next) => hands.change({ [setting]: next })} />
      <span className="w-9 text-right text-muted tabular-nums">{say(value).replace(" times", "×")}</span>
    </Row>
  );
}

export function HandSettingsList({ kind }: { kind: GraphTarget["kind"] }) {
  const { hand, preview } = useHands((s) => s.settings);
  const shown: Slid[] = ["sensitivity", "pan", "zoom", ...(kind === "space" ? (["rotate"] as const) : []), "smoothing", "care", "pinch", "area"];
  return (
    <div className="space-y-2">
      {shown.map((setting) => (
        <HandSlider key={setting} setting={setting} />
      ))}
      <Row name="Hand" hint="Which hand points, moves and turns. Zooming always takes both.">
        <Choice<HandSettings["hand"]> label="Hand" value={hand} options={[{ value: "either", label: "Either" }, { value: "left", label: "Left" }, { value: "right", label: "Right" }]} onChange={(next) => hands.change({ hand: next })} />
      </Row>
      <Row name="Preview">
        <Choice<HandSettings["preview"]> label="Preview" value={preview} options={[{ value: "small", label: "Small" }, { value: "large", label: "Large" }, { value: "hidden", label: "Off" }]} onChange={(next) => hands.change({ preview: next })} />
      </Row>
      <div className="flex justify-between pt-1">
        <button type="button" className={LINK} onClick={() => hands.restoreDefaults()}>
          Restore defaults
        </button>
        <button type="button" className={LINK} onClick={() => hands.introduce()}>
          Show the introduction
        </button>
      </div>
      <p className="text-muted">These choices are kept in this browser.</p>
    </div>
  );
}

export const LINK = "rounded text-muted underline underline-offset-2 hover:text-ink";

function Row({ name, hint, children }: { name: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-2" title={hint}>
      <span className="text-muted">{name}</span>
      <span className="flex items-center gap-1.5">{children}</span>
    </div>
  );
}
