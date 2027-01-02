import type { Chosen } from "@/lib/diagram/editors";
import type { Block } from "@/lib/notebook/model";
import { readIntegral } from "@/lib/notebook/figure-definitions";
import { curvesOn, type Scene } from "./context";
import { dataOn } from "./data";
import { isMark } from "./on-graph";

/**
 * Ways to finish what is being typed. Each is something MathLab can do to what
 * is being worked on, so what is offered changes with what is selected.
 */

/** What is being worked on, as far as it decides what can be done to it. */
export type Kind =
  | "function" | "equation" | "relation" | "inequality" | "number" | "matrix" | "vector" | "complex" | "derivative" | "integral" | "tangent"
  | "pair" | "graph" | "curves" | "marked" | "table" | "data" | "area" | "solid" | "empty";

const lettersIn = (latex: string): Set<string> => new Set(latex.replace(/\\[a-zA-Z]+/g, " ").match(/[a-zA-Z]/g)?.filter((c) => c !== "e" && c !== "d"));

function kindsOfLine(latex: string, operand: string, operation: string | null): Kind[] {
  if (operation === "differentiate") return lettersIn(operand).size > 0 ? ["derivative", "function"] : ["number"];
  if (operation === "tangent" || operation === "normal") return ["tangent", "function"];
  if (readIntegral(latex)) return ["integral", "number"];
  if (/\\begin\{[a-z]*matrix\}/.test(operand)) return ["matrix"];
  const letters = lettersIn(operand);
  if (letters.size <= 1 && letters.has("i") && !/=/.test(operand)) return ["complex"];
  if (/^\s*(?:\\left)?\([^()=]*,[^()=]*\)\s*$/.test(operand)) return ["vector"];
  if (letters.size === 0) return ["number"];
  if (/<|>|\\[lg]e\b|\\leq|\\geq/.test(operand)) return ["inequality"];
  if (/^\s*(?:y|[a-zA-Z]\s*(?:\\left)?\(\s*[a-zA-Z]\s*(?:\\right)?\))\s*=/.test(operand)) return ["function"];
  if (/=/.test(operand)) return letters.size === 1 ? ["equation"] : ["relation"];
  return ["function"];
}

/** What is being worked on: every kind of thing it is, the likeliest to be meant first, and what it says. */
export interface About {
  kinds: Kind[];
  latex: string;
}
export function aboutIn(scene: Scene, blocks: Block[], selectedId: string | null): About {
  const kinds: Kind[] = [];
  const selected = blocks.find((b) => b.id === selectedId);
  const graph = selected?.type === "graph" ? selected : undefined;
  if (graph) {
    kinds.push("graph");
    if (curvesOn(graph).length > 1) kinds.push("curves");
    if (graph.content.items.some(isMark)) kinds.push("marked");
  }
  if (selected?.type === "table") kinds.push("table");
  if (dataOn(blocks, selectedId)?.isCurrent) kinds.push("data");
  if (selected?.type === "visualisation") kinds.push(selected.content.figure.kind === "area" || selected.content.figure.kind === "revolution" ? "area" : "solid");
  // A solid that was drawn on its own has no formula to work on.
  const line = scene.line === null ? undefined : scene.entries[scene.line];
  const now = scene.current === null ? undefined : scene.entries[scene.current];
  if (line && !kinds.includes("solid")) kinds.push(...kindsOfLine(line.latex, line.operand, line.origin?.operation ?? null));
  if (now && now !== line && !kinds.includes("solid")) kinds.push(...kindsOfLine(now.latex, now.operand, now.origin?.operation ?? null));
  if (scene.drawn.length === 2 || scene.entries.filter((e) => !e.isDrawn && lettersIn(e.operand).size > 0 && !e.origin).length >= 2) kinds.push("pair");
  return { kinds: kinds.length > 0 ? [...new Set(kinds)] : ["empty"], latex: (now ?? line)?.operand ?? "" };
}

export interface Completion {
  say: string;
  /** It ends where something still has to be written, such as a number. */
  isOpen: boolean;
  /** What to show in place of the whole line, for one that only changes its last word. */
  label?: string;
}

/** Written as someone would say them, those most often wanted first. "…" stands for what is still to be written. */
const PHRASES: Record<Kind, string[]> = {
  function: [
    "Plot this", "Differentiate this", "Find the roots", "Find the turning points", "Integrate this", "Integrate this from 0 to …", "Factorise this", "Expand this", "Simplify this", "Complete the square",
    "Find the tangent at x = …", "Find the normal at x = …", "Find the gradient at x = …", "Find the intercepts", "Find where it crosses the x axis", "Find where it crosses the y axis", "Find the highest point", "Find the lowest point", "Find the domain", "Find the range", "Find the asymptotes",
    "Find the points of inflection", "Find the second derivative", "Find where it is increasing", "Find where it is decreasing", "Find the limit as x tends to …", "Find the area under it from 0 to …", "Show the area under it from 0 to …", "Show the steps for differentiating this", "Is it even or odd", "Is it continuous",
    "Make a table from 0 to 10", "Substitute x = …", "Shift it up by …", "Reflect it in the x axis", "Stretch it vertically by a factor of …", "Split it into partial fractions", "Rotate it about the x axis from 0 to …", "Mark the turning points on the graph", "Mark the roots on the graph", "Compare it with …",
  ],
  equation: ["Solve this", "Plot this", "Factorise this", "Expand this", "Simplify this", "Complete the square", "Add … to both sides", "Subtract … from both sides", "Divide both sides by …"],
  relation: ["Plot this", "Make y the subject", "Make x the subject", "Differentiate this implicitly", "Substitute x = …", "Simplify this"],
  inequality: ["Solve this", "Add … to both sides"],
  number: ["Show it as a decimal", "Show it as a percentage", "Show it as a fraction", "Show more decimal places", "Round it to 2 decimal places", "Round it to 3 significant figures", "Give the exact answer", "Work this out"],
  matrix: ["Find the determinant", "Find the inverse", "Find the eigenvalues", "Find the eigenvectors", "Transpose this", "Find the rank", "Find the trace"],
  vector: ["Find the magnitude", "Find the unit vector", "Find the distance between these", "Find the angle between these"],
  complex: ["Show it on an Argand diagram", "Find the modulus", "Find the argument", "Find the conjugate", "Write it in polar form", "Simplify this"],
  derivative: ["Find where it is zero", "Show the working", "Plot the derivative", "Find the second derivative", "Evaluate it at x = …"],
  integral: ["Show the area", "Change the upper limit to …", "Change the limits to 0 and …", "Show it as a decimal"],
  tangent: ["Find the normal", "Find the turning points"],
  pair: ["Compare these two", "Find where they meet", "Find the area between them", "Plot both", "Solve these simultaneously"],
  graph: ["Make the graph bigger", "Zoom in", "Zoom out", "Zoom in on the turning points", "Zoom in on the roots", "Mark the roots", "Mark the turning points", "Add labels to the intercepts", "Hide the grid", "Show the grid", "Hide the axes", "Show x from 0 to 10", "Make the graph clearer", "Fit the graph", "Add … to the graph"],
  curves: ["Mark where they meet", "Zoom in around the intersection", "Remove the second curve", "Make the second curve green", "Find where they meet", "Find the area between them"],
  marked: ["Remove the marked points"],
  data: ["Find the mean", "Find the median", "Find the mode", "Find the range", "Find the standard deviation", "Find the variance", "Find the quartiles", "Summarise the data"],
  table: ["Make the table go up to 20", "Use smaller intervals", "Use bigger intervals", "Round the values to 2 decimal places", "Plot this", "Find the mean of the values"],
  area: ["Change the limits to 0 and 5", "Use 10 rectangles", "Find the shaded area"],
  solid: ["Find the volume", "Find the surface area", "Make it bigger", "Change the radius to 3", "Cut it in half"],
  empty: ["Plot x squared", "Solve x squared minus 4 equals 0", "Differentiate x cubed", "Draw a sphere with radius 4", "Find the mean of 4, 7 and 10", "Expand (x + 1)(x + 2)"],
};

/** Shapes and models, which can be drawn whatever is being worked on. */
const DRAWINGS = [
  "Draw a right-angled triangle", "Draw a circle with radius 3", "Draw a rectangle 6 by 4", "Draw a number line from 0 to 10", "Draw a triangle with sides 3, 4 and 5", "Draw a triangle ABC with AB = 5, BC = 4 and angle ABC = 60", "Draw a square with side …", "Draw a regular hexagon",
  "Draw an isosceles triangle", "Draw an equilateral triangle", "Draw a parallelogram", "Draw a trapezium", "Draw two overlapping circles", "Draw a bar model with 4 parts", "Draw a Venn diagram", "Draw an area model for (x + 3)(x + 2)", "Draw a two-way table", "Draw a probability tree",
];
const MOVED = ["Reflect this in the y-axis", "Rotate this 90 degrees clockwise about the origin", "Enlarge this by scale factor 2 from the origin", "Translate this by (3, 2)"];
const TIDIED = ["Shade this", "Duplicate this", "Lock this", "Delete this"];
/** What can be done on a diagram, by what is chosen on it. */
const DIAGRAM: Record<Chosen, string[]> = {
  empty: [],
  nothing: ["Show all the angles", "Show the lengths", "Hide the measurements", "Hide the names", "Show the axes", "Hide the axes", "Hide the grid", "Show the grid", "Fit the diagram", "Use cm", "Delete everything"],
  triangle: ["Make this a right-angled triangle", "Show all the angles", "Calculate the area", "Draw the height", "Make this isosceles", "Make this equilateral", "Show the lengths", "Calculate the perimeter", "Draw the circumcircle", "Draw the incircle", "Find the centroid", ...MOVED, ...TIDIED],
  quadrilateral: ["Calculate the area", "Divide this into 4 equal parts", "Show the lengths", "Draw the diagonals", "Make this a square", "Make this a rectangle", "Make this a parallelogram", "Show all the angles", "Calculate the perimeter", ...MOVED, ...TIDIED],
  polygon: ["Calculate the area", "Make this regular", "Show the lengths", "Draw the diagonals", "Show all the angles", "Divide this into triangles", "Calculate the perimeter", ...MOVED, ...TIDIED],
  image: ["Compare this with the original", "Show the lengths", "Show all the angles", "Calculate the area", ...MOVED, ...TIDIED],
  circle: ["Set the radius to …", "Calculate the area", "Calculate the circumference", "Draw a radius", "Divide this into 4 equal parts", ...MOVED, ...TIDIED],
  side: ["Label this side as x", "Set the length to …", "Find the midpoint", "Draw the perpendicular bisector", "Calculate the length", "Find the gradient", "Make this horizontal", "Make this vertical"],
  sides: ["Make these two sides equal", "Make these parallel", "Make these perpendicular"],
  corner: ["Make these two sides equal", "Make these perpendicular"],
  shapes: ["Shade the intersection", "Shade the union", "Compare these", "Group these"],
  several: ["Group these", "Duplicate these", "Delete these"],
  point: ["Add a perpendicular from this point", "Show the coordinates", "Label this point P", "Delete this"],
  angle: ["Set the angle to …", "Bisect this angle", "Calculate the angle", "Label this angle θ"],
  divided: ["Shade 1 part", "Shade half of it", "Remove the shading", "Duplicate this"],
  "number-line": ["Mark 3 on the number line", "Show x > 2 on the number line", "Jump from 2 to 5", "Duplicate this"],
  other: ["Duplicate this", "Lock this", "Bring this to the front", "Delete this"],
};

/** Some only make sense of certain expressions. */
const NEEDS: Record<string, RegExp> = {
  "Expand this": /\(/,
  "Split it into partial fractions": /\\frac\{.+\}\{.*[a-zA-Z].*\}/,
  "Show it as a fraction": /\d\.\d/,
  "Show it as a decimal": /\\frac|\\sqrt|\\pi|\\ln|\\log|\\sin|\\cos|\\tan|(?<![a-z\\])e(?![a-z])/,
  "Show more decimal places": /\d\.\d|\\sqrt|\\pi|\\frac|e/,
};
const wordsOf = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** Small words people leave out or put in without meaning anything by it. */
const SMALL = new Set(["the", "a", "an", "it", "its", "this", "me", "please", "can", "you", "for"]);

/** How well what has been typed begins a phrase. Lower is better, and null is not at all. */
function fits(typed: string, phrase: string): number | null {
  const [t, p] = [typed.toLowerCase(), phrase.toLowerCase()];
  if (p.startsWith(t)) return 0;
  const [said, there] = [wordsOf(t).filter((w) => !SMALL.has(w)), wordsOf(p)];
  if (said.length === 0) return null;
  let at = 0;
  for (const [i, word] of said.entries()) {
    const isLast = i === said.length - 1 && !/\s$/.test(typed);
    const found = there.findIndex((w, k) => k >= at && (isLast ? w.startsWith(word) : w === word));
    if (found < 0) return null;
    at = found + 1;
  }
  return 1;
}

const MOST = 4;
const complete = (phrase: string): Completion => ({ say: phrase.split("…")[0]!, isOpen: phrase.includes("…") });

/** `chosen` is given while a diagram is being worked on. */
export function completionsFor(typed: string, { kinds, latex }: About, chosen: Chosen | null = null): Completion[] {
  const text = typed.trimStart();
  const onDiagram = chosen === null ? [] : [...DIAGRAM[chosen], ...(chosen === "empty" ? [] : DIAGRAM.nothing)];
  const of = (kind: Kind) => PHRASES[kind].filter((phrase) => NEEDS[phrase]?.test(latex) ?? true);
  const phrases = [...new Set([...onDiagram, ...kinds.flatMap(of), ...DRAWINGS])];
  if (chosen !== null && text.trim() === "") return [...onDiagram, ...DRAWINGS].slice(0, MOST).map(complete);
  if (text.trim() === "") {
    // One kind doesn't take every place when there are several.
    const [first, second] = [of(kinds[0]!), kinds[1] ? of(kinds[1]) : []];
    return [...new Set([...first.slice(0, second.length > 0 ? 2 : MOST), ...second, ...first])].slice(0, MOST).map(complete);
  }
  return phrases
    .map((phrase, i) => ({ phrase, i, rank: fits(text, phrase) }))
    .filter((x): x is typeof x & { rank: number } => x.rank !== null && x.phrase.toLowerCase() !== text.trim().toLowerCase())
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .slice(0, MOST)
    .map(({ phrase }) => complete(phrase))
    .filter(({ say }) => say.trim().toLowerCase() !== text.trim().toLowerCase());
}

export const everyDiagramPhrase = (): { chosen: Chosen; phrase: string }[] => [
  ...DRAWINGS.map((phrase) => ({ chosen: "empty" as const, phrase })),
  ...(Object.entries(DIAGRAM) as [Chosen, string[]][]).flatMap(([chosen, list]) => list.map((phrase) => ({ chosen, phrase }))),
];
export const everyPhrase = (): { kind: Kind; phrase: string }[] => (Object.entries(PHRASES) as [Kind, string[]][]).flatMap(([kind, list]) => list.map((phrase) => ({ kind, phrase })));
