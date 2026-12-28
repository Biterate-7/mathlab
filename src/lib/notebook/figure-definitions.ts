import {
  FIGURE_HEIGHT,
  type Figure,
  type FigureKind,
  type FigureOf,
  type Visualisation,
} from "./figures";

/** What each kind of figure is called, how a new one starts, and what mathematics it stands for. */
interface FigureDefinition<K extends FigureKind> {
  label: string;
  hint: string;
  keywords: string[];
  create(): FigureOf<K>;
  /** The mathematics in it, as LaTeX, most basic first: a function, then its integral. */
  expressions(figure: FigureOf<K>): string[];
  /** One line on how it is set up, for commands, comparisons and exports. */
  describe(figure: FigureOf<K>): string;
}

const scene = { camera: null, showAxes: true, showGrid: true, showEdges: false };

/** Brackets a sum or difference that something is about to be applied to. */
export function grouped(latex: string): string {
  let depth = 0;
  const text = latex.trim();
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i]!;
    if ("({[".includes(c)) depth += 1;
    else if (")}]".includes(c)) depth -= 1;
    else if (depth === 0 && i > 0 && (c === "+" || c === "-")) return `\\left(${text}\\right)`;
  }
  return text;
}

/** The formula of f(x) = …, or the whole expression. */
export const formulaOf = (latex: string): string => {
  const at = latex.indexOf("=");
  return at >= 0 ? latex.slice(at + 1).trim() : latex.trim();
};

export const sumLatex = (f: Pick<FigureOf<"summation">, "term" | "index" | "from" | "to" | "infinite">, to: number | string = f.infinite ? "\\infty" : f.to): string =>
  `\\sum_{${f.index}=${f.from}}^{${to}}${grouped(f.term)}`;

const variableIn = (latex: string): string => /^\s*[a-zA-Z]\s*(?:\\left)?\(\s*([a-zA-Z])\s*(?:\\right)?\)\s*=/.exec(latex)?.[1] ?? "x";
export const integralLatex = (f: Pick<FigureOf<"area">, "expression" | "from" | "to">): string =>
  `\\int_{${f.from}}^{${f.to}}${grouped(formulaOf(f.expression))}\\,d${variableIn(f.expression)}`;

const settingsOf = (parameters: { symbol: string; value: number }[]) => (parameters.length > 0 ? `, with ${parameters.map((p) => `${p.symbol} = ${p.value}`).join(", ")}` : "");
const METHOD = {
  none: "the region only", left: "left rectangles", right: "right rectangles", midpoint: "midpoint rectangles", trapezium: "trapeziums",
} as const;
const VIEW = { terms: "bars, one for each term", "partial-sums": "the running total", geometric: "a geometric arrangement" } as const;

export const figureDefinitions: { [K in FigureKind]: FigureDefinition<K> } = {
  summation: {
    label: "Summation",
    hint: "Watch a sum add up, term by term",
    keywords: ["sum", "sigma", "series", "sequence", "visualise", "partial"],
    create: () => ({ kind: "summation", term: "k", index: "k", from: 1, to: 10, infinite: false, view: "terms", shown: null, speed: 2 }),
    expressions: (f) => (f.term.trim() ? [sumLatex(f), f.term] : []),
    describe: (f) =>
      `${f.infinite ? `infinite series, terms ${f.from} to ${f.to} drawn` : `${f.to - f.from + 1} terms`}, shown as ${VIEW[f.view]}${f.shown === null ? "" : `, ${f.shown} added so far`}`,
  },
  area: {
    label: "Integral",
    hint: "Area under a curve, and Riemann sums",
    keywords: ["area", "integral", "integration", "riemann", "rectangles", "trapezium", "visualise"],
    create: () => ({ kind: "area", expression: "x^2", from: "0", to: "2", method: "none", strips: 8, parameters: [], viewport: null, showGrid: true }),
    expressions: (f) => (f.expression.trim() ? [f.expression, integralLatex(f)] : []),
    describe: (f) => `from ${f.from} to ${f.to}, ${f.method === "none" ? METHOD.none : `${f.strips} ${METHOD[f.method]}`}${settingsOf(f.parameters)}`,
  },
  solid: {
    label: "3D solid",
    hint: "Cube, sphere, cylinder, cone or plane",
    keywords: ["3d", "sphere", "cube", "cylinder", "cone", "plane", "geometry", "volume", "solid"],
    create: () => ({ kind: "solid", shape: "sphere", radius: 2, height: 4, width: 3, length: 3, position: [0, 0, 0], rotation: [0, 0, 0], section: null, ...scene }),
    expressions: () => [],
    describe: (f) => {
      const sizes = { cube: `side ${f.width}`, cuboid: `length ${f.length}, width ${f.width}, height ${f.height}`, sphere: `radius ${f.radius}`, cylinder: `radius ${f.radius}, height ${f.height}`, cone: `radius ${f.radius}, height ${f.height}`, plane: `length ${f.length}, width ${f.width}` }[f.shape];
      const moved = f.position.some((v) => v !== 0) ? `, centred at (${f.position.join(", ")})` : "";
      const turned = f.rotation.some((v) => v !== 0) ? `, turned (${f.rotation.join(", ")}) degrees` : "";
      return `${f.shape} with ${sizes}${moved}${turned}${f.section === null ? "" : `, cut ${f.section} above its base`}`;
    },
  },
  revolution: {
    label: "Solid of revolution",
    hint: "Turn the region under a curve into a solid",
    keywords: ["rotate", "revolution", "revolve", "3d", "volume", "disc", "shell"],
    create: () => ({ kind: "revolution", expression: "\\sqrt{x}", from: "0", to: "4", axis: "x", angle: 360, slice: 0.5, parameters: [], placement: null, ...scene }),
    expressions: (f) => (f.expression.trim() ? [f.expression, integralLatex(f)] : []),
    describe: (f) => `region from ${f.from} to ${f.to} turned ${f.angle} degrees about the ${f.axis}-axis${settingsOf(f.parameters)}`,
  },
  surface: {
    label: "Surface",
    hint: "Plot z as a function of x and y",
    keywords: ["3d", "surface", "plot", "function"],
    create: () => ({ kind: "surface", expression: "\\sin(x)\\cos(y)", xRange: [-3, 3], yRange: [-3, 3], parameters: [], slice: null, placement: null, ...scene, showEdges: true }),
    expressions: (f) => (f.expression.trim() ? [f.expression] : []),
    describe: (f) => `x from ${f.xRange.join(" to ")}, y from ${f.yRange.join(" to ")}${f.slice ? `, sliced at ${f.slice.axis} = ${f.slice.at}` : ""}${settingsOf(f.parameters)}`,
  },
  form: {
    label: "Drawn shape",
    hint: "A curve, tube or solid made from paths",
    keywords: ["3d", "curve", "parametric", "path", "tube", "extrude", "loft", "sweep", "helix", "draw"],
    create: () => ({ kind: "form", made: "tube", paths: ["\\left(2\\cos\\left(t\\right),2\\sin\\left(t\\right),0.2t\\right),0\\le t\\le 6\\pi"], height: 2, radius: 0.2, axis: "y", angle: 360, placement: null, ...scene }),
    expressions: (f) => f.paths.filter((path) => path.trim() !== ""),
    describe: (f) => ({ curve: "curve in space", tube: `tube of radius ${f.radius} along a curve`, extrude: `outline raised by ${f.height}`, revolve: `profile turned ${f.angle} degrees about the ${f.axis}-axis`, blend: `${f.paths.length} outlines joined over a height of ${f.height}` })[f.made],
  },
};

type AnyDefinition = FigureDefinition<FigureKind>;
const definitionOf = (kind: FigureKind) => figureDefinitions[kind] as unknown as AnyDefinition;

export const figureLabel = (kind: FigureKind) => definitionOf(kind).label;
export const figureExpressions = (figure: Figure): string[] => definitionOf(figure.kind).expressions(figure);
export const describeFigure = (figure: Figure): string => `${definitionOf(figure.kind).describe(figure)}${"placement" in figure && figure.placement ? ", moved or turned by hand from where its equation puts it" : ""}`;
export const isFigureEmpty = (figure: Figure): boolean => figure.kind !== "solid" && figureExpressions(figure).length === 0;
/** Solids and surfaces need more height than a row of bars. */
const HEIGHTS: Partial<Record<FigureKind, number>> = { solid: 400, revolution: 400, surface: 420, form: 400 };
export const createVisualisation = (figure: Figure, title = ""): Visualisation => ({ title, height: HEIGHTS[figure.kind] ?? FIGURE_HEIGHT.default, figure });
export const newVisualisation = (kind: FigureKind): Visualisation => createVisualisation(definitionOf(kind).create());

// ---------------------------------------------------------- from equations

export type SumParts = Pick<FigureOf<"summation">, "term" | "index" | "from" | "to" | "infinite">;

/** The end of a bracketed or single-token group starting at `at`. */
function readGroup(text: string, at: number): { inner: string; end: number } | null {
  if (text[at] !== "{") {
    const token = /^(\\[a-zA-Z]+|.)/.exec(text.slice(at));
    return token ? { inner: token[0], end: at + token[0].length } : null;
  }
  let depth = 0;
  for (let i = at; i < text.length; i += 1) {
    if (text[i] === "{") depth += 1;
    if (text[i] === "}" && (depth -= 1) === 0) return { inner: text.slice(at + 1, i), end: i + 1 };
  }
  return null;
}

/** Reads _{…}^{…} in either order. */
function readLimits(text: string): { lower: string; upper: string; rest: string } | null {
  let rest = text.trimStart();
  const found: { lower?: string; upper?: string } = {};
  for (let i = 0; i < 2; i += 1) {
    const key = rest[0] === "_" ? "lower" : rest[0] === "^" ? "upper" : null;
    const group = key && readGroup(rest, 1);
    if (!key || !group) return null;
    found[key] = group.inner.trim();
    rest = rest.slice(group.end).trimStart();
  }
  return found.lower !== undefined && found.upper !== undefined ? { lower: found.lower, upper: found.upper, rest } : null;
}

/** Takes one pair of brackets from around the whole of an expression. */
export function unwrapped(latex: string): string {
  const text = latex.trim();
  const inner = /^\\left\(([\s\S]*)\\right\)$/.exec(text)?.[1] ?? /^\(([\s\S]*)\)$/.exec(text)?.[1];
  if (inner === undefined) return text;
  let depth = 0;
  for (const c of inner) {
    if (c === "(") depth += 1;
    if (c === ")" && (depth -= 1) < 0) return text;
  }
  return depth === 0 ? inner.trim() : text;
}

/** A letter for an upper limit, as in ∑ from 1 to n, starts out as this many terms. */
const USUAL_TERMS = 10;
const USUAL_SERIES = 20;

/** Splits ∑_{k=1}^{n} k² into its parts. Null for anything else, or when more follows an equals sign first. */
export function readSum(latex: string): SumParts | null {
  const text = latex.trim().replace(/=[^{}_^]*$/, "");
  const start = /^\\sum(?:\\limits)?/.exec(text);
  const limits = start && readLimits(text.slice(start[0].length));
  if (!limits || !limits.rest || /\\sum|\\int/.test(limits.rest)) return null;
  const lower = /^([a-zA-Z])\s*=\s*(-?\d+)$/.exec(limits.lower);
  if (!lower) return null;
  const [index, from] = [lower[1]!, Number(lower[2])];
  const infinite = /^\+?\\infty$/.test(limits.upper);
  const numeric = /^-?\d+$/.test(limits.upper) ? Number(limits.upper) : null;
  if (!infinite && numeric === null && !/^[a-zA-Z]$/.test(limits.upper)) return null;
  const to = numeric ?? from + (infinite ? USUAL_SERIES : USUAL_TERMS) - 1;
  if (to < from) return null;
  const term = unwrapped(limits.rest.replace(/=[^=]*$/, "").trim());
  return { term, index, from, to, infinite };
}

/** Splits ∫_{0}^{2} x² dx into its parts. */
export function readIntegral(latex: string): { expression: string; from: string; to: string } | null {
  const start = /^\\int(?:\\limits)?/.exec(latex.trim());
  const limits = start && readLimits(latex.trim().slice(start[0].length));
  if (!limits) return null;
  const body = /^([\s\S]*?)(?:\\[,;:! ]|\s)*(?:\\differentialD|\\mathrm\{d\}|\\mathrm d|d)\s*([a-zA-Z])\s*(?:(?:=|\\approx)[\s\S]*)?$/.exec(limits.rest);
  if (!body?.[1]?.trim() || /\\int/.test(body[1])) return null;
  return { expression: unwrapped(body[1]), from: limits.lower, to: limits.upper };
}
