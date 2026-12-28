import { topOf, DIMENSIONS } from "@/lib/math/solids";
import { describeFigure, figureDefinitions, figureLabel, readIntegral, readSum } from "@/lib/notebook/figure-definitions";
import { MOST_TERMS, figureSchema, type Figure, type FigureOf, type Parameter } from "@/lib/notebook/figures";
import type { Block, BlockOf } from "@/lib/notebook/model";
import { homeCamera } from "@/lib/space/camera";
import { workOut, type WorkedFigure } from "@/lib/visualisation/worked";
import type { MathRunner } from "./executor";
import { CommandIssue, findBlock, resolve, type Reference, type ReferenceScope } from "./refs";
import type { ToolInput } from "./tools";

/** Turns requests about visualisations into figures. It works on plain figures and never touches the notebook. */

type Update = ToolInput<"update_visualisation">;
type SceneInput = Pick<Update, "view_from" | "show_axes" | "show_grid">;

export const visualisationBlock = (id: string, scope: ReferenceScope): BlockOf<"visualisation"> => {
  const block = findBlock(id, scope);
  if (block.type !== "visualisation") throw new CommandIssue(`${id} is not a visualisation. The create tools make one from an expression.`);
  return block;
};

const wholeNumber = (text: string, which: string): number => {
  const value = Number(text.trim());
  if (!Number.isInteger(value)) throw new CommandIssue(`The ${which} limit of a sum has to be a whole number.`);
  return value;
};

/** Sliders for letters, keeping the range of any that already have one. */
const withParameters = (given: Update["parameters"], current: Parameter[] = []): Parameter[] => {
  if (!given) return current;
  const next = given.map(({ symbol, value }) => {
    const known = current.find((p) => p.symbol === symbol) ?? { symbol, value, min: -5, max: 5 };
    return { ...known, value, min: Math.min(known.min, value), max: Math.max(known.max, value) };
  });
  return [...next, ...current.filter((p) => !next.some((n) => n.symbol === p.symbol))].slice(0, 6);
};

const sceneOf = ({ show_axes, show_grid, view_from }: SceneInput) => ({
  ...(show_axes === undefined ? {} : { showAxes: show_axes }),
  ...(show_grid === undefined ? {} : { showGrid: show_grid }),
  ...(view_from === "usual" ? { camera: null } : {}),
});
/** A named direction needs to know how big the scene is, so it is applied once the figure is worked out. */
function seenFrom(figure: Figure, worked: WorkedFigure, from: SceneInput["view_from"]): Figure {
  return !from || from === "usual" || !worked.space || !("camera" in figure) ? figure : { ...figure, camera: homeCamera(worked.space.bounds, 1.6, from) };
}

/** Compared setting by setting, since the order they were written in means nothing. */
const alike = (a: Figure, b: Figure): boolean =>
  a.kind === b.kind && Object.keys(b).every((key) => JSON.stringify(a[key as keyof Figure]) === JSON.stringify(b[key as keyof Figure]));

/** Checks a figure against its schema, which would otherwise quietly replace a bad value with a usual one. */
function checked<F extends Figure>(figure: F): F {
  const parsed = figureSchema.safeParse(figure);
  if (!parsed.success) throw new CommandIssue(parsed.error.issues.map((i) => i.message).join("; "));
  if (!alike(figure, parsed.data)) throw new CommandIssue("One of the values is outside what can be drawn.");
  return parsed.data as F;
}

/** A function together with limits, from an integral, a figure or the limits given. */
function region(ref: Reference, given: { from?: string; to?: string }, scope: ReferenceScope) {
  const integral = readIntegral(ref.latex);
  const sourceId = ref.sources[0]?.blockId;
  const source = sourceId ? scope.getBlock(sourceId) : null;
  const figure = source?.type === "visualisation" && (source.content.figure.kind === "area" || source.content.figure.kind === "revolution") ? source.content.figure : null;
  const from = given.from ?? integral?.from ?? figure?.from;
  const to = given.to ?? integral?.to ?? figure?.to;
  if (from === undefined || to === undefined) throw new CommandIssue("Both limits are needed. If the person gave none, choose ones that show the region well, such as where the curve meets the axis, and say which you chose.");
  return { expression: integral?.expression ?? ref.latex, from, to, parameters: figure?.parameters ?? [] };
}

export const createFigure = {
  create_summation(input: ToolInput<"create_summation">, scope: ReferenceScope): { figure: Figure; ref: Reference } {
    const ref = resolve(input.sum, scope);
    const parts = readSum(ref.latex);
    if (!parts) throw new CommandIssue(`${ref.latex} isn’t a single sum. Give one as \\sum_{k=1}^{10}k^2, starting at a whole number.`);
    const to = input.terms === undefined ? parts.to : parts.from + input.terms - 1;
    if (to - parts.from >= MOST_TERMS) throw new CommandIssue(`At most ${MOST_TERMS} terms can be drawn. Use fewer, and work out the whole sum with evaluate.`);
    const count = to - parts.from + 1;
    const shown = input.terms_added == null || input.terms_added >= count ? null : input.terms_added;
    const base = figureDefinitions.summation.create();
    return { ref, figure: checked({ ...base, ...parts, to, shown, view: input.view ?? (parts.infinite ? "partial-sums" : base.view), speed: input.speed ?? base.speed }) };
  },
  create_integral(input: ToolInput<"create_integral">, scope: ReferenceScope) {
    const ref = resolve(input.function, scope);
    const { parameters, ...rest } = region(ref, input, scope);
    const base = figureDefinitions.area.create();
    const method = input.method ?? (input.strips === undefined ? "none" : "midpoint");
    return { ref, figure: checked<Figure>({ ...base, ...rest, method, strips: input.strips ?? base.strips, parameters: withParameters(input.parameters, parameters) }) };
  },
  create_solid(input: ToolInput<"create_solid">) {
    const { shape, radius, height, width, length, position, rotation, cross_section } = input;
    const needed = DIMENSIONS[shape].filter(({ key }) => input[key] === undefined);
    // Asking for "a cylinder" is enough, but half of the sizes suggests one was missed.
    if (needed.length > 0 && needed.length < DIMENSIONS[shape].length) throw new CommandIssue(`A ${shape} also needs its ${needed.map((d) => d.label.toLowerCase()).join(" and ")}. Choose one if the person didn’t say, and tell them.`);
    const base = figureDefinitions.solid.create();
    const sizes = Object.fromEntries(Object.entries({ radius, height, width, length }).filter(([, v]) => v !== undefined));
    const figure = { ...base, shape, ...sizes, ...sceneOf(input), ...(position ? { position } : {}), ...(rotation ? { rotation } : {}), section: cross_section ?? null } as FigureOf<"solid">;
    return { ref: null, figure: checked<Figure>(cutWithin(figure)) };
  },
  create_revolution(input: ToolInput<"create_revolution">, scope: ReferenceScope) {
    const ref = resolve(input.function, scope);
    const { parameters, ...rest } = region(ref, input, scope);
    const base = figureDefinitions.revolution.create();
    return {
      ref,
      figure: checked<Figure>({
        ...base, ...rest, axis: input.axis ?? "x", angle: input.angle ?? base.angle, slice: input.slice === undefined ? base.slice : input.slice,
        parameters: withParameters(input.parameters, parameters), ...sceneOf(input),
      }),
    };
  },
  create_surface(input: ToolInput<"create_surface">, scope: ReferenceScope) {
    const ref = resolve(input.function, scope);
    const base = figureDefinitions.surface.create();
    return {
      ref,
      figure: checked({
        ...base, expression: ref.latex, xRange: (input.x_range as [number, number]) ?? base.xRange, yRange: (input.y_range as [number, number]) ?? base.yRange,
        parameters: withParameters(input.parameters), ...sceneOf(input),
      }) as Figure,
    };
  },
};

function cutWithin(figure: FigureOf<"solid">): FigureOf<"solid"> {
  if (figure.section === null) return figure;
  if (figure.shape === "plane") throw new CommandIssue("A plane is flat, so it has no cross-section.");
  if (figure.section > topOf(figure)) throw new CommandIssue(`The cut has to be between 0 and ${topOf(figure)}, the height of the ${figure.shape}.`);
  return figure;
}

const SETTINGS: Record<Figure["kind"], (keyof Update)[]> = {
  summation: ["expression", "from", "to", "infinite", "view", "terms_added", "speed"],
  area: ["expression", "from", "to", "method", "strips", "parameters", "show_grid"],
  solid: ["shape", "radius", "height", "width", "length", "position", "rotation", "cross_section", "view_from", "show_axes", "show_grid"],
  revolution: ["expression", "from", "to", "axis", "angle", "slice", "parameters", "view_from", "show_axes", "show_grid"],
  surface: ["expression", "x_range", "y_range", "parameters", "view_from", "show_axes", "show_grid"],
  form: ["radius", "height", "axis", "angle", "view_from", "show_axes", "show_grid"],
};

/** The same figure with only what was asked for changed. */
export function changeFigure(figure: Figure, input: Update, scope: ReferenceScope): Figure {
  const { block_id: _, title: __, ...changes } = input;
  const wrong = (Object.keys(changes) as (keyof Update)[]).filter((key) => changes[key as keyof typeof changes] !== undefined && !SETTINGS[figure.kind].includes(key));
  if (wrong.length > 0) throw new CommandIssue(`This is a ${figureLabel(figure.kind).toLowerCase()}, which has no ${wrong.join(" or ")}. It has: ${SETTINGS[figure.kind].join(", ")}.`);
  const expression = input.expression === undefined ? undefined : resolve(input.expression, scope).latex;
  switch (figure.kind) {
    case "summation": {
      const parts = expression === undefined ? null : readSum(expression);
      const from = input.from === undefined ? (parts?.from ?? figure.from) : wholeNumber(input.from, "lower");
      const endless = input.to !== undefined && /^\+?\\?infty$|^∞$/.test(input.to.trim());
      const to = input.to === undefined || endless ? (parts?.to ?? figure.to) : wholeNumber(input.to, "upper");
      if (to < from) throw new CommandIssue("The upper limit has to be at least the lower limit.");
      if (to - from >= MOST_TERMS) throw new CommandIssue(`At most ${MOST_TERMS} terms can be drawn. Use a smaller range, and work out the whole sum with evaluate.`);
      const next = {
        ...figure, from, to, term: parts?.term ?? expression ?? figure.term, index: parts?.index ?? figure.index,
        infinite: input.infinite ?? (endless || (parts?.infinite ?? figure.infinite)), view: input.view ?? figure.view, speed: input.speed ?? figure.speed,
      };
      const changed = next.from !== figure.from || next.to !== figure.to || next.term !== figure.term;
      // A changed sum is shown whole, unless a number of terms was asked for.
      const shown = input.terms_added === undefined ? (changed ? null : figure.shown) : input.terms_added;
      return checked({ ...next, shown: shown === null || shown >= to - from + 1 ? null : shown });
    }
    case "area":
    case "revolution": {
      const integral = expression === undefined ? null : readIntegral(expression);
      const shared = {
        expression: integral?.expression ?? expression ?? figure.expression, from: input.from ?? integral?.from ?? figure.from, to: input.to ?? integral?.to ?? figure.to,
        parameters: withParameters(input.parameters, figure.parameters),
      };
      if (figure.kind === "revolution") {
        return checked({ ...figure, ...shared, axis: input.axis ?? figure.axis, angle: input.angle ?? figure.angle, slice: input.slice === undefined ? figure.slice : input.slice, ...sceneOf(input) });
      }
      const method = input.method ?? (input.strips !== undefined && figure.method === "none" ? "midpoint" : figure.method);
      const moved = shared.from !== figure.from || shared.to !== figure.to || shared.expression !== figure.expression;
      return checked({ ...figure, ...shared, method, strips: input.strips ?? figure.strips, viewport: moved ? null : figure.viewport, showGrid: input.show_grid ?? figure.showGrid });
    }
    case "solid": {
      const shape = input.shape ?? figure.shape;
      const unused = (["radius", "height", "width", "length"] as const).filter((key) => input[key] !== undefined && !DIMENSIONS[shape].some((d) => d.key === key));
      if (unused.length > 0) throw new CommandIssue(`A ${shape} has no ${unused.join(" or ")}. It has: ${DIMENSIONS[shape].map((d) => d.key).join(", ")}.`);
      const next = {
        ...figure, shape, radius: input.radius ?? figure.radius, height: input.height ?? figure.height, width: input.width ?? figure.width, length: input.length ?? figure.length,
        position: (input.position ?? figure.position) as FigureOf<"solid">["position"], rotation: (input.rotation ?? figure.rotation) as FigureOf<"solid">["rotation"], ...sceneOf(input),
      };
      if (input.cross_section !== undefined) return checked(cutWithin({ ...next, section: input.cross_section }));
      // The cut keeps its place in proportion when the solid changes size.
      const section = figure.section === null || shape === "plane" ? null : Number(((figure.section / topOf(figure)) * topOf(next)).toPrecision(6));
      return checked({ ...next, section });
    }
    case "surface":
      return checked({
        ...figure, expression: expression ?? figure.expression, xRange: (input.x_range as [number, number]) ?? figure.xRange, yRange: (input.y_range as [number, number]) ?? figure.yRange,
        parameters: withParameters(input.parameters, figure.parameters), ...sceneOf(input),
      });
    case "form":
      return checked({ ...figure, radius: input.radius ?? figure.radius, height: input.height ?? figure.height, axis: input.axis ?? figure.axis, angle: input.angle ?? figure.angle, ...sceneOf(input) });
  }
}

/** Works a figure out, or explains why it can't be drawn as asked. */
export async function settled(figure: Figure, math: MathRunner, from?: SceneInput["view_from"]): Promise<{ figure: Figure; report: Record<string, unknown> }> {
  const worked = await workOut(figure, math);
  if (worked.issue) throw new CommandIssue(worked.issue.message);
  if (figure.kind === "summation" && figure.view === "geometric" && worked.data.shapes_available !== true) {
    throw new CommandIssue("There is no geometric arrangement for this sum. Those there are: k, odd numbers 2k−1, k², and (1/2)^k, each from k = 1. Offer terms or partial-sums instead.");
  }
  return { figure: seenFrom(figure, worked, from), report: { shows: describeFigure(figure), worked_out: worked.data } };
}

/** An identical figure already on the page, which a second one would only repeat. */
export const sameFigure = (figure: Figure, blocks: Block[]): Block | undefined =>
  blocks.find((b) => b.type === "visualisation" && alike(b.content.figure, figure));

export const stepped = (figure: Figure, by: 1 | -1): Figure => {
  if (figure.kind !== "summation") throw new CommandIssue("Only a sum has steps. Use update_visualisation to change this one.");
  const count = figure.to - figure.from + 1;
  const next = (figure.shown ?? count) + by;
  if (next < 0 || next > count) throw new CommandIssue(next < 0 ? "No terms have been added yet." : "All the terms have been added.");
  return { ...figure, shown: next === count ? null : next };
};
export const restarted = (figure: Figure): Figure => {
  switch (figure.kind) {
    case "summation": return { ...figure, shown: 0 };
    case "solid": return figure.section === null ? figure : { ...figure, section: 0 };
    case "revolution": return { ...figure, angle: 0 };
    case "area": return { ...figure, strips: 1 };
    case "surface": throw new CommandIssue("A surface has no animation.");
    case "form": return { ...figure, angle: 0 };
  }
};
