import { GROUNDS } from "@/lib/grapher/project/colors";
import { PALETTE, PAPER } from "@/lib/visualisation/scene";

/**
 * Drawings are described in the colours they have on white paper, which is
 * what a PDF needs. On screen each of those becomes a CSS variable with the
 * paper's colour to fall back on: globals.css sets the variables for the dark
 * theme only, so nothing has to be drawn again when the theme changes.
 */
const variables = new Map<string, string>([
  [PAPER, "--color-canvas"],
  // What the painter of graphs puts behind a curve, in a picture of it.
  [GROUNDS.light.minor, "--draw-grid-minor"], [GROUNDS.light.major, "--draw-grid-major"], [GROUNDS.light.axis, "--draw-axis"],
  ...Object.entries(PALETTE).map(([name, color]): [string, string] => [color, variableFor(name)]),
]);
/** A face in the light is brighter than a line of the same colour, and in the dark it would outshine what is written on it. */
const faces = new Map<string, string>([[PALETTE.blue, "--draw-blue-face"], [PALETTE.ochre, "--draw-ochre-face"]]);

export function variableFor(name: string): string {
  return `--draw-${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

/** A drawing's colour for SVG or CSS. Anything that isn't from the palette stays as it is. */
export function onScreen<T extends string | undefined>(color: T): T | string {
  const variable = color && variables.get(color);
  return variable ? `var(${variable}, ${color})` : color;
}

/** The same for a face that is turned this far to the light, as `shade` does for paper. */
export function litOnScreen({ color, mix, share }: { color: string; mix: "black" | "white"; share: number }): string {
  return `color-mix(in srgb, ${mix} ${(share * 100).toFixed(1)}%, ${faces.has(color) ? `var(${faces.get(color)}, ${color})` : onScreen(color)})`;
}

/** The colours as they are now, for what can't read CSS, such as WebGL. */
export function inkOn(element: Element): (color: string, isFace?: boolean) => string {
  const style = getComputedStyle(element);
  return (color, isFace = false) => {
    const variable = (isFace && faces.get(color)) || variables.get(color);
    return (variable && style.getPropertyValue(variable).trim()) || color;
  };
}
