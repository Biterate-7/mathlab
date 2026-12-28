"use client";

import type { ComponentType } from "react";
import type { FigureKind } from "@/lib/notebook/figures";
import { AreaView } from "./area-view";
import { FormView } from "./form-view";
import { RevolutionView } from "./revolution-view";
import { SolidView } from "./solid-view";
import { SummationView } from "./summation-view";
import { SurfaceView } from "./surface-view";
import type { FigureViewProps } from "./use-figure";

/** How each kind of figure appears. What it means lives in `figure-definitions`. */
export const figureViews: { [K in FigureKind]: ComponentType<FigureViewProps<K>> } = {
  summation: SummationView,
  area: AreaView,
  solid: SolidView,
  revolution: RevolutionView,
  surface: SurfaceView,
  form: FormView,
};
