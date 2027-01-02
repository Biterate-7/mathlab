import type { CurveColor } from "@/lib/grapher/project/colors";
import { headOf } from "@/lib/math/mathjson";
import type { ComplexOperation, CurveMove, FunctionAspect, MatrixOperation, StatisticsMeasure, VectorOperation } from "@/lib/math/operation-types";
import type { MathJson } from "@/lib/math/types";
import type { Shape } from "@/lib/notebook/figures";
import { isRelation, variablesIn, type Reading } from "../grammar";
import type { Action, Interest, InterpretOptions, Part, SideOperation, Target } from "../interpret";
import { numberOf, targetOf } from "../phrases";
import type { Annotated, Idea, Span } from "./annotate";
import { chanceIn } from "./chance";
import { isQuiet, stem, type Concept } from "./lexicon";

/**
 * The third stage. Each intent says which ideas, appearing together, show that
 * it is meant, and how to turn the rest of the sentence into an operation. Every
 * intent is weighed against the whole sentence, so one that leaves words
 * unexplained loses to one that accounts for them all.
 */
export type Group = "algebra" | "functions" | "calculus" | "statistics" | "geometry" | "further" | "workspace" | "unsupported";

type Detail = "at" | "range" | "variable" | "approaches" | "amount" | "places" | "upTo";

export interface Intent {
  id: string;
  group: Group;
  /**
   * The ideas that show it, each a list that must all be there. A number after
   * a colon is how sure they make it, when that is less than certain.
   */
  ways: string[];
  /** Ideas that go with it and don't count against it. */
  with?: Concept[];
  /** Ideas that rule it out. */
  not?: Concept[];
  /** Details it makes use of. Any other detail counts against it. */
  details?: Detail[];
  /** The most pieces of mathematics it can use. 1 unless given. */
  takes?: number;
  /** It can be about things of any kind, such as books or patients, whose names say nothing about what is wanted. */
  isWorldly?: boolean;
  when?(s: Sentence): boolean;
  build(s: Sentence): Action | null;
}

/** An annotated sentence, with the questions intents ask of it. */
export class Sentence {
  readonly has: (...concepts: Concept[]) => boolean;
  /** Mathematics to work on, without lone letters. */
  readonly subjects: Span[];
  /** Letters on their own, as in "solve for y". */
  readonly letters: string[];

  constructor(readonly parts: Annotated, private readonly options: InterpretOptions, readonly written: string) {
    const all = new Set(parts.ideas.flatMap((i) => i.concepts));
    this.has = (...concepts) => concepts.every((c) => all.has(c));
    const isLetter = (span: Span) => typeof span.readings[0]!.json === "string" && /^[a-zA-Z]$/.test(span.readings[0]!.json);
    this.letters = parts.spans.filter(isLetter).map((s) => s.readings[0]!.json as string);
    this.subjects = parts.spans.filter((s) => s.readings[0]!.json !== "PositiveInfinity" && s.readings[0]!.json !== "NegativeInfinity").filter((s) => !isLetter(s) || /^[fghyFGHY]$/.test(s.readings[0]!.json as string));
  }

  any(...concepts: Concept[]): boolean {
    return concepts.some((c) => this.has(c));
  }
  /** Whether the sentence names something, or leaves it to be understood. */
  get isImplied(): boolean {
    return this.subjects.length === 0 && !this.parts.ref && !/\b(?:it|its|this|that|they|them|these|those)\b/i.test(this.parts.text) && !this.any("answer", "original", "modified");
  }
  /** Whether it asks to be shown something rather than told. */
  get isPictured(): boolean {
    return this.any("show", "draw", "shade", "plot", "graphs", "picture", "look", "reveal", "mark");
  }
  matches(pattern: RegExp): boolean {
    return pattern.test(this.parts.text);
  }

  private spanTarget(span: Span): Target {
    const target = targetOf(span.text, this.options);
    return target && target.ref === "named" ? target : typeof span.readings[0]!.json === "string" ? { ref: "named", name: span.readings[0]!.json } : { ref: "math", readings: span.readings };
  }
  /** What the sentence is about: mathematics in it, something it points at, or whatever is being worked on. */
  target({ isProperty = false, isDerivative = false } = {}): Target {
    const [span] = this.subjects;
    if (span) return this.spanTarget(span);
    if (this.parts.ref) return this.parts.ref;
    if (this.has("derivative") && !isDerivative) return { ref: "current", as: "derivative" };
    if (this.has("original") && !this.has("modified")) return { ref: "original" };
    if (this.has("modified") && !this.has("original") && this.matches(/\b(?:modified|updated|edited|transformed)\b/i)) return { ref: "modified" };
    return isProperty && this.isImplied ? { ref: "current", as: "source" } : { ref: "current" };
  }
  targets(): Target[] {
    if (this.subjects.length > 0) {
      const found = this.subjects.map((s) => this.spanTarget(s));
      // "Compare this with x squared"
      return found.length === 1 && /\b(?:this|it|that)\b/i.test(this.parts.text) ? [{ ref: "current" }, ...found] : found;
    }
    return [this.target()];
  }
  /** A letter to work in: one named outright, or one on its own. */
  get variable(): string | null {
    return this.parts.variable ?? this.letters.find((l) => !/^[fgh]$/i.test(l)) ?? null;
  }
  get numbers(): Reading[] {
    return this.parts.lists.flat();
  }
}

const math = (readings: Reading[]): Target => ({ ref: "math", readings });
const readingOf = (latex: string, json: MathJson): Reading => ({ json, latex, weight: 1, choices: [] });

// ---------------------------------------------------------------- algebra

const transform = (into: Extract<Action, { do: "transform" }>["into"]) => (s: Sentence): Action => ({ do: "transform", into, target: s.target() });

const solveFor = (s: Sentence): Action => {
  const subjects = s.subjects.filter((x) => typeof x.readings[0]!.json !== "string");
  if (subjects.length === 0 && s.subjects.length > 0) return { do: "solve", variables: s.parts.ref?.ref === "all" && s.letters.length < 2 ? [] : s.letters, target: s.letters.length > 1 ? { ref: "all" } : s.parts.ref ?? { ref: "current" } };
  const target: Target = s.subjects.length > 1 ? { ref: "all" } : s.has("simultaneous") && s.subjects.length === 0 ? { ref: "all" } : s.target();
  // Two equations are solved for every letter in them, even if only one was named.
  const letters = target.ref === "all" && s.letters.length < 2 ? [] : s.letters.filter((l) => !/^[fgh]$/i.test(l));
  return { do: "solve", variables: letters, target };
};

const SIDE_WORDS: [RegExp, SideOperation][] = [
  [/\bsquare[- ]?root|\broot\b/i, "square root"], [/\bln\b|\blogs?\b|\blogarithm/i, "ln"], [/\bsquar(?:e|ing) (?:both|each|the)/i, "square"], [/\bcub(?:e|ing) (?:both|each|the)/i, "cube"],
  [/\b(?:divide|dividing|over)\b/i, "divide"], [/\b(?:times|multiply|multiplying)\b/i, "multiply"],
  [/\b(?:subtract|subtracting|minus|take|taking|remove|deduct|off|knock|lose|drop)\b|^-/i, "subtract"], [/\b(?:add|adding|plus|put)\b/i, "add"],
];
const sideOf = (s: Sentence): SideOperation | null => SIDE_WORDS.find(([pattern]) => pattern.test(s.parts.text))?.[1] ?? null;

const ALGEBRA: Intent[] = [
  { id: "simplify", group: "algebra", ways: ["simplify"], with: ["make", "fraction"], not: ["graphs", "partial", "factorise", "expand", "square", "hide", "clearer"], build: transform("simplified") },
  { id: "expand", group: "algebra", ways: ["expand"], with: ["simplify", "make", "hide", "factorise"], build: transform("expanded") },
  { id: "factorise", group: "algebra", ways: ["factorise"], with: ["make", "simplify", "hide", "turns"], not: ["stretch", "expand"], build: transform("factorised") },
  { id: "complete_square", group: "algebra", ways: ["square"], with: ["make"], build: transform("completed-square") },
  {
    // "In the form (x + p) squared plus q"
    id: "complete_square", group: "algebra", ways: ["make", "find", "show"], when: (s) => s.matches(/\bform (?:of )?(?:[a-z] ?)?\(\s*[a-z]\s*(?:[+-]|plus|minus)\s*[a-z]\s*\)\s*(?:all )?(?:\^\s*2|²|squared)/i),
    build: () => ({ do: "transform", into: "completed-square", target: { ref: "current" } }),
  },
  {
    id: "solve", group: "algebra", ways: ["solve", "solve zero", "solve inequality", "inequality:0.95", "solve simultaneous", "simultaneous:0.95"], with: ["equal", "where", "subject", "evaluate", "root", "exactly", "compare"], not: ["ode", "xaxis", "steps", "graphs"], takes: 2,
    details: ["variable"], build: solveFor,
  },
  {
    // "Find x", "what is the value of y"
    id: "solve", group: "algebra", ways: ["find:0.95", "evaluate:0.95", "where:0.95"], with: ["find", "evaluate", "where", "equal"], takes: 0,
    when: (s) => s.letters.length === 1 && s.subjects.length === 0 && /^[a-eh-z]$/.test(s.letters[0]!) && !s.parts.at && !s.parts.approaches,
    build: (s) => ({ do: "solve", variables: s.letters, target: s.target() }),
  },
  {
    // "Work out x and y"
    id: "solve", group: "algebra", ways: ["find:0.95", "evaluate:0.95", "where:0.95", "solve"], with: ["find", "evaluate", "where", "equal", "simultaneous", "solve"], takes: 2,
    when: (s) => s.letters.length === 2 && s.subjects.every((x) => typeof x.readings[0]!.json === "string") && s.letters.every((l) => /^[a-eh-z]$/.test(l)) && !s.parts.at && !s.any("rearrange", "derivative"),
    build: (s) => ({ do: "solve", variables: s.letters, target: { ref: "all" } }),
  },
  {
    // "When does this equal nine"
    id: "solve", group: "algebra", ways: ["where equal", "find equal:0.95", "where exactly"], with: ["make", "solve", "where", "exactly"], takes: 2, not: ["zero", "compare", "places", "probability", "coin", "binomial", "normaldist"],
    when: (s) => s.numbers.length === 1 && s.subjects.length <= 2,
    build: (s) => {
      const [equals] = s.numbers;
      const about = s.subjects.find((span) => numberOf(span.readings[0]!.json) === null);
      return { do: "solve", variables: [], equals: equals!.json, target: about ? math(about.readings) : s.parts.ref ?? { ref: "current" } };
    },
  },
  {
    id: "rearrange", group: "algebra", ways: ["rearrange"], with: ["make", "solve", "subject", "up", "across", "expand"], details: ["variable"], takes: 1, not: ["exact"],
    build: (s) => (s.variable ? { do: "solve", variables: [s.variable], target: s.target() } : { do: "incomplete", message: "Say which letter to make the subject.", instead: ["Make y the subject"] }),
  },
  {
    id: "substitute", group: "algebra", ways: ["substitute"], with: ["evaluate", "subject", "where", "equal", "add"], details: ["at"], takes: 3, not: ["graphs", "exact"],
    build: (s) => {
      if (s.parts.at) return { do: "substitute", symbol: s.parts.at.symbol, value: s.parts.at.value, from: null, target: s.target() };
      const given = s.parts.spans.find((span) => headOf(span.readings[0]!.json) === "Equal" && typeof (span.readings[0]!.json as MathJson[])[1] === "string" && variablesIn((span.readings[0]!.json as MathJson[])[2]!).length === 0);
      const others = s.subjects.filter((span) => span !== given);
      if (given) {
        const [, symbol, value] = given.readings[0]!.json as [string, string, MathJson];
        return { do: "substitute", symbol, value: [readingOf(given.readings[0]!.latex.split("=").slice(1).join("=").trim(), value)], from: null, target: others[0] ? math(others[0].readings) : s.parts.ref ?? { ref: "current" } };
      }
      const number = s.subjects.find((span) => variablesIn(span.readings[0]!.json).length === 0);
      if (!number) return null;
      const about = s.subjects.find((span) => span !== number);
      return { do: "substitute", symbol: s.letters[0] ?? null, value: number.readings, from: null, target: about ? math(about.readings) : s.parts.ref ?? { ref: "current" } };
    },
  },
  {
    id: "evaluate", group: "algebra", ways: ["evaluate", "find answer:0.9", "find:0.93", "make:0.9"], with: ["where", "equal", "answer", "make", "decimal"], details: ["at"], not: ["maximum", "minimum", "zero", "why", "theory", "turning", "graphs"],
    when: (s) => s.letters.some((l) => !/^[fgh]$/i.test(l)) && (s.subjects.length === 0 || s.letters.length > 1) && !s.parts.at ? false : !s.has("evaluate") && !s.has("find") && s.parts.at?.symbol == null ? false : s.parts.at !== null ? s.parts.at.symbol !== null || s.any("evaluate", "answer") : s.any("evaluate", "answer") || (s.subjects.length === 1 && variablesIn(s.subjects[0]!.readings[0]!.json).length === 0 && !isRelation(s.subjects[0]!.readings[0]!.json)),
    build: (s) => (s.parts.at ? { do: "substitute", symbol: s.parts.at.symbol, value: s.parts.at.value, from: null, target: s.target() } : { do: "evaluate", target: s.target() }),
  },
  {
    id: "divide_polynomials", group: "algebra", ways: ["divide", "remainder divide", "remainder:0.95", "divide steps:0.8"], with: ["find", "where", "add"], takes: 2, not: ["zero", "across"],
    build: (s) => {
      const isQuotient = s.matches(/\bquotient\b/i);
      const part = s.has("remainder") ? (isQuotient ? null : "remainder") : isQuotient ? "quotient" : null;
      const [first, second] = s.subjects;
      // "Divide it by x plus one"
      const isThis = second === undefined && first !== undefined && headOf(first.readings[0]!.json) !== "Divide";
      if (first === undefined && !s.parts.ref && !s.matches(/\b(?:this|it|that)\b/i)) return { do: "incomplete", message: "Say what to divide, and by what.", instead: ["Divide x cubed minus 1 by x minus 1"] };
      const isInto = s.matches(/\binto\b|\bgoes? into\b/i) && second !== undefined;
      const [top, bottom] = isInto ? [second, first] : [first, second];
      return { do: "polynomial", operation: "divide", term: null, part, variable: s.parts.variable, by: isThis ? first.readings : (bottom?.readings ?? null), target: isThis || top === undefined ? (s.parts.ref ?? { ref: "current" }) : math(top.readings) };
    },
  },
  {
    id: "coefficient", group: "algebra", ways: ["coefficient"], with: ["find", "where", "expand", "subject"], not: ["hide", "correlation", "substitute"], takes: 2, details: ["variable"],
    when: (s) => s.parts.spans.length > 0 && !s.matches(/^(?:change|replace|swap|make|set|double|halve)\b/i),
    build: (s) => {
      const [term, about] = s.parts.spans;
      return { do: "polynomial", operation: "coefficient", term: term!.readings, by: null, part: null, variable: null, target: about ? math(about.readings) : s.parts.ref ?? { ref: "current" } };
    },
  },
  { id: "coefficient", group: "algebra", ways: ["constantterm"], with: ["expand", "subject"], build: (s) => ({ do: "polynomial", operation: "coefficient", term: [readingOf("1", 1)], by: null, part: null, variable: null, target: s.target() }) },
  {
    // Whatever the exact wordings miss: "take 2 off both sides", "times each side by 3".
    id: "both_sides", group: "algebra", ways: ["bothsides"], with: ["hide", "divide", "find", "add", "make", "square", "root", "subject", "substitute", "total", "simplify", "up", "down", "equal"], takes: 1, not: ["solve", "compare", "derivative", "integral"],
    when: (s) => sideOf(s) !== null,
    build: (s) => {
      const operation = sideOf(s)!;
      if (["square", "cube", "square root", "ln"].includes(operation)) return { do: "both-sides", operation, value: null, target: { ref: "current" } };
      const [span] = s.subjects;
      // "Subtract 2" and "minus 2" read as −2 by themselves, and taking that away would add it.
      const value = span && targetOf(span.text.replace(/^(?:subtract|take(?: away)?|minus|plus|add|times|multiply|divide|-|\+)\s*(?:by )?/i, ""), {});
      return value?.ref === "math" ? { do: "both-sides", operation, value: value.readings, target: { ref: "current" } } : { do: "incomplete", message: "Say what to do to both sides, and with what.", instead: ["Subtract 2 from both sides", "Divide both sides by 3"] };
    },
  },
  { id: "degree", group: "algebra", ways: ["degree"], with: ["subject"], not: ["angle", "revolve", "derivative", "second", "ways", "permute", "choose"], build: (s) => ({ do: "polynomial", operation: "degree", term: null, by: null, part: null, variable: s.parts.variable, target: s.target() }) },
  { id: "partial_fractions", group: "algebra", ways: ["partial"], with: ["make", "simplify", "fraction", "factorise", "up", "total"], details: ["variable"], build: (s) => ({ do: "polynomial", operation: "partial-fractions", term: null, by: null, part: null, variable: s.parts.variable, target: s.target() }) },
];

// ------------------------------------------------------------- properties

/** What nobody asks of a derivative they have just found, but of the function it came from. */
const OF_SOURCE: ReadonlySet<FunctionAspect> = new Set<FunctionAspect>(["stationary_points", "inflections", "monotonicity", "concavity"]);
const analyse = (aspect: FunctionAspect, only?: Part) => (s: Sentence): Action => ({ do: "analyse", aspect, ...(only ? { only } : {}), target: s.target({ isProperty: OF_SOURCE.has(aspect) }) });
/** Properties can be asked for together, and can be marked on a graph. */
export const PROPERTIES: { concept: Concept; interest: Interest | null; act: (s: Sentence) => Action }[] = [
  { concept: "root", interest: "roots", act: (s) => ({ do: "solve", variables: [], target: s.target(), isRoots: true }) },
  { concept: "xintercept", interest: "roots", act: analyse("intercepts", "x") },
  { concept: "yintercept", interest: "y-intercept", act: analyse("intercepts", "y") },
  { concept: "intercept", interest: "intercepts", act: analyse("intercepts") },
  { concept: "turning", interest: "stationary_points", act: analyse("stationary_points") },
  { concept: "maximum", interest: "stationary_points", act: analyse("stationary_points", "maximum") },
  { concept: "minimum", interest: "stationary_points", act: analyse("stationary_points", "minimum") },
  { concept: "inflection", interest: "inflections", act: analyse("inflections") },
  { concept: "asymptote", interest: null, act: analyse("asymptotes") },
  { concept: "domain", interest: null, act: analyse("domain") },
  { concept: "range", interest: null, act: analyse("range") },
  { concept: "symmetry", interest: null, act: analyse("symmetry") },
  { concept: "monotonic", interest: null, act: analyse("monotonicity") },
  { concept: "concave", interest: null, act: analyse("concavity") },
  { concept: "continuous", interest: null, act: analyse("continuity") },
  { concept: "intersect", interest: "meeting", act: (s) => ({ do: "compare", wants: "meeting", targets: pairOf(s) }) },
  { concept: "derivative", interest: null, act: (s) => ({ do: "differentiate", variable: s.variable, order: 1, at: null, target: s.target({ isDerivative: true }) }) },
  { concept: "gradient", interest: null, act: (s) => ({ do: "differentiate", variable: s.variable, order: 1, at: s.parts.at?.value ?? null, target: s.target() }) },
  { concept: "tangent", interest: null, act: (s) => ({ do: "tangent", isNormal: false, at: s.parts.at?.value ?? null, target: s.target({ isProperty: true }) }) },
  { concept: "normal", interest: null, act: (s) => ({ do: "tangent", isNormal: true, at: s.parts.at?.value ?? null, target: s.target({ isProperty: true }) }) },
  { concept: "integral", interest: null, act: (s) => ({ do: "integrate", variable: s.variable, from: null, to: null, target: s.target() }) },
];
/** Two things to set side by side. Only one, or neither, may have been named. */
function pairOf(s: Sentence): Target[] {
  if (s.has("original", "modified")) return [{ ref: "original" }, { ref: "modified" }];
  if (s.parts.ref?.ref === "all") return [{ ref: "all" }];
  const targets = s.targets();
  if (targets.length === 1 && s.has("original")) return [{ ref: "original" }, { ref: "current" }];
  return targets.length === 1 && targets[0]!.ref !== "math" ? [{ ref: "all" }] : targets;
}
/** About complex numbers: one is written down, or whatever is being worked on is said to be one. */
const isOfComplex = (s: Sentence): boolean => (s.subjects.length > 0 ? s.subjects.every((x) => hasI(x.readings[0]!.json) || variablesIn(x.readings[0]!.json).join() === "z") : s.parts.unknown.length === 0);
const NOUNS: Concept[] = ["graphs", "picture", "plot", "subject", "point"];
/** Ideas that ask for the same thing from another side, and would otherwise count against it. */
const WHERE: Concept[] = [...NOUNS, "where", "find", "show", "answer"];

const FUNCTIONS: Intent[] = [
  {
    id: "roots", group: "functions", ways: ["root", "zero:0.98", "where zero", "zero make", "solve root", "yaxis zero:0"], with: [...WHERE, "equal", "solve", "make", "cross", "domain"], not: ["gradient", "rate", "derivative", "tangent", "remainder", "divide", "turns"], takes: 1,
    // "What is the root of 9" is a sum. "What are the roots" isn't.
    when: (s) => !s.any("yaxis", "axes", "xaxis") && (!s.has("evaluate") || (s.matches(/\b(?:roots|zeros|zeroes)\b/i) && !s.subjects.some((x) => variablesIn(x.readings[0]!.json).length === 0))),
    build: (s) => ({ do: "solve", variables: s.letters.filter((l) => l !== "y"), target: s.target(), isRoots: true }),
  },
  {
    // The derivative itself, where that is what was named.
    id: "roots", group: "functions", ways: ["root derivative", "root second"], with: WHERE, build: (s) => ({ do: "solve", variables: [], target: s.target(), isRoots: true }),
  },
  { id: "x_intercepts", group: "functions", ways: ["cross xaxis", "intersect xaxis", "xintercept", "xaxis intercept", "xaxis root", "where xaxis:0.95"], with: [...WHERE, "root", "intersect"], not: ["area", "revolve", "volume", "reflect", "under"], build: analyse("intercepts", "x") },
  { id: "y_intercept", group: "functions", ways: ["cross yaxis", "intersect yaxis", "yintercept", "yaxis intercept", "where yaxis:0.95"], with: [...WHERE, "intersect"], not: ["area", "revolve", "volume", "reflect"], build: analyse("intercepts", "y") },
  { id: "intercepts", group: "functions", ways: ["intercept", "cross axes", "intersect axes", "xintercept yintercept", "cross xaxis yaxis", "xaxis yaxis intercept"], with: [...WHERE, "axes", "xaxis", "yaxis", "intersect"], not: ["area", "revolve"], when: (s) => s.has("xaxis") === s.has("yaxis"), build: analyse("intercepts") },
  {
    id: "turning_points", group: "functions", ways: ["turning", "where turns", "turns subject", "find turns:0.95", "maximum minimum", "solve zero gradient", "solve zero derivative", "zero gradient", "zero rate", "zero derivative", "turns gradient", "turns derivative", "zero tangent"], with: [...WHERE, "maximum", "minimum", "tangent", "across", "derivative", "gradient", "equal", "solve", "rearrange"], not: ["zoom"],
    build: (s) => {
      // "Where is the derivative zero" is where the function itself turns.
      const target = s.target({ isProperty: true, isDerivative: true });
      return { do: "analyse", aspect: "stationary_points", target: target.ref === "current" && s.any("derivative", "gradient") ? { ref: "current", as: "source" } : target };
    },
  },
  ...(["maximum", "minimum"] as const).map((wants): Intent => ({
    id: wants, group: "functions", ways: [wants, `where ${wants}`], with: [...WHERE, "evaluate", "up", "down", "turning", "turns", "gradient", "interval"], not: [wants === "maximum" ? "minimum" : "maximum", "matrix"], details: ["range"],
    when: (s) => s.parts.lists.every((list) => list.length < 2),
    build: (s) => (s.parts.range ? { do: "extreme", wants, from: s.parts.range.from, to: s.parts.range.to, target: s.target({ isProperty: true }) } : analyse("stationary_points", wants)(s)),
  })),
  { id: "asymptotes", group: "functions", ways: ["asymptote"], with: [...WHERE, "tall", "across", "limit", "range"], build: (s) => analyse("asymptotes", s.has("tall") === s.has("across") ? undefined : s.has("tall") ? "vertical" : "horizontal")(s) },
  { id: "domain", group: "functions", ways: ["domain"], with: [...WHERE, "evaluate", "answer"], not: ["range"], build: analyse("domain") },
  {
    // "Where is it positive", "when is it above 5"
    id: "sign", group: "functions", ways: ["where positive", "where negative", "find positive:0.95", "find negative:0.95", "where morethan", "where lessthan", "morethan xaxis", "lessthan xaxis"], with: [...WHERE, "xaxis", "under"], takes: 2, not: ["area", "gradient", "rate", "derivative", "integral", "probability", "normaldist", "binomial", "count", "ways", "coin", "dice", "second"],
    when: (s) => s.any("positive", "negative", "xaxis") || s.numbers.length === 1,
    build: (s) => {
      const about = s.subjects.find((span) => numberOf(span.readings[0]!.json) === null);
      return { do: "solve", variables: [], equals: s.any("positive", "negative", "xaxis") ? 0 : s.numbers[0]!.json, relation: s.any("negative", "lessthan") ? "<" : ">", target: about ? math(about.readings) : s.parts.ref ?? { ref: "current" } };
    },
  },
  { id: "range", group: "functions", ways: ["range"], with: [...WHERE, "evaluate", "answer"], not: ["domain", "data"], when: (s) => s.numbers.length < 2 || s.subjects.some((x) => variablesIn(x.readings[0]!.json).length > 0), build: analyse("range") },
  { id: "increasing", group: "functions", ways: ["where increase", "find increase:0.95", "increase subject", "increase interval", "where up", "gradient positive", "derivative positive"], with: [...WHERE, "gradient", "up", "interval", "derivative", "bigger", "graphs", "limit"], not: ["rate", "decrease", "places", "row"], when: (s) => !s.matches(/^(?:increase|make|raise)\b/i) && !(s.has("graphs") && !s.matches(/^(?:where|when|which|what|over|on|for|find|is|tell|show|between)\b/i)) && !s.parts.amount, build: analyse("monotonicity", "increasing") },
  { id: "decreasing", group: "functions", ways: ["where decrease", "find decrease:0.95", "decrease subject", "decrease interval", "where down", "gradient negative", "derivative negative"], with: [...WHERE, "gradient", "down", "interval", "derivative", "smaller", "graphs", "limit"], not: ["rate", "increase", "places", "row"], when: (s) => !s.matches(/^(?:decrease|reduce|make|lower|drop)\b/i) && !(s.has("graphs") && !s.matches(/^(?:where|when|which|what|over|on|for|find|is|tell|show|between)\b/i)) && !s.parts.amount, build: analyse("monotonicity", "decreasing") },
  { id: "monotonicity", group: "functions", ways: ["monotonic", "increase decrease"], with: [...WHERE, "gradient"], not: ["rate"], build: analyse("monotonicity") },
  { id: "symmetry", group: "functions", ways: ["symmetry"], with: [...WHERE, "axes", "xaxis", "yaxis", "origin"], build: analyse("symmetry") },
  { id: "inflections", group: "functions", ways: ["inflection"], with: [...WHERE, "concave", "change", "up", "down"], build: analyse("inflections") },
  { id: "concavity", group: "functions", ways: ["concave", "concave up", "concave down"], with: [...WHERE, "up", "down", "change", "turns"], build: analyse("concavity") },
  { id: "continuity", group: "functions", ways: ["continuous"], with: [...WHERE, "derivative"], build: analyse("continuity") },
  { id: "intersections", group: "functions", ways: ["intersect", "where intersect", "cross:0.95", "where cross:0.95", "where equal:0.95"], with: [...WHERE, "cross", "equal", "solve", "compare"], not: ["xaxis", "yaxis", "axes", "area", "mark"], takes: 2,
    when: (s) => s.has("intersect") || s.subjects.length > 1 || s.parts.ref?.ref === "all" || s.matches(/\bthey\b|\bthem\b|\b(?:one|each)\b.*\bother\b/i),
    build: (s) => ({ do: "compare", wants: "meeting", targets: pairOf(s) }) },
  { id: "compare", group: "functions", ways: ["compare", "original modified:0.9"], with: [...WHERE, "original", "modified", "equal", "make", "change"], not: ["angle", "distance"], takes: 2, build: (s) => ({ do: "compare", wants: "difference", targets: pairOf(s) }) },
  {
    id: "plot", group: "functions", ways: ["draw", "plot", "look", "graphs:0.95", "show graphs", "find graphs", "make graphs", "draw graphs", "draw plot", "plot graphs", "show look"], with: [...NOUNS, "find", "show", "make", "axes", "look", "answer", "derivative", "original", "modified", "integral", "simultaneous", "xaxis", "yaxis", "reveal"],
    not: ["table", "zoom", "bigger", "smaller", "grid", "hide", "clearer", "fit", "mark", "chart", "area", "shade", "turning", "root", "intersect", "add", "colour", "numbers", "equalscale", "cross", "another"], details: ["range"], takes: 6,
    build: (s) => {
      if (s.has("integral")) return null;
      const range = s.parts.range ? ([numberOf(s.parts.range.from), numberOf(s.parts.range.to)] as const) : null;
      const [target, ...others] = s.targets();
      return { do: "graph", target: target!, others, range: range && range[0] !== null && range[1] !== null ? [range[0], range[1]] : null, isAdded: false };
    },
  },
  {
    id: "plot_complex", group: "functions", ways: ["draw complex", "plot complex", "show complex graphs", "graphs complex", "draw locus", "plot locus", "show locus", "find locus", "graphs locus", "locus"], with: [...NOUNS, "find", "show", "draw", "plot", "look", "make", "answer", "complex", "equal", "modulus"], not: ["add", "another", "mark"], takes: 6,
    // A locus is given by an equation in z. One of points that are only described has to be constructed.
    when: isOfComplex,
    build: (s) => { const [target, ...others] = s.targets(); return { do: "graph", target: target!, others, range: null, isAdded: false }; },
  },
  {
    id: "add_to_graph", group: "functions", ways: ["add graphs", "add subject", "add another", "add:0.95", "another graphs", "another draw", "add plot", "add draw", "another plot"], with: [...NOUNS, "another", "add", "draw", "plot", "axes", "more", "derivative", "original", "modified", "find", "show"],
    not: ["mark", "grid", "numbers", "table", "turning", "root", "intercept", "xintercept", "intersect", "row", "total", "matrix", "tangent", "vector", "places", "fraction", "atleast", "steps"], takes: 5,
    build: (s) => {
      // "Add another function" doesn't say which.
      if (s.subjects.length === 0 && !s.parts.ref && !s.any("derivative", "original", "modified") && !s.matches(/\b(?:this|it|that|these)\b/i)) return { do: "incomplete", message: "Which function should be added?", instead: ["Add x squared to the graph", "Add the derivative to the graph"] };
      if (s.subjects.length > 0 && s.subjects.every((x) => numberOf(x.readings[0]!.json) !== null)) return null;
      const [target, ...others] = s.targets().filter((t, i, all) => all.length === 1 || t.ref !== "current" || i > 0);
      return { do: "graph", target: target!, others, range: null, isAdded: true };
    },
  },
];

/** "Shift it three to the right and two up" */
function moveIn(s: Sentence): CurveMove | null {
  const move: CurveMove = {};
  const NUMBER = "((?:-|minus |negative )?(?:\\d+(?:\\.\\d+)?|[a-z]+(?: (?:and )?[a-z]+)?))";
  const each: RegExpMatchArray[] = [
    ...s.parts.text.matchAll(new RegExp(`\\b(left|right|up|upwards|down|downwards)(?:wards)? (?:by )?${NUMBER}\\b`, "gi")),
    ...s.parts.text.matchAll(new RegExp(`\\b${NUMBER} (?:units? |places? |steps? |squares? )?(?:to the |towards the )?(left|right|up|upwards|higher|down|downwards|lower)\\b`, "gi")),
  ];
  const put = (way: string, size: string): boolean => {
    const value = targetOf(size.trim(), {});
    if (value?.ref !== "math" || numberOf(value.readings[0]!.json) === null) return false;
    const { latex } = value.readings[0]!;
    const flipped = latex.startsWith("-") ? latex.slice(1) : `-${latex}`;
    if (/^r/i.test(way)) move.right ??= latex;
    else if (/^l/i.test(way)) move.right ??= flipped;
    else if (/^u/i.test(way)) move.up ??= latex;
    else move.up ??= flipped;
    return true;
  };
  for (const m of each) {
    const [side, size] = /^(?:left|right|up|down)/i.test(m[1]!) ? [m[1]!, m[2]!] : [m[2]!, m[1]!];
    const way = side.replace(/^higher$/i, "up").replace(/^lower$/i, "down");
    // "Up by three units" may catch "up by" as a number of its own.
    if (!put(way, size)) for (const word of size.split(" ").toReversed()) if (put(way, word)) break;
  }
  if (move.right === undefined && move.up === undefined && s.parts.amount && numberOf(s.parts.amount[0]!.json) !== null) {
    const way = /\b(left|right|up|down)/i.exec(s.parts.text)?.[1] ?? (s.matches(/\b(?:rais|lift|hoist)/i) ? "up" : s.matches(/\b(?:lower|drop)/i) ? "down" : s.matches(/\bvertical/i) ? "up" : s.matches(/\bhorizontal/i) ? "right" : undefined);
    if (way) put(way, s.parts.amount[0]!.latex);
  }
  return Object.keys(move).length > 0 ? move : null;
}

const MOVES: Intent[] = [
  {
    id: "translate", group: "functions", ways: ["shift", "shift up", "shift down", "shift left", "shift right", "graphs up", "graphs down", "graphs left", "graphs right", "subject up", "subject down", "subject left", "subject right"], with: [...NOUNS, "up", "down", "left", "right", "across", "tall", "xaxis", "yaxis"], not: ["zoom", "rearrange", "stretch"], details: ["amount"], takes: 3,
    // "Take the graph up 3", though not "where is the graph going up".
    when: (s) => s.has("shift") || (s.matches(/^(?:take|bring|put|have|get|send|make|drop|knock|the)\b/i) && moveIn(s) !== null),
    build: (s) => {
      const move = moveIn(s);
      const about = s.subjects.find((x) => variablesIn(x.readings[0]!.json).length > 0);
      return move ? { do: "move-curve", move, target: about ? math(about.readings) : s.parts.ref ?? { ref: "current" } } : { do: "incomplete", message: "Say which way to move it, and how far.", instead: ["Shift it 3 to the right", "Move it up by 2"] };
    },
  },
  {
    id: "reflect", group: "functions", ways: ["reflect", "reflect xaxis", "reflect yaxis", "reflect look"], with: [...NOUNS, "look", "xaxis", "yaxis", "axes", "across", "origin", "morethan", "up", "tall", "make", "turns"], not: ["probability"],
    build: (s) => ({ do: "move-curve", move: s.has("yaxis") || s.matches(/\bmirror image in the y\b|\bhorizontally\b/i) ? { isMirrored: true } : s.has("origin") ? { isFlipped: true, isMirrored: true } : { isFlipped: true }, target: s.target() }),
  },
  {
    id: "stretch", group: "functions", ways: ["stretch", "stretch across", "stretch tall"], with: [...NOUNS, "across", "tall", "xaxis", "yaxis", "up", "factorise", "axes"], not: ["grid", "numbers", "equalscale"], details: ["amount"], takes: 2,
    build: (s) => {
      const factor = s.parts.amount?.[0] ?? s.numbers[0];
      const about = s.subjects.find((x) => variablesIn(x.readings[0]!.json).length > 0);
      if (!factor) return { do: "incomplete", message: "Say how much to stretch it by.", instead: ["Stretch it vertically by a factor of 2"] };
      const isSquash = s.matches(/\b(?:squash|compress|squeez|shrink)/i) && (numberOf(factor.json) ?? 0) > 1;
      const latex = isSquash ? `\\frac{1}{${factor.latex}}` : factor.latex;
      return { do: "move-curve", move: s.any("across") || (s.has("xaxis") && !s.has("tall") && !s.matches(/\b(?:away )?from the (?:x|horizontal)\b/i)) ? { stretchAcross: latex } : { stretchUp: latex }, target: about ? math(about.readings) : s.parts.ref ?? { ref: "current" } };
    },
  },
];

// --------------------------------------------------------------- calculus

const ORDERS: [RegExp, number][] = [[/\bfourth\b/i, 4], [/\bfifth\b/i, 5]];
const orderOf = (s: Sentence): number => (s.any("third") ? 3 : s.any("second") || (s.has("twice") && s.has("derivative")) ? 2 : (ORDERS.find(([p]) => p.test(s.parts.text))?.[1] ?? 1));

const CALCULUS: Intent[] = [
  {
    id: "differentiate", group: "calculus", ways: ["derivative", "rate", "rate change", "rate increase", "rate decrease", "gradient", "gradient change", "second", "third", "derivative twice", "change where:0.8", "find change:0.75", "rate gradient", "implicit"],
    with: [...WHERE, "twice", "chainrule", "implicit", "evaluate", "change", "derivative", "gradient", "rate", "make", "increase", "decrease", "tangent", "bothsides"], not: ["positive", "negative", "zero", "root", "integral", "turning", "turns", "steps", "draw", "add", "normal", "ode", "vectorcalculus", "compare", "mark", "limit"], details: ["at", "variable"],
    when: (s) => !(s.has("tangent") && !s.matches(/\b(?:gradient|slope|steepness|rate)\b.*\b(?:tangent|line)\b/i)) && !(s.any("plot", "graphs", "look") && s.has("derivative") && s.any("show", "draw", "make") && !s.any("find")) || s.matches(/\b(?:gradient|slope) of (?:the|this) (?:graph|curve|plot)\b/i),
    build: (s) => ({ do: "differentiate", variable: s.variable, order: orderOf(s), at: s.parts.at?.value ?? null, target: s.target({ isDerivative: true }), ...(s.has("implicit") ? { isImplicit: true } : {}) }),
  },
  {
    id: "steps", group: "calculus", ways: ["steps", "steps derivative", "steps integral", "steps solve", "steps factorise", "steps simplify"], with: [...WHERE, "derivative", "make", "answer", "chainrule", "rate", "gradient", "second"], not: ["row", "table", "interval"], details: ["variable"],
    when: (s) => s.parts.lists.length === 0,
    build: (s) => {
      const others: [Concept, string][] = [["integral", "integrating"], ["solve", "solving"], ["root", "solving"], ["factorise", "factorising"], ["expand", "expanding"], ["simplify", "simplifying"], ["square", "completing the square"], ["rearrange", "rearranging"], ["limit", "finding limits"]];
      return { do: "steps", of: others.find(([c]) => s.has(c))?.[1] ?? null, variable: s.variable, target: s.target({ isDerivative: true }) };
    },
  },
  {
    id: "integrate", group: "calculus", ways: ["integral", "integral limits"], with: [...WHERE, "byparts", "bysubstitution", "evaluate", "make", "chainrule", "up", "answer"], not: ["area", "steps", "vectorcalculus", "shade", "draw", "tangent"], details: ["range", "variable"], takes: 1,
    build: (s) => {
      if (/^(?:change|set|make|move|switch|update|replace|alter|adjust)\b/i.test(s.parts.text) && s.has("limits")) return null;
      return { do: "integrate", variable: s.variable, from: s.parts.range?.from ?? null, to: s.parts.range?.to ?? null, target: s.target() };
    },
  },
  {
    id: "area", group: "calculus", ways: ["area under", "area", "area enclosed", "shade", "shade under", "area xaxis", "area integral", "enclosed cross:0", "shade area", "shade enclosed"], with: [...WHERE, "graphs", "under", "xaxis", "yaxis", "axes", "enclosed", "integral", "draw", "shade", "make", "intersect", "evaluate", "simultaneous", "mark", "reveal", "total", "maximum"], not: ["triangle", "circle", "vector", "matrix", "volume", "revolve", "distance"], details: ["range"], takes: 2,
    build: (s) => {
      const [from, to] = [s.parts.range?.from ?? null, s.parts.range?.to ?? null];
      const curves = s.subjects.filter((x) => variablesIn(x.readings[0]!.json).length > 0);
      const isPair = curves.length > 1 || s.parts.ref?.ref === "all" || s.matches(/\b(?:they|them)\b/i);
      if (isPair) return { do: "between", from, to, isDrawn: s.any("shade", "draw"), targets: curves.length > 1 ? curves.map((x) => math(x.readings)) : [{ ref: "all" }] };
      const target = s.target();
      // "Find the shaded area" asks how big it is, and "find the area and shade it" for the picture.
      const isShaded = s.matches(/\bshaded\b/i) && s.any("find", "evaluate") && !s.any("draw", "show", "picture");
      if (!isShaded && s.any("shade", "draw", "show", "picture", "graphs", "plot", "reveal", "mark") && !s.any("evaluate")) return { do: "area", from, to, method: "none", strips: null, target };
      return { do: "between", from, to, isDrawn: false, targets: [target] };
    },
  },
  {
    id: "revolve", group: "calculus", ways: ["revolve", "volume revolve", "volume:0.9", "revolve xaxis", "revolve yaxis"], with: [...WHERE, "xaxis", "yaxis", "volume", "draw", "make", "area", "degree", "under", "axes"], not: ["matrix"], details: ["range"],
    when: (s) => s.has("revolve") || s.parts.range !== null || s.matches(/\brevolution\b/i),
    build: (s) => ({ do: "revolve", axis: s.has("yaxis") ? "y" : s.has("xaxis") ? "x" : null, degrees: null, from: s.parts.range?.from ?? null, to: s.parts.range?.to ?? null, target: s.target() }),
  },
  {
    id: "limit", group: "calculus", ways: ["limit", "find:0.95", "", "asymptote:0.6"], with: [...WHERE, "limit", "evaluate", "change", "increase", "equal", "range"], details: ["approaches"],
    when: (s) => s.parts.approaches !== null,
    build: (s) => ({ do: "limit", variable: s.parts.approaches!.variable ?? "x", approaches: s.parts.approaches!.value, target: s.target() }),
  },
  ...(["tangent", "normal"] as const).map((name): Intent => ({
    id: name, group: "calculus", ways: [name], with: [...WHERE, "draw", "gradient", "make", "cross", "point", ...(name === "tangent" ? [] : (["tangent"] as Concept[]))], not: ["normaldist", "probability", "mean", "deviation"].filter((c) => c !== "normaldist" || name === "tangent") as Concept[], details: ["at"], takes: 1,
    when: (s) => !s.matches(/\b(?:gradient|slope|steepness) (?:of|to) (?:the |a |its )?(?:tangent|normal|touching)\b/i),
    build: (s) => ({ do: "tangent", isNormal: name === "normal", at: s.parts.at?.value ?? null, target: s.target({ isProperty: true }) }),
  })),
];

// ------------------------------------------------- statistics and chance

const MEASURES: [Concept, StatisticsMeasure, number?][] = [
  ["summary", "summary"], ["correlation", "correlation"], ["regression", "regression"], ["iqr", "interquartile-range"], ["quartile", "quartiles"], ["deviation", "standard-deviation"], ["variance", "variance"], ["median", "median"], ["mode", "mode"], ["mean", "mean"],
  ["spread", "range"], ["range", "range"], ["total", "sum", 0.97], ["count", "count", 0.95], ["maximum", "maximum", 0.97], ["minimum", "minimum", 0.97],
];
const dataOf = (s: Sentence): Reading[][] | null => {
  // Points hold two lists, one across and one up.
  const pairs = s.parts.spans.flatMap((span) => {
    const inner = headOf(span.readings[0]!.json) === "Delimiter" ? (span.readings[0]!.json as MathJson[])[1]! : null;
    const parts = inner && headOf(inner) === "Sequence" ? (inner as MathJson[]).slice(1) : [];
    return parts.length === 2 && parts.every((p) => numberOf(p) !== null) ? [parts.map((p) => readingOf(String(numberOf(p)), p))] : [];
  });
  if (pairs.length > 1) return [pairs.map((p) => p[0]!), pairs.map((p) => p[1]!)];
  const lists = s.parts.lists.filter((list) => list.length > 0);
  if (lists.length === 1 && s.any("correlation", "regression")) {
    // "1, 2, 3 and 2, 4, 5": the "and" in the middle divides them.
    const [spans] = s.parts.listed ?? [];
    const cut = spans?.findIndex((x, i) => i > 0 && /\b(?:and|with)\s*$/i.test(x.before)) ?? -1;
    if (cut > 0 && cut * 2 === lists[0]!.length) return [lists[0]!.slice(0, cut), lists[0]!.slice(cut)];
  }
  return lists.length === 0 ? null : lists;
};

/** The measure an idea stands for, where there are numbers to take it of. */
export function measuresIn(concepts: readonly Concept[]): { id: StatisticsMeasure; act: (s: Sentence) => Action } | null {
  const found = MEASURES.find(([concept]) => concepts.includes(concept));
  return found ? { id: found[1], act: (s) => ({ do: "statistics", measure: found[1], data: dataOf(s) }) } : null;
}

const STATISTICS: Intent[] = [
  ...MEASURES.map(([concept, measure, sure = 1]): Intent => ({
    id: measure, group: "statistics", ways: [`${concept}:${sure}`, `${concept} data`], takes: 200, with: ["change", "find", "show", "make", "data", "evaluate", "where", "answer", "table", "point", "subject", "mark", "total", "spread", "compare", "gradient", ...(sure === 1 && ["correlation", "regression"].includes(concept) ? (["enclosed"] as Concept[]) : []), ...(concept === "regression" ? (["maximum", "draw", "correlation"] as Concept[]) : [])],
    not: ["binomial", "normaldist", "probability", "distribution"],
    when: (s) => {
      const numbers = dataOf(s)?.flat().length ?? 0;
      const isFunction = s.subjects.some((x) => variablesIn(x.readings[0]!.json).length > 0);
      // A word such as "range" or "total" means this only when there are numbers to use.
      return !isFunction && (numbers > 1 || (numbers === 0 && (sure === 1 && (!["range", "spread"].includes(concept) || (concept === "spread" && s.matches(/\b(?:lowest|smallest|minimum)\b/i))) || s.has("table") || s.matches(/\b(?:data|numbers|list|set|sample|scores?|observations?|results|marks|measurements|readings|figures)\b|\b(?:these|those|my|the) values\b/i))));
    },
    build: (s) => ({ do: "statistics", measure, data: dataOf(s) }),
  })),
  {
    id: "probability", group: "statistics", isWorldly: true, ways: ["probability", "binomial", "probability normaldist", "probability binomial", "normaldist deviation", "coin", "dice"], takes: 200, details: ["at", "range", "amount", "upTo"],
    with: ["find", "coin", "dice", "binomial", "normaldist", "normal", "mean", "deviation", "variance", "atleast", "atmost", "morethan", "lessthan", "exactly", "enclosed", "variance", "evaluate", "where", "reflect", "equal", "more", "fewer", "count", "data", "under", "make", "bigger", "smaller", "ways", "turning", "yaxis", "total", "minimum", "maximum", "choose"],
    not: ["conditional", "distribution", "hypothesis"], when: (s) => s.has("probability") || (s.any("coin", "dice") && s.numbers.length > 0) || chanceIn(s.written) !== null,
    build: (s) => {
      const found = chanceIn(s.written);
      return found ? { do: "probability", ...found } : { do: "incomplete", message: "Say how the chances are spread, and which values you want.", instead: ["The probability of exactly 3 successes in 10 trials with probability 0.4", "The probability that a normal variable with mean 100 and standard deviation 15 is less than 120"] };
    },
  },
  ...(["choose", "permute"] as const).map((kind): Intent => ({
    id: kind === "choose" ? "combinations" : "permutations", group: "statistics", isWorldly: true, ways: [kind, `ways ${kind}`, `count ${kind}`], takes: 3, details: ["at", "range", "amount"], with: ["find", "ways", "count", "data", "make", "where", "evaluate", "exactly", "subject", "point", ...(kind === "permute" ? (["choose"] as Concept[]) : [])], not: ["probability", "binomial", ...(kind === "choose" ? (["permute"] as Concept[]) : [])],
    build: (s) => {
      const values = s.numbers.filter((r) => Number.isInteger(numberOf(r.json)));
      if (values.length === 1 && kind === "permute") return { do: "count", ways: "permutations", from: values[0]!, taking: values[0]! };
      if (values.length !== 2) return { do: "incomplete", message: "Say how many there are, and how many are taken.", instead: [kind === "choose" ? "How many ways can 3 be chosen from 10" : "How many ways can 3 of 10 be arranged"] };
      const [a, b] = values as [Reading, Reading];
      const isSmallFirst = numberOf(a.json)! < numberOf(b.json)!;
      return { do: "count", ways: kind === "choose" ? "combinations" : "permutations", from: isSmallFirst ? b : a, taking: isSmallFirst ? a : b };
    },
  })),
];

// -------------------------------------------- vectors, complex, matrices

const VECTORS: [Concept, string, VectorOperation, 1 | 2][] = [
  ["dot", "dot_product", "dot", 2], ["crossproduct", "cross_product", "cross", 2], ["unit", "unit_vector", "unit", 1], ["magnitude", "magnitude", "magnitude", 1], ["angle", "angle_between", "angle", 2], ["distance", "distance", "distance", 2], ["midpoint", "midpoint", "midpoint", 2],
];
const isTuple = (json: MathJson) => (headOf(json) === "Delimiter" && headOf((json as MathJson[])[1]!) === "Sequence") || headOf(json) === "Matrix";
const COMPLEX: [Concept, string, ComplexOperation][] = [
  ["modulus", "modulus", "modulus"], ["magnitude", "modulus", "modulus"], ["argument", "argument", "argument"], ["conjugate", "conjugate", "conjugate"], ["real", "real_part", "real-part"], ["imaginary", "imaginary_part", "imaginary-part"], ["polarform", "polar_form", "polar-form"],
];
const hasI = (json: MathJson): boolean => JSON.stringify(json).includes('"i"') || JSON.stringify(json).includes("ImaginaryUnit");
const MATRIX: [Concept, MatrixOperation][] = [
  ["determinant", "determinant"], ["inverse", "inverse"], ["transpose", "transpose"], ["eigenvalue", "eigenvalues"], ["eigenvector", "eigenvectors"], ["trace", "trace"], ["rank", "rank"],
];

/** Whatever a solid on the page may be called. */
const SHAPES: [RegExp, Shape | null][] = [
  [/\bcylinders?\b|\btubes?\b/i, "cylinder"], [/\bcones?\b/i, "cone"], [/\bspheres?\b|\bballs?\b/i, "sphere"], [/\bcuboids?\b|\bbox(?:es)?\b/i, "cuboid"], [/\bcubes?\b/i, "cube"], [/\bsolids?\b|\bshapes?\b|\bfigures?\b|\bobjects?\b/i, null],
];
const shapeIn = (text: string) => SHAPES.find(([names]) => names.test(text));

const FURTHER: Intent[] = [
  {
    id: "measure", group: "geometry", ways: ["volume", "surfacearea", "volume surfacearea", "volume area", "crosssection", "crosssection area"], with: [...WHERE, "make", "evaluate", "total", "equal", "area"], takes: 1, not: ["revolve", "integral"],
    // "The volume of the cube" has no x cubed in it.
    when: (s) => s.parts.range === null && (s.subjects.length === 0 || SOLID.test(s.parts.text)),
    build: (s) => ({
      do: "measure", shape: shapeIn(s.parts.text)?.[1] ?? null,
      of: s.has("crosssection") ? ["section"] : [...(s.has("volume") ? ["volume" as const] : []), ...(s.has("surfacearea") || (s.has("area") && s.has("volume")) ? ["surface" as const] : [])],
    }),
  },
  ...VECTORS.map(([concept, id, operation, needs]): Intent => ({
    id, group: "geometry", ways: [concept, `${concept} vector`, `${concept} point`], with: ["find", "vector", "point", "where", "subject", "enclosed", "modulus", "evaluate", "origin", "intersect", "magnitude", "simultaneous", "unit"].filter((c) => c !== concept) as Concept[], takes: 2, details: ["at"], not: concept === "magnitude" ? ["unit", "complex", "graphs"] : ["complex", "graphs"],
    when: (s) => s.subjects.length > 0 ? s.subjects.every((x) => isTuple(x.readings[0]!.json)) : !s.has("complex"),
    build: (s) => {
      const written = s.subjects.map((x) => math(x.readings));
      if (written.length === 0 && s.parts.ref?.ref !== "all" && needs === 2) return { do: "vector", operation, targets: [{ ref: "all" }] };
      if (needs === 2 && written.length === 1 && s.has("origin")) return { do: "vector", operation, targets: [math([readingOf("(0,0)", ["Delimiter", ["Sequence", 0, 0]])]), written[0]!] };
      return { do: "vector", operation, targets: written.length > 0 ? written : [s.target()] };
    },
  })),
  {
    // "A cross b", "cross (1, 2, 3) with (4, 5, 6)"
    id: "cross_product", group: "geometry", ways: ["cross", "intersect"], with: ["find", "vector", "cross", "intersect"], takes: 2, not: ["xaxis", "yaxis", "axes", "where", "graphs", "point", "mark"],
    when: (s) => s.matches(/\bcross\b/i) && s.parts.spans.length === 2 && s.parts.spans.every((x) => isTuple(x.readings[0]!.json) || /^[a-hj-wA-W]$/.test(String(x.readings[0]!.json))),
    build: (s) => ({ do: "vector", operation: "cross", targets: s.parts.spans.map((x): Target => (isTuple(x.readings[0]!.json) ? math(x.readings) : { ref: "named", name: x.readings[0]!.json as string })) }),
  },
  ...COMPLEX.map(([concept, id, operation]): Intent => ({
    id, group: "further", ways: [concept, `${concept} complex`], with: ["find", "complex", "make", "subject", "where", "data", "magnitude", "modulus", "angle", "evaluate"], not: ["vector"],
    when: (s) => s.subjects.some((x) => hasI(x.readings[0]!.json)) || s.has("complex") || s.matches(/\bz\b/i) || (s.subjects.length === 0 && concept !== "magnitude" && concept !== "real"),
    build: (s) => ({ do: "complex", operation, target: s.matches(/\bz\b/i) && s.subjects.length === 0 ? { ref: "named", name: "z" } : s.target() }),
  })),
  ...MATRIX.map(([concept, operation]): Intent => ({
    id: operation, group: "further", ways: [concept, `${concept} matrix`], with: ["find", "matrix", "vector", "make", "where", "subject", "root"], not: ["inversefunction"], takes: 1,
    when: (s) => concept !== "inverse" || s.has("matrix") || s.subjects.every((x) => headOf(x.readings[0]!.json) === "Matrix"),
    build: (s) => ({ do: "matrix", operation, targets: [s.target()] }),
  })),
];

// ------------------------------------------------------- the page itself

/** The colours curves come in, by the words for them. Red is the one nearest to it. */
const COLOURS = { blue: "blue", red: "orange", orange: "orange", green: "green", violet: "violet", ochre: "ochre", rose: "rose", graphite: "graphite" } as const satisfies Partial<Record<Concept, CurveColor>>;
const COLOUR_WORDS = Object.keys(COLOURS) as (keyof typeof COLOURS)[];
/** The letters that a slider is asked for: the a of "a slider for a", which is no article there. */
const slidersIn = (s: Sentence): string[] => {
  const named = /\bslide(?:rs?|bars?|[ -]bars?)\s+(?:for|of|on|called|named|to (?:control|change|vary)|controlling|that (?:controls?|changes?))\s+((?:the )?(?:(?:letters?|values?(?: of)?|parameters?|constants?|coefficients?)\s+)?[a-z](?:(?:\s*,\s*(?:and\s+)?|\s+and\s+)[a-z])*)\b(?!\s*[=(^])/i.exec(s.parts.text)?.[1];
  const letters = named ? [...named.matchAll(/(?<![a-z])[a-z](?![a-z])/gi)].map((m) => m[0]) : s.letters;
  return [...new Set(letters)].filter((l) => !/^[xy]$/.test(l));
};
/** Which curve is spoken of: the second, the last, or one given by its formula. */
const whichCurve = (s: Sentence): number | "last" | "others" | { readings: Reading[] } | null =>
  s.matches(/\b(?:others|other (?:curves?|functions?|graphs?|lines?|ones?)|everything else|all but the first)\b/i) ? "others" : s.subjects[0] ? { readings: s.subjects[0].readings } : s.parts.nth;

const INTERESTS: [Concept, Interest][] = [["intersect", "meeting"], ["turning", "stationary_points"], ["turns", "stationary_points"], ["maximum", "maximum"], ["minimum", "minimum"], ["root", "roots"], ["zero", "roots"], ["xintercept", "roots"], ["yintercept", "y-intercept"], ["intercept", "intercepts"], ["inflection", "inflections"]];
export function interestsIn(s: Sentence): Interest[] {
  const found = INTERESTS.flatMap(([c, interest]) => (s.has(c) ? [interest] : []));
  // "The intercepts with the x axis" are only some of them.
  if (s.has("intercept") && !s.any("cross", "xintercept", "yintercept") && s.has("xaxis") !== s.has("yaxis")) return [s.has("xaxis") ? "roots" : "y-intercept"];
  if (s.has("cross")) found.push(s.has("yaxis") && !s.has("xaxis") ? "y-intercept" : s.has("xaxis") && !s.has("yaxis") ? "roots" : s.has("axes") || s.has("xaxis") ? "intercepts" : "meeting");
  // "The highest and lowest points" are all of them, and "the minimum turning point" is one.
  if (found.includes("maximum") && found.includes("minimum")) return [...new Set(found.filter((i) => i !== "maximum" && i !== "minimum").concat("stationary_points"))];
  return [...new Set(found.filter((i) => i !== "stationary_points" || !(found.includes("maximum") || found.includes("minimum"))))];
}
const GRAPH: Concept[] = ["graphs", "view", "picture", "plot", "axes", "xaxis", "yaxis", "show", "make", "subject"];
/** Things on a page that aren't graphs, and have sizes of their own. */
const OTHER: Concept[] = ["table", "places", "figures", "digits", "row", "decimal", "fraction", "interval"];
const graph = (change: (s: Sentence) => Extract<Action, { do: "change-graph" }>["change"] | null) => (s: Sentence): Action | null => {
  const made = change(s);
  return made && { do: "change-graph", change: made };
};

const MARKABLE = ["mark", "show graphs", "show plot", "show picture", "show axes", "draw", "reveal graphs", "add"];
const WORKSPACE: Intent[] = [
  {
    id: "mark", group: "workspace", ways: ["root", "zero", "turning", "turns", "maximum", "minimum", "intercept", "xintercept", "yintercept", "intersect", "inflection", "cross"].flatMap((what) => MARKABLE.filter((how) => what !== "zero" || how !== "add").map((how) => `${how} ${what}`)), takes: 2,
    with: [...WHERE, "mark", "xaxis", "yaxis", "axes", "maximum", "minimum", "turning", "turns", "intercept", "root", "xintercept", "yintercept", "intersect", "inflection", "cross", "add", "make", "reveal", "numbers", "zero", "equal", "simultaneous", "draw"], not: ["zoom", "zoomin", "area", "hide", "table", "colour"],
    build: (s) => {
      const what = interestsIn(s);
      const targets = s.subjects.length > 0 ? s.targets() : [s.parts.ref ?? { ref: what.includes("meeting") ? "all" : "current" } as Target];
      return what.length > 0 ? { do: "mark", what, target: targets[0]!, others: targets.slice(1) } : null;
    },
  },
  {
    id: "mark", group: "workspace", ways: ["mark point", "mark", "add point"], with: ["graphs", "picture", "plot", "add", "find", "point"], when: (s) => s.subjects.length === 1 && (isTuple(s.subjects[0]!.readings[0]!.json) || hasI(s.subjects[0]!.readings[0]!.json)),
    build: (s) => ({ do: "graph", target: s.target(), others: [], range: null, isAdded: true }),
  },
  {
    // "Plot the roots on the graph"
    id: "mark", group: "workspace", ways: ["plot root", "plot turning", "plot maximum", "plot minimum", "plot intercept", "plot xintercept", "plot yintercept", "plot intersect", "plot inflection"], with: [...WHERE, "maximum", "minimum", "turning", "intercept", "root"], takes: 0,
    when: (s) => s.matches(/^(?:plot|put|draw)\b/i), build: (s) => { const what = interestsIn(s); return what.length > 0 ? { do: "mark", what, target: s.parts.ref ?? { ref: what.includes("meeting") ? "all" : "current" }, others: [] } : null; },
  },
  { id: "unmark", group: "workspace", ways: ["hide mark", "hide point", "hide turning", "hide root", "hide intercept", "hide intersect"], with: [...GRAPH, "mark", "point", "turning", "root", "intercept"], build: graph(() => ({ isUnmarked: true })) },
  {
    id: "zoom", group: "workspace", ways: ["zoomin", "zoomout", "zoom", "zoomin root", "zoomin turning", "zoomin intersect", "zoom origin", "zoomin origin"], with: [...GRAPH, "origin", "root", "zero", "turning", "turns", "maximum", "minimum", "intersect", "intercept", "xintercept", "yintercept", "inflection", "bigger", "where", "cross", "more", "point", "find", "reveal", "clearer"], details: ["at", "amount", "range"], takes: 1,
    build: graph((s) => {
      const zoom = s.has("zoomout") ? 0.5 : 2;
      const times = s.parts.amount ? numberOf(s.parts.amount[0]!.json) : null;
      const [interest] = interestsIn(s);
      const point = s.subjects.find((x) => isTuple(x.readings[0]!.json));
      if (s.parts.range) return { across: [s.parts.range.from, s.parts.range.to] };
      const place = s.parts.at?.value[0]!.json ?? null;
      const around = point ? { x: ((point.readings[0]!.json as MathJson[])[1] as MathJson[])[1]!, y: ((point.readings[0]!.json as MathJson[])[1] as MathJson[])[2]! } : interest ?? (s.has("origin") ? "origin" as const : place !== null ? { x: place, y: null } : undefined);
      return { zoom: times && times > 0 ? (s.has("zoomout") ? 1 / times : times) : zoom, ...(around ? { around } : {}) };
    }),
  },
  {
    id: "resize", group: "workspace", ways: ["bigger graphs", "bigger:0.9", "smaller:0.9", "smaller graphs", "bigger picture", "smaller picture", "bigger plot", "smaller plot"], with: [...GRAPH, "more", "fewer", "find"], not: [...OTHER, "zoom", "mark"], when: (s) => s.any("graphs", "picture", "plot") || s.matches(/^(?:shrink|enlarge|bigger|smaller|larger|scale)\b|\b(?:graph|picture|plot)\b/i),
    build: graph((s) => ({ size: s.has("bigger") ? 1.4 : 1 / 1.4 })),
  },
  {
    id: "clear_up", group: "workspace", ways: ["clearer graphs", "clearer picture", "clearer plot", "clearer subject:0.95", "clearer make:0.95", "simplify graphs"], with: [...GRAPH, "find", "more"], not: [...OTHER, "smaller"],
    build: graph(() => ({ isFitted: true, size: 1.25, show: { grid: true, axes: true, labels: true } })),
  },
  { id: "fit_view", group: "workspace", ways: ["fit graphs", "fit", "fit zoom", "fit zoomout", "fit picture", "fit plot"], with: [...GRAPH, "zoom", "zoomout", "origin", "find", "look"], not: [...OTHER, "regression", "data"], build: graph(() => ({ isFitted: true })) },
  { id: "equal_scale", group: "workspace", ways: ["equalscale"], with: [...GRAPH, "find", "equal", "numbers", "stretch"], build: graph(() => ({ isEqual: true })) },
  ...(["grid", "numbers", "axes"] as const).map((part): Intent => ({
    id: part, group: "workspace", ways: [`hide ${part}`, `reveal ${part}`, `add ${part}`, `show ${part}`, `mark ${part}`], with: [...GRAPH, "hide", "reveal", "add", "find", "where", "mark", "grid", "numbers"], not: ["area", "revolve", "cross", "root", "intercept", "turning", "draw", "zoom"],
    when: (s) => part !== "axes" || (!s.any("grid", "numbers") && !s.parts.range && s.parts.spans.length === 0),
    build: graph((s) => {
      const isShown = !s.has("hide") || (s.has("reveal") && !s.matches(/\b(?:hide|remove|off|rid|no|without|not|delete|erase|clear|drop|lose|away)\b/i));
      return { show: { ...(s.has("grid") ? { grid: isShown } : {}), ...(s.has("numbers") ? { labels: isShown } : {}), ...(s.has("axes") ? { axes: isShown } : {}) } };
    }),
  })),
  {
    id: "remove_curve", group: "workspace", ways: ["hide subject", "hide graphs", "hide plot", "hide:0.95", "reveal subject:0.97"], with: ["subject", "graphs", "plot", "picture", "find", "point", "add", "another"], takes: 1, not: ["grid", "numbers", "axes", "table", "expand", "factorise", "row", "cross", "clearer", "coefficient", "zero", "mark", "turning", "root", "intercept"],
    when: (s) => whichCurve(s) !== null && (s.matches(/\b(?:curve|graph|plot|function|one|other|others|else|line)s?\b/i) || (s.matches(/^hide\b/i) && s.subjects.length === 1)),
    build: graph((s) => ({ curve: { which: whichCurve(s)!, change: s.has("hide") ? (s.matches(/\bhide\b/i) ? "hide" : "remove") : "show" } })),
  },
  {
    id: "colour_curve", group: "workspace", ways: COLOUR_WORDS.flatMap((c) => [`make ${c}`, `colour ${c}`, `${c}:0.95`]), with: ["subject", "graphs", "plot", "make", "colour", "find", "picture", "change", "mark"], takes: 1,
    build: graph((s) => ({ curve: { which: whichCurve(s) ?? "last", change: { color: COLOURS[COLOUR_WORDS.find((c) => s.has(c))!] } } })),
  },
  {
    id: "slider", group: "workspace", ways: ["slider", "add slider", "make slider", "show slider", "reveal slider", "draw slider", "another slider", "slider graphs", "slider draw", "slider plot"], details: ["range"], takes: 6,
    with: [...GRAPH, "slider", "add", "another", "more", "draw", "find", "reveal", "change", "coefficient", "constantterm", "evaluate", "extend", "begin", "where", "substitute", "total", "shift"],
    build: (s) => {
      const names = slidersIn(s);
      const formulas = s.subjects.filter((x) => typeof x.readings[0]!.json !== "string" && numberOf(x.readings[0]!.json) === null);
      const range = s.parts.range ? ([s.parts.range.from, s.parts.range.to] as [MathJson, MathJson]) : null;
      if (formulas.length === 0) return { do: "change-graph", change: { sliders: { names, range } } };
      const [target, ...others] = formulas.map((x) => math(x.readings));
      return { do: "graph", target: target!, others, range: null, isAdded: false, sliders: names };
    },
  },
  {
    id: "set_window", group: "workspace", ways: ["xaxis", "yaxis", "axes", "graphs", "extend graphs", "extend xaxis", "extend yaxis", "show graphs", "extend plot", "plot", "change xaxis", "change yaxis", "change graphs", "change axes"], with: [...GRAPH, "extend", "begin", "change", "range", "domain", "limits", "interval", "find", "numbers", "stretch"], details: ["range"], takes: 0, not: ["area", "revolve", "cross", "volume", "draw", "integral", "under"],
    when: (s) => s.parts.range !== null && s.matches(/^(?:make|change|set|extend|show|let|adjust|widen|have|stretch|move|use|limit|restrict|the)\b/i),
    build: graph((s) => (s.has("yaxis") ? { upwards: [s.parts.range!.from, s.parts.range!.to] } : { across: [s.parts.range!.from, s.parts.range!.to] })),
  },
  {
    id: "pan", group: "workspace", ways: ["left", "right", "up", "down"], with: [...GRAPH, "shift", "more", "look", "view", "zoom", "xaxis", "yaxis"], when: (s) => s.matches(/\bview\b|\bwindow\b|\b(?:look|scroll|pan)\b/i),
    build: graph((s) => ({ pan: [s.has("right") ? 0.5 : s.has("left") ? -0.5 : 0, s.has("up") ? 0.5 : s.has("down") ? -0.5 : 0] })),
  },
  {
    // "Show it from 0 to 10"
    id: "plot", group: "functions", ways: ["show:0.95", "reveal:0.95"], with: ["show", "reveal", "xaxis"], details: ["range"], takes: 1, not: ["graphs", "area", "table", "integral"], when: (s) => s.parts.range !== null && s.matches(/^(?:show|display|see)\b/i),
    build: (s) => { const [low, high] = [numberOf(s.parts.range!.from), numberOf(s.parts.range!.to)]; return low === null || high === null ? null : { do: "graph", target: s.target(), others: [], range: [low, high], isAdded: false }; },
  },
  {
    id: "make_table", group: "workspace", ways: ["table", "table make", "table show"], with: ["find", "make", "show", "evaluate", "where", "subject", "data", "interval", "row", "answer", "draw", "begin", "extend", "xaxis", "original"], details: ["range", "amount", "upTo"], takes: 6, not: ["finer", "coarser", "hide", "more", "bigger", "smaller"],
    when: (s) => !s.matches(/^(?:make|let|have|extend|change|continue) (?:the|this|that) table (?:go|run|start|stop|end|reach|longer|to|up|bigger|continue|use|have)\b/i) && !s.has("extend") && !(s.has("interval") && s.subjects.length > 0 && s.subjects.every((x) => variablesIn(x.readings[0]!.json).length === 0)) && s.any("make", "show", "find", "draw") || s.matches(/^(?:tabulate|table)\b/i),
    build: (s) => {
      const range = s.parts.range ? [numberOf(s.parts.range.from), numberOf(s.parts.range.to)] : null;
      const targets = s.subjects.filter((x) => variablesIn(x.readings[0]!.json).length > 0).map((x) => math(x.readings));
      // "Table up to 10" may be about one that is there.
      if (targets.length === 0 && s.parts.upTo !== null) return { do: "change-table", change: { to: s.parts.upTo } };
      return { do: "table", targets: targets.length > 0 ? targets : [s.target()], variable: null, range: range && range[0] != null && range[1] != null ? [range[0], range[1]] : null, step: s.parts.amount && s.has("interval") ? numberOf(s.parts.amount[0]!.json) : null, rows: null };
    },
  },
  {
    id: "change_table", group: "workspace", ways: ["finer", "coarser", "table finer", "table coarser", "table extend", "extend:0.95", "table begin", "table", "interval", "table interval", "row more", "row", "substitute extend", "interval change", "table more", "table bigger:0.9"], with: ["table", "make", "interval", "extend", "begin", "find", "row", "change", "more", "fewer", "show", "bigger", "smaller", "evaluate", "add", "reveal", "domain", "subject", "increase", "decrease"], details: ["range", "upTo", "amount"], takes: 2,
    not: ["graphs", "area", "integral", "draw"],
    when: (s) => s.any("finer", "coarser", "extend", "begin") || s.parts.range !== null || s.parts.upTo !== null || s.parts.startAt !== null || s.any("row", "interval") || (s.has("table") && s.any("more", "bigger")),
    build: (s) => {
      const { range, upTo, startAt, amount } = s.parts;
      const number = amount?.[0]?.json ?? s.numbers[0]?.json ?? null;
      if (range) return { do: "change-table", change: { from: range.from, to: range.to } };
      if (s.has("row") && s.numbers.length === 1) return { do: "change-table", change: { rows: numberOf(s.numbers[0]!.json)! } };
      const share = s.matches(/\b(?:in|by) halves\b|\bhalf steps\b/i) ? 2 : s.matches(/\b(?:in|by) quarters\b/i) ? 4 : s.matches(/\b(?:in|by) tenths\b/i) ? 10 : null;
      if (share !== null) return { do: "change-table", change: { step: ["Rational", 1, share] } };
      if (s.has("finer")) return { do: "change-table", change: { step: "finer" } };
      if (s.has("coarser")) return { do: "change-table", change: { step: "coarser" } };
      if (s.has("interval") && number !== null) return { do: "change-table", change: { step: number } };
      if (upTo !== null || startAt !== null) return { do: "change-table", change: { ...(startAt !== null ? { from: startAt } : {}), ...(upTo !== null ? { to: upTo } : {}) } };
      if (s.any("more", "bigger") && s.any("row", "table")) return { do: "change-table", change: { step: "finer" } };
      return null;
    },
  },
  {
    id: "as_fraction", group: "workspace", ways: ["fraction", "fraction answer", "fraction make", "fraction show"], with: ["find", "show", "make", "answer", "exact", "simplify", "evaluate", "change", "reveal", "where"], not: ["partial", "decimal", "divide", "add"], when: (s) => s.matches(/\b(?:as|in|into|to|a|proper) (?:an? )?(?:exact |proper |simple )?fraction|^(?:a )?fraction$|fraction(?:al)? form|as fractions|in fractions/i),
    build: (s) => ({ do: "present", style: { as: "fraction", places: null }, target: s.target() }),
  },
  {
    id: "as_percent", group: "workspace", ways: ["percent", "percent answer", "percent decimal:0.97"], with: ["find", "show", "make", "answer", "change", "evaluate", "reveal", "where", "places", "decimal", "figures"], details: ["places"], not: ["increase", "decrease", "normaldist", "probability"],
    when: (s) => !s.matches(/\b(?:add|plus)\b/i) && s.matches(/\b(?:as|in|into|to) (?:an? )?(?:percentage|percent|per cent|%)|percentage form|^(?:an? )?percent(?:age)?$|\b(?:make|give) (?:it|this|that|me)(?: the| an?)? percent|percent(?:age)? is (?:it|this|that)\b/i),
    build: (s) => ({ do: "present", style: { as: "percent", places: s.parts.places?.n ?? null }, target: s.target() }),
  },
  {
    id: "as_decimal", group: "workspace", ways: ["decimal", "places", "figures", "round", "digits", "round places", "round figures", "decimal places", "decimal answer"], with: ["find", "show", "make", "answer", "evaluate", "change", "places", "figures", "decimal", "round", "digits", "more", "fewer", "reveal", "exact", "add", "mark", "increase", "decrease", "exactly", "bigger", "where"], not: ["fraction", "row", "table", "integral", "derivative"], details: ["places", "at"], takes: 2,
    build: (s) => {
      const { places } = s.parts;
      const about = s.matches(/\bnearest\b/i) ? null : s.subjects.find((x) => places === null || numberOf(x.readings[0]!.json) !== places.n) ?? null;
      const target: Target = about && !(numberOf(about.readings[0]!.json) !== null && s.any("round", "places") && s.matches(/\bto \S+(?: decimal| dp| place|$)/i) && s.subjects.length === 1 && !s.matches(/\bround \d/i) && places === null) ? math(about.readings) : s.parts.ref ?? { ref: "current" };
      if (places) return { do: "present", style: places.kind === "places" ? { as: "decimal", places: places.n } : { as: "decimal", places: null, figures: places.n }, target };
      if (s.any("more", "increase", "bigger") || s.matches(/\bmore (?:accurate|precise|exact)|\bprecise(?:ly)?\b/i)) return { do: "present", style: "more", target };
      if (s.any("fewer", "decrease")) return { do: "present", style: "fewer", target };
      const nearest = s.matches(/\bnearest (?:whole|integer|unit|number)/i) ? 0 : s.matches(/\bnearest tenth/i) ? 1 : s.matches(/\bnearest hundredth/i) ? 2 : null;
      if (s.has("round") && nearest === null && !s.has("decimal")) {
        const n = s.numbers.map((r) => numberOf(r.json)).find((v) => v !== null && Number.isInteger(v) && v >= 0 && v <= 15);
        return n === undefined ? { do: "incomplete", message: "Say how many decimal places to round to.", instead: ["Round it to 2 decimal places"] } : { do: "present", style: { as: "decimal", places: n }, target: s.parts.ref ?? { ref: "current" } };
      }
      return { do: "present", style: { as: "decimal", places: nearest }, target };
    },
  },
  { id: "as_exact", group: "workspace", ways: ["exact", "exact answer", "exact evaluate"], with: ["find", "show", "make", "answer", "evaluate", "change", "rearrange", "reveal", "simplify"], not: ["decimal", "places", "digits", "root", "fraction", "more", "area", "round"], build: (s) => ({ do: "present", style: "exact", target: s.target() }) },
  {
    id: "change_limits", group: "workspace", ways: ["limits", "limits integral", "limits change", "integral change", "integral extend", "integral atmost"], with: ["integral", "extend", "atmost", "change", "find", "make", "begin", "extend", "reveal", "exactly", "equal", "add", "enclosed"], details: ["range", "upTo"], takes: 1, not: ["graphs", "derivative"],
    when: (s) => (s.has("limits") || s.has("integral")) && !s.matches(/\bto integrate\b|\bintegrate (?:it|this|that)\b/i) && (/^(?:change|set|use|make|move|switch|update|replace|alter|adjust|let|put|have|give|the|add|with|now)\b/i.test(s.parts.text) || s.matches(/\binstead$/i)) && (s.parts.range !== null || s.parts.upTo !== null || s.parts.startAt !== null || (s.numbers.length === 1 && s.matches(/\b(?:upper|top|lower|bottom)\b/i))),
    build: (s) => {
      // "Make the upper limit 5"
      if (!s.parts.range && s.numbers.length === 1 && s.matches(/\b(?:upper|top|lower|bottom)\b/i)) return { do: "change-limits", ...(s.matches(/\b(?:lower|bottom)\b/i) ? { from: s.numbers[0]!.json, to: null } : { from: null, to: s.numbers[0]!.json }) };
      return { do: "change-limits", from: s.parts.range?.from ?? s.parts.startAt, to: s.parts.range?.to ?? s.parts.upTo };
    },
  },
];

// -------------------------------------------------------- what can't be done

const UNSUPPORTED: { ways: string[]; topic: string; message: string; instead: string[]; when?: Intent["when"]; not?: Concept[] }[] = [
  { ways: ["ode", "solve ode"], topic: "differential equations", message: "MathLab can’t solve differential equations yet.", instead: ["Integrate x squared", "Differentiate x squared"] },
  { ways: ["hypothesis"], topic: "hypothesis tests", message: "MathLab can’t carry out hypothesis tests yet. It can work out the binomial and normal probabilities they are built from.", instead: ["The probability of at least 8 successes in 10 trials with probability 0.5"] },
  { ways: ["proof", "proof theory", "derivative theory", "theory steps", "proof derivative", "why theory"], topic: "proofs", message: "MathLab works things out rather than proving them or explaining where they come from. It can compare two expressions to check whether they are equal.", instead: ["Compare sine squared x plus cosine squared x with 1"], not: ["triangle", "numerical", "chainrule"] },
  { ways: ["taylor"], topic: "series expansions", message: "MathLab can’t find Taylor or Maclaurin series yet.", instead: ["Differentiate this", "Find the second derivative"] },
  { ways: ["numerical", "numerical root", "numerical integral"], topic: "numerical methods", message: "MathLab doesn’t show the working of numerical methods such as Newton–Raphson. It does find roots directly, and draws the trapezium rule.", instead: ["Find the roots", "Show the area under this from 0 to 2 with 10 trapeziums"] },
  { ways: ["triangle"], topic: "solving triangles", message: "MathLab doesn’t pick a rule for a triangle. Draw the triangle with what you know and it measures the rest, or write the rule out as an equation and it solves that.", instead: ["Draw a triangle ABC with AB = 5, BC = 4 and angle ABC = 60", "Solve c squared equals 3 squared plus 4 squared"] },
  { ways: ["circle"], topic: "circle geometry", message: "That wasn’t clear enough to draw. MathLab draws circles, sectors, chords and tangents on a diagram, and draws a circle from its equation on a graph.", instead: ["Draw a circle with radius 3", "Draw a sector with radius 3 and angle 60", "Plot x squared plus y squared equals 9"] },
  { ways: ["polar", "polar draw", "polar plot"], topic: "polar curves", message: "MathLab can’t draw polar curves yet. It can draw a curve from its x and y coordinates.", instead: ["Plot (cos t, sin t)"], not: ["polarform"] },
  { ways: ["vectorcalculus"], topic: "vector calculus", message: "MathLab works out double and triple integrals only between limits, and can’t do other vector calculus yet.", instead: ["Find the double integral from 0 to 1 of xy"] },
  { ways: ["transform"], topic: "integral transforms", message: "MathLab can’t find Laplace or Fourier transforms yet.", instead: ["Integrate x squared"], not: ["modified"] },
  { ways: ["conditional", "conditional probability"], topic: "conditional probability", message: "MathLab can’t work out conditional probabilities from words. It draws probability trees and two-way tables for you to fill in, and does binomial and normal probabilities.", instead: ["Draw a probability tree", "Draw a two-way table", "The probability of exactly 3 successes in 10 trials with probability 0.4"] },
  { ways: ["expected"], topic: "expected values", message: "Say what it is the expected value of.", instead: ["The expected value of B(10, 0.3)", "The expected value of 1, 2, 3 with probabilities 0.2, 0.5, 0.3"], not: ["distribution"] },
  { ways: ["distribution", "distribution probability", "distribution expected"], topic: "other distributions", message: "MathLab knows the binomial and normal distributions, and no others yet.", instead: ["The probability of exactly 3 successes in 10 trials with probability 0.4"] },
  { ways: ["chart", "chart draw", "chart data"], topic: "statistical charts", message: "MathLab can’t draw statistical charts yet. It can summarise the numbers in a table.", instead: ["Summarise 2, 4, 4, 5, 9"] },
  { ways: ["construct"], topic: "geometric constructions", message: "Constructions are made on a diagram. Draw a shape or a line first, and then say what to construct on it.", instead: ["Draw a triangle ABC", "Draw a cylinder with radius 2 and height 5"] },
  { ways: ["locus"], topic: "loci", message: "MathLab can draw a locus from its equation, but it can’t work one out from a description.", instead: ["Plot |z - 1| = 2"], when: (s) => !isOfComplex(s) },
  { ways: ["inversefunction"], topic: "inverse functions", message: "MathLab can’t find inverse functions in one step yet. Rearrange for the other letter instead.", instead: ["Make x the subject"] },
];
/** Things that say an impossible request is only being described, or done another way. */
const NONE: Intent[] = UNSUPPORTED.map(({ ways, topic, message, instead, when, not }) => ({
  id: `unsupported:${topic}`, group: "unsupported", ways, with: [...WHERE, "solve", "derivative", "integral", "make", "draw", "theory", "steps", "why", "data", "probability", "subject", "root", "square", "mean", "variance", "binomial", "normaldist", "normal", "evaluate", "angle", "area", "magnitude", "degree", "expand", "enclosed", "second", "gradient", "limits", "exactly", "atleast", "coin", "dice", "decimal", "extend", "zero", "table"],
  details: ["at", "range", "variable", "amount", "upTo"], takes: 9, ...(when ? { when } : {}), ...(not ? { not } : {}),
  build: () => ({ do: "unsupported", topic, message, instead }),
}));

export const INTENTS: Intent[] = [...ALGEBRA, ...FUNCTIONS, ...MOVES, ...CALCULUS, ...STATISTICS, ...FURTHER, ...WORKSPACE, ...NONE];

// --------------------------------------------------------------- weighing

/**
 * Ideas that ordinary words bring along: "the values it reaches", "what it looks
 * like exactly". On their own they are a small doubt rather than a contradiction.
 */
const WEAK: ReadonlySet<Concept> = new Set<Concept>(["data", "equal", "extend", "look", "view", "exactly", "exact", "ways"]);
const DOUBT = 0.15;
/** Words of every day that are also words of mathematics. Beside a word MathLab doesn't know, they are more likely to be the former. */
const EVERYDAY = new Set(("order share meet cross turn count table step change add hide show remove clear move slide push lift raise drop shade colour label mark pick choose select arrange line total sum most least high low highest lowest best top bottom " +
  "big small large bigger smaller fast quick speed even odd flat hole jump gap break list set score result value average way chance likely lower upper higher left right work working point root power normal range sign area volume space rate mean angle length size distance " +
  "far long half double twice degree square tidy clean sort reduce cancel extend go reach stop start continue carry focus close look view picture image drawing scale mode light lose no more less better put make take get have eat need want").split(" ").map(stem));
/** One strange word leaves a likely reading, which is checked before anything is done. A second is too many. */
const strangeness = (unknown: number, isMaths: boolean): number => (unknown === 0 ? 0 : isMaths ? unknown - 0.64 : unknown);

/** Solids are drawn from their sizes, so what is said about one ("with a hole in it") isn't a question about a function. */
const SOLID = /\b(?:cylinder|cone|sphere|cuboid|pyramid|prism|torus|(?:an?|the) (?:cube|box)(?! (?:root|plot|of|and)))s?\b/i;

/** Ideas that go with anything, and say little about what is wanted. */
const FREE: ReadonlySet<Concept> = new Set<Concept>(["find", "where", "subject", "answer", "make", "show", "point", "evaluate", "original", "modified"]);

export interface Guess {
  intent: Intent;
  action: Action;
  /** From 0 to 1: how much of the sentence it accounts for, and how sure its evidence is. */
  score: number;
}

const WAYS = new Map<Intent, { needs: Concept[]; sure: number }[]>(INTENTS.map((intent) => [
  intent,
  intent.ways.map((way) => {
    const [names, sure] = way.split(":") as [string, string?];
    return { needs: names.split(" ").filter(Boolean) as Concept[], sure: sure === undefined ? 1 : Number(sure) };
  }),
]));

/** Every intent that fits the sentence, likeliest first. */
export function weigh(s: Sentence): Guess[] {
  const { ideas, unknown, at, range, approaches, amount, places } = s.parts;
  const isNegated = /\b(?:do not|never|stop) (?!forget|worry)/i.test(s.parts.text) && !s.any("turns", "asymptote");
  const isPlaced = s.any("show", "reveal", "plot", "mark", "add") && /\bon (?:to )?(?:the|this|my|that) (?:graph|plot|picture|diagram|curve)\b/i.test(s.parts.text);
  const isOfSolid = SOLID.test(s.parts.text);
  const guesses: Guess[] = [];
  for (const intent of INTENTS) {
    if (intent.not?.some((c) => s.has(c)) || (intent.when && !intent.when(s))) continue;
    const allowed = new Set<Concept>([...(intent.with ?? [])]);
    let best = 0;
    for (const { needs, sure } of WAYS.get(intent)!) {
      if (sure === 0 || !needs.every((c) => s.has(c))) continue;
      const covers = (idea: Idea) => idea.concepts.some((c) => needs.includes(c) || allowed.has(c));
      const isFree = (idea: Idea) => idea.concepts.some((c) => FREE.has(c));
      // About something on the page, or in words that only mathematics uses.
      const isMaths = !s.isImplied && (s.subjects.length === 0 || s.subjects.some((x) => variablesIn(x.readings[0]!.json).length > 0)) || ideas.some((idea) => idea.concepts.some((c) => needs.includes(c)) && !FREE.has(idea.concepts[0]!) && s.parts.words.slice(idea.from, idea.to).some((w) => !EVERYDAY.has(stem(w.text)) && !isQuiet(w.text)));
      const loose = ideas.reduce((sum, idea) => (covers(idea) || isFree(idea) ? sum : sum + (idea.concepts.every((c) => WEAK.has(c)) ? DOUBT : 1)), 0);
      const taken = intent.takes ?? 1;
      const spare = Math.max(0, s.subjects.length - Math.max(taken, 0));
      const details = intent.details ?? [];
      const ignored = [at && "at", range && "range", approaches && "approaches", amount && "amount", places && "places"].filter((d) => d && !details.includes(d as Detail)).length;
      const explained = Math.max(1, needs.length) + 0.5 * Math.min(taken, s.subjects.length) + (s.parts.ref ? 0.25 : 0);
      const missed = loose + (intent.isWorldly ? 0.1 * Math.min(unknown.length, 4) : isOfSolid && intent.group !== "unsupported" && intent.id !== "measure" ? Math.max(1, unknown.length) : strangeness(intent.id === "measure" ? unknown.filter((w) => !shapeIn(w)).length : unknown.length, isMaths)) + spare + 1.2 * ignored;
      const score = (sure * explained) / (explained + missed) + 0.004 * needs.length;
      best = Math.max(best, score);
    }
    if (best < 0.4) continue;
    // "Show the roots on the graph" wants them put there, not written out.
    if (isPlaced && intent.group === "functions") best -= 0.1;
    const action = intent.build(s);
    if (action) guesses.push({ intent, action, score: Math.min(1, best) * (isNegated && intent.group !== "workspace" ? 0.4 : 1) });
  }
  return guesses.sort((a, b) => b.score - a.score);
}
