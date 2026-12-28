"use client";

import type { ReactNode } from "react";
import { hands, useHands } from "@/lib/hands";
import type { IntroState, IntroStep } from "@/lib/hands/introduction";
import type { GraphTarget } from "@/lib/hands/targets";
import { Button } from "@/components/ui/button";
import { HandGlyph } from "./hand-glyph";
import { HandSlider, LINK } from "./hand-settings";
import { GestureList } from "./gesture-list";
import { PLACEMENTS, gesturesFor } from "./words";

export function CameraPromise() {
  return (
    <p className="text-muted">
      The camera’s pictures are read on this device. They are never recorded, stored or sent anywhere. Turning tracking off turns
      the camera off.
    </p>
  );
}

/** The first-time introduction. Every step can be skipped, and so can all of it. */
export function HandIntroduction({ introduction, kind, onStart }: { introduction: IntroState; kind: GraphTarget["kind"]; onStart(): void }) {
  const { step, steps, progress } = introduction;
  const isTried = !["welcome", "adjust", "done"].includes(step);
  return (
    <section aria-label="Introduction" data-step={step} className="space-y-3">
      {step !== "welcome" && step !== "done" && (
        <p className="text-muted">
          Step {steps.indexOf(step)} of {steps.length - 2}
        </p>
      )}
      <div role="status" className="space-y-2">
        <Step introduction={introduction} kind={kind} />
      </div>
      {isTried && (
        <div role="progressbar" aria-label="This step" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} className="h-1 overflow-hidden rounded-full bg-panel-strong">
          <div className="h-full bg-accent transition-[width] duration-100" style={{ width: `${progress * 100}%` }} />
        </div>
      )}
      <div className="flex items-center justify-between gap-3">
        {step === "welcome" && (
          <Button variant="primary" className="h-7! px-2.5" onClick={onStart}>
            Turn on camera
          </Button>
        )}
        {isTried && (
          <Button className="h-7! px-2.5" onClick={() => hands.nextStep()}>
            Skip this step
          </Button>
        )}
        {step === "adjust" && (
          <Button variant="primary" className="h-7! px-2.5" onClick={() => hands.nextStep()}>
            Next
          </Button>
        )}
        {step === "done" ? (
          <Button variant="primary" className="h-7! px-2.5" onClick={() => hands.endIntroduction()}>
            Finish
          </Button>
        ) : (
          <button type="button" className={LINK} onClick={() => hands.endIntroduction()}>
            Skip introduction
          </button>
        )}
      </div>
    </section>
  );
}

function Step({ introduction: { step, placement }, kind }: { introduction: IntroState; kind: GraphTarget["kind"] }) {
  const isClear = useHands((s) => s.hands.length > 0);
  const lost = !isClear && <p className="text-muted">{PLACEMENTS.none}</p>;
  const figure = kind === "space" ? "figure" : "graph";
  const steps: Record<IntroStep, ReactNode> = {
    welcome: (
      <>
        <Title>Control this {figure} with your hands</Title>
        <p>
          MathLab can follow your hands with the camera, so that you can {kind === "space" ? "turn, move and zoom the figure" : "point at, move and zoom the graph"} from
          where you sit. Your mouse and keyboard keep working. Your browser will ask you to allow the camera.
        </p>
        <CameraPromise />
      </>
    ),
    place: (
      <>
        <Title glyph={<HandGlyph pose="palm" />}>Hold up one hand</Title>
        <p>Sit about an arm’s length from the camera with your palm towards it.</p>
        <p className="font-medium">{PLACEMENTS[placement]}</p>
      </>
    ),
    point: (
      <>
        <Title glyph={<HandGlyph pose="point" />}>Point with one finger</Title>
        <p>Move it, and watch the cursor on the {figure}.</p>
        {lost}
      </>
    ),
    pinch: (
      <>
        <Title glyph={<HandGlyph pose="pinch" />}>Pinch and move</Title>
        <p>Touch finger and thumb together and drag the {figure}. Open them to let go.</p>
        {lost}
      </>
    ),
    zoom: (
      <>
        <Title
          glyph={
            <span className="flex">
              <HandGlyph pose="pinch" mirrored />
              <HandGlyph pose="pinch" />
            </span>
          }
        >
          Pinch with both hands
        </Title>
        <p>Move them apart to zoom in, and together to zoom out.</p>
        {lost}
      </>
    ),
    rotate: (
      <>
        <Title glyph={<HandGlyph pose="rotate" />}>Finger and thumb out</Title>
        <p>Fold your other fingers. Move your hand sideways to spin the figure, and up or down to tilt it.</p>
        {lost}
      </>
    ),
    adjust: (
      <>
        <Title>Does it follow as you’d like?</Title>
        <p>Try it on the {figure} while you change these.</p>
        <HandSlider setting="sensitivity" />
        <HandSlider setting="smoothing" />
      </>
    ),
    done: (
      <>
        <Title>You’re ready</Title>
        <p>These gestures work too. All of them are listed here, under Gesture help.</p>
        <GestureList gestures={gesturesFor(kind, "navigate").filter((g) => ["palm", "fist", "two"].includes(g.pose))} />
      </>
    ),
  };
  return steps[step];
}

function Title({ glyph, children }: { glyph?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5">
      {glyph}
      <h3 className="text-[14px] font-semibold">{children}</h3>
    </div>
  );
}
