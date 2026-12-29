import { DIMENSIONS, topOf, type Dimension } from "@/lib/math/solids";
import { figureLabel, formulaOf, readIntegral, readSum } from "@/lib/notebook/figure-definitions";
import { figureSchema, MOST_STRIPS, MOST_TERMS, SIZE, type Figure, type Shape, type Solid } from "@/lib/notebook/figures";
import { about, fromAngles, joined, toAngles } from "@/lib/space/placement";
import { workOut, type Calculate } from "@/lib/visualisation/worked";
import type { Amount, Cut, FigureChange } from "./figure-words";
import { fail, write } from "./planning";

/** Changes to a figure, made on plain data. Whatever can't be drawn is refused with a reason. */
export interface FigureEdit extends FigureChange {
  /** Turns a solid further about an axis through its middle. */
  turn?: { axis: "x" | "y" | "z"; degrees: number };
  /** How far a region has been turned, in degrees. */
  angle?: number;
}

/** The same figure of something else. Limits written with it are used too. */
export function showing<F extends Figure>(figure: F, latex: string): F;
export function showing(figure: Figure, latex: string): Figure {
  switch (figure.kind) {
    case "summation": {
      const sum = readSum(latex) ?? fail(`$${latex}$ isn’t a sum that can be drawn.`);
      if (sum.to - sum.from >= MOST_TERMS) fail(`At most ${MOST_TERMS} terms can be drawn.`);
      return { ...figure, ...sum, shown: null };
    }
    case "area": case "revolution": return { ...figure, ...(readIntegral(latex) ?? { expression: latex }) };
    case "surface": return { ...figure, expression: formulaOf(latex) };
    case "solid": case "form": return figure;
  }
}

/** Compared setting by setting, since the order they were written in means nothing. */
export const alike = (a: Figure, b: Figure): boolean =>
  a.kind === b.kind && Object.keys(b).every((key) => JSON.stringify(a[key as keyof Figure]) === JSON.stringify(b[key as keyof Figure]));

/** Checks a figure against its schema, which would otherwise quietly swap a value it doesn't allow for a usual one. */
function checked(figure: Figure): Figure {
  const parsed = figureSchema.safeParse(figure);
  return parsed.success && alike(figure, parsed.data) ? parsed.data : fail("That is outside what can be drawn.");
}

/** Works a figure out, to be sure that it can be drawn. */
export async function settled(figure: Figure, math: Calculate): Promise<Figure> {
  const { issue } = await workOut(figure, math);
  if (issue) fail(issue.message);
  if (figure.kind === "summation" && figure.view === "geometric") {
    const { term, index, from, to, infinite } = figure;
    const result = await math("series", { term, index, from, to, infinite });
    if (result.status === "done" && !result.value.arrangement) fail("There’s no picture made of shapes for this sum. There is one for $k$, for the odd numbers $2k-1$, for $k^2$ and for $(\\frac{1}{2})^k$, each starting at $k=1$.");
  }
  return figure;
}

// ----------------------------------------------------------------- solids

const a = (shape: Shape) => `A ${shape}`;
const joinedWords = (words: (string | number)[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
const nameOf = (shape: Shape, key: Dimension) => (DIMENSIONS[shape].find((d) => d.key === key)?.label ?? key).toLowerCase();

function sized(solid: Solid, given: Partial<Record<Dimension, number>>): Solid {
  // Every side of a cube is the same, whichever is named.
  const side = given.width ?? given.height ?? given.length;
  const sizes = solid.shape === "cube" && side !== undefined ? { width: side, ...(given.radius === undefined ? {} : { radius: given.radius }) } : given;
  const keys = Object.keys(sizes) as Dimension[];
  const unused = keys.filter((key) => !DIMENSIONS[solid.shape].some((d) => d.key === key));
  if (unused.length > 0) fail(`${a(solid.shape)} has no ${unused[0]}. It has a ${joinedWords(DIMENSIONS[solid.shape].map((d) => d.label.toLowerCase()))}.`);
  if (keys.some((key) => sizes[key]! < SIZE.min || sizes[key]! > SIZE.max)) fail(`Sizes can be from ${SIZE.min} to ${SIZE.max}.`);
  return { ...solid, ...sizes };
}
function cutAt(solid: Solid, cut: Cut | null): Solid {
  if (cut === null) return { ...solid, section: null };
  if (solid.shape === "plane") fail("A plane is flat, so there’s nothing to cut.");
  const top = topOf(solid);
  const section = cut === "middle" ? top / 2 : cut.at;
  if (section < 0 || section > top) fail(`The cut has to be between 0 and ${tidy(top)}, the height of the ${solid.shape}.`);
  return { ...solid, section };
}
const tidy = (value: number) => Number(value.toPrecision(6));

/** A solid with the sizes given. The rest are chosen, and `note` says what they are. */
export function newSolid(base: Solid, shape: Shape, sizes: Partial<Record<Dimension, number>>, cut: Cut | null): { figure: Figure; note: string | null } {
  const solid = sized({ ...base, shape }, sizes);
  const chosen = DIMENSIONS[shape].filter(({ key }) => sizes[key] === undefined);
  const names = joinedWords(chosen.map(({ key }) => nameOf(shape, key)));
  const values = joinedWords(chosen.map(({ key }) => solid[key]));
  const [first] = chosen;
  return {
    figure: checked(cutAt(solid, cut)),
    note: first ? `MathLab chose ${values} for its ${names}. To change ${chosen.length > 1 ? "one of them" : "it"}, write something like “make its ${nameOf(shape, first.key)} 5”.` : null,
  };
}

// ---------------------------------------------------------------- changes

type Key = keyof FigureEdit;
const HAS: Record<Figure["kind"], Key[]> = {
  summation: ["terms", "view", "from", "to", "expression"],
  area: ["strips", "method", "from", "to", "expression"],
  solid: ["shape", "sizes", "scale", "cut", "turn"],
  revolution: ["axis", "angle", "cut", "from", "to", "expression"],
  surface: ["cut", "expression"],
  form: ["axis", "angle"],
};
const NAMES: Record<Key, string> = {
  shape: "shape", sizes: "sizes", scale: "sizes", cut: "cross-section", strips: "rectangles", method: "rectangles", from: "limits", to: "limits", axis: "axis", terms: "terms", view: "other view",
  expression: "function", turn: "angle", angle: "angle",
};
/** Only what was asked for, in the terms of this kind of figure: a sum's bars are its terms. */
function fitted(figure: Figure, change: FigureEdit): FigureEdit {
  if (figure.kind !== "summation" || !change.strips) return change;
  const { strips, method: _, ...rest } = change;
  return { ...rest, terms: strips };
}
const asked = (change: FigureEdit) => (Object.keys(change) as Key[]).filter((key) => change[key] !== undefined && !(key === "sizes" && Object.keys(change.sizes!).length === 0));
const lacking = (figure: Figure, change: FigureEdit): Key[] => asked(fitted(figure, change)).filter((key) => !HAS[figure.kind].includes(key));
export const suits = (figure: Figure, change: FigureEdit): boolean => lacking(figure, change).length === 0;
export const whatIn = (change: FigureEdit): string => NAMES[asked(change)[0] ?? "sizes"];

const amount = (given: Amount, now: number): number => ("to" in given ? given.to : given.times * now);
const whole = (value: number, what: string, most: number): number => {
  if (Math.round(value) < 1 || Math.round(value) > most) fail(`There can be from 1 to ${most} ${what}.`);
  return Math.round(value);
};
const wholeLimit = (text: string): number => (/^-?\d+$/.test(text) ? Number(text) : fail("The limits of a sum have to be whole numbers."));

const named = (label: string) => `${/^[aeiou]/i.test(label) ? "an" : "a"} ${label[0]!.toLowerCase()}${label.slice(1)}`;

/** The same figure with only what was asked for changed. */
export function edited(figure: Figure, given: FigureEdit): Figure {
  const change = fitted(figure, given);
  const [missing] = lacking(figure, change);
  if (missing) fail(`This is ${named(figureLabel(figure.kind))}, which has no ${NAMES[missing]} to change.`);
  const [from, to] = [change.from, change.to].map((json) => (json === undefined ? undefined : write(json)));
  const shown = change.expression === undefined ? figure : showing(figure, write(change.expression));
  switch (shown.kind) {
    case "summation": {
      const first = from === undefined ? shown.from : wholeLimit(from);
      const isEndless = to === "\\infty";
      const count = change.terms ? whole(amount(change.terms, shown.to - shown.from + 1), "terms", MOST_TERMS) : null;
      const last = count !== null ? first + count - 1 : to === undefined ? shown.to : isEndless ? first + 19 : wholeLimit(to);
      if (last < first) fail("The upper limit has to be at least the lower limit.");
      if (last - first >= MOST_TERMS) fail(`At most ${MOST_TERMS} terms can be drawn.`);
      const isMoved = first !== shown.from || last !== shown.to;
      return checked({ ...shown, from: first, to: last, infinite: to === undefined ? shown.infinite : isEndless, view: change.view ?? shown.view, shown: isMoved ? null : shown.shown });
    }
    case "area": {
      const strips = change.strips ? whole(amount(change.strips, shown.strips), "strips", MOST_STRIPS) : shown.strips;
      const isPlain = shown.method === "none" || (change.method === "rectangles" && shown.method === "trapezium");
      const method = change.method && change.method !== "rectangles" ? change.method : isPlain && (change.strips || change.method) ? "midpoint" : shown.method;
      const isMoved = from !== undefined || to !== undefined || change.expression !== undefined;
      return checked({ ...shown, from: from ?? shown.from, to: to ?? shown.to, strips, method, viewport: isMoved ? null : shown.viewport });
    }
    case "revolution": {
      const { cut } = change;
      const next = { ...shown, from: from ?? shown.from, to: to ?? shown.to, axis: change.axis ?? shown.axis, angle: change.angle ?? shown.angle };
      if (cut === undefined) return checked(next);
      if (cut === null || cut === "middle") return checked({ ...next, slice: cut === null ? null : 0.5 });
      const [low, high] = [Number(next.from), Number(next.to)];
      const at = (cut.at - low) / (high - low);
      return at >= 0 && at <= 1 ? checked({ ...next, slice: at }) : fail("It can be sliced anywhere between its limits, if they are plain numbers. Use the slider to choose where.");
    }
    case "surface": {
      const { cut } = change;
      if (cut === "middle") return checked({ ...shown, slice: { axis: "x", at: (shown.xRange[0] + shown.xRange[1]) / 2 } });
      return checked({ ...shown, slice: cut === undefined ? shown.slice : cut === null ? null : { axis: cut.axis ?? "z", at: cut.at } });
    }
    case "solid": {
      const shape = change.shape ?? shown.shape;
      const now = { ...shown, shape };
      const scaled = change.scale === undefined ? {} : Object.fromEntries(DIMENSIONS[shape].map(({ key }) => [key, tidy(now[key] * change.scale!)]));
      const sizes = Object.fromEntries(Object.entries(change.sizes ?? {}).map(([key, size]) => [key, tidy(amount(size, now[key as Dimension]))]));
      const next = sized(now, { ...scaled, ...sizes });
      const { turn } = change;
      if (turn) next.rotation = toAngles(joined(about(({ x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const)[turn.axis].slice() as [number, number, number], turn.degrees), fromAngles(shown.rotation))).map(tidy) as Solid["rotation"];
      if (change.cut !== undefined) return checked(cutAt(next, change.cut));
      // The cut keeps its place in proportion when the solid changes size.
      const section = shown.section === null || shape === "plane" ? null : tidy((shown.section / topOf(shown)) * topOf(next));
      return checked({ ...next, section });
    }
    case "form": return checked({ ...shown, axis: change.axis ?? shown.axis, angle: change.angle ?? shown.angle });
  }
}
