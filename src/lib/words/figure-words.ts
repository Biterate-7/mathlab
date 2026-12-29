import { headOf } from "@/lib/math/mathjson";
import type { Dimension } from "@/lib/math/solids";
import type { MathJson } from "@/lib/math/types";
import type { AreaMethod, Shape, Summation } from "@/lib/notebook/figures";
import type { InterpretOptions, Target } from "./interpret";
import { aboutOf, FIND, MAKE, modifiers, numberIn, numberOf, one, read, tail } from "./phrases";

/** Pictures asked for in words, and changes to one that is already on the page. */

/** A size to have, or a number of times the present one. */
export type Amount = { to: number } | { times: number };
type Axis = "x" | "y" | "z";
/** Where a solid is cut. "middle" is halfway up. */
export type Cut = { at: number; axis: Axis | null } | "middle";

export interface FigureChange {
  shape?: Shape;
  sizes?: Partial<Record<Dimension, Amount>>;
  /** Every size at once. */
  scale?: number;
  cut?: Cut | null;
  strips?: Amount;
  /** "rectangles" is whichever kind there are already. */
  method?: AreaMethod | "rectangles";
  /** Limits, one or both. */
  from?: MathJson;
  to?: MathJson;
  axis?: "x" | "y";
  terms?: Amount;
  view?: Summation["view"];
  /** What is drawn. */
  expression?: MathJson;
}

export type FigureAction =
  | { do: "solid"; shape: Shape; sizes: Partial<Record<Dimension, number>>; cut: Cut | null }
  /** The region under a curve. Limits that weren't given are chosen. */
  | { do: "area"; from: MathJson | null; to: MathJson | null; method: AreaMethod; strips: number | null; target: Target }
  /** Turns a region into a solid, or a solid that is already there about an axis. */
  | { do: "revolve"; axis: Axis | null; degrees: number | null; from: MathJson | null; to: MathJson | null; target: Target }
  | { do: "surface"; target: Target }
  /** Whatever picture suits it. */
  | { do: "picture"; view: Summation["view"] | null; target: Target }
  | { do: "change-figure"; change: FigureChange }
  | { do: "play"; isPlaying: boolean };

type Answer = FigureAction | "unclear" | null;
type Ask = (text: string, options: InterpretOptions) => Answer;

const pattern = (source: string) => new RegExp(source, "i");

// ------------------------------------------------------------------ sizes

const SHAPES: [string, Shape][] = [
  ["cuboid|box|rectangular (?:prism|box|block)", "cuboid"], ["cube|dice", "cube"], ["sphere|ball|globe", "sphere"], ["cylinder", "cylinder"], ["cone", "cone"], ["plane", "plane"],
];
const SHAPE = `(?:${SHAPES.map(([names]) => names).join("|")})`;
const shapeOf = (name: string): Shape => SHAPES.find(([names]) => pattern(`^(?:${names})$`).test(name))![1];

const DIMENSION = "(?:base )?(radius|diameter|height|width|length|depth|breadth|sides?(?: lengths?)?|edges?(?: lengths?)?)";
const ACROSS: Record<string, Dimension> = { tall: "height", high: "height", wide: "width", deep: "width", long: "length" };
const UNITS = /\s*(?:units?|cm|centimet(?:re|er)s?|m|met(?:re|er)s?|mm|inch(?:es)?)$/i;
const lengthIn = (text: string, options: InterpretOptions): number | null => {
  const value = numberIn(text.trim().replace(UNITS, ""), options);
  return value !== null && value > 0 ? value : null;
};
const dimensionOf = (name: string): { key: Dimension; factor: number } => {
  const n = name.toLowerCase();
  if (n === "diameter") return { key: "radius", factor: 0.5 };
  return { key: n === "radius" || n === "height" || n === "length" ? n : "width", factor: 1 };
};

const CLAUSES = /\s*,\s*(?:and\s+)?|\s+(?:with|having)\s+|\s+and\s+(?!(?:a|one|three) (?:half|quarters?)\b)|\s+(?=(?:cut|sliced)\b)|(?<=\d)\s+(?=(?:base )?(?:radius|diameter|height|width|length|depth)\b(?: of| is| =)? ?\d)/i;
/** "Radius 4 and height 6", "3 by 4 by 5", "6 tall", "cut in half". Null if any of it is something else. */
function sizesIn(text: string, options: InterpretOptions): { sizes: Partial<Record<Dimension, number>>; cut: Cut | null } | null {
  const sizes: Partial<Record<Dimension, number>> = {};
  let cut: Cut | null = null;
  for (const clause of text.split(CLAUSES).map((c) => c.trim().replace(/^(?:with|having|and)\s+/i, "")).filter(Boolean)) {
    let m: RegExpExecArray | null;
    const named = pattern(`^(?:(?:an?|the|its|of|whose) )*${DIMENSION}(?: (?:of|to|is|are|equals|equal to|be|being|should be|=))* (.+)$`).exec(clause);
    const before = named ? null : pattern(`^(?:of )?(.+?) (?:in |for )?(?:the )?${DIMENSION}$`).exec(clause);
    if (named || before) {
      const { key, factor } = dimensionOf(named ? named[1]! : before![2]!);
      const value = lengthIn(named ? named[2]! : before![1]!, options);
      if (value === null) return null;
      sizes[key] = value * factor;
    } else if ((m = /^(.+?) (tall|high|wide|long|deep)$/i.exec(clause))) {
      const value = lengthIn(m[1]!, options);
      if (value === null) return null;
      sizes[ACROSS[m[2]!.toLowerCase()]!] = value;
    } else if ((m = /^(?:of |measuring )?(.+?) (?:by|x) (.+?)(?: (?:by|x) (.+))?$/i.exec(clause))) {
      const [length, width, height] = [m[1]!, m[2]!, m[3]].map((n) => (n === undefined ? undefined : lengthIn(n, options)));
      if (length === null || width === null || height === null) return null;
      Object.assign(sizes, { length, width }, height === undefined ? {} : { height });
    } else if (/^(?:cut|sliced)\b/i.test(clause)) {
      const where = cutIn(clause.replace(/^\S+\s*/, ""), options);
      if (!where) return null;
      cut = where;
    } else return null;
  }
  return { sizes, cut };
}

/** "In half", "at 2", "at height 2", "at x equals 1". Halfway if nothing is said. */
function cutIn(text: string, options: InterpretOptions): Cut | null {
  const t = tail(text).replace(/^(?:open|through|across)\b\s*/i, "").replace(/\s*\b(?:above|from) (?:the|its) (?:base|bottom)$|\s+up$/i, "");
  if (t === "" || /^(?:in half|in two|(?:through |in |at )?(?:the )?middle|half ?way|down the middle)$/i.test(t)) return "middle";
  const [, axis, value] = /^(?:(?:at|where|when) )?(?:an? |the )?(?:height (?:of )?)?(?:([xyz]) (?:equals|is|=) )?(.+)$/i.exec(t) ?? [];
  const at = value === undefined ? null : numberIn(value.replace(UNITS, ""), options);
  return at === null ? null : { at, axis: (axis?.toLowerCase() as Axis | undefined) ?? null };
}

// ----------------------------------------------------------------- strips

const KIND = "(?:(?:sub ?)?intervals?|rectangles?|strips?|bars?|boxes|trapezi(?:ums?|a)|trapezoids?|slices?)";
const SIDE = "(left|right|mid ?points?|middle)(?:[- ]hand)?";
const methodOf = (side: string | undefined, kind: string): AreaMethod =>
  /^trap/i.test(kind) ? "trapezium" : /^left/i.test(side ?? "") ? "left" : /^right/i.test(side ?? "") ? "right" : "midpoint";
const RULE = pattern(`(?:the )?(?:(trapezi(?:um|a)l?|trapezoid(?:al)?|mid ?point) (?:rule|method|sums?|approximation)|(trapezi(?:ums|a)|trapezoids|mid ?points)|${SIDE} (?:rectangles?|strips?|bars?|end ?points?|sums?|rule|method))`);
const ruleIn = (m: RegExpExecArray): AreaMethod => methodOf(m[3], m[1] ?? m[2] ?? "");

/** Takes "with ten rectangles" or "using the trapezium rule" out of a text. */
function stripsIn(text: string, options: InterpretOptions): { rest: string; method: AreaMethod | null; strips: number | null } {
  for (const { index } of text.matchAll(/(?:^|\s+)(?:with|using|by|into|in|as|from)\b/gi)) {
    const counted = pattern(`^\\s*\\S+(?: only| just)? (.+?) (?:${SIDE} )?(${KIND})\\b`).exec(text.slice(index));
    const strips = counted && numberIn(counted[1]!, options);
    if (counted && strips !== null) return { rest: tail(text.slice(0, index) + text.slice(index + counted[0].length)), method: methodOf(counted[2], counted[3]!), strips };
  }
  const rule = pattern(`(?:^|\\s+)(?:with|using|by|as) ${RULE.source}`).exec(text);
  return rule ? { rest: tail(text.replace(rule[0], "")), method: ruleIn(rule), strips: null } : { rest: text, method: null, strips: null };
}

// ----------------------------------------------------------------- making

const solid: Ask = (text, options) => {
  const m = pattern(`^${MAKE} (?:an? |the |one |another )?(?:(?:new|3d|solid|three dimensional) )*(?:(.+?) )??(${SHAPE})\\b(.*)$`).exec(text);
  if (!m) return null;
  const parts = sizesIn(`${m[1] ?? ""} , ${m[3]!.trim().replace(/^of (?=\S)/i, "")}`, options);
  if (!parts) return "unclear";
  const shape = shapeOf(m[2]!);
  const { sizes, cut } = parts;
  // "A cuboid with sides of 3" has them all the same.
  if (shape === "cuboid" && sizes.width !== undefined && sizes.length === undefined && /\b(?:sides|edges)\b/i.test(text)) Object.assign(sizes, { length: sizes.width, height: sizes.height ?? sizes.width });
  return { do: "solid", shape, sizes, cut };
};

const SEE = "(?:visuali[sz]e|show(?: me)?|shade(?: in)?|draw(?: me)?|sketch|display|explore|fill in|picture|illustrate)";
const area: Ask = (text, options) => {
  const under = "(?:under(?:neath)?|beneath|below)";
  const m =
    pattern(`^(?:${SEE}|approximate|estimate) (?:the |an? )?(?:(?:area|region|space|part) (?:${under}|of)|${under})\\b(.*)$`).exec(text) ??
    pattern(`^(?:(?:${MAKE}|approximate|estimate|find|calculate|work out|do|use) )?(?:an? |the )?(?:(?:(left|right|mid ?point|trapezium|trapezoidal) )?riemann (?:sums?|approximation))(?: (?:for|of|under|on|to))?\\b(.*)$`).exec(text);
  if (m) {
    const side = m.length > 2 ? m[1] : undefined;
    const { rest, method, strips } = stripsIn(m.at(-1)!.trim(), options);
    const { rest: about, range } = modifiers(rest, options);
    const target = aboutOf(about, options);
    const isRiemann = m.length > 2 || /^(?:approximate|estimate)/i.test(text);
    return target ? { do: "area", from: range?.[0] ?? null, to: range?.[1] ?? null, method: method && !side ? method : isRiemann ? methodOf(side, side ?? "") : "none", strips, target } : "unclear";
  }
  const drawn = pattern(`^${MAKE} (.+?) (?:${SIDE} )?(${KIND}) (?:${under}|for|on|to)\\b(.*)$`).exec(text);
  const strips = drawn && numberIn(drawn[1]!, options);
  if (!drawn || strips === null) return null;
  const { rest, range } = modifiers(drawn[4]!.trim(), options);
  const target = aboutOf(rest, options);
  return target ? { do: "area", from: range?.[0] ?? null, to: range?.[1] ?? null, method: methodOf(drawn[2], drawn[3]!), strips, target } : "unclear";
};

const AXIS = /\s*\b(?:about|around|round|on)(?: the| its)? ([xyz])(?:[- ]axis)?\b/i;
const TURN = "(?:rotat|revolv|spin|spun|turn|sweep|swept|swung|swing)\\w*";
const HALFWAY = /\s*\b(?:only |just )?(?:(a )?quarter|half)(?:[- ]?way| of a| a)?(?: (?:turn|circle|rotation|round|around))?\b(?! ?x)/i;
const FULLY = /\s*\b(?:(?:a |one )?(?:full|complete|whole) (?:turn|circle|rotation|revolution)|all the way(?: round| around)?|completely)\b/i;

const revolve: Ask = (text, options) => {
  let rest: string | undefined;
  const isMade = pattern(`^(?:(?:${MAKE}|${FIND}) )?(?:a |the )?(?:solid|volume)\\b`).test(text) && pattern(`\\b(?:revolution|${TURN})\\b`).test(text);
  if (isMade) rest = text.replace(pattern(`^(?:(?:${MAKE}|${FIND}) )?(?:a |the )?(?:solid|volume)\\b`), "").replace(pattern(`\\b(?:of (?:the )?(?:solid )?(?:of )?revolution|(?:is |are |being |gets )?${TURN})\\b`), " ");
  else rest = pattern(`^(?:rotate|revolve|spin|turn|sweep|swing)\\b(.*)$`).exec(text)?.[1];
  if (rest === undefined) return null;
  const hasAxis = AXIS.exec(rest);
  if (hasAxis) rest = rest.replace(AXIS, "");
  let degrees: number | null = null;
  const said = /\s*\b(?:(?:by|through|for) )?(\S+(?: \S+){0,3}?) ?(?:degrees?|°)/i.exec(rest);
  const turned = said && numberIn(said[1]!.replace(/^(?:this|it|that)\s+/i, ""), options);
  if (said && turned !== null) [degrees, rest] = [turned, rest.replace(said[0], /^\s*(?:this|it|that)\s/i.test(said[1]! + " ") ? " this" : "")];
  else if (FULLY.test(rest)) [degrees, rest] = [360, rest.replace(FULLY, "")];
  else if (HALFWAY.test(rest)) [degrees, rest] = [/quarter/i.test(HALFWAY.exec(rest)![0]) ? 90 : 180, rest.replace(HALFWAY, "")];
  const intoSolid = /\s*\b(?:in)?to (?:make |form |give )?(?:a |the )?(?:3d |solid )?(?:solid|shape|volume)(?: of revolution)?\b/i;
  const isSolid = isMade || intoSolid.test(rest);
  // "Turn the page" isn't about a solid, and "turn it into a cone" is a change of shape.
  if (!isSolid && !hasAxis && degrees === null && !/^(?:rotate|revolve) (?:this|it|that)$/i.test(text)) return null;
  rest = rest.replace(intoSolid, "").replace(/\s+instead\b/i, "").trim().replace(/^(?:(?:when|if|made|formed|created|generated|got|from|by|for|of|using|with|you|we|i) )+/i, "");
  const { rest: about, range } = modifiers(rest, options);
  const region = about.replace(/^(?:the )?(?:region|area|space|part)(?: (?:under(?:neath)?|beneath|below|of|between))?(?: (?=\S)|$)/i, "").replace(/^(?:the|this) (?:solid|shape|figure|picture)$|^(?:when|if|by|from|of)$/i, "");
  const target = aboutOf(region, options);
  return target ? { do: "revolve", axis: (hasAxis?.[1]?.toLowerCase() as Axis | undefined) ?? null, degrees, from: range?.[0] ?? null, to: range?.[1] ?? null, target } : "unclear";
};

const VIEWS: [RegExp, Summation["view"]][] = [[/^(?:running|partial|cumulative)/i, "partial-sums"], [/^geometric|^shapes?/i, "geometric"], [/^(?:bars?|terms|blocks|columns)/i, "terms"]];
const VIEW = "((?:running|cumulative) totals?|(?:partial|cumulative) sums?|bars?|blocks|columns|terms|geometric(?:al|ally)?(?: (?:picture|arrangement|view|pattern|shapes?|form))?|shapes)";
const viewOf = (name: string): Summation["view"] => VIEWS.find(([p]) => p.test(name))![1];

const picture: Ask = (text, options) => {
  const surface =
    pattern(`^(?:${MAKE}|graph) (?:an? |the )?(?:(?:3d|three dimensional) )?(?:surface|3d (?:graph|plot))(?: (?:of|for|from|given by|with|where))*\\b(.*)$`).exec(text) ??
    pattern(`^(?:${MAKE}|graph) (.+?) (?:(?:as|like) an? (?:3d )?surface|in (?:3d|three dimensions))$`).exec(text);
  if (surface) {
    const target = aboutOf(surface[1]!, options);
    return target ? { do: "surface", target } : "unclear";
  }
  const as = pattern(`^(.*?)(?: (?:as|with|using|by)(?: an?| the| its)? ${VIEW})?$`);
  const [, shown] = /^(?:visuali[sz]e|illustrate|picture)\b(.*)$/i.exec(text) ?? [];
  if (shown !== undefined) {
    const [, words, view] = as.exec(shown.trim())!;
    const target = aboutOf(words!, options);
    return target ? { do: "picture", view: view ? viewOf(view) : null, target } : "unclear";
  }
  const sum = /^(?:show|draw|display|animate)(?: me)? (?:how )?((?:this|the|that|an?) (?:(?:infinite|geometric|arithmetic) )*(?:sum|series|summation)\b.*?)(?: adds up)?$/i.exec(text);
  if (!sum) return null;
  const [, words, view] = as.exec(sum[1]!)!;
  const isThis = /^(?:this|the|that) (?:(?:infinite|geometric|arithmetic) )*(?:sum|series|summation)$/i.test(words!);
  const readings = isThis ? null : read(words!.replace(/\b(?:series|summation)\b/i, "sum"), options);
  // "Show me the sum of 3 and 4" is only an addition.
  if (!isThis && headOf(readings?.[0]?.json ?? 0) !== "Sum") return null;
  return { do: "picture", view: view ? viewOf(view) : null, target: readings ? { ref: "math", readings } : { ref: "current" } };
};

// --------------------------------------------------------------- changing

const ALTER = "(?:change|set|make|use|try|have|give|put|switch|turn|increase|decrease|reduce|raise|lower|go|do|show|draw|add up|add|split|divide|cut|extend|stretch|move|take|start|run|adjust|alter|update|convert|swap|double|halve|triple|quadruple)";
const IT = `(?:it|this|that|them|the (?:figure|picture|solid|shape|sum|area|integral|visuali[sz]ation|${SHAPE.slice(3, -1)}))`;
const TIMES: Record<string, number> = { double: 2, twice: 2, halve: 0.5, half: 0.5, triple: 3, quadruple: 4 };

/** "Fifty", "twice as many", "more". */
function amountIn(text: string, options: InterpretOptions): Amount | null {
  const t = text.trim().toLowerCase().replace(/^(?:only|just|exactly|about|around) /, "");
  const [, times] = /^(double|twice|half|triple)(?: the| as many| that many)?(?: number(?: of)?)?$/.exec(t) ?? [];
  if (times) return { times: TIMES[times]! };
  if (/^(?:(?:even |a lot |many )?more|extra)$/.test(t)) return { times: 2 };
  if (/^(?:(?:even |a lot |many )?(?:fewer|less))$/.test(t)) return { times: 0.5 };
  const [, n] = /^(.+?) times as many$/.exec(t) ?? [];
  const value = numberIn(n ?? t, options);
  return value === null || value <= 0 ? null : n ? { times: value } : { to: value };
}

function changeOf(text: string, options: InterpretOptions): FigureChange | null {
  const t = text.replace(/\s+instead$/i, "");
  const isInstead = t !== text;
  let m: RegExpExecArray | null;
  const counted = (words: string, what: string, side?: string): FigureChange | null => {
    const amount = amountIn(words, options);
    if (!amount) return null;
    if (/^terms/i.test(what)) return { terms: amount };
    // "Fifty strips" says nothing about which kind.
    return { strips: amount, ...(side || /^trap/i.test(what) ? { method: methodOf(side, what) } : /^rect/i.test(what) ? { method: "rectangles" } : {}) };
  };

  // How many.
  if ((m = pattern(`^(?:(?:now )?${ALTER} (?:me )?)?(?:${IT} )?(?:(?:to|into|with|have|use|using|up to|down to|be|by|as) )*(.+?) (?:(?:equal|thin|thinner) )?(?:${SIDE} )?(${KIND}|terms)$`).exec(t))) {
    const change = counted(m[1]!, m[3]!, m[2]);
    if (change) return change;
  }
  if ((m = pattern(`^${ALTER}(?: up| down)? (?:the )?(?:number of |amount of )?(${KIND}|terms) (?:(?:up |down )?to|by|be|=)? ?(.+)$`).exec(t))) {
    const change = counted(m[2]!, m[1]!);
    if (change) return change;
  }
  if ((m = pattern(`^(double|halve|triple|quadruple) (?:the )?(?:number of |amount of )?(${KIND}|terms)$`).exec(t))) return counted(m[1]!.replace(/halve/i, "half").replace(/quadruple/i, "4 times as many"), m[2]!);
  if (pattern(`^(?:hide|remove|delete|get rid of|take (?:away|out|off)|lose) (?:all )?(?:the |those |these )?${KIND}$`).test(t) && !/slices?$/i.test(t)) return { method: "none" };
  if ((m = pattern(`^(?:show|add|put in|draw|use|bring back) (?:the |some )?(rectangles|strips|trapezi(?:ums|a)|trapezoids)$`).exec(t))) return { method: /^trap/i.test(m[1]!) ? "trapezium" : "rectangles" };
  if ((m = pattern(`^(?:(?:${ALTER} )(?:${IT} )?(?:(?:to|with|using) )?)${RULE.source}$`).exec(t))) return { method: ruleIn(m) };

  // How big.
  if ((m = pattern(`^(double|halve|half|triple|quadruple) (?:the |its )${DIMENSION}(?: of ${IT})?$`).exec(t))) return { sizes: { [dimensionOf(m[2]!).key]: { times: TIMES[m[1]!.toLowerCase()]! } } };
  if ((m = pattern(`^make ${IT} (?:(twice|half|three times|(\\S+) times) as |(?:a (?:bit|little|lot) |much |even )?)(tall|high|wide|long|deep|big|large|small|taller|higher|wider|longer|deeper|bigger|larger|smaller|shorter|narrower)$`).exec(t))) {
    const word = m[3]!.toLowerCase();
    const isLess = /^(?:small|short|narrow)/.test(word);
    const isPlain = !/(?:er)$/.test(word);
    if (m[1] || !isPlain) {
      const times = !m[1] ? (isLess ? 2 / 3 : 1.5) : /^three/i.test(m[1]) ? 3 : m[2] ? numberIn(m[2], options) : TIMES[m[1].toLowerCase()]!;
      const key: Dimension | null = /^(?:tall|high|short)/.test(word) ? "height" : /^(?:wide|narrow|deep)/.test(word) ? "width" : /^long/.test(word) ? "length" : null;
      if (times) return key ? { sizes: { [key]: { times } } } : { scale: m[1] && isLess ? 1 / times : times };
    }
  }
  if ((m = pattern(`^${ALTER}(?: up| down)? (?:${IT} )?(?:(?:so )?(?:that )?(?:it has|have|with|to|be|to be|an?) )*(.+)$`).exec(t)) || (m = /^(its .+? should be .+)$/i.exec(t))) {
    const found = sizesIn(m[1]!.replace(pattern(` of ${IT}(?= )`), ""), options);
    const entries = Object.entries(found?.sizes ?? {}) as [Dimension, number][];
    if (found && entries.length > 0) return { sizes: Object.fromEntries(entries.map(([key, to]) => [key, { to }])), ...(found.cut ? { cut: found.cut } : {}) };
  }
  if ((m = pattern(`^(?:make|turn|change|switch|convert|swap) ${IT} (?:(?:into|to|for|be) )?(?:an? )?(?:(.+?) )??(${SHAPE})\\b(.*)$`).exec(t))) {
    const found = sizesIn(`${m[1] ?? ""} , ${m[3]!}`, options);
    if (found) return { shape: shapeOf(m[2]!), sizes: Object.fromEntries(Object.entries(found.sizes).map(([key, to]) => [key, { to }])), ...(found.cut ? { cut: found.cut } : {}) };
  }

  // Where it is cut.
  if ((m = pattern(`^(?:cut|slice)(?: ${IT})?\\b(.*)$`).exec(t)) || (m = /^(?:show|add|make|draw|put)(?: me)?(?: in)? (?:a |the )?(?:cross ?sections?|cut|slice)\b(.*)$/i.exec(t))) {
    const cut = cutIn(m[1]!.trim(), options);
    if (cut) return { cut };
  }
  if (/^(?:remove|hide|delete|get rid of|take (?:away|out)) (?:the )?(?:cross ?section|cut|slice)$/i.test(t)) return { cut: null };

  // Between which limits.
  const LIMITS = "(?:limits|bounds|end ?points)";
  if ((m = pattern(`^(?:change|set|make|use|move|put) (?:the |its )?${LIMITS}(?: (?:of|on|for) ${IT})? (?:(?:to|be|as|=) )*(?:from |between )?(.+?) (?:to|and) (.+)$`).exec(t)) ||
      (m = pattern(`^(?:make|change|set|go|extend|stretch|move|run|take|start|have) (?:${IT} |the (?:region|range|interval) )?(?:to )?(?:(?:go|run|be|start|stretch) )?(?:from|between) (.+?) (?:to|and) (.+)$`).exec(t)) ||
      (isInstead && (m = /^(?:from|between) (.+?) (?:to|and) (.+)$/i.exec(t)))) {
    const [from, to] = [one(m[1]!, options), one(m[2]!, options)];
    if (from !== null && to !== null) return { from, to };
  }
  if ((m = pattern(`^(start|begin|end|stop|finish|extend) (?:${IT} |the (?:region|sum) )?(?:(?:at|from|to|on) )?(.+)$`).exec(t))) {
    const at = one(m[2]!, options);
    if (at !== null && numberOf(at) !== null) return /^(?:start|begin)/i.test(m[1]!) ? { from: at } : { to: at };
  }

  // How it is shown.
  if ((m = pattern(`^(?:show|use|draw|change|switch|make)(?: me)?(?: ${IT})? (?:(?:the|a|an|as|to|into|with) )*${VIEW}$`).exec(t))) return { view: viewOf(m[1]!) };
  if ((m = pattern(`^(?:(?:use|change (?:${IT}|the axis) to|switch to|make ${IT}(?: go)?|go)(?: about| around| round)?|about|around|round)(?: the)? ([xy])[- ]axis$`).exec(t))) return { axis: m[1]!.toLowerCase() as "x" | "y" };
  if ((m = /^(?:change|set|switch|replace) (?:the )?(?:function|curve|formula|expression|term)(?: (?:to|with|for|by)) (.+)$/i.exec(t))) {
    const expression = one(m[1]!, options);
    if (expression !== null) return { expression };
  }
  return null;
}

const change: Ask = (text, options) => {
  const found = changeOf(text, options);
  return found && { do: "change-figure", change: found };
};

const MOVING = "(?: (?:it|this|that|the (?:animation|figure|picture|sum|series|solid|rotation|shape|visuali[sz]ation)))";
const play: Ask = (text) => {
  if (pattern(`^(?:(?:play|animate|resume|replay)${MOVING}?|(?:start|run)${MOVING}|(?:watch|see)${MOVING} (?:add up|turn|grow))(?: again)?$`).test(text)) return { do: "play", isPlaying: true };
  return pattern(`^(?:(?:pause|freeze)${MOVING}?|(?:stop|halt)${MOVING}?)$`).test(text) ? { do: "play", isPlaying: false } : null;
};

/** `null` when the words are about no figure, "unclear" when they start as if they were. */
export function figureActionOf(text: string, options: InterpretOptions): Answer {
  const t = tail(text);
  let isUnclear = false;
  for (const ask of [play, area, revolve, change, solid, picture]) {
    const answer = ask(t, options);
    if (answer && answer !== "unclear") return answer;
    isUnclear ||= answer === "unclear";
  }
  return isUnclear ? "unclear" : null;
}
