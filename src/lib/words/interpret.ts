import type { CurveColor } from "@/lib/grapher/project/colors";
import { headOf } from "@/lib/math/mathjson";
import type { ComplexOperation, CurveMove, FunctionAspect, MatrixOperation, NumberStyle, PolynomialOperation, StatisticsMeasure, VectorOperation } from "@/lib/math/operation-types";
import type { MathJson } from "@/lib/math/types";
import type { Shape } from "@/lib/notebook/figures";
import type { Edit, Slot } from "./edits";
import { figureActionOf, type FigureAction } from "./figure-words";
import { isAmbiguous, isRelation, parseWords, type Preferences, type Reading } from "./grammar";
import { rephrased } from "./loosely";
import { namedNotation, symbolsIn } from "./notation";
import { count, FIND, letter, MAKE, modifiers, one, rangeIn, read, strip, tail, targetOf, targetsOf } from "./phrases";
import { requestOf } from "./requests";
import { isMaths, repairsIn, tidy, tokenise } from "./tokens";

/**
 * Decides what someone meant by what they wrote: mathematics to write down,
 * something to do, a correction, an explanation, or nothing to do with the
 * notebook. It looks only at the words. What "this" refers to is settled
 * afterwards, against the page.
 */

/** Which expression an instruction is about. */
export type Target =
  /** "last" is the latest on the page or waiting, "previous" the one before what is being worked on. */
  | { ref: "previous" | "last" | "all" }
  /**
   * "The derivative" is one that has been worked out, or could be. "source" is
   * for what was never said to be the derivative: after d/dx(x³) = 3x², "find
   * the turning points" is about x³.
   */
  | { ref: "current"; as?: "derivative" | "source" }
  /** Counted among the curves of a graph, where there is one with that many, or else the lines of the page. */
  | { ref: "nth"; n: number; of?: "curve" }
  /** By the label it was given, or as a function's letter. */
  | { ref: "named"; name: string }
  /** Something as it was before it was last changed, and as it is now. */
  | { ref: "original" | "modified" }
  | { ref: "math"; readings: Reading[] };

export type SideOperation = "add" | "subtract" | "multiply" | "divide" | "square" | "cube" | "square root" | "ln";

export type Action =
  | { do: "transform"; into: "simplified" | "expanded" | "factorised" | "completed-square"; target: Target }
  | { do: "differentiate"; variable: string | null; order: number; at: Reading[] | null; target: Target; /** Both sides of an equation, rather than a formula. */ isImplicit?: boolean }
  | { do: "integrate"; variable: string | null; from: MathJson | null; to: MathJson | null; target: Target }
  | { do: "limit"; variable: string; approaches: MathJson; target: Target }
  /** `equals` is what it should come to, when that isn't written in it. */
  | { do: "solve"; variables: string[]; target: Target; equals?: MathJson | null; /** It was the roots that were asked for. */ isRoots?: boolean; /** Where it is more or less than that, rather than equal to it. */ relation?: "<" | ">" }
  /** `from` is an equation whose value for its letter is put in, as in "substitute equation two into equation one". */
  | { do: "substitute"; symbol: string | null; value: Reading[]; from: Target | null; target: Target }
  | { do: "evaluate"; target: Target }
  | { do: "both-sides"; operation: SideOperation; value: Reading[] | null; target: Target }
  | { do: "move"; term: Reading[]; target: Target }
  /** `only` keeps the parts asked for, as when someone wants the highest point and not the lowest. */
  | { do: "analyse"; aspect: FunctionAspect; only?: Part; target: Target }
  /** `others` are drawn with it. `isAdded` puts them on a graph that is already there. */
  | { do: "graph"; target: Target; others: Target[]; range: [number, number] | null; isAdded: boolean; /** Letters that are to have a slider. */ sliders?: string[] }
  /** `of` is something other than a derivative, which has no worked steps. */
  | { do: "steps"; of: string | null; variable: string | null; target: Target }
  | { do: "table"; targets: Target[]; variable: string | null; range: [number, number] | null; step: number | null; rows: number | null }
  | { do: "compare"; wants: "difference" | "meeting"; targets: Target[] }
  | { do: "matrix"; operation: MatrixOperation; targets: Target[] }
  | { do: "tangent"; isNormal: boolean; at: Reading[] | null; target: Target }
  /** The area between two curves, or between one and the axis. */
  | { do: "between"; from: MathJson | null; to: MathJson | null; targets: Target[]; /** Asked for as a picture. */ isDrawn: boolean }
  | FigureAction
  /** How big a solid on the page is. */
  | { do: "measure"; of: SolidMeasure[]; shape: Shape | null }
  | { do: "polynomial"; operation: PolynomialOperation; by: Reading[] | null; /** The term whose coefficient is wanted. */ term: Reading[] | null; /** Which half of a division is wanted. */ part: "quotient" | "remainder" | null; variable: string | null; target: Target }
  /** Without `data`, the numbers in the table being worked on. */
  | { do: "statistics"; measure: StatisticsMeasure; data: Reading[][] | null }
  /** Numbers written down, to ask things about. */
  | { do: "data"; lists: Reading[][] }
  | { do: "probability"; distribution: ChanceModel; range: ChanceRange }
  /** The mean or spread of a distribution, or of values with their own chances. */
  | { do: "moment"; of: "mean" | "variance" | "standard-deviation"; distribution: ChanceModel | { kind: "listed"; values: Reading[]; chances: Reading[] } }
  | { do: "count"; ways: "combinations" | "permutations"; from: Reading; taking: Reading }
  | { do: "vector"; operation: VectorOperation; targets: Target[] }
  | { do: "complex"; operation: ComplexOperation; target: Target }
  | { do: "move-curve"; move: CurveMove; target: Target }
  /** The largest or smallest value between two ends. */
  | { do: "extreme"; wants: "maximum" | "minimum"; from: MathJson; to: MathJson; target: Target }
  /** Puts points of interest on the graph. */
  | { do: "mark"; what: Interest[]; target: Target; others: Target[] }
  | { do: "change-graph"; change: GraphChange }
  | { do: "change-table"; change: TableChange }
  /** Writes the numbers of an answer another way. */
  | { do: "present"; style: NumberStyle | "exact" | "more" | "fewer"; target: Target }
  /** The ends of an integral that has been worked out. */
  | { do: "change-limits"; from: MathJson | null; to: MathJson | null }
  /** Written down, as one step of several. */
  | { do: "write"; readings: Reading[] }
  /** Words that could mean either, with nothing to tell which. */
  | { do: "either"; ways: { label: string; action: Action }[] }
  /** Understood, and beyond what MathLab can do. */
  | { do: "unsupported"; topic: string; message: string; instead: string[] }
  /** Understood, but something that is needed was left out. */
  | { do: "incomplete"; message: string; instead: string[] }
  | { do: "name"; name: string; target: Target }
  | { do: "remove"; target: Target }
  | { do: "select"; target: Target }
  | { do: "same-variable" };

export type SolidMeasure = "volume" | "surface" | "section";
export type Part = "x" | "y" | "maximum" | "minimum" | "increasing" | "decreasing" | "vertical" | "horizontal";
export type Interest = "roots" | "intercepts" | "y-intercept" | "stationary_points" | "maximum" | "minimum" | "inflections" | "meeting" | "point";
export type ChanceModel = { kind: "binomial"; trials: Reading; chance: Reading } | { kind: "normal"; mean: Reading; deviation: Reading };
export type ChanceRange = { relation: "=" | "<" | "<=" | ">" | ">="; value: Reading } | { between: [Reading, Reading] };

/** Something to do to a graph that is already on the page. */
export interface GraphChange {
  /** More than 1 to look closer. */
  zoom?: number;
  /** What to look at. */
  around?: Interest | "origin" | { x: MathJson; y: MathJson | null };
  /** The height of the picture, as a number of times what it is. */
  size?: number;
  show?: { grid?: boolean; axes?: boolean; labels?: boolean };
  across?: [MathJson, MathJson];
  upwards?: [MathJson, MathJson];
  /** Chooses the view afresh, to suit what is drawn. */
  isFitted?: boolean;
  isEqual?: boolean;
  /** Which way to look, as a share of what is showing. */
  pan?: [number, number];
  /** Which curve to take off, put back or hide. "others" is all but the first. */
  curve?: { which: number | "last" | "others" | { readings: Reading[] }; change: "remove" | "hide" | "show" | { color: CurveColor } };
  /** Points that were marked are taken off again. */
  isUnmarked?: boolean;
  /** Letters to have a slider each, and where those run from and to. */
  sliders?: { names: string[]; range: [MathJson, MathJson] | null };
}
export interface TableChange {
  from?: MathJson;
  to?: MathJson;
  step?: MathJson | "finer" | "coarser";
  rows?: number;
}

export type Control = { control: "accept" | "accept-all" | "reject" | "undo" | "redo" | "help" } | { control: "choose"; n: number };

export type Interpretation = {
  /** From 0 to 1, by how the words were understood. */
  confidence: number;
} & (
  | { intent: "expression"; readings: Reading[] }
  | { intent: "instruction" | "reference"; action: Action }
  /** Several edits when what is to be put in can itself be read in several ways. */
  | { intent: "correction"; edits: Edit[]; /** The new expression, if the whole of it was given. */ whole: Reading[] | null }
  | { intent: "explanation"; markdown: string }
  | ({ intent: "control" } & Control)
  | { intent: "conversation" }
  | { intent: "noise" }
  /** Mathematics that breaks off. */
  | { intent: "unfinished" }
  /** Meant as mathematics or an instruction, but not understood. */
  | { intent: "unclear"; word: string | null; isInstruction: boolean }
);

export interface InterpretOptions {
  preferences?: Preferences;
}

/** From here up, an interpretation can be acted on without asking. Below `ask`, it is only reported. */
export const CONFIDENCE = { act: 0.8, ask: 0.45 } as const;

// ------------------------------------------------------------ lead-in words

const FILLER = /^(?:um+|uh+|er+m?|ah+|oh|hmm+|ok(?:ay)?|so|well|now|alright|all right|then|and then|next|finally|also|but|let's see|let me see|yeah)\b[\s,.]*|^(?:first(?:ly)?|second(?:ly)?|third(?:ly)?|right|yes|and|again),\s*|^first(?=\s+(?:we|i|let|start)\b)\s*/i;
const POLITE = /^(?:please|can you|could you|would you|will you|i want you to|i'd like you to|i would like you to|go ahead and|let's|let us|help me(?: to)?)\b[\s,]*/i;
const LEAD = new RegExp(
  `^(?:${[
    "let", "suppose(?: that)?", "assume(?: that)?", "say", "start(?:ing)? with", "begin(?:ning)? with", "consider", "given(?: that)?", "take",
    "(?:we|i|you)(?:'ve| have)?(?: now| then)?(?: got| get| have| know(?: that)?| obtain| end up with)", "(?:we|you|i)'ve got",
    "(?:this|that|it|which)(?: then| now| just)? (?:gives|leaves|becomes|means(?: that)?|simplifies to|factori[sz]es to|factors to|expands to|reduces to|works out as|comes to|turns into)(?: us| me| you)?(?: with)?",
    "(?:this|that|it|which) is(?: the same as| just| now)?", "giving(?: us| me)?", "becomes",
    "therefore", "hence", "thus", "so that", "it follows that", "(?:that )?implies(?: that)?", "note that", "where",
    "(?:the|our|my)(?: new| final)? (?:equation|expression|function|answer|result|solution|solutions|formula)(?: is| are| becomes)?", "the equation",
    "(?:write(?: down)?|type|insert|put(?: down)?|note(?: down)?|jot down)(?: the (?:equation|expression))?",
    "\\w+ing(?: \\w+){0,4}? (?:gives|we get|i get|you get|leaves)(?: us| me| you)?(?: with)?", "if (?:we|i|you) \\w+(?: \\w+){0,4}?,? (?:we|i|you) get",
  ].join("|")})\\b[\\s,:]*`,
  "i",
);
/** Someone writing what they are about to do, which is not asking for it to be done. */
const NARRATION = /^(?:i|we|you)(?:'m|'re|'ll| am| are| will| need| have| want| can| could| should| must| might| would like)?(?: now| then| just| also)? ?(?:going to|need to|have to|want to|got to|to)?\b/i;

// -------------------------------------------------------------- instructions

const ORDER: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5 };
const ASPECTS: [RegExp, FunctionAspect][] = [
  [/^domain$/, "domain"], [/^range$/, "range"], [/^(?:x |y )?intercepts?$/, "intercepts"], [/^asymptotes?$/, "asymptotes"], [/^symmetr(?:y|ies)$/, "symmetry"], [/^monotonicity$/, "monotonicity"],
  [/^(?:stationary|turning|critical) points?$|^(?:local )?(?:maximums?|maxima|minimums?|minima|maximum and minimum)(?: points?)?$|^vertex$/, "stationary_points"],
];

/** `null` when the words are not an instruction, "unclear" when they start like one. */
function actionOf(text: string, options: InterpretOptions): Action | "unclear" | null {
  const t = tail(text);
  let m: RegExpExecArray | null;
  const on = <A extends Action>(target: Target | null, make: (target: Target) => A): A | "unclear" => (target ? make(target) : "unclear");

  if ((m = /^(?:use|keep) the same (?:variable|letter)(?: as before)?$/i.exec(t))) return { do: "same-variable" };
  if ((m = /^(?:(?:call|label|name|number|mark) (?:this|that|it|the (?:\w+ )?(?:equation|expression|function|one|line|curve|result|answer|derivative|integral|formula|matrix|vector))(?: equation| expression| one)?(?: as)?(?: equation)?|(?:this|that) is equation) (\w+)$/i.exec(t))) {
    return { do: "name", name: String(count(m[1]!.toLowerCase()) ?? m[1]!), target: { ref: "current" } };
  }

  // Both sides of an equation.
  if ((m = /^(square root|square|cube|root) both sides$/i.exec(t))) {
    const op = m[1]!.toLowerCase();
    return { do: "both-sides", operation: op === "root" ? "square root" : (op as SideOperation), value: null, target: { ref: "current" } };
  }
  if ((m = /^take (?:the )?(square root|root|natural log(?:arithm)?|log(?:arithm)?s?|ln)s? of both sides$/i.exec(t))) {
    return { do: "both-sides", operation: /root/i.test(m[1]!) ? "square root" : "ln", value: null, target: { ref: "current" } };
  }
  if ((m = /^(add|subtract|take away|take|multiply|divide)\b(.*)$/i.exec(t)) && /\b(?:both|each) sides?\b|\bthrough(?:out)?\b|^(?:multiply|divide) by\b/i.test(t)) {
    const verb = m[1]!.toLowerCase();
    const value = read(m[2]!.replace(/\b(?:(?:to|from|on|of) )?(?:both|each) sides?\b|\bthrough(?:out)?\b|\beverything\b/gi, " ").replace(/^\s*by\b|\bby\b/i, " ").trim(), options);
    const operation = verb.startsWith("take") ? "subtract" : (verb as SideOperation);
    return value ? { do: "both-sides", operation, value, target: { ref: "current" } } : "unclear";
  }
  if ((m = /^(?:move|bring|take|shift) (?:the )?(.+?) (?:to|over to|onto|across to) the (?:other|right|left)(?:[- ]hand)?(?: side)?$/i.exec(t))) {
    const term = read(m[1]!, options);
    return term ? { do: "move", term, target: { ref: "current" } } : "unclear";
  }

  if ((m = /^(?:re-?arrange|transpose)(.*?)(?: (?:for|to (?:make|find|get|isolate)|in terms of) (.+?)(?: the subject)?)?$/i.exec(t)) && m[2]) {
    const variable = letter(m[2], options);
    return variable ? on(targetOf(m[1]!, options), (target) => ({ do: "solve", variables: [variable], target })) : "unclear";
  }
  if ((m = /^(?:make (\S+) the subject(?: of (.*))?|isolate (\S+))$/i.exec(t))) {
    const variable = letter(m[1] ?? m[3], options);
    return variable ? on(targetOf(m[2] ?? "", options), (target) => ({ do: "solve", variables: [variable], target })) : "unclear";
  }

  if ((m = /^(?:(factori[sz]e|factor(?: out)?)|(expand(?: out)?|multiply out)|(simplify|tidy up|reduce|collect (?:the )?like terms(?: in| of)?))\b(.*)$/i.exec(t))) {
    const into = m[1] ? "factorised" : m[2] ? "expanded" : "simplified";
    return on(targetOf(m[4]!, options), (target) => ({ do: "transform", into, target }));
  }

  if ((m = /^differentiate\b(.*)$/i.exec(t)) || (m = new RegExp(`^(?:${FIND} )?(?:the )?(?:(first|second|third|fourth|fifth) )?(?:derivative|gradient(?: function)?)(?: of\\b(.*)|(?= (?:with|at)\\b)(.*)|)$`, "i").exec(t))) {
    const isVerb = /^differentiate/i.test(t);
    let words = (isVerb ? m[1] : (m[2] ?? m[3])) ?? "";
    let order = isVerb ? 1 : (ORDER[m[1]?.toLowerCase() ?? "first"] ?? 1);
    const times = /\b(?:twice|two times|2 times)\b/i;
    if (times.test(words)) [words, order] = [words.replace(times, " "), 2];
    const { rest, variable, at } = modifiers(words.trim(), options);
    const target = targetOf(rest, options);
    // "The derivative of x squared" with no verb is something to write, not to work out.
    if (!isVerb && !new RegExp(`^${FIND}\\b`, "i").test(t) && target?.ref !== "current") return null;
    return on(target, (found) => ({ do: "differentiate", variable, order, at: at?.value ?? null, target: found }));
  }

  if ((m = /^integrate\b(.*)$/i.exec(t)) || (m = new RegExp(`^(?:${FIND} )?(?:the )?(?:indefinite |definite )?(?:integral|antiderivative) of\\b(.*)$`, "i").exec(t))) {
    const { rest, variable, range } = modifiers(m[1]!.trim(), options);
    const target = targetOf(rest, options);
    const isVerb = new RegExp(`^(?:integrate|${FIND})\\b`, "i").test(t);
    if (!isVerb && (target?.ref === "math" || target === null)) return null;
    if (target || /^integrate/i.test(t)) return on(target, (found) => ({ do: "integrate", variable, from: range?.[0] ?? null, to: range?.[1] ?? null, target: found }));
  }

  if ((m = new RegExp(`^${FIND} (?:the )?limit(?: of (.+?))?,? as (\\S+) (?:approaches|tends to|goes to) (.+?)(?: of (.+))?$`, "i").exec(t))) {
    const [variable, approaches] = [letter(m[2], options), one(m[3]!, options)];
    if (!variable || approaches === null) return "unclear";
    return on(targetOf(m[1] ?? m[4] ?? "", options), (target) => ({ do: "limit", variable, approaches, target }));
  }

  if ((m = /^(?:solve|find (?:the )?(?:roots?|solutions?|zero(?:e?s)?)(?: of)?|what are the (?:roots|solutions)(?: of)?|find (?:the values? of )?(?=[a-z](?: and [a-z])?$))\b(.*)$/i.exec(t))) {
    let words = m[1]!.trim();
    let variables: string[] = [];
    const wanted = /(?:^|\s)(?:for )?([a-z]+)(?: and ([a-z]+))?$/i.exec(words);
    if (wanted && (/\bfor\s+\S+(?:\s+and\s+\S+)?$/i.test(words) || /^[a-z](?: and [a-z])?$/i.test(words))) {
      const letters = [letter(wanted[1], options), wanted[2] ? letter(wanted[2], options) : null].filter((x) => x !== null);
      if (letters.length > 0) [variables, words] = [letters, words.slice(0, wanted.index).trim()];
    }
    return on(variables.length > 1 && words === "" ? { ref: "all" } : targetOf(words, options), (target) => ({ do: "solve", variables, target, ...(/^(?:find|what are) (?:the )?(?:root|zero)/i.test(t) ? { isRoots: true } : {}) }));
  }

  if ((m = /^(?:substitute|plug in|plug|put in|sub in|sub|put) (.+)$/i.exec(t))) return substitution(m[1]!, options) ?? (/^put\b/i.test(t) ? null : "unclear");

  if ((m = new RegExp(`^${FIND} (?:the )?(.+?)(?: of (.+))?$`, "i").exec(t))) {
    const aspect = ASPECTS.find(([pattern]) => pattern.test(m![1]!.toLowerCase()))?.[1];
    if (aspect) return on(targetOf(m[2] ?? "", options), (target) => ({ do: "analyse", aspect, target }));
  }
  if ((m = /^where (?:is|does) (?:it|this|that|the (?:function|graph|curve)) (?:increasing|decreasing|increase|decrease)/i.exec(t))) return { do: "analyse", aspect: "monotonicity", target: { ref: "current" } };

  if ((m = /^(?:plot|graph|draw|sketch|show me)\b(?: me)?(?: (?:the |a )?(?:graphs?|curves?|plots?)(?: of)?\b)?(.*)$/i.exec(t)) || (m = new RegExp(`^${MAKE} (?:a|the) (?:graph|plot)(?: (?:of|for|showing))?\\b(.*)$`, "i").exec(t))) {
    const { rest, range } = rangeIn(m[1]!.replace(/ (?:all )?(?:together|at once|at the same time)$/i, "").trim(), options);
    const targets = targetsOf(rest, options);
    return targets ? { do: "graph", target: targets[0]!, others: targets.slice(1), range, isAdded: false } : /^(?:plot|graph)/i.test(t) ? "unclear" : null;
  }
  if ((m = /^(?:delete|remove|erase|get rid of) (?:the |this |that )?((?:(?:last|previous|first|second|third) )?(?:line|equation|expression|entry|step|one|graph|text)(?: \w+)?)$/i.exec(t))) {
    return on(targetOf(m[1]!, options), (target) => ({ do: "remove", target }));
  }
  if (/^(?:delete|remove|erase|get rid of) this(?: block)?$/i.test(t)) return { do: "remove", target: { ref: "current" } };
  if ((m = /^(?:go (?:back )?to|back to|return to|select|look at|use) (.+)$/i.exec(t))) {
    const target = targetOf(m[1]!, options);
    return target && target.ref !== "math" ? { do: "select", target } : null;
  }

  if ((m = new RegExp(`^(?:evaluate|${FIND}|find the value of)\\b(.*)$`, "i").exec(t))) {
    const isPlain = /^(?:evaluate|calculate|compute|work out|find the value of)/i.test(t);
    const { rest, at } = modifiers(m[1]!.trim(), options);
    if (at) {
      const target = targetOf(rest, options);
      if (target) return { do: "substitute", symbol: at.symbol, value: at.value, from: null, target };
    }
    const target = targetOf(m[1]!, options);
    // "What is this" is a question about the page, not a sum.
    if (target?.ref === "math" || (target && isPlain)) return { do: "evaluate", target };
    return isPlain ? "unclear" : null;
  }
  return null;
}

/** "two for x", "x equals two into the equation", "two into that". */
function substitution(text: string, options: InterpretOptions): Action | null {
  // "Put it back into brackets" isn't about putting a value in.
  if (/\bbrackets?\b/i.test(text)) return null;
  const t = tail(text);
  const into = /^(.+?) (?:back )?(?:into|in to|in) (.+?)(?: for ([a-z]+))?$/i.exec(t);
  const [what, where, letterAfter] = into ? [into[1]!, into[2]!, into[3]] : [t, "", undefined];
  const target = targetOf(where, options);
  if (!target) return null;
  const equal = /^([a-z]+) (?:equals|is equal to|is|=|as) (.+)$/i.exec(what);
  const swapped = /^(.+?) (?:for|in for|in place of|instead of) ([a-z]+)$/i.exec(what);
  const [symbol, words] = equal ? [equal[1], equal[2]!] : swapped ? [swapped[2], swapped[1]!] : [letterAfter, what];
  const value = read(words, options);
  if (!value && symbol === undefined) {
    const from = targetOf(what, options);
    return from && { do: "substitute", symbol: null, value: [], from, target };
  }
  const name = symbol === undefined ? null : letter(symbol, options);
  if (!value || (symbol !== undefined && name === null)) return null;
  return { do: "substitute", symbol: name, value, from: null, target };
}

// --------------------------------------------------------------- corrections

const CORRECTING = /^(?:actually|no|sorry|wait|oops|correction|i mean|hang on|hold on|rather|not quite)\b[\s,.]*/i;
const SLOTS: [RegExp, Slot][] = [
  [/^(?:exponent|power|index)$/, "exponent"], [/^(?:denominator|bottom)$/, "denominator"], [/^(?:numerator|top)$/, "numerator"], [/^coefficient$/, "coefficient"],
  [/^constant(?: term)?$/, "constant"], [/^right(?:[- ]hand)?(?: side)?$/, "right side"], [/^left(?:[- ]hand)?(?: side)?$/, "left side"],
  [/^upper limit$/, "upper limit"], [/^lower limit$/, "lower limit"], [/^first term$/, "first term"], [/^last term$/, "last term"],
];
const SLOT = "(exponent|power|index|denominator|bottom|numerator|top|coefficient|constant(?: term)?|right(?:[- ]hand)? side|left(?:[- ]hand)? side|upper limit|lower limit|first term|last term)";
const SIGN: Record<string, "plus" | "minus"> = { positive: "plus", plus: "plus", addition: "plus", negative: "minus", minus: "minus", subtraction: "minus" };
const SIGNS = `(${Object.keys(SIGN).join("|")})(?: signs?)?`;

/** A function's name on its own, as in "cosine, not sine". */
function functionName(text: string): string | null {
  const tokens = tokenise(tidy(text)).filter((t) => t.kind !== "pause");
  return tokens.length === 1 && tokens[0]!.kind === "fn" ? tokens[0]!.head : tokens.length === 1 && tokens[0]!.kind === "op" && tokens[0]!.op === "sqrt" ? "Sqrt" : null;
}
const part = (text: string) => tail(text).replace(/^(?:the|a|an)\s+(?=\S)(?!$)/i, "").replace(/^(?:letter|number|variable|sign|term)\s+/i, "");

function correctionOf(text: string, isCorrecting: boolean, options: InterpretOptions): { edits: Edit[]; whole: Reading[] | null } | "unclear" | null {
  const t = tail(text);
  let m: RegExpExecArray | null;
  const edits = (readings: Reading[] | null, make: (json: MathJson) => Edit) => (readings ? { edits: readings.map((r) => make(r.json)), whole: null } : null);

  if ((m = new RegExp(`^(?:change|replace|swap|switch|turn|make) (?:the |that )?${SIGNS} (?:to|into|with|for|should be)? ?(?:a |an )?${SIGNS}$`, "i").exec(t)) ||
      (m = new RegExp(`^(?:the |that )?${SIGNS} (?:should be|should have been) (?:a |an )?${SIGNS}$`, "i").exec(t))) {
    return { edits: [{ kind: "sign", to: SIGN[m[2]!.toLowerCase()]! }], whole: null };
  }
  const slot = new RegExp(`^(?:(?:change|make|set|replace) )?(?:the )?${SLOT}(?: (?:of|on) (.+?))? (should be|should have been|needs to be|must be|to be|to|is|with|into|equal to) (.+)$`, "i").exec(t);
  // "The denominator is x plus two" describes. "The denominator should be" corrects.
  if (slot && (isCorrecting || !/^is$/i.test(slot[3]!) || /^(?:change|make|set)/i.test(t))) {
    const name = SLOTS.find(([pattern]) => pattern.test(slot[1]!.toLowerCase()))![1];
    const of = slot[2] ? (one(part(slot[2]), options) ?? undefined) : undefined;
    return edits(read(part(slot[4]!), options), (to) => ({ kind: "slot", slot: name, to, of })) ?? "unclear";
  }
  if ((m = /^(?:change|replace|swap|switch|turn) (.+)$/i.exec(t))) {
    const words = m[1]!;
    for (const link of words.matchAll(/ (?:to|with|into|by|for) /gi)) {
      const [before, after] = [part(words.slice(0, link.index)), part(words.slice(link.index + link[0].length))];
      // "Change it to x cubed" gives the whole of it over again.
      const again = /^(?:it|this|that|(?:this |that )?(?:equation|expression|function))$/i.test(before) ? read(after, options) : null;
      if (again) return { edits: again.map((r): Edit => ({ kind: "similar", to: r.json })), whole: again };
      const [f, g] = [functionName(before), functionName(after)];
      if (f && g) return { edits: [{ kind: "function", from: f, to: g }], whole: null };
      const from = one(before, options);
      const found = from === null ? null : edits(read(after, options), (to) => ({ kind: "replace", from, to }));
      if (found) return found;
    }
    return "unclear";
  }
  // "cosine, not sine", "five not seven", "not sine but cosine"
  const meant = strip(t, /^(?:i (?:meant|said|mean)|(?:it|that|this) should (?:be|have been|say)|(?:it|that|this)(?: is|'s)|make (?:it|that))\b[\s,]*/i);
  const contrast = /^(.+?),? (?:and )?not (.+)$/i.exec(meant) ?? null;
  const reversed = /^not (.+?),? (?:but|it's|it is) (.+)$/i.exec(meant);
  const [good, bad] = reversed ? [reversed[2]!, reversed[1]!] : contrast ? [contrast[1]!, contrast[2]!] : [null, null];
  if (good !== null && bad !== null && !/\bnot (?:equal|an|in)\b/i.test(meant)) {
    const [f, g] = [functionName(part(bad)), functionName(part(good))];
    if (f && g) return { edits: [{ kind: "function", from: f, to: g }], whole: null };
    const from = one(part(bad), options);
    const found = from === null ? null : edits(read(part(good), options), (to) => ({ kind: "replace", from, to }));
    if (found) return found;
  }
  if (meant !== t && (isCorrecting || !/^(?:(?:it|that|this)(?: is|'s))\b/i.test(t))) {
    const g = functionName(part(meant));
    if (g) return { edits: [{ kind: "function", from: null, to: g }], whole: null };
    const readings = read(meant, options);
    if (readings) return { edits: readings.map((r): Edit => ({ kind: "similar", to: r.json })), whole: readings };
    if (/should|meant/i.test(t)) return isCorrecting ? "unclear" : null;
  }
  if ((m = /^(?:remove|delete|drop|get rid of|take (?:out|away|off)|lose) (?:the |those |that )?(?:(first|last|final|opening|closing|all(?: the)?) )?(?:pair of |set of )?(?:brackets?|parenthes[ie]s)$/i.exec(t))) {
    const which = m[1]?.toLowerCase();
    return { edits: [{ kind: "unbracket", which: which === "first" ? "first" : which && !which.startsWith("all") ? "last" : /s$/i.test(t) ? "all" : "last" }], whole: null };
  }
  if ((m = /^(?:put|add|insert) (?:a pair of )?(?:brackets|parentheses) (?:around|round) (.+)$/i.exec(t))) return edits(read(part(m[1]!), options), (what) => ({ kind: "bracket", what })) ?? "unclear";
  if ((m = /^(?:remove|delete|drop|get rid of|take out|cross out) (.+)$/i.exec(t))) return edits(read(part(m[1]!), options), (what) => ({ kind: "remove", what }));
  if (isCorrecting) {
    const readings = read(strip(t, LEAD), options);
    // "No, x cubed"
    if (readings) return { edits: readings.map((r): Edit => ({ kind: "similar", to: r.json })), whole: readings };
  }
  return null;
}

// ------------------------------------------------------------------- prose

const VOCABULARY = new Set(
  ("derivative derivatives gradient slope root roots equation equations quadratic cubic polynomial function functions graph curve positive negative factor factors factorise factorize factorising expand expanding simplify simplifying solution solutions solve solving coefficient coefficients constant denominator numerator limit limits integral integrate integrating differentiate differentiating area volume maximum minimum turning stationary increasing decreasing converges diverges converge diverge continuous parabola asymptote intercept intercepts axis symmetric vertex discriminant tangent perpendicular parallel triangle angle angles theorem proof prove substitute substituting substitution cancel cancels divide dividing multiply multiplying square squared bracket brackets term terms side sides variable variables matrix vector exponent power powers rational irrational integer integers even odd infinity expression identity inequality logarithm sine cosine chain quotient rule rearrange rearranging sum series sequence domain range equal equals zero hypotenuse radius circle")
    .split(" "),
);
const CONNECTIVES = new Set("because since so therefore then thus hence if when both whole must always never only".split(" "));
const STOPWORDS = new Set("a an the is are was were be been of to in on at by for and or it its this that these those we i as with from has have had do does can will there here which what how now just not no my our into need going".split(" "));
/** Signs that words are meant for another person. */
const SOCIAL = /\b(?:you|your|you're|yours|guys|mum|mom|dad|thanks|thank|hello|hey|hi|bye|goodbye|lunch|dinner|breakfast|hungry|tomorrow|yesterday|tonight|weekend|phone|homework|teacher|coffee|water|music|video|movie|football|weather|please|sorry|love|he|she|they|him|her|did|going out|what time)\b/gi;
const ASKING = /^(?:why|how|what|which|when|where|who|explain|describe|compare|create|make|build|draw|show|tell|give|prove|rotate|find|list|write|is|are|does|do|did|can|could|would|will|should)\b|\?\s*$/i;

/**
 * Prose with the mathematics in it set as mathematics: "the derivative is two
 * x" has 2x in it. Anything that could be read two ways is left in words.
 */
export function proseWithMaths(written: string, options: InterpretOptions = {}): { markdown: string; spans: number } {
  const text = tidy(written);
  const tokens = tokenise(text);
  let out = "";
  let end = 0;
  let spans = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    if (!isMaths(tokens[i]!) && !(tokens[i]!.kind === "op" && ["the"].includes((tokens[i] as { op: string }).op))) continue;
    if (!isMaths(tokens[i]!)) continue;
    let j = i;
    while (j + 1 < tokens.length && tokens[j + 1]!.kind !== "word" && tokens[j + 1]!.kind !== "pause" && j - i < 24) j += 1;
    for (; j >= i; j -= 1) {
      const last = tokens[j]!;
      if (!isMaths(last) && last.kind !== "ord") continue;
      const first = tokens[i]!;
      // A number or the words "a" and "I" alone read better as they are.
      if (i === j && (first.kind !== "id" || first.name === "a" || first.name === "i")) continue;
      const readings = read(text.slice(first.at, last.end), options);
      if (!readings || isAmbiguous(readings)) continue;
      if (first.kind === "id" && first.name === "a" && j > i && tokens[i + 1]!.kind !== "op") continue;
      out += `${text.slice(end, first.at)}$${readings[0]!.latex}$`;
      end = last.end;
      spans += 1;
      i = j;
      break;
    }
  }
  out += text.slice(end);
  const sentence = out.trim().replace(/^[a-z]/, (c) => c.toUpperCase());
  return { markdown: /[.!?:]$/.test(sentence) ? sentence : `${sentence.replace(/[,;]$/, "")}.`, spans };
}

function proseIntent(text: string, options: InterpretOptions): Interpretation {
  const { markdown, spans } = proseWithMaths(text, options);
  // Mathematics within the sentence counts as one word of it.
  const words = markdown.replace(/\$[^$]+\$/g, " ").toLowerCase().match(/[a-z']+|\d+/g) ?? [];
  const content = words.filter((w) => !STOPWORDS.has(w));
  const known = content.filter((w) => VOCABULARY.has(w)).length;
  const social = text.match(SOCIAL)?.length ?? 0;
  const connected = words.some((w) => CONNECTIVES.has(w)) ? 0.5 : 0;
  const density = (known + 1.5 * spans + connected - 1.5 * social) / Math.max(3, content.length + spans);
  // Something to be answered or explained, which is beyond MathLab and doesn't belong on the page.
  if (known + spans > 0 && density >= 0.25 && ASKING.test(text)) return { intent: "unclear", word: null, isInstruction: true, confidence: 0.4 };
  if (known + spans === 0 || density < 0.25) return { intent: "conversation", confidence: Math.min(0.95, 0.7 + 0.1 * social) };
  return { intent: "explanation", markdown, confidence: Math.min(0.9, 0.5 + density * 0.5) };
}

// ----------------------------------------------------------------- controls

const CONTROLS: [RegExp, Control["control"]][] = [
  [/^(?:accept|add|insert|keep) (?:all(?: of (?:them|these))?|everything|them all|both)$/i, "accept-all"],
  [/^(?:accept(?: (?:it|that|this))?|yes|yep|yeah|correct|that's (?:right|correct|it)|(?:add|insert|keep) (?:it|that)|looks (?:good|right)|confirm)$/i, "accept"],
  [/^(?:reject(?: (?:it|that|this))?|no|nope|discard(?: (?:it|that|this))?|cancel(?: that| it)?|never ?mind|ignore that|forget (?:it|that)|that's (?:wrong|not right))$/i, "reject"],
  [/^(?:(?:oops|whoops|oh no|no|sorry|wait|never ?mind|actually)[\s,]+)*(?:(?:undo|revert)(?: (?:it|that|this|the last (?:step|change|one|thing)|what (?:i|you) just did))?|scratch that|take (?:that|it) back|reverse (?:that|it|the last (?:step|change|one|thing))|go back(?: (?:a|one) step)?|step back|back a step|(?:delete|remove) (?:that|it))$/i, "undo"],
  [/^(?:redo(?: (?:it|that))?|put (?:it|that) back)$/i, "redo"],
  [/^(?:help|(?:some )?examples?|(?:show|give) me (?:some )?examples|what (?:can|could|do) (?:i|you|mathlab) (?:do|say|ask|write|type|understand)(?: (?:here|for))?)$/i, "help"],
];
function controlOf(text: string): Control | null {
  const t = tail(text);
  const found = CONTROLS.find(([pattern]) => pattern.test(t));
  if (found) return { control: found[1] } as Control;
  const choice = /^(?:the )?(?:(first|second|third|fourth) (?:one|option)|(?:option|number|choice) (one|two|three|four|\d))$/i.exec(t);
  return choice ? { control: "choose", n: count((choice[1] ?? choice[2])!.toLowerCase())! } : null;
}

// ------------------------------------------------------------------ the whole

const SEEKING = /^(?:find|evaluate|calculate|compute|work out|what is|what's) +/i;
const BOUNDED = /^\\(?:i{0,3}int|sum|prod)_(?:\{[^{}]*\}|\w)\^/;

/** Interprets one entry. */
export function interpret(entry: string, options: InterpretOptions = {}): Interpretation {
  const written = entry.replace(/[’‘]/g, "'").trim();
  if (!/[\p{L}\p{N}]/u.test(written)) return { intent: "noise", confidence: 0.95 };
  const control = controlOf(strip(written, FILLER) || written);
  if (control) return { intent: "control", ...control, confidence: 0.95 };

  // Misspellings that were put right leave some doubt.
  const doubt = 0.93 ** repairsIn(written);
  const mended = tidy(written).replace(/ ?'/g, "'");
  let text = strip(mended, FILLER);
  const isCorrecting = CORRECTING.test(text);
  if (isCorrecting) text = strip(strip(text, CORRECTING), FILLER);

  const asked = strip(text, POLITE);
  // "Turn this into a solid" and "change the radius to six" would otherwise pass for corrections.
  const figure = figureActionOf(asked, options);
  if (figure && figure !== "unclear") return { intent: "instruction", action: figure, confidence: 0.93 * doubt };

  const correction = correctionOf(text, isCorrecting, options);
  if (correction === "unclear") return { intent: "unclear", word: null, isInstruction: true, confidence: 0.3 };
  if (correction) return { intent: "correction", ...correction, confidence: 0.92 * doubt };

  const named = namedNotation(asked, options.preferences);
  if (named) return { intent: "expression", readings: named, confidence: 0.95 * doubt };
  // Only an integral or a sum between two limits has a value to find.
  const sought = [asked, strip(written, POLITE)].map((words) => (SEEKING.test(words) ? words.replace(SEEKING, "") : ""));
  const bounded = (namedNotation(sought[0]!, options.preferences) ?? symbolsIn(sought[1]!))?.filter(({ latex }) => BOUNDED.test(latex));
  if (bounded?.length) return { intent: "instruction", action: { do: "evaluate", target: { ref: "math", readings: bounded } }, confidence: 0.9 * doubt };

  // "What is the derivative" is a question to answer. "Can you help me" is not.
  const ways = [requestOf(asked, options), looselyOf(asked, options), actionOf(asked, options), figure];
  const action = ways.find((way) => way !== null && way !== "unclear") ?? (ways.includes("unclear") ? "unclear" : null);
  if (action && action !== "unclear") {
    const isInline = "target" in action && action.target.ref === "math";
    return { intent: action.do === "select" ? "reference" : "instruction", action, confidence: (isInline ? 0.9 : 0.93) * doubt };
  }

  const pointed = targetOf(asked, options);
  // "The first equation" on its own points at something to work on next.
  if (pointed && pointed.ref !== "math" && pointed.ref !== "current" && tail(asked) !== "") return { intent: "reference", action: { do: "select", target: pointed }, confidence: 0.85 * doubt };

  const statement = strip(asked, new RegExp(`${FILLER.source}|${LEAD.source}`, "i"));
  // "Multiply 5 into 4", but not "multiply it by 4", which changes what is there.
  const product = tail(statement).replace(/^multiply (.+?) (?:into|by|with|and) (.+)$/i, "$1 times $2");
  for (const words of new Set([asked, statement, product])) {
    const outcome = parseWords(words, options.preferences);
    if (outcome.status !== "read") continue;
    const [best] = outcome.readings;
    return { intent: "expression", readings: outcome.readings, confidence: weightOf(best!.json, words !== asked) * 0.85 ** (outcome.repairs - repairsIn(words)) * doubt };
  }

  const symbols = symbolsIn(written);
  if (symbols) return { intent: "expression", readings: symbols, confidence: 0.95 };

  if (action === "unclear") return { intent: "unclear", word: null, isInstruction: true, confidence: 0.4 };
  const outcome = parseWords(statement, options.preferences);
  const words = tidy(statement);
  const tokens = tokenise(words);
  const maths = tokens.filter(isMaths).length;
  const foreign = tokens.filter((t) => t.kind === "word").length;
  if (outcome.status === "failed" && foreign === 0 && maths >= 1 && !(maths === 1 && tokens.length > 3)) {
    return outcome.reason === "unfinished" ? { intent: "unfinished", confidence: 0.6 } : { intent: "unclear", word: outcome.word, isInstruction: false, confidence: 0.4 };
  }
  const isAboutMaths = tokens.some((t) => t.kind === "word" && VOCABULARY.has(words.slice(t.at, t.end).toLowerCase()));
  if (maths >= 3 && maths / (maths + foreign) >= 0.7 && !isAboutMaths && !NARRATION.test(asked)) return { intent: "unclear", word: outcome.status === "failed" ? outcome.word : null, isInstruction: false, confidence: 0.4 };
  return proseIntent(isCorrecting ? text : mended.replace(FILLER, (m) => (/^(?:um|uh|er|ah|hmm|ok|okay)/i.test(m) ? "" : m)), options);
}

/** An instruction in other words than the usual ones. */
function looselyOf(text: string, options: InterpretOptions): Action | null {
  for (const words of rephrased(tail(text))) {
    const action = requestOf(words, options) ?? figureActionOf(words, options) ?? actionOf(words, options);
    if (action && action !== "unclear") return action;
  }
  return null;
}

/** A lone number or letter is as likely to be a stray word as mathematics. */
function weightOf(json: MathJson, wasIntroduced: boolean): number {
  if (json === "i" || json === "a") return wasIntroduced ? 0.6 : 0.2;
  // 0.75 isn't a stray word, where 5 may be.
  if (typeof json === "number" && !Number.isInteger(json)) return 0.9;
  if (typeof json === "number" || typeof json === "string") return wasIntroduced ? 0.8 : 0.5;
  if (isRelation(json) || headOf(json) !== "InvisibleOperator") return 0.95;
  return 0.9;
}
