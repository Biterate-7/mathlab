import { Box, PenTool, Rotate3d, Sigma, Spline, SquareFunction, type LucideIcon } from "lucide-react";
import type { FigureKind } from "@/lib/notebook/figures";

export const figureIcons: Record<FigureKind, LucideIcon> = { summation: Sigma, area: SquareFunction, solid: Box, revolution: Rotate3d, surface: Spline, form: PenTool };
