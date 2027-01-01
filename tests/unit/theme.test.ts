import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { graphColors } from "@/lib/graph/colors";
import { CURVE_COLORS, GROUNDS, shadeOf } from "@/lib/grapher/project/colors";
import { litOnScreen, onScreen, variableFor } from "@/lib/theme/ink";
import { THEME_KEY, THEME_SCRIPT, choiceIn, themeFor } from "@/lib/theme/theme";
import { PALETTE, PAPER } from "@/lib/visualisation/scene";

const css = readFileSync("src/app/globals.css", "utf8").replace(/\r\n/g, "\n");
const block = (opening: string) => {
  const from = css.indexOf(opening);
  return Object.fromEntries([...css.slice(from, css.indexOf("}", from)).matchAll(/(--[\w-]+): (#[0-9a-f]{6});/g)].map(([, name, value]) => [name, value]));
};
const light = block("@theme {");
const kept = block('[data-theme="light"] {');
const dark = block(':root[theme="dark"],');
const contrasting = { ...dark, ...block('  [data-theme="contrast"] {\n    --') };
const elevated = { ...dark, ...block(':root[theme="dark"] .elevated') };

function contrast(a: string, b: string): number {
  const [x, y] = [a, b].map((hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  }) as [number, number];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe("choosing a theme", () => {
  it("follows the device unless told otherwise", () => {
    expect(themeFor("system", true)).toBe("dark");
    expect(themeFor("system", false)).toBe("light");
    expect(themeFor("light", true)).toBe("light");
    expect(themeFor("dark", false)).toBe("dark");
  });
  it("takes anything it doesn't know for the system's", () => {
    for (const stored of [null, "", "blue"]) expect(choiceIn(stored)).toBe("system");
  });
  it("is the same before the first paint as after", () => {
    for (const stored of [null, "light", "dark", "system", "blue"]) {
      for (const isDeviceDark of [true, false]) {
        const set: Record<string, string> = {};
        new Function("localStorage", "document", "matchMedia", THEME_SCRIPT)(
          { getItem: (key: string) => (key === THEME_KEY ? stored : null) },
          { documentElement: { setAttribute: (name: string, value: string) => (set[name] = value) } },
          () => ({ matches: isDeviceDark }),
        );
        expect(set).toEqual({ theme: themeFor(choiceIn(stored), isDeviceDark) });
      }
    }
  });
  it("still has one where storage is forbidden", () => {
    let theme = "";
    const storage = { getItem: () => { throw new Error("denied"); } };
    new Function("localStorage", "document", "matchMedia", THEME_SCRIPT)(storage, { documentElement: { setAttribute: (_: string, value: string) => (theme = value) } }, () => ({ matches: true }));
    expect(theme).toBe("dark");
  });
});

describe("colours", () => {
  it("has a dark value for every colour of the interface and of drawings", () => {
    for (const name of Object.keys(light)) expect(dark, name).toHaveProperty(name);
    for (const name of Object.keys(PALETTE)) expect(dark, name).toHaveProperty(variableFor(name));
  });
  it("leaves drawings as they are on paper in the light", () => {
    expect(onScreen(PALETTE.blue)).toBe("var(--draw-blue, #1d5fa8)");
    expect(onScreen(PALETTE.edgeSoft)).toBe("var(--draw-edge-soft, #5f83b0)");
    expect(onScreen(PAPER)).toBe("var(--color-canvas, #ffffff)");
    expect(light["--color-canvas"]).toBe(PAPER);
    for (const name of Object.keys(light)) expect(name.startsWith("--draw-")).toBe(false);
  });
  it("has the same light where a graph keeps to it on a dark page", () => {
    for (const [name, value] of Object.entries(light)) expect(kept[name], name).toBe(value);
    const own = css.slice(css.indexOf('[data-theme="light"] {'), css.indexOf('[data-theme="contrast"] {\n    --color'));
    for (const name of Object.keys(dark).filter((n) => n.startsWith("--draw-"))) expect(own).toContain(`${name}: initial;`);
  });
  it("draws a dark graph on the dark of the page", () => {
    const { paper, minor, major, axis, text, strong } = GROUNDS.dark;
    expect({ paper, minor, major, axis, text, strong }).toEqual({
      paper: dark["--color-canvas"], minor: dark["--draw-grid-minor"], major: dark["--draw-grid-major"], axis: dark["--draw-axis"], text: dark["--color-muted"], strong: dark["--color-ink"],
    });
    // A picture of a graph is described in the light ones, and has to come out the same.
    for (const part of ["paper", "minor", "major", "axis", "text", "strong"] as const) expect(dark[/var\((--[\w-]+)/.exec(onScreen(GROUNDS.light[part]))![1]!], part).toBe(GROUNDS.dark[part]);
    expect(GROUNDS.light.paper).toBe(light["--color-canvas"]);
    expect(GROUNDS.contrast.paper).toBe(contrasting["--color-canvas"]);
    for (const color of CURVE_COLORS) expect(contrast(shadeOf(color, "dark"), paper), color).toBeGreaterThanOrEqual(4.5);
  });
  it("passes on what isn't from the palette", () => {
    for (const color of ["none", "#123456", undefined]) expect(onScreen(color)).toBe(color);
  });
  it("lights a face in the colour of the theme", () => {
    expect(litOnScreen({ color: PALETTE.blue, mix: "black", share: 0.25 })).toBe("color-mix(in srgb, black 25.0%, var(--draw-blue-face, #1d5fa8))");
    expect(litOnScreen({ color: PALETTE.green, mix: "white", share: 0.1 })).toBe("color-mix(in srgb, white 10.0%, var(--draw-green, #2a7a4b))");
    for (const name of ["blue", "ochre"]) expect(dark).toHaveProperty(`--draw-${name}-face`);
  });
  it.each([["page", dark], ["what lies over it", elevated], ["high contrast", contrasting]])("can be read in the dark: %s", (_, colors) => {
    const of = (name: string) => colors[`--${name}`]!;
    for (const surface of ["canvas", "panel", "hover"]) {
      for (const text of ["ink", "muted", "faint", "accent", "danger", "success"]) {
        expect(contrast(of(`color-${text}`), of(`color-${surface}`)), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
      for (const color of Object.keys(graphColors)) expect(contrast(of(`draw-${color}`), of(`color-${surface}`)), `${color} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
    for (const text of ["ink", "muted"]) expect(contrast(of(`color-${text}`), of("color-panel-strong"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(of("color-accent"), of("color-accent-soft"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(of("color-danger"), of("color-danger-soft"))).toBeGreaterThanOrEqual(4.5);
    for (const fill of ["accent-fill", "accent-fill-hover", "danger-fill", "danger-fill-hover", "toast"]) expect(contrast("#ffffff", of(`color-${fill}`)), fill).toBeGreaterThanOrEqual(4.5);
  });
});
